/**
 * 管理分析的公共计算：事实行 + 分组聚合。
 *  - facts()：以“子方案 × 执行机构”为粒度的事实行（预算、占用、应兑、兑现、投入、产出），各金额按执行机构分摊后合计等于方案数；
 *  - rollup()：按任一维度分组聚合，可层层下钻，各层合计等于上一层；
 *  - quotaOf() / poolSummary()：预算池额度构成与本级、全辖口径汇总。
 * 评价指标（投入、产出）统一取自 utils/lc.ts 的 evalMetrics，本文件不重复其算法。
 */
import type { Scheme } from '@/types/scheme';
import type { EvalMetrics, LCState, Pool, User } from '@/types/lifecycle';
import { balanceOf, branchOf, budgetYear, evalMetrics, execOf, inOrg, orgLevel, rng, type Balance } from './lc';
import { categories, flatOrgs, orgName, subCategoryLabel } from '@/mock/library';

/* ---------- 显示格式（金额固定两位小数；空值显示“—”） ---------- */
const fix2 = (v: number) => v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 元，两位小数 */
export const fmtYuan = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : fix2(v));
/** 万元，两位小数（不带单位，单位写在列头或指标卡单位处） */
export const fmtWan = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : fix2(v / 10000));
/** 比率，百分比 */
export const fmtRate = (num: number, den: number, digits = 1) => (den > 0 ? `${((num / den) * 100).toFixed(digits)}%` : '—');
/** 投产比（产出 / 投入） */
export const fmtRoi = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : v.toFixed(2));

/* ---------- 事实行 ---------- */
export interface Fact {
  schemeId: string;
  name: string;
  status: Scheme['status'];
  kind: 'rule' | 'ledger';
  /** 制定机构 */
  ownerOrg: string;
  /** 执行机构所属分公司（总公司本级为 HQ） */
  branch: string;
  /** 执行机构 */
  org: string;
  channel: string;
  category: string;
  subCategory: string;
  subject: string;
  /** 预算年度 */
  year: number;
  start: string;
  end: string;
  /** 在期（执行中、兑现中） */
  inTerm: boolean;
  /** 立项预算 */
  estimate: number;
  /** 预算占用 */
  occupied: number;
  /** 累计应兑（按方案规则滚动计算） */
  due: number;
  /** 已兑现净额（预算池流水口径：兑现核销扣除追回冲减） */
  settled: number;
  /** 实际投入（评价口径） */
  input: number;
  /** 产出（评价口径） */
  output: number;
  outputLabel: string;
  outputUnit: string;
  /** 产出是否为金额类（可计算投产比）；人数类产出只计算单位投入 */
  money: boolean;
}

/** 纳入分析的方案状态：已立项及以后 */
export const ANALYSIS_STATUS: Scheme['status'][] = ['approved', 'running', 'settling', 'settled', 'evaluated', 'terminated'];
const IN_TERM: Scheme['status'][] = ['running', 'settling'];

/** 按权重把合计拆成若干份：前几份向下取整到 unit，最后一份取余数，保证各份之和等于合计 */
export function split(total: number, weights: number[], unit = 0.01): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum <= 0) return weights.map((_w, i) => (i === 0 ? total : 0));
  let left = total;
  return weights.map((w, i) => {
    if (i === weights.length - 1) return Math.round(left / unit) * unit;
    const v = Math.floor((total * w) / sum / unit) * unit;
    left -= v;
    return v;
  });
}

/** 按权重把整数拆开（最大余数法）：各份为整数、合计等于总数，余数不集中到最后一份 */
export function splitInt(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum <= 0) return weights.map((_w, i) => (i === 0 ? total : 0));
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = Math.round(total - out.reduce((a, b) => a + b, 0));
  raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f).forEach(({ i }) => { if (left > 0) { out[i] += 1; left -= 1; } });
  return out;
}

/** 方案已审定的评价指标（评价单已通过时取评价单数据，否则按当前数据计算） */
export function metricsOf(lc: Pick<LCState, 'docs'>, s: Scheme, rt: LCState['runtimes'][number], today: string): EvalMetrics {
  const doc = lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status === 'approved' && d.payload.metrics);
  return doc?.payload.metrics ?? evalMetrics(s, rt, today);
}

/** 构建事实行。schemes 传入当前用户数据范围内的方案 */
export function facts(lc: Pick<LCState, 'runtimes' | 'entries' | 'docs'>, schemes: Scheme[], today: string): Fact[] {
  const settledBy = new Map<string, number>();
  lc.entries.forEach((e) => { if (e.schemeId && e.d.settled) settledBy.set(e.schemeId, (settledBy.get(e.schemeId) ?? 0) + e.d.settled); });
  const out: Fact[] = [];
  schemes.forEach((s) => {
    if (!ANALYSIS_STATUS.includes(s.status)) return;
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt) return;
    const e = execOf(s, rt, today);
    const m = metricsOf(lc, s, rt, today);
    const money = m.outputUnit === '元';
    const input = Math.max(0, m.cost);
    const output = input > 0 ? m.output : 0;
    const owner = s.basic.orgId;
    // 执行机构：规则配置型方案按各执行机构的执行占比列示；台账登记型方案归制定机构本级
    let orgs: { id: string; w: number; wo?: number }[] = [{ id: owner, w: 1 }];
    if (rt.kind === 'rule' && orgLevel(owner) !== '中支') {
      const list = e.byOrg.map((x) => ({ id: flatOrgs.find((o) => o.name === x.org && inOrg(owner, o.id))?.id, cost: x.cost, target: x.target, actual: x.actual })).filter((x): x is { id: string; cost: number; target: number; actual: number } => !!x.id);
      const byCost = list.reduce((a, x) => a + x.cost, 0) > 0;
      const w = list.map((x) => (byCost ? x.cost : x.target));
      if (list.length && w.reduce((a, b) => a + b, 0) > 0) orgs = list.map((x, i) => ({ id: x.id, w: w[i], wo: x.actual * (0.86 + rng(`${s.id}-${x.id}-out`)() * 0.28) }));
    }
    const w = orgs.map((o) => o.w);
    // 产出按各执行机构的实际达成占比分摊（投入按执行占比），各机构的投产比因此各不相同
    const wo = orgs.map((o) => o.wo ?? 0);
    const wOut = wo.reduce((a, b) => a + b, 0) > 0 ? wo : w;
    const part = { estimate: split(rt.estimate ?? 0, w), occupied: split(rt.occupied, w), due: split(e.cost, w), settled: split(settledBy.get(s.id) ?? 0, w), input: split(input, w), output: money ? split(output, wOut) : splitInt(output, wOut) };
    orgs.forEach((o, i) => out.push({
      schemeId: s.id, name: s.basic.name, status: s.status, kind: rt.kind, ownerOrg: owner, branch: branchOf(o.id), org: o.id, channel: s.basic.channel,
      category: s.basic.category, subCategory: s.basic.subCategory, subject: s.basic.budgetSubject ?? '未指定预算科目', year: budgetYear(s), start: s.basic.periodStart ?? '', end: s.basic.periodEnd ?? '',
      inTerm: IN_TERM.includes(s.status), estimate: part.estimate[i], occupied: part.occupied[i], due: part.due[i], settled: part.settled[i], input: part.input[i], output: part.output[i],
      outputLabel: m.outputLabel, outputUnit: m.outputUnit, money,
    }));
  });
  return out;
}

/** 当前用户的分析范围：总公司、系统管理员为全辖；分公司为本分公司；中支为本中支 */
export function scopeFacts(fs: Fact[], u: User): Fact[] {
  if (u.role === 'admin' || u.orgId === 'HQ') return fs;
  if (orgLevel(u.orgId) === '分公司') return fs.filter((f) => f.branch === u.orgId);
  return fs.filter((f) => f.org === u.orgId);
}

/* ---------- 分组聚合 ---------- */
export type Dim = 'branch' | 'org' | 'channel' | 'category' | 'subCategory' | 'subject' | 'scheme';
export const DIM_NAME: Record<Dim, string> = { branch: '机构', org: '执行机构', channel: '渠道', category: '方案大类', subCategory: '方案子类', subject: '预算科目', scheme: '子方案' };

export const dimKey = (f: Fact, dim: Dim): string => (dim === 'scheme' ? f.schemeId : f[dim]);
export function dimLabel(f: Fact, dim: Dim): string {
  switch (dim) {
    case 'branch': return f.branch === 'HQ' ? '总公司本级' : orgName(f.branch);
    case 'org': return f.org === f.branch ? `${orgName(f.org)}本级` : orgName(f.org);
    case 'category': return categories.find((c) => c.value === f.category)?.label ?? f.category;
    case 'subCategory': return subCategoryLabel(f.subCategory);
    case 'scheme': return f.name;
    default: return f[dim];
  }
}

export interface Agg {
  key: string;
  label: string;
  /** 子方案数（去重） */
  schemes: number;
  estimate: number;
  occupied: number;
  due: number;
  settled: number;
  input: number;
  /** 金额类产出方案的投入与产出 */
  inputMoney: number;
  outputMoney: number;
  /** 人数类产出方案的投入与产出 */
  inputHead: number;
  outputHead: number;
  /** 投产比 = 金额类产出 / 对应投入；无金额类产出时为 null */
  roi: number | null;
  /** 单位投入（元/人）= 人数类方案投入 / 人数类产出；无人数类产出时为 null */
  unitCost: number | null;
  facts: Fact[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;
export function total(fs: Fact[], key = 'total', label = '合计'): Agg {
  const a: Agg = { key, label, schemes: new Set(fs.map((f) => f.schemeId)).size, estimate: 0, occupied: 0, due: 0, settled: 0, input: 0, inputMoney: 0, outputMoney: 0, inputHead: 0, outputHead: 0, roi: null, unitCost: null, facts: fs };
  fs.forEach((f) => {
    a.estimate += f.estimate; a.occupied += f.occupied; a.due += f.due; a.settled += f.settled; a.input += f.input;
    if (f.money) { a.inputMoney += f.input; a.outputMoney += f.output; } else { a.inputHead += f.input; a.outputHead += f.output; }
  });
  (['estimate', 'occupied', 'due', 'settled', 'input', 'inputMoney', 'outputMoney', 'inputHead', 'outputHead'] as const).forEach((k) => { a[k] = r2(a[k]); });
  a.roi = a.inputMoney > 0 ? a.outputMoney / a.inputMoney : null;
  a.unitCost = a.outputHead > 0 ? a.inputHead / a.outputHead : null;
  return a;
}
/** 按维度分组聚合，按投入从高到低排列 */
export function rollup(fs: Fact[], dim: Dim): Agg[] {
  const groups = new Map<string, Fact[]>();
  fs.forEach((f) => { const k = dimKey(f, dim); groups.set(k, [...(groups.get(k) ?? []), f]); });
  return [...groups].map(([k, list]) => total(list, k, dimLabel(list[0], dim))).sort((a, b) => b.input - a.input || b.occupied - a.occupied || a.label.localeCompare(b.label, 'zh-CN'));
}

/** 期间筛选：按方案期间止日归属年度与季度 */
export const quarterOf = (date: string) => (date ? Math.ceil(Number(date.slice(5, 7)) / 3) : 0);

/* ---------- 预算池：额度构成与管理口径 ---------- */
export interface Quota {
  /** 系统划拨（预算管理系统） */
  assigned: number;
  /** 上级下拨 */
  fromParent: number;
  /** 下拨下级（正数） */
  toChildren: number;
  /** 调剂净额（转入为正、转出为负） */
  transfer: number;
  /** 其他额度变动 */
  other: number;
  /** 现有额度 */
  total: number;
}
/** 从预算池流水汇总额度构成：系统划拨 + 上级下拨 − 下拨下级 + 调剂净额 + 其他 = 现有额度 */
export function quotaOf(lc: Pick<LCState, 'entries'>, poolId: string): Quota {
  const q: Quota = { assigned: 0, fromParent: 0, toChildren: 0, transfer: 0, other: 0, total: 0 };
  lc.entries.forEach((e) => {
    const v = e.d.total;
    if (e.poolId !== poolId || !v) return;
    q.total += v;
    if (e.kind.includes('调剂')) q.transfer += v;
    else if (e.kind.includes('上级下拨')) q.fromParent += v;
    else if (e.kind.includes('下拨')) q.toChildren -= v;
    else if (e.kind.includes('划拨')) q.assigned += v;
    else q.other += v;
  });
  return q;
}

export interface PoolRow { p: Pool; b: Balance; q: Quota }
export const poolRows = (lc: Pick<LCState, 'entries'>, pools: Pool[]): PoolRow[] => pools.map((p) => ({ p, b: balanceOf(lc, p.id), q: quotaOf(lc, p.id) }));

export interface PoolSum extends Balance {
  pools: number;
  /** 额度构成合计 */
  q: Quota;
}
/** 若干预算池合计。各池额度互不重叠（下拨时额度从上级池转入下级池），直接相加不会重复计算 */
export function sumPools(rows: PoolRow[]): PoolSum {
  const s: PoolSum = { pools: rows.length, total: 0, reserved: 0, occupied: 0, accrued: 0, settled: 0, released: 0, available: 0, q: { assigned: 0, fromParent: 0, toChildren: 0, transfer: 0, other: 0, total: 0 } };
  rows.forEach((x) => {
    (['total', 'reserved', 'occupied', 'accrued', 'settled', 'released', 'available'] as const).forEach((k) => { s[k] += x.b[k]; });
    (Object.keys(s.q) as (keyof Quota)[]).forEach((k) => { s.q[k] += x.q[k]; });
  });
  return s;
}

export type ScopeMode = 'self' | 'all';
/** 管理口径所依据的机构：中支取所属分公司 */
export const scopeOrgOf = (u: User) => (orgLevel(u.orgId) === '中支' ? branchOf(u.orgId) : u.orgId);
/**
 * 本级 / 全辖口径的预算池：本级 = 机构自身的预算池；全辖 = 本级及下辖机构的全部预算池。
 * 全辖额度 = 本级现有额度 + 下辖机构现有额度（含本级已下拨部分），占用、兑现为范围内各池合计。
 */
export const scopePools = (rows: PoolRow[], org: string, mode: ScopeMode) => rows.filter((x) => (mode === 'self' ? x.p.orgId === org : inOrg(org, x.p.orgId)));

/** 按分公司（总公司本级单列）汇总 */
export function poolsByBranch(rows: PoolRow[]): { org: string; label: string; sum: PoolSum; rows: PoolRow[] }[] {
  const groups = new Map<string, PoolRow[]>();
  rows.forEach((x) => { const k = branchOf(x.p.orgId); groups.set(k, [...(groups.get(k) ?? []), x]); });
  return [...groups].map(([org, list]) => ({ org, label: org === 'HQ' ? '总公司本级' : orgName(org), sum: sumPools(list), rows: list }));
}
