import { executionRoi, executionRule } from './executionRules';
/**
 * 执行监控与预警：
 *  - 预警规则清单、预警事项（在 utils/insight.ts 的 alertsOf 基础上补充规则、对象、触发值与阈值、责任人）；
 *  - 预警记录：扫描时登记首次触发时间并通知方案负责人与财务，条件不再满足时自动解除；处置动作留痕；
 *  - 子方案执行看板：按期次的达成与投入、机构分布（到四级机构）、分档达标人数、距下一档业绩缺口名单、超预算预测。
 * 看板各项数据由 utils/lc.ts 的 execOf、costAt 推导并按权重拆分，合计与方案汇总数一致；正式系统由计算引擎按业务数据产生。
 */
import type { Scheme } from '@/types/scheme';
import type { AlertRecord, Doc, DocType, LCState, Runtime, Settings, User } from '@/types/lifecycle';
import { userOf } from '@/mock/users';
import { activeUsers } from './effectiveUsers';
import { flatOrgs, orgName } from '@/mock/library';
import { BizError, createAdjust, type Ctx } from './engine';
import { alertsOf, type Alert } from './insight';
import { split, splitInt, type Fact } from './analysis';
import { ruleSpec } from './rewardTiers';
import { DOC_NAME, addDays, balanceOf, branchOf, canOperate, canSeeOrg, clamp, costAt, dayNum, execOf, inOrg, orgLevel, pct, personName, poolName, rng, settleNet, settlePeriods, settleRoster, yuan, type Exec } from './lc';

const fail: (m: string) => never = (m) => { throw new BizError(m); };
const r2 = (v: number) => Math.round(v * 100) / 100;

/* ====================== 预警规则 ====================== */
export type RuleId = 'overBudget' | 'costAhead' | 'targetLag' | 'poolLow' | 'settleDue' | 'approvalSlow' | 'evalDue' | 'roiDeviate';
export interface AlertRule {
  id: RuleId;
  name: string;
  kind: Alert['kind'];
  level: 'high' | 'mid';
  object: '子方案' | '预算池' | '单据';
  cond: string;
  threshold: string;
  /** 阈值在系统管理“管控参数”中维护 */
  adjustable: boolean;
  notify: string;
  enabled: boolean;
}
/** 兑现超期未发起的固定天数（与 utils/insight.ts 一致） */
const SETTLE_DUE_DAYS = 10;
export function alertRules(cfg: Settings['alert']): AlertRule[] {
  const pp = (v: number) => `${Math.round(v * 100)} 个百分点`;
  return [
    { id: 'overBudget', name: '全期应兑预计超出预算占用', kind: '执行', level: 'high', object: '子方案', cond: '按当前进度推算的全期应兑金额大于预算占用', threshold: '超出即预警', adjustable: false, notify: '方案负责人、财务审核岗', enabled: true },
    { id: 'costAhead', name: '投入进度超前', kind: '执行', level: 'mid', object: '子方案', cond: '投入进度（累计应兑 ÷ 现行预算）领先时间进度', threshold: `超过 ${pp(cfg.costAhead)}`, adjustable: true, notify: '方案负责人、财务审核岗', enabled: true },
    { id: 'targetLag', name: '目标达成进度滞后', kind: '执行', level: 'mid', object: '子方案', cond: '目标达成进度落后时间进度（方案开始满 20% 后判断）', threshold: `超过 ${pp(cfg.targetLag)}`, adjustable: true, notify: '方案负责人、财务审核岗', enabled: true },
    { id: 'poolLow', name: '预算池可用余额不足', kind: '预算', level: 'high', object: '预算池', cond: '可用余额占现有额度的比例', threshold: `低于 ${Math.round(cfg.poolLow * 100)}%`, adjustable: true, notify: '预算管理岗、财务审核岗', enabled: true },
    { id: 'settleDue', name: '兑现超期未发起', kind: '兑现', level: 'mid', object: '子方案', cond: '统计期结束后未生成兑现单', threshold: `超过 ${SETTLE_DUE_DAYS} 天`, adjustable: false, notify: '方案负责人、财务审核岗', enabled: true },
    { id: 'approvalSlow', name: '审批停留超时', kind: '审批', level: 'mid', object: '单据', cond: '单据在当前审批环节的停留天数', threshold: `超过 ${cfg.approvalDays} 天`, adjustable: true, notify: '当前环节办理人、单据发起人', enabled: true },
    { id: 'evalDue', name: '结清后超期未评价', kind: '评价', level: 'mid', object: '子方案', cond: '方案结清后未开展方案评价', threshold: `超过 ${cfg.evalDays} 天`, adjustable: true, notify: '方案负责人、财务审核岗', enabled: true },
    { id: 'roiDeviate', name: '投产比偏离', kind: '执行', level: 'mid', object: '子方案', cond: '执行中投产比与立项测算投产比的偏离度', threshold: '按子方案已确认基准及阈值', adjustable: true, notify: '方案负责人、财务审核岗', enabled: true },
  ];
}
const RULE_OF: Record<string, RuleId> = { p: 'poolLow', o: 'overBudget', c: 'costAhead', t: 'targetLag', d: 'settleDue', e: 'evalDue', w: 'approvalSlow', roi: 'roiDeviate' };

/* ====================== 预警事项 ====================== */
export interface MAlert extends Alert {
  rule: RuleId;
  /** 预警对象名称 */
  object: string;
  orgId: string;
  channel?: string;
  poolId?: string;
  docId?: string;
  /** 触发值与阈值 */
  value: string;
  threshold: string;
  /** 全期预计超出预算占用的金额 */
  gap?: number;
  /** 责任人 */
  owner?: string;
  /** 通知对象（责任人、财务等） */
  notify: string[];
}

/** 当前方案责任人优先选仍在本机构本渠道经办岗的原立项人。 */
export function schemeOwner(lc: Pick<LCState, 'docs' | 'admin'>, s: Scheme, users = activeUsers(lc)): string | undefined {
  const doc = lc.docs.filter((d) => d.type === 'initiation' && d.schemeIds.includes(s.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const handlers = users.filter((u) => u.role === 'handler' && canOperate(u, s.basic.orgId, s.basic.channel));
  return (handlers.find((u) => u.id === doc?.createdBy) ?? handlers.find((u) => u.orgId === s.basic.orgId) ?? handlers[0])?.id;
}
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

function enrich(lc: LCState, schemes: Scheme[], a: Alert, today: string, users: User[]): MAlert | undefined {
  const roleInBranch = (role: User['role'], orgId: string) => users.find((u) => u.role === role && u.orgId === branchOf(orgId))?.id;
  const cfg = lc.settings.alert;
  const prefix = a.key.split('-')[0];
  const rule = RULE_OF[prefix];
  if (!rule) return undefined;
  if (rule === 'poolLow') {
    const p = lc.pools.find((x) => x.id === a.key.slice(2));
    if (!p) return undefined;
    const b = balanceOf(lc, p.id);
    const owner = roleInBranch('budget', p.orgId);
    return { ...a, rule, object: poolName(p), orgId: p.orgId, channel: p.channel, poolId: p.id, value: `可用余额 ${yuan(b.available)} 元，占额度 ${pct(b.available / b.total)}`, threshold: `低于 ${Math.round(cfg.poolLow * 100)}%`, owner, notify: uniq([owner, roleInBranch('finance', p.orgId)]) };
  }
  if (rule === 'approvalSlow') {
    const d = lc.docs.find((x) => x.id === a.key.slice(2));
    if (!d) return undefined;
    const i = d.steps.findIndex((s) => s.status === 'current');
    const since = i > 0 ? d.steps[i - 1].time! : d.submittedAt!;
    const owner = users.find((u) => u.id === d.steps[i]?.userId)?.id;
    return { ...a, rule, object: `${DOC_NAME[d.type]} ${d.no}`, orgId: d.orgId, channel: d.channel, docId: d.id, value: `在“${d.steps[i]?.name ?? ''}”已停留 ${dayNum(today) - dayNum(since)} 天`, threshold: `超过 ${cfg.approvalDays} 天`, owner, notify: uniq([owner, users.find((u) => u.id === d.createdBy)?.id]) };
  }
  const s = schemes.find((x) => x.id === a.schemeId);
  const rt = lc.runtimes.find((r) => r.schemeId === a.schemeId);
  if (!s || !rt) return undefined;
  const owner = schemeOwner(lc, s, users);
  const base = { ...a, rule, object: s.basic.name, orgId: s.basic.orgId, channel: s.basic.channel, owner, notify: uniq([owner, roleInBranch('finance', s.basic.orgId)]) };
  const e = execOf(s, rt, today);
  const ruleCfg = executionRule(lc, rt);
  if (rule === 'roiDeviate') { const roi = executionRoi(lc, s, rt, today); return { ...base, value: `实际 ${roi.actual?.toFixed(2)}，基准 ${roi.baseline}，偏离 ${pct(roi.deviation)}（规则 v${roi.version}）`, threshold: `低于基准 ${Math.round(roi.threshold * 100)}%` }; }
  if (rule === 'overBudget') {
    const full = costAt(s, rt, s.basic.periodEnd!);
    return { ...base, value: `全期预计应兑 ${yuan(full)} 元`, threshold: `预算占用 ${yuan(rt.occupied)} 元`, gap: full - rt.occupied };
  }
  if (rule === 'costAhead') return { ...base, value: `投入进度 ${pct(e.costRate)}，领先时间进度 ${((e.costRate - e.timeRate) * 100).toFixed(1)} 个百分点`, threshold: `超过 ${Math.round(ruleCfg.costAhead * 100)} 个百分点` };
  if (rule === 'targetLag') return { ...base, value: `${e.targetLabel}达成 ${pct(e.targetRate)}，落后时间进度 ${((e.timeRate - (e.targetRate ?? 0)) * 100).toFixed(1)} 个百分点`, threshold: `超过 ${Math.round(ruleCfg.targetLag * 100)} 个百分点` };
  if (rule === 'settleDue') return { ...base, value: a.desc.split('：').slice(1).join('：'), threshold: `超过 ${SETTLE_DUE_DAYS} 天` };
  return { ...base, value: a.desc.split('：').slice(1).join('：'), threshold: `超过 ${cfg.evalDays} 天` };
}

/** 当前用户数据范围内正在触发的预警事项 */
export function monitorAlerts(lc: LCState, schemes: Scheme[], u: User, today: string): MAlert[] {
  const users = activeUsers(lc);
  return alertsOf(lc, schemes, u, today).map((a) => enrich(lc, schemes, a, today, users)).filter((x): x is MAlert => !!x);
}
/** 全辖口径（系统扫描用） */
const SYSTEM: User = { id: 'system', name: '系统', role: 'admin', orgId: 'HQ', dept: '系统' };
const allAlerts = (lc: LCState, schemes: Scheme[], today: string) => monitorAlerts(lc, schemes, SYSTEM, today);

/* ====================== 预警记录与处置 ====================== */
const records = (lc: LCState) => lc.alertRecords ?? [];
const openRecord = (lc: LCState, key: string) => records(lc).find((r) => r.key === key && !r.closedAt);

/** 是否有尚未登记的新预警，或已登记但条件不再满足的预警 */
export function needScan(lc: LCState, schemes: Scheme[], today: string): boolean {
  const live = new Set(allAlerts(lc, schemes, today).map((a) => a.key));
  const open = records(lc).filter((r) => !r.closedAt);
  return [...live].some((k) => !open.some((r) => r.key === k)) || open.some((r) => !live.has(r.key));
}

/**
 * 预警扫描：新触发的预警登记首次触发时间并通知责任人与财务；条件不再满足的预警自动解除。
 * 返回本次新登记的预警数。
 */
export function scanAlerts(c: Ctx, opt: { firstAt?: (a: MAlert) => string | undefined } = {}): number {
  const lc = c.w.lc;
  lc.alertRecords ??= [];
  const live = allAlerts(lc, c.w.schemes, c.now.slice(0, 10));
  let added = 0;
  live.forEach((a) => {
    if (openRecord(lc, a.key)) return;
    const firstAt = opt.firstAt?.(a) ?? c.now;
    const rec: AlertRecord = { id: `AR${++lc.seq}`, key: a.key, rule: a.rule, level: a.level, kind: a.kind, title: a.title, object: a.object, desc: `${a.value}（阈值：${a.threshold}）`, link: a.link, orgId: a.orgId, channel: a.channel, schemeId: a.schemeId, poolId: a.poolId, docId: a.docId, firstAt, owner: a.owner, notified: a.notify, actions: [] };
    lc.alertRecords!.unshift(rec);
    a.notify.forEach((to) => lc.notices.unshift({ id: `N${++lc.seq}`, time: firstAt, to, text: `预警：${a.title}｜${a.object}`, link: rec.schemeId ? `/archive/${rec.schemeId}?tab=exec&section=r&rec=${rec.id}` : `/monitor?tab=alert&rec=${rec.id}` }));
    added += 1;
  });
  const keys = new Set(live.map((a) => a.key));
  lc.alertRecords.forEach((r) => { if (!r.closedAt && !keys.has(r.key)) { r.closedAt = c.now; r.closeNote = '预警条件已不再满足，系统自动解除'; } });
  return added;
}

/** 可处置：预警的通知对象，或对预警对象所属机构、渠道有办理权限的岗位 */
export const canHandle = (u: User, r: Pick<AlertRecord, 'notified' | 'orgId' | 'channel'>) => u.role !== 'admin' && (r.notified.includes(u.id) || canOperate(u, r.orgId, r.channel));
const who = (c: Ctx) => `${c.user.name}（${c.user.dept}）`;
function mine(c: Ctx, recId: string): AlertRecord {
  const r = records(c.w.lc).find((x) => x.id === recId) ?? fail('预警记录不存在');
  if (r.closedAt) fail('该预警已解除，无需处置');
  if (!canHandle(c.user, r)) fail('该预警不在您的处置范围内');
  return r;
}
/** 标记已知悉并填写处置说明 */
export function ackAlert(c: Ctx, recId: string, note: string) {
  const r = mine(c, recId);
  if (!note.trim()) fail('请填写处置说明');
  r.actions.push({ time: c.now, userId: c.user.id, user: who(c), kind: '已知悉', note: note.trim() });
  c.w.lc.logs.unshift({ time: c.now, user: who(c), action: '预警处置', target: `${r.title}｜${r.object}` });
}
/** 由预警发起预算追加：生成预算调整单并记入处置记录 */
export function raiseBudget(c: Ctx, recId: string, amount: number, reason: string): string {
  const r = mine(c, recId);
  const rt = c.w.lc.runtimes.find((x) => x.schemeId === r.schemeId) ?? fail('该预警不对应子方案，不能发起预算追加');
  if (!rt.poolId) fail('方案尚未关联预算池');
  const docId = createAdjust(c, { adjustKind: '追加', schemeId: rt.schemeId, poolId: rt.poolId, amount, reason });
  const rec = records(c.w.lc).find((x) => x.id === recId)!;
  rec.actions.push({ time: c.now, userId: c.user.id, user: who(c), kind: '发起预算追加', note: `追加 ${yuan(amount)} 元：${reason.trim()}`, docId });
  return docId;
}

/** 预警对应的后续办理单据类型：预警触发后针对同一对象发起的这些单据自动关联为处置单据 */
const FOLLOW: Record<string, DocType[]> = { overBudget: ['adjust', 'change', 'terminate'], costAhead: ['adjust', 'change', 'terminate'], targetLag: ['change', 'terminate'], settleDue: ['settle'], evalDue: ['evaluate'], poolLow: ['adjust', 'allocate'], approvalSlow: [] };
export function followDocs(lc: Pick<LCState, 'docs'>, r: AlertRecord): Doc[] {
  const types = FOLLOW[r.rule] ?? [];
  const from = r.firstAt.slice(0, 10), to = r.closedAt?.slice(0, 10) ?? '9999';
  return lc.docs.filter((d) => {
    if (!types.includes(d.type) || d.status === 'voided') return false;
    const day = d.createdAt.slice(0, 10);
    if (day < from || day > to) return false;
    if (r.poolId) return [d.payload.poolId, d.payload.toPoolId, ...(d.payload.lines ?? []).map((l) => l.poolId)].includes(r.poolId) && !d.schemeIds.length;
    return !!r.schemeId && d.schemeIds.includes(r.schemeId);
  });
}

export type AlertState = '待处置' | '处置中' | '已解除';
export interface AlertView {
  rec: AlertRecord;
  /** 正在触发时的当前触发值 */
  live?: MAlert;
  state: AlertState;
  docs: Doc[];
}
/** 当前用户可见的预警（含已解除的历史记录），按 待处置 → 处置中 → 已解除、级别、时间排列 */
export function alertViews(lc: LCState, schemes: Scheme[], u: User, today: string): AlertView[] {
  const live = monitorAlerts(lc, schemes, u, today);
  const out: AlertView[] = live.map((a) => {
    const rec = openRecord(lc, a.key) ?? { id: `tmp-${a.key}`, key: a.key, rule: a.rule, level: a.level, kind: a.kind, title: a.title, object: a.object, desc: `${a.value}（阈值：${a.threshold}）`, link: a.link, orgId: a.orgId, channel: a.channel, schemeId: a.schemeId, poolId: a.poolId, docId: a.docId, firstAt: `${today} 00:30`, owner: a.owner, notified: a.notify, actions: [] };
    const docs = followDocs(lc, rec);
    return { rec, live: a, docs, state: rec.actions.length || docs.length ? '处置中' : '待处置' };
  });
  const shown = new Set(out.map((v) => v.rec.id));
  records(lc).filter((r) => !shown.has(r.id) && r.closedAt && (u.role === 'admin' || canSeeOrg(u, r.orgId, r.channel === '通用' ? undefined : r.channel))).forEach((rec) => out.push({ rec, docs: followDocs(lc, rec), state: '已解除' }));
  const order: Record<AlertState, number> = { 待处置: 0, 处置中: 1, 已解除: 2 };
  return out.sort((a, b) => order[a.state] - order[b.state] || (a.rec.level === b.rec.level ? 0 : a.rec.level === 'high' ? -1 : 1) || b.rec.firstAt.localeCompare(a.rec.firstAt));
}

export interface TimelineItem { time: string; who: string; kind: string; note: string; doc?: Doc }
/** 一条预警从触发到解除的全部留痕：触发与通知、处置动作、关联单据、解除 */
export function timelineOf(lc: Pick<LCState, 'docs'>, v: Pick<AlertView, 'rec' | 'docs'>): TimelineItem[] {
  const r = v.rec;
  const names = r.notified.map((id) => userOf(id)?.name).filter(Boolean).join('、');
  const logged = new Set(r.actions.map((a) => a.docId).filter(Boolean));
  const items: TimelineItem[] = [
    { time: r.firstAt, who: '系统', kind: '触发预警', note: `${r.desc}${names ? `；已通知 ${names}` : '；未找到可接收通知的在岗人员'}` },
    ...r.actions.map((a) => ({ time: a.time, who: a.user, kind: a.kind, note: a.note, doc: a.docId ? lc.docs.find((d) => d.id === a.docId) : undefined })),
    ...v.docs.filter((d) => !logged.has(d.id)).map((d) => ({ time: d.createdAt, who: userOf(d.createdBy)?.name ?? '—', kind: `发起${DOC_NAME[d.type]}`, note: d.title, doc: d })),
    ...(r.closedAt ? [{ time: r.closedAt, who: '系统', kind: '预警解除', note: r.closeNote ?? '' }] : []),
  ];
  return items.sort((a, b) => a.time.localeCompare(b.time));
}

/* ====================== 机构：四级机构 ====================== */
const L4: Record<string, string[]> = {
  武汉: ['江岸支公司', '武昌支公司', '汉阳支公司'], 襄阳: ['樊城支公司', '襄州支公司', '枣阳支公司'], 孝感: ['孝南支公司', '汉川支公司', '应城支公司'], 宜昌: ['西陵支公司', '夷陵支公司', '宜都支公司'],
  荆州: ['沙市支公司', '公安支公司', '监利支公司'], 十堰: ['茅箭支公司', '张湾支公司', '丹江口支公司'], 潜江: ['园林营销服务部', '广华营销服务部', '周矶营销服务部'], 黄石: ['黄石港支公司', '大冶支公司', '阳新支公司'],
  黄冈: ['黄州支公司', '麻城支公司', '武穴支公司'], 恩施: ['恩施市支公司', '利川支公司', '建始支公司'], 咸宁: ['咸安支公司', '赤壁支公司', '通城支公司'], 随州: ['曾都支公司', '广水支公司', '随县支公司'], 荆门: ['东宝支公司', '钟祥支公司', '京山支公司'],
};
/** 中支下辖的四级机构（支公司、营销服务部） */
export function subOrgs(orgId: string): { id: string; name: string }[] {
  if (orgLevel(orgId) !== '中支') return [];
  const city = orgName(orgId).replace(/中支$/, '');
  return (L4[city] ?? ['本部营业部', '第一营销服务部', '第二营销服务部']).map((n, i) => ({ id: `${orgId}-${i + 1}`, name: n }));
}
/** 某方案在某中支下各四级机构的执行占比（固定） */
const l4Weights = (schemeId: string, orgId: string) => { const r = rng(`${schemeId}-${orgId}-l4`); return subOrgs(orgId).map(() => 0.6 + r()); };

export interface OrgNode {
  key: string;
  label: string;
  level: string;
  orgId?: string;
  schemes: number;
  estimate: number;
  occupied: number;
  due: number;
  settled: number;
  children?: OrgNode[];
}
const MONEY = ['estimate', 'occupied', 'due', 'settled'] as const;
const sumNode = (key: string, label: string, level: string, fs: Fact[], orgId?: string): OrgNode => {
  const n: OrgNode = { key, label, level, orgId, schemes: new Set(fs.map((f) => f.schemeId)).size, estimate: 0, occupied: 0, due: 0, settled: 0 };
  fs.forEach((f) => MONEY.forEach((k) => { n[k] += f[k]; }));
  MONEY.forEach((k) => { n[k] = r2(n[k]); });
  return n;
};
/** 机构汇总树：分公司 → 中支 → 四级机构；各层合计等于上一层 */
export function orgTree(fs: Fact[]): OrgNode[] {
  const group = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); xs.forEach((x) => m.set(key(x), [...(m.get(key(x)) ?? []), x])); return [...m]; };
  return group(fs, (f) => f.branch).map(([branch, bf]) => {
    const node = sumNode(branch, branch === 'HQ' ? '总公司本级' : orgName(branch), branch === 'HQ' ? '总公司' : '分公司', bf, branch);
    const kids = group(bf, (f) => f.org).map(([org, of]) => {
      const n = sumNode(org, org === branch ? `${orgName(org)}本级` : orgName(org), org === branch ? '本级' : '中支', of, org);
      const subs = subOrgs(org);
      if (subs.length) {
        const acc = subs.map((x) => ({ key: x.id, label: x.name, level: '四级机构', schemes: of.length, estimate: 0, occupied: 0, due: 0, settled: 0 } as OrgNode));
        of.forEach((f) => { const w = l4Weights(f.schemeId, org); MONEY.forEach((k) => split(f[k], w).forEach((v, i) => { acc[i][k] += v; })); });
        acc.forEach((x) => MONEY.forEach((k) => { x[k] = r2(x[k]); }));
        n.children = acc.sort((a, b) => b.due - a.due || b.occupied - a.occupied);
      }
      return n;
    }).sort((a, b) => b.due - a.due || b.occupied - a.occupied);
    // 分公司下只有本级一行时不再重复展开
    if (!(kids.length === 1 && kids[0].key === branch)) node.children = kids;
    return node;
  }).sort((a, b) => b.due - a.due || b.occupied - a.occupied);
}

/* ====================== 子方案执行看板 ====================== */
export interface Seg {
  label: string;
  start: string;
  end: string;
  state: '已结束' | '进行中' | '未开始';
  /** 按时间均摊的预算与目标 */
  budgetPlan: number;
  targetPlan: number;
  /** 本期次已发生的应兑与达成（截至数据日） */
  cost: number;
  actual: number;
  /** 本期次全期预计应兑 */
  forecast: number;
  /** 本期次已兑现金额（按兑现期次展示时） */
  settled?: number;
  settleDoc?: Doc;
}
export interface BoardOrg { key: string; name: string; level: '中支' | '本级' | '四级机构'; target: number; actual: number; rate: number | null; cost: number; people: number; reach: number; rank?: number; children?: BoardOrg[] }
export interface NearRow { agentCode: string; name: string; org: string; team: string; tier: string; next: string; value: number; threshold: number; gap: number; rate: number; gain: number }
export interface Board {
  e: Exec;
  ledger: boolean;
  started: boolean;
  /** 数据截止日 */
  upto: string;
  full: number;
  /** 全期预计超出预算占用的金额（未超出为 0） */
  over: number;
  /** 预计累计应兑超过预算占用的日期 */
  overDate?: string;
  /** 走势的划分方式 */
  segBy: '兑现期次' | '自然月' | '周';
  segs: Seg[];
  orgs: BoardOrg[];
  tiers: { tier: string; n: number }[];
  near: NearRow[];
}

const BASIS: Record<string, string> = { 承保日: '承保时间', 预收日: '预收时间', 生效日: '承保且生效时间', 交易日: '交易时间', 节点日: '业务节点时间' };
/** 业绩时间口径：方案自选，未约定时默认承保时间 */
export const timeBasis = (s: Scheme) => { const b = s.policy?.basis; return b ? `${BASIS[b] ?? b}（方案约定）` : '承保时间（默认）'; };

const prog = (s: Scheme, date: string) => {
  const a = dayNum(s.basic.periodStart ?? date), b = dayNum(s.basic.periodEnd ?? date);
  return clamp((dayNum(date) - a + 1) / Math.max(1, b - a + 1));
};
function segRanges(s: Scheme): { by: Board['segBy']; list: { label: string; start: string; end: string }[] } {
  const start = s.basic.periodStart!, end = s.basic.periodEnd!;
  const ps = settlePeriods(s);
  if (ps.length > 1) return { by: '兑现期次', list: ps.map((p, i) => ({ label: p.label, start: i ? addDays(ps[i - 1].end, 1) : start, end: p.end })) };
  const months: { label: string; start: string; end: string }[] = [];
  let cur = start;
  while (cur <= end) {
    const [y, m] = cur.split('-').map(Number);
    const last = `${cur.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    const e = last > end ? end : last;
    months.push({ label: `${y}年${m}月`, start: cur, end: e });
    cur = addDays(e, 1);
  }
  if (months.length > 1) return { by: '自然月', list: months };
  const weeks: { label: string; start: string; end: string }[] = [];
  cur = start;
  while (cur <= end) { const e = addDays(cur, 6) > end ? end : addDays(cur, 6); weeks.push({ label: `第 ${weeks.length + 1} 周`, start: cur, end: e }); cur = addDays(e, 1); }
  return { by: '周', list: weeks };
}

/** 按权重拆分且每份不超过上限（达标人数不超过参与人数），合计不变 */
function capSplit(total: number, w: number[], caps: number[]): number[] {
  const out = split(total, w, 1).map((v) => Math.max(0, v));
  let extra = 0;
  out.forEach((v, i) => { if (v > caps[i]) { extra += v - caps[i]; out[i] = caps[i]; } });
  for (let i = 0; i < out.length && extra > 0; i++) { const room = Math.min(extra, caps[i] - out[i]); if (room > 0) { out[i] += room; extra -= room; } }
  return out;
}

/** 执行机构的拆分权重（与 utils/analysis.ts 的 facts 相同：有应兑按应兑、否则按目标） */
function orgParts(s: Scheme, rt: Runtime, e: Exec): { id: string; name: string; w: number; wt: number; wa: number }[] {
  const owner = s.basic.orgId;
  if (rt.kind === 'rule' && orgLevel(owner) !== '中支') {
    const list = e.byOrg.map((x) => ({ id: flatOrgs.find((o) => o.name === x.org && inOrg(owner, o.id))?.id, name: x.org, cost: x.cost, target: x.target, actual: x.actual })).filter((x) => !!x.id) as { id: string; name: string; cost: number; target: number; actual: number }[];
    const byCost = list.reduce((a, x) => a + x.cost, 0) > 0;
    if (list.length && list.reduce((a, x) => a + (byCost ? x.cost : x.target), 0) > 0) return list.map((x) => ({ id: x.id, name: x.name, w: byCost ? x.cost : x.target, wt: x.target, wa: byCost ? x.actual : x.target }));
  }
  return [{ id: owner, name: orgName(owner), w: 1, wt: 1, wa: 1 }];
}

export function boardOf(lc: Pick<LCState, 'docs'>, s: Scheme, rt: Runtime, today: string): Board {
  const e = execOf(s, rt, today);
  const ledger = rt.kind === 'ledger';
  const start = s.basic.periodStart ?? today, end0 = s.basic.periodEnd ?? today;
  const end = rt.terminate && dayNum(rt.terminate.date) < dayNum(end0) ? rt.terminate.date : end0;
  const started = dayNum(today) >= dayNum(start);
  const upto = dayNum(today) > dayNum(end) ? end : today;
  const est = rt.estimate ?? 0;
  const full = ledger ? est : costAt(s, rt, end0);
  const step = e.targetUnit === '元' ? 100 : 1;
  const target = e.target ?? 0, actualNow = e.actual ?? 0;

  /* 期次走势：累计值在数据日等于方案汇总数，各期次为相邻累计值之差 */
  const cumCost = (d: string) => (!started || dayNum(d) < dayNum(start) ? 0 : dayNum(d) >= dayNum(upto) ? e.cost : costAt(s, rt, d));
  const cumFull = (d: string) => (dayNum(d) < dayNum(start) ? 0 : costAt(s, rt, d));
  const cumAct = (d: string) => (!started || dayNum(d) < dayNum(start) || !e.timeRate ? 0 : dayNum(d) >= dayNum(upto) ? actualNow : Math.round((actualNow * Math.pow(prog(s, d) / e.timeRate, 0.95)) / step) * step);
  const { by, list } = segRanges(s);
  const segs: Seg[] = ledger ? [] : list.map((g) => {
    const before = addDays(g.start, -1);
    const share = prog(s, g.end) - (dayNum(before) < dayNum(start) ? 0 : prog(s, before));
    const state: Seg['state'] = !started || dayNum(g.start) > dayNum(upto) ? '未开始' : dayNum(g.end) < dayNum(today) || dayNum(g.end) <= dayNum(end) && dayNum(today) > dayNum(end) ? '已结束' : '进行中';
    const docs = by === '兑现期次' ? lc.docs.filter((d) => d.type === 'settle' && d.schemeIds[0] === s.id && d.payload.period === g.label && d.status === 'approved') : [];
    return { ...g, state, budgetPlan: Math.round(est * share), targetPlan: Math.round((target * share) / step) * step, cost: cumCost(g.end) - cumCost(before), actual: cumAct(g.end) - cumAct(before), forecast: Math.max(0, cumFull(g.end) - cumFull(before)), settled: docs.length ? docs.reduce((a, d) => a + settleNet(d), 0) : undefined, settleDoc: docs[0] };
  });

  /* 超预算预测 */
  let overDate: string | undefined;
  const over = !ledger && full > rt.occupied && rt.occupied > 0 ? full - rt.occupied : 0;
  if (over > 0) {
    if (e.cost > rt.occupied) overDate = upto;
    else for (let d = addDays(upto, 1); dayNum(d) <= dayNum(end); d = addDays(d, 1)) if (costAt(s, rt, d) > rt.occupied) { overDate = d; break; }
  }

  /* 机构分布：中支 → 四级机构，合计等于方案数 */
  const parts = orgParts(s, rt, e);
  const sp = (total: number, w: number[], unit: number) => split(total, w, unit);
  const cost = sp(e.cost, parts.map((p) => p.w), 0.01), tg = sp(target, parts.map((p) => p.wt), step), ac = sp(actualNow, parts.map((p) => p.wa), step);
  const pe = sp(e.people, parts.map((p) => p.wt), 1), re = capSplit(e.reach, parts.map((p) => p.wa), pe);
  const orgs: BoardOrg[] = parts.map((p, i) => {
    const subs = subOrgs(p.id);
    const w = l4Weights(s.id, p.id);
    const rw = rng(`${s.id}-${p.id}-l4a`); const wa = w.map((x) => x * (0.8 + rw() * 0.4));
    const c = split(cost[i], w), t = split(tg[i], w, step), a = split(ac[i], wa, step), pp = split(pe[i], w, 1), rr = capSplit(re[i], wa, pp);
    return {
      key: p.id, name: p.id === s.basic.orgId && orgLevel(p.id) !== '中支' ? `${p.name}本级` : p.name, level: (orgLevel(p.id) === '中支' ? '中支' : '本级') as BoardOrg['level'], target: tg[i], actual: ac[i], rate: tg[i] ? ac[i] / tg[i] : null, cost: cost[i], people: pe[i], reach: re[i],
      children: subs.length ? subs.map((x, j) => ({ key: x.id, name: x.name, level: '四级机构' as const, target: t[j], actual: a[j], rate: t[j] ? a[j] / t[j] : null, cost: c[j], people: pp[j], reach: rr[j] })) : undefined,
    };
  });
  [...orgs].sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1)).forEach((o, i) => { o.rank = i + 1; });

  /* 分档达标人数：合计等于达标人数 */
  const rt5 = rng(`${s.id}-tiers`);
  // 档位取自子方案奖励标准；期满一次兑现的方案，各档占比与期末兑现名单一致
  const spec = ruleSpec(s); const K = spec.tiers.length;
  const endRows = !ledger && settlePeriods(s).length === 1 && s.basic.periodEnd ? settleRoster(s, '全期', costAt(s, rt, s.basic.periodEnd)).rows : [];
  const tierW = spec.tiers.map((t, i) => (endRows.length ? endRows.filter((x) => x.tier === t.label).length : (K - i) * (0.7 + rt5() * 0.6)));
  const tiers = ledger || !e.reach ? [] : splitInt(e.reach, tierW).map((n, i) => ({ tier: spec.tiers[i].label, n }));

  /* 距下一档业绩缺口名单：各档门槛等距，当前业绩 = 下一档门槛 − 缺口；达成后增加的奖励按档固定 */
  const tierStep = e.outputUnit === '元' ? 50000 : 3;
  const orgNames = orgs.map((o) => o.name);
  const rn = rng(`${s.id}-near`);
  const gainBase = Math.max(200, Math.round(((est / Math.max(1, e.people)) * 0.6) / 100) * 100);
  const count = ledger || !started ? 0 : clamp(Math.round((e.people - e.reach) * 0.05), 8, 60);
  const near: NearRow[] = Array.from({ length: count }, (_, i) => {
    const k = (i % K) + 1;
    // 分档依据为业绩金额时，门槛取奖励标准各档起点
    const min = spec.ranged ? spec.tiers[k - 1].min : null;
    const threshold = min && min > 0 ? min : tierStep * k;
    const gap = min && min > 0 ? Math.max(500, Math.round((min * (0.02 + rn() * 0.28)) / 100) * 100) : e.outputUnit === '元' ? Math.max(500, Math.round((tierStep * (0.03 + rn() * 0.9)) / 100) * 100) : 1 + Math.floor(rn() * (tierStep - 1));
    return {
      agentCode: `${branchOf(s.basic.orgId)}${String(100000 + Math.floor(rn() * 899999))}`, name: personName(rn), org: orgNames[Math.floor(rn() * orgNames.length)], team: `${personName(rn)}营业部`,
      tier: k > 1 ? spec.tiers[k - 2].label : '未达标', next: spec.tiers[k - 1].label, value: threshold - gap, threshold, gap, rate: (threshold - gap) / threshold, gain: Math.round((gainBase * (0.5 + 0.25 * k)) / 100) * 100,
    };
  }).sort((a, b) => b.rate - a.rate);

  return { e, ledger, started, upto, full, over, overDate, segBy: by, segs, orgs, tiers, near };
}

/* ====================== 导出 ====================== */
/** 生成可用 Excel 直接打开的 CSV 文本 */
export const toCsv = (head: string[], rows: (string | number)[][]) => '﻿' + [head, ...rows].map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(',')).join('\r\n');
