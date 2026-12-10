/**
 * 方案目标派生的量：目标达成率（实际 ÷ 目标，%）、超额达成值（max(0, 实际 − 目标)）。
 * 奖励项的分档依据、比例基数、条件、系数表按 FieldRef { kind: 'target' } 引用；
 * 对象为机构时取本机构的目标，对象为人员时取其所属机构（默认目标下达的那一级，可在目标上改为其他层级）。
 */
import type { FieldRef, OrgLevel, ParamValue, Scheme, SchemeTarget, TargetPart } from '@/types/scheme';
import { flatOrgs, orgName, parentOrgId } from '@/mock/library';
import { parameterOrgIds, resolveOrgParameter } from './orgParameter';

export type TargetRef = Extract<FieldRef, { kind: 'target' }>;

export const TARGET_PART_LABEL: Record<TargetPart, string> = { rate: '目标达成率', excess: '超额达成值' };

export const targetOf = (scheme: Pick<Scheme, 'basic'> | undefined, id: string) => scheme?.basic.targets.find((t) => t.id === id);

/** “××目标达成率”“××超额达成值” */
export function targetRefLabel(t: SchemeTarget | undefined, part: TargetPart): string {
  return `${t?.label || '方案目标'}${TARGET_PART_LABEL[part]}`;
}

export function targetRefUnit(t: SchemeTarget | undefined, part: TargetPart): string {
  return part === 'rate' ? '%' : t?.unit || '元';
}

const levelOf = (id: string) => flatOrgs.find((o) => o.id === id)?.level;

/** 目标下达的层级（分机构目标取首个机构的层级；统一目标为空） */
export function targetIssueLevel(t: SchemeTarget): OrgLevel | undefined {
  return t.value.kind === 'byOrg' ? t.value.rows.map((r) => levelOf(r.orgId)).find(Boolean) : undefined;
}

/** 对象为人员时取哪一级机构的达成率 */
export const personTargetLevel = (t: SchemeTarget): OrgLevel | undefined => t.personLevel ?? targetIssueLevel(t);

/** 某机构的目标值：有该机构的值取该值；在下达层级之上时，合计其下各机构的目标；都没有时取默认值 */
function valueAtOrg(p: Extract<ParamValue, { kind: 'byOrg' }>, orgId: string): number | null {
  const row = p.rows.find((r) => r.orgId === orgId);
  if (row) return resolveOrgParameter(p, orgId).value;
  const below = p.rows.filter((r) => isUnder(r.orgId, orgId));
  if (below.length) {
    const values = below.map((r) => resolveOrgParameter(p, r.orgId).value);
    return values.every((v) => v != null) ? (values as number[]).reduce((a, b) => a + b, 0) : null;
  }
  return p.defaultValue ?? null;
}

function isUnder(id: string, ancestor: string): boolean {
  for (let cur = parentOrgId(id); cur; cur = parentOrgId(cur)) if (cur === ancestor) return true;
  return false;
}

/**
 * 执行数据按机构拆分时：方案目标分机构下达的，各机构目标取下达值；
 * 方案达成按“目标 × 确定性偏差”拆到各机构（合计等于方案达成，按 step 取整）。任一机构取不到目标值时不调整。
 */
export function alignOrgTargets(rows: { org: string; target: number; actual: number; cost: number }[], p: Extract<ParamValue, { kind: 'byOrg' }>, actual: number, step: number, rand: () => number): void {
  const values = rows.map((row) => {
    const id = flatOrgs.find((o) => o.name === row.org)?.id;
    return id ? valueAtOrg(p, id) : null;
  });
  if (!rows.length || values.some((v) => v == null || v < 0)) return;
  const acts = splitUnits(actual, step, (values as number[]).map((v) => v * (0.82 + rand() * 0.36)));
  // 各机构应兑随达成拆分（合计不变）
  const costs = splitUnits(rows.reduce((a, r) => a + r.cost, 0), 100, acts.map((a) => a * (0.9 + rand() * 0.2)));
  rows.forEach((row, i) => { row.target = values[i] as number; row.actual = acts[i]; row.cost = costs[i]; });
}

/** 按权重拆分 total，每份为 step 的整数倍（最大余数法，合计等于 total 取整后的值） */
function splitUnits(total: number, step: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const units = Math.round(total / step);
  const raw = weights.map((w) => (sum > 0 ? (units * w) / sum : units / weights.length));
  const out = raw.map(Math.floor);
  let rest = units - out.reduce((a, b) => a + b, 0);
  raw.map((x, i) => ({ i, f: x - Math.floor(x) })).sort((a, b) => b.f - a.f).forEach(({ i }) => { if (rest > 0) { out[i]++; rest--; } });
  return out.map((u) => u * step);
}

/**
 * 按试算对象所属机构取目标值。
 * 机构对象：取本机构；人员对象：自所属机构向上找到取值层级的机构（找不到则取所选机构本身）。
 */
export function resolveTargetValue(scheme: Pick<Scheme, 'basic' | 'participants'>, t: SchemeTarget, orgId?: string): { value: number | null; orgId?: string; detail: string } {
  if (t.value.kind === 'single') return { value: t.value.value, detail: t.value.value == null ? `${t.label}目标值未填写` : '方案整体目标' };
  if (!orgId) return { value: null, detail: '请选择试算对象所属机构' };
  const level = scheme.participants.objectType === 'person' ? personTargetLevel(t) : undefined;
  let at = orgId;
  if (level) {
    let cur: string | null = orgId;
    while (cur && levelOf(cur) !== level) cur = parentOrgId(cur);
    if (cur) at = cur;
  }
  const value = valueAtOrg(t.value, at);
  const via = at !== orgId ? `（所属${orgName(at)}）` : '';
  return { value, orgId: at, detail: value == null ? `${orgName(at)}的目标值未填写` : `${orgName(orgId)}${via}目标 ${value.toLocaleString('zh-CN')}${t.unit}` };
}

/** 配置中引用的方案目标 id（含旧写法 Condition.targetId、coefficient.targetId） */
export function targetIdsIn(x: unknown, legacy = false): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (o.kind === 'target' && typeof o.targetId === 'string') out.add(o.targetId);
    if (legacy && typeof o.targetId === 'string' && o.kind !== 'target') out.add(o.targetId);
    Object.values(o).forEach(walk);
  };
  walk(x);
  return out;
}

/**
 * 分机构目标的机构清单：奖励对象为分公司时按分公司下达，其余按方案范围内的中支（与其他分机构参数一致）。
 */
export function targetScopeOrgIds(scheme: Scheme): string[] {
  const p = scheme.participants;
  if (p.objectType !== 'org' || p.orgLevel !== '分公司') return parameterOrgIds(scheme);
  const roots = p.orgScope.length ? p.orgScope : [scheme.basic.orgId];
  return [...new Set(roots.flatMap((id) => {
    if (id === 'HQ') return flatOrgs.filter((o) => o.level === '分公司').map((o) => o.id);
    if (levelOf(id) === '分公司') return [id];
    let cur: string | null = id;
    while (cur && levelOf(cur) !== '分公司') cur = parentOrgId(cur);
    return cur ? [cur] : [];
  }))];
}

/** 自动生成的口径说明 */
export function targetRefDefinition(scheme: Scheme, t: SchemeTarget, part: TargetPart, measureLabel: string): string {
  const objectPerson = scheme.participants.objectType === 'person';
  const level = personTargetLevel(t);
  const value = t.value.kind === 'byOrg' ? `分机构下达的目标值${level ? `（按${level}）` : ''}` : '方案目标值';
  const whose = objectPerson ? `奖励对象所属${level ?? '机构'}的` : t.value.kind === 'byOrg' ? '本机构的' : '';
  const formula = part === 'rate' ? `${whose}${measureLabel}实际值 ÷ ${value} × 100%` : `${whose}${measureLabel}实际值超过${value}的部分（未超过为 0）`;
  return `${targetRefLabel(t, part)} = ${formula}${t.basisNote?.trim() ? `；目标来源：${t.basisNote.trim()}` : ''}`;
}

/* ---------------------------- 粘贴导入机构目标表 ---------------------------- */

const norm = (s: string) => s.replace(/\s/g, '').replace(/(中心支公司|中支公司|中支|分公司|支公司|公司|营销服务部)$/, '');
const TOTAL = /^(合计|总计|全省|全辖|小计)/;

export interface OrgTargetImport {
  rows: { orgId: string; name: string; value: number }[];
  unmatched: string[];
  duplicates: string[];
  total?: number;
}

/**
 * 解析两列表格：机构名称、目标值（制表符、逗号或空格分隔；可带表头；“合计/全省”行只用于核对）。
 * 按名称匹配候选机构（去掉“中支、分公司”等后缀后相同即匹配），scale 为数值单位换算（如万元 → 元 为 10000）。
 */
export function parseOrgTargetTable(text: string, candidateIds: readonly string[], scale = 1): OrgTargetImport {
  const pool = (candidateIds.length ? candidateIds : flatOrgs.map((o) => o.id)).map((id) => ({ id, name: orgName(id), key: norm(orgName(id)) }));
  const out: OrgTargetImport = { rows: [], unmatched: [], duplicates: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = line.split(/\t|,|，|;|；|\s+/).map((c) => c.trim()).filter(Boolean);
    const plain = cells.map((c) => c.replace(/[,，万元]/g, ''));
    let numIndex = -1;
    plain.forEach((c, i) => { if (c !== '' && Number.isFinite(Number(c))) numIndex = i; });
    if (numIndex < 1) {
      // 表头或无数值的行
      if (cells.length && !/机构|名称|目标/.test(line)) out.unmatched.push(line);
      continue;
    }
    const name = cells.slice(0, numIndex).join('');
    const value = Number(cells[numIndex].replace(/[,，万元]/g, '')) * scale;
    if (TOTAL.test(name)) { out.total = value; continue; }
    const key = norm(name);
    const hit = pool.find((o) => o.name === name) ?? pool.find((o) => o.key === key);
    if (!hit) { out.unmatched.push(line); continue; }
    if (out.rows.some((r) => r.orgId === hit.id)) { out.duplicates.push(hit.name); continue; }
    out.rows.push({ orgId: hit.id, name: hit.name, value: Math.round(value * 100) / 100 });
  }
  return out;
}
