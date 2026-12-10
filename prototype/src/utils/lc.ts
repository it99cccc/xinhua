/**
 * 全生命周期公共计算：机构范围、预算池余额、执行数据（按方案确定性生成）、兑现明细生成。
 * 正式系统中执行数据与兑现明细由计算引擎按方案配置与业务数据产生，本文件的生成函数由对应接口替换。
 */
import { sumMoney } from './policyPayments';
import { buildRoster, policyNoOf, rewardShape, ruleSpec, snapTotal } from './rewardTiers';
import { parameterOrgIds, resolveOrgParameter } from './orgParameter';
import { alignOrgTargets } from './targetRate';
import type { Scheme } from '@/types/scheme';
import type { Bucket, Doc, DocType, EvalMetrics, LCState, Master, Pool, RoleKey, Runtime, SettleRow, User } from '@/types/lifecycle';
import { flatOrgs, orgName, parentOrgId, provinceOrgId } from '@/mock/library';
import { channelDisplayName } from './labels';

/* ---------- 文案 ---------- */
export const ROLE_NAME: Record<RoleKey, string> = { handler: '渠道方案管理岗', deptHead: '渠道部门负责人', finance: '财务审核岗', budget: '预算管理岗', leader: '机构负责人', admin: '系统管理员' };
export const DOC_NAME: Record<DocType, string> = { initiation: '立项单', change: '方案变更单', adjust: '预算调整单', allocate: '额度下拨单', accrual: '预提单', settle: '兑现单', clawback: '追回冲销单', terminate: '终止单', evaluate: '评价单' };
export const DOC_PREFIX: Record<DocType, string> = { initiation: 'LX', change: 'BG', adjust: 'TZ', allocate: 'XB', accrual: 'YT', settle: 'DX', clawback: 'ZH', terminate: 'ZZ', evaluate: 'PJ' };
export const DOC_STATUS: Record<Doc['status'], { text: string; color: string }> = {
  draft: { text: '待提交', color: 'default' }, approving: { text: '审批中', color: 'processing' }, approved: { text: '已通过', color: 'success' }, rejected: { text: '已退回', color: 'error' }, withdrawn: { text: '已撤回', color: 'default' }, voided: { text: '已作废', color: 'default' },
};

export const yuan = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
export const wan = (v: number | null | undefined) => (v == null ? '—' : `${(v / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 万`);
export const pct = (v: number | null | undefined, digits = 1) => (v == null || !isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`);

/** 原立项单仍可重报的明细，保留历次报送的完整原始清单。 */
export const pendingInitiationItems = (doc: Pick<Doc, 'payload'>) =>
  (doc.payload.items ?? []).filter(item => !item.resubmittedDocId && !item.draftDeleted);

/* ---------- 机构 ---------- */
export const parentOrg = parentOrgId;
export const branchOf = provinceOrgId;
export const orgLevel = (id: string) => flatOrgs.find((o) => o.id === id)?.level ?? '分公司';
/** root 机构的管辖范围是否包含 id */
export function inOrg(root:string,id:string):boolean {
  if (root==='HQ' || root===id) return true;
  for (let ancestor=parentOrgId(id); ancestor; ancestor=parentOrgId(ancestor)) if (ancestor===root) return true;
  return false;
}
export const childOrgs = (id: string) => flatOrgs.filter((o) => parentOrg(o.id) === id);

/** 数据范围：渠道岗位限本渠道；本级及下辖机构可见；上级机构已发布的方案对下级可见 */
export function canSeeScheme(u: User, s: Scheme): boolean {
  if (u.role === 'admin') return true;
  if (u.channel && s.basic.channel !== u.channel && s.basic.channel !== '通用') return false;
  if (inOrg(u.orgId, s.basic.orgId)) return true;
  return inOrg(s.basic.orgId, u.orgId) && !['draft', 'reviewing'].includes(s.status);
}
export const canSeeOrg = (u: User, orgId: string, channel?: string) => u.role === 'admin' || (inOrg(u.orgId, orgId) && (!u.channel || !channel || channel === u.channel));

/** 办理范围：只办理本机构（分公司及其下辖机构、或总公司本级）且本渠道的方案与单据；上级机构对下级方案只查询不办理 */
export const canOperate = (u: User, orgId: string, channel?: string) => u.role !== 'admin' && inOrg(u.orgId, orgId) && branchOf(u.orgId) === branchOf(orgId) && (!u.channel || !channel || channel === u.channel);

/* ---------- 日期 ---------- */
export const dayNum = (d: string) => Math.round(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86400000);
export const addDays = (d: string, n: number) => new Date((dayNum(d) + n) * 86400000).toISOString().slice(0, 10);
export const monthEnd = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/* ---------- 确定性随机 ---------- */
export function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/* ---------- 预算池 ---------- */
export type Balance = Record<Bucket, number> & { available: number };
export function balanceOf(lc: Pick<LCState, 'entries'>, poolId: string): Balance {
  const b: Balance = { total: 0, reserved: 0, occupied: 0, accrued: 0, settled: 0, released: 0, available: 0 };
  lc.entries.forEach((e) => { if (e.poolId === poolId) (Object.keys(e.d) as Bucket[]).forEach((k) => { b[k] += e.d[k] ?? 0; }); });
  b.available = b.total - b.reserved - b.occupied;
  return b;
}
const budgetScopeText = ({ orgId, channel, subject, year }: Pick<Pool, 'orgId' | 'channel' | 'year'> & { subject?: string | null }) =>
  `${orgName(orgId)}｜${channelDisplayName(channel)}｜${subject ?? '未选预算科目'}｜${year} 年度`;
export const poolName = (p?: Pool) => (p ? budgetScopeText(p) : '—');
/** 权责发生制：按方案期间止日所属年度占用预算 */
export const budgetYear = (s: Scheme) => Number((s.basic.periodEnd ?? s.basic.periodStart ?? '2026').slice(0, 4));
export const schemeBudgetScopeText = (s: Scheme) => {
  const { orgId, channel, budgetSubject } = s.basic;
  return budgetScopeText({ orgId, channel, subject: budgetSubject, year: budgetYear(s) });
};
/** 方案对应的预算池：机构（本级，无则上溯）× 渠道 × 科目 × 年度 */
export function findPool(lc: Pick<LCState, 'pools'>, s: Scheme): Pool | undefined {
  const year = budgetYear(s);
  let org: string | null = s.basic.orgId;
  while (org) {
    const p = lc.pools.find((x) => x.orgId === org && x.channel === s.basic.channel && x.subject === s.basic.budgetSubject && x.year === year);
    if (p) return p;
    org = parentOrg(org);
  }
  return undefined;
}

/* ---------- 执行数据 ---------- */
const FACTOR: Record<string, number> = { 'S-HB-21': 1.06, 'S-HB-31': 1.0 };
const costFactor = (id: string) => FACTOR[id] ?? 0.86 + rng(`${id}-k`)() * 0.12;
const progressAt = (s: Scheme, date: string) => {
  const a = dayNum(s.basic.periodStart ?? date), b = dayNum(s.basic.periodEnd ?? date);
  return clamp((dayNum(date) - a + 1) / Math.max(1, b - a + 1));
};
const round100 = (v: number) => Math.round(v / 100) * 100;

/* ---------- 方案版本 ---------- */
/** 指定日期生效的版本：生效日期不晚于该日期的最新版本（变更只向后生效，生效日之前的统计期仍按旧版本） */
export function versionAt(rt: Runtime, date: string): Runtime['versions'][number] | undefined {
  const vs = [...rt.versions].sort((a, b) => a.version - b.version);
  return vs.filter((v) => dayNum(v.effective) <= dayNum(date)).pop() ?? vs[0];
}
/** 版本状态：当前生效 / 已批准待生效 / 已失效 */
export function versionState(rt: Runtime, version: number, today: string): '当前生效' | '已批准待生效' | '已失效' {
  const cur = versionAt(rt, today);
  if (cur?.version === version) return '当前生效';
  const v = rt.versions.find((x) => x.version === version);
  return v && dayNum(v.effective) > dayNum(today) ? '已批准待生效' : '已失效';
}
/** 测算基数：按日期所处版本取立项预算或变更后预算；不随预算追加、调减变化 */
export const costBaseAt = (rt: Runtime, date: string) => versionAt(rt, date)?.base ?? rt.origEstimate ?? rt.estimate ?? 0;

/** 截至指定日期按方案规则滚动计算的应兑金额（累计、未扣除已兑现） */
export function costAt(s: Scheme, rt: Runtime, date: string): number {
  if (rt.kind === 'ledger') return rt.ledger?.actualAmount ?? (progressAt(s, date) >= 1 ? rt.estimate ?? 0 : 0);
  const d = rt.terminate && dayNum(rt.terminate.date) < dayNum(date) ? rt.terminate.date : date;
  const ahead = s.id === 'S-HB-31' ? 0.12 : 0;
  // 应兑金额取到奖励档位金额能组合出的数，兑现清单可按规则逐人复算
  return snapCost(s, round100(costBaseAt(rt, d) * costFactor(s.id) * clamp(Math.pow(progressAt(s, d), 0.92) + (progressAt(s, d) > 0 && progressAt(s, d) < 1 ? ahead : 0))));
}

export interface Exec {
  timeRate: number;
  cost: number;
  costRate: number;
  targetLabel: string;
  targetUnit: string;
  target: number | null;
  actual: number | null;
  targetRate: number | null;
  people: number;
  reach: number;
  /** 核心产出（与目标实际值同源推导）：目标指标与产出指标同口径时即目标实际值，否则按同一达成进度推导 */
  outputLabel: string;
  outputUnit: string;
  outputTarget: number;
  output: number;
  /** 达成进度系数（实际值 ÷ 目标值的推导来源） */
  rate: number;
  series: { date: string; time: number; cost: number; target: number }[];
  byOrg: { org: string; target: number; actual: number; cost: number }[];
  nearMiss: { agentCode: string; name: string; org: string; value: number; gap: number; next: string }[];
}

const SURNAMES = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈'.split('');
const GIVEN = ['伟', '芳', '娜', '敏', '静', '丽', '强', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '秀英', '霞', '平', '刚', '桂英', '建华', '文', '玉兰', '志强', '海燕', '晓东', '春梅', '国庆', '雪梅', '红梅', '建国', '丽娟', '立新', '海涛', '佳怡', '子涵', '梓萱', '浩然'];
export const personName = (r: () => number) => SURNAMES[Math.floor(r() * SURNAMES.length)] + GIVEN[Math.floor(r() * GIVEN.length)];

const perCapita = (s: Scheme) => (s.basic.category === 'BD' ? (s.participants.objectType === 'org' ? 60000 : 9800) : s.basic.category === 'ZD' ? 1400 : 600);
export const peopleOf = (s: Scheme, rt: Runtime) => Math.max(6, Math.round((rt.estimate ?? 0) / perCapita(s)));
/** 一期兑现的预计获奖人数（按应兑金额与人均水平估计，名单人数以档位结构实际组合结果为准） */
const hintOf = (s: Scheme, total: number) => Math.max(4, Math.round((total / perCapita(s)) * (0.8 + rng(`${s.id}-hint`)() * 0.2)));
const SNAPS = new Map<string, number>();
const snapCost = (s: Scheme, v: number) => {
  const spec = ruleSpec(s); const key = `${s.id}|${spec.sig}|${v}`;
  let out = SNAPS.get(key);
  if (out == null) { out = snapTotal(spec, v, (x) => hintOf(s, x)); if (SNAPS.size > 5000) SNAPS.clear(); SNAPS.set(key, out); }
  return out;
};
export const scopeOrgs = (s: Scheme) => { const c = childOrgs(branchOf(s.basic.orgId)).filter((o) => inOrg(s.basic.orgId, o.id)); return c.length ? c.map((o) => o.name) : [orgName(s.basic.orgId)]; };

/** 方案核心产出指标：业务推动取保费，组织发展取人员类指标，其余取活动量 */
export function outputMeta(s: Scheme): { label: string; unit: string; ratio: number } {
  if (s.basic.category === 'BD') return { label: '期交保费', unit: '元', ratio: 9.5 };
  if (s.basic.category === 'ZD') return { label: s.basic.subCategory === 'ZD-03' ? '新晋主管人数' : '新增有效人力', unit: '人', ratio: 1 / 1500 };
  return { label: s.basic.category === 'KH' ? '参与客户数' : '达标人次', unit: s.basic.category === 'KH' ? '人' : '人次', ratio: 1 / 320 };
}

export function execOf(s: Scheme, rt: Runtime, today: string, masterTargets?: Master['targets']): Exec {
  const r = rng(`${s.id}-exec`);
  const start = s.basic.periodStart ?? today, end0 = s.basic.periodEnd ?? today;
  const end = rt.terminate && dayNum(rt.terminate.date) < dayNum(end0) ? rt.terminate.date : end0;
  const upto = dayNum(today) > dayNum(end) ? end : dayNum(today) < dayNum(start) ? start : today;
  const started = dayNum(today) >= dayNum(start);
  const timeRate = started ? progressAt(s, upto) : 0;
  const cost = started ? costAt(s, rt, upto) : 0;
  const est = rt.estimate ?? 0;
  const base = costBaseAt(rt, upto);
  const meta = outputMeta(s);
  const t0 = s.basic.targets[0];
  const pv = t0?.value;
  const targets = pv?.kind === 'byOrg' ? [...new Set([...parameterOrgIds(s), ...pv.rows.map(row => row.orgId)])].map(id => resolveOrgParameter(pv, id).value) : [];
  const single = pv?.kind === 'single' ? pv.value : targets.length && targets.every(v => v != null)
    ? (targets as number[]).reduce((sum, value) => sum + value, 0) : null;
  const unitOf = (u: string) => (u === '元' ? 10000 : 1);
  const derived = Math.max(1, Math.round((base * meta.ratio) / unitOf(meta.unit))) * unitOf(meta.unit);
  // 产出目标：主方案目标按预算占比分摊到子方案（rt.outputTarget）；未分摊的按预算推导
  const alloc = meta.unit === '元' && rt.outputTarget != null && rt.outputTarget > 0 ? rt.outputTarget : null;
  const target = single ?? (t0 ? derived : alloc ?? derived);
  const g = 0.84 + r() * 0.3;
  const rate = started ? clamp(Math.pow(timeRate, 0.95) * g, 0, 1.4) : 0;
  const stepOf = (u: string) => (u === '元' ? 100 : 1);
  const targetUnit = t0?.unit || meta.unit;
  const actual = Math.round((target * rate) / stepOf(targetUnit)) * stepOf(targetUnit);
  // 产出与目标同源：目标指标即核心产出指标（同单位）时直接取目标实际值；否则取主方案同名目标或按预算推导的产出目标，乘以同一达成进度
  const same = !t0 || targetUnit === meta.unit;
  const mt = masterTargets?.find((x) => x.label === meta.label && x.unit === meta.unit)?.value;
  const outputTarget = same ? target : alloc ?? mt ?? derived;
  const output = same ? actual : Math.round((outputTarget * rate) / stepOf(meta.unit)) * stepOf(meta.unit);
  // 达标人数与兑现名单同源：期末达标人数 = 按档位结构生成的各期兑现名单人数（同一人员跨期只计一次）
  const reachEnd = rt.kind === 'ledger' ? null : plannedWinners(s, rt);
  let people = peopleOf(s, rt);
  const cover = 0.6 + r() * 0.3;
  if (reachEnd != null) people = Math.max(people, Math.ceil(reachEnd / cover));
  let reach = reachEnd != null ? Math.round(reachEnd * clamp(Math.pow(timeRate, 1.15))) : Math.round(people * clamp(timeRate * cover));
  if (meta.unit !== '元' && s.basic.category === 'ZD') { reach = Math.max(reach, output); people = Math.max(people, reach); }
  const n = 8;
  const series = started ? Array.from({ length: n }, (_, i) => {
    const d = addDays(start, Math.round(((dayNum(upto) - dayNum(start)) * (i + 1)) / n));
    const p = progressAt(s, d);
    return { date: d, time: p, cost: est ? costAt(s, rt, d) / est : 0, target: clamp(Math.pow(p, 0.95) * g, 0, 1.4) };
  }) : [];
  const orgs = scopeOrgs(s);
  const w = orgs.map(() => 0.5 + r()); const sum = w.reduce((a, b) => a + b, 0);
  const byOrg = orgs.map((org, i) => {
    const share = w[i] / sum; const dev = 0.75 + r() * 0.5;
    return { org, target: Math.round(target * share), actual: Math.round(actual * share * dev), cost: round100(cost * share * dev) };
  });
  // 方案目标按机构下达时，各机构目标取下达值，达成按同一进度拆分（合计等于方案达成）
  if (pv?.kind === 'byOrg') alignOrgTargets(byOrg, pv, actual, stepOf(targetUnit), rng(`${s.id}-org-target`));
  const unit = meta.unit === '元' ? 10000 : 1;
  // 下一档名称取自子方案奖励标准的档位
  const tierLabels = ruleSpec(s).tiers.map((x) => x.label);
  const nearMiss =rt.kind === 'ledger' || !started ? [] : Array.from({ length: 6 }, (_, i) => {
    const b0 = Math.round((3 + r() * 20) * unit); const gap = Math.max(1, Math.round((0.2 + r() * 1.6) * unit * (meta.unit === '元' ? 1 : 0.6)));
    return { agentCode: `${branchOf(s.basic.orgId)}${String(100000 + Math.floor(r() * 899999))}`, name: personName(r), org: orgs[Math.floor(r() * orgs.length)], value: b0, gap, next: tierLabels[tierLabels.length > 1 ? 1 + (i % (tierLabels.length - 1)) : 0] };
  });
  return { timeRate, cost, costRate: est ? cost / est : 0, targetLabel: t0?.label || meta.label, targetUnit, target, actual, targetRate: target ? actual / target : null, people, reach,
    outputLabel: same ? t0?.label || meta.label : meta.label, outputUnit: meta.unit, outputTarget, output, rate, series, byOrg, nearMiss };
}

/* ---------- 兑现期次 ---------- */
export type SettleCycle = 'month' | 'quarter' | 'once';
export const SETTLE_CYCLE_NAME: Record<SettleCycle, string> = { month: '按月兑现', quarter: '按季兑现', once: '期满一次兑现' };
/** 兑现周期：读取子方案奖励项的逐期配置——按自然月、按季度；未配置逐期的方案期满一次兑现 */
export function settleCycle(s: Scheme): SettleCycle {
  const ps = s.rewards.map((r) => r.periodic?.periods).filter((p): p is NonNullable<typeof p> => !!p);
  if (ps.some((p) => p.mode === 'calendar' && p.unit === 'month') || ps.some((p) => p.mode === 'relative')) return 'month';
  if (ps.some((p) => p.mode === 'calendar' && p.unit === 'quarter')) return 'quarter';
  return 'once';
}
const QN = ['一', '二', '三', '四'];
export function settlePeriods(s: Scheme): { label: string; end: string; final: boolean }[] {
  const start = s.basic.periodStart, end = s.basic.periodEnd;
  if (!start || !end) return [];
  const cycle = settleCycle(s);
  const out: { label: string; end: string; final: boolean }[] = [];
  if (cycle !== 'once') {
    let ym = start.slice(0, 7);
    while (ym <= end.slice(0, 7)) {
      const [y, m] = ym.split('-').map(Number);
      const last = cycle === 'month' ? m : Math.ceil(m / 3) * 3;
      const me = monthEnd(`${y}-${String(last).padStart(2, '0')}`);
      out.push({ label: cycle === 'month' ? `${y}年${m}月` : `${y}年${QN[last / 3 - 1]}季度`, end: me > end ? end : me, final: me >= end });
      ym = last === 12 ? `${y + 1}-01` : `${y}-${String(last + 1).padStart(2, '0')}`;
    }
  }
  return out.length > 1 ? out : [{ label: '全期', end, final: true }];
}
/** 方案的全部兑现期次：部分终止后，终止日及以后的期次由“终止结算”取代；全部终止后不再兑现 */
export function periodsOf(s: Scheme, rt: Runtime): { label: string; end: string; final: boolean }[] {
  const ps = settlePeriods(s);
  if (!rt.terminate) return ps;
  const kept = ps.filter((p) => rt.settledPeriods.includes(p.label) || (rt.terminate!.kind === '部分终止' && dayNum(p.end) < dayNum(rt.terminate!.date))).map((p) => ({ ...p, final: false }));
  return rt.terminate.kind === '部分终止' ? [...kept, { label: '终止结算', end: rt.terminate.date, final: true }] : kept;
}

/* ---------- 兑现明细 ---------- */
/** 单据逐人保存的人数上限：其余人员由同一名单生成规则重算，不占存储 */
export const SETTLE_SAMPLE = 40;
type OrgSum = { org: string; people: number; amount: number };
const ROSTERS = new Map<string, { rows: SettleRow[]; orgRows: OrgSum[] }>();
/**
 * 一期兑现的全量名单：按子方案第一个奖励项的档位结构生成（档位数、档位金额或比例、业绩区间取自 rewards[].standard），
 * 机构汇总由名单逐人加总得到。人员名册按方案固定：同一名次的人员在各期次、追回单中工号一致，发放批次按工号合并。
 */
export function settleRoster(s: Scheme, period: string, total: number): { rows: SettleRow[]; orgRows: OrgSum[] } {
  const spec = ruleSpec(s);
  const orgs = scopeOrgs(s);
  const key = [s.id, period, total, spec.sig, s.basic.orgId, s.basic.periodEnd, orgs.length].join('|');
  const hit = ROSTERS.get(key);
  if (hit) return hit;
  const meta = outputMeta(s);
  const items = buildRoster(spec, total, hintOf(s, total), rng(`${s.id}-${period}-rows`));
  const ro = rng(`${s.id}-roster`);
  const year = (settlePeriods(s).find((p) => p.label === period)?.end ?? s.basic.periodEnd ?? '2026').slice(0, 4);
  const unit = spec.mode === 'unit' ? s.basic.targets[0]?.unit || '人' : meta.unit === '元' ? '件' : meta.unit;
  const loose = spec.tiers.every((x) => x.kind === 'open');
  const seen = new Set<string>();
  const rows: SettleRow[] = items.map((it, i) => {
    let agentCode = '';
    do { agentCode = `${branchOf(s.basic.orgId)}${String(100000 + Math.floor(ro() * 899999))}`; } while (seen.has(agentCode));
    seen.add(agentCode);
    const name = personName(ro); const org = orgs[Math.floor(ro() * orgs.length)]; const team = `${personName(ro)}营业部`;
    // 金额不固定的奖励没有档位业绩区间：统计值按奖励金额折算，随金额单调
    const measure = loose ? (meta.unit === '元' ? round100(it.amount * 10) : Math.max(1, Math.round(it.amount / 1400))) : it.measure;
    return {
      id: `r${i + 1}`, agentCode, name, org, team, measure, measureUnit: it.money ? '元' : loose ? meta.unit : unit, tier: spec.tiers[it.tier]?.label ?? spec.tiers[0].label, amount: it.amount, adjust: 0,
      ...(it.policies ? { rewardName: spec.reward, policies: it.policies.map((x, j) => ({ policyNo: policyNoOf(agentCode, j, year), measure: x.measure, amount: x.amount })) } : {}),
    };
  });
  const orgRows = orgs.map((org) => { const list = rows.filter((x) => x.org === org); return { org, people: list.length, amount: sumMoney(list.map((x) => x.amount)) }; }).filter((o) => o.people > 0);
  const out = { rows, orgRows };
  if (ROSTERS.size > 400) ROSTERS.clear();
  ROSTERS.set(key, out);
  return out;
}
/**
 * 兑现单的全量名单：预算超出按配置折算时，逐人按折算系数（同比例）或按名单顺序额满即止折算，折后合计等于可兑现额度；
 * 到单的奖励金额按同一系数折算。
 */
export function scaledRoster(s: Scheme, period: string, raw: number, scale?: { mode: 'prorate' | 'truncate'; room: number; factor: number }): { rows: SettleRow[]; orgRows: OrgSum[] } {
  const full = settleRoster(s, period, raw);
  if (!scale) return full;
  const c = (v: number) => Math.round(v * 100);
  let quota = c(scale.room);
  const rows = full.rows.map((x) => {
    const paid = Math.min(quota, scale.mode === 'prorate' ? Math.round(c(x.amount) * scale.factor) : c(x.amount));
    quota -= paid;
    const f = x.amount ? paid / c(x.amount) : 0;
    return { ...x, raw: x.amount, factor: f, amount: paid / 100, ...(x.policies ? { policies: x.policies.map((y) => ({ ...y, amount: Math.round(c(y.amount) * f) / 100 })) } : {}) };
  });
  // 同比例折算的分位尾差计入金额最高的一行
  if (scale.mode === 'prorate' && quota > 0 && rows.length) rows[0].amount = (c(rows[0].amount) + quota) / 100;
  const orgRows = full.orgRows.map((o) => { const list = rows.filter((x) => x.org === o.org); return { org: o.org, people: list.length, amount: sumMoney(list.map((x) => x.amount)) }; });
  return { rows, orgRows };
}
export function genSettleRows(s: Scheme, _rt: Runtime, period: string, total: number, scale?: { mode: 'prorate' | 'truncate'; room: number; factor: number }): { people: number; orgRows: OrgSum[]; rows: SettleRow[] } {
  const full = scaledRoster(s, period, total, scale);
  return { people: full.rows.length, orgRows: full.orgRows.map((o) => ({ ...o })), rows: full.rows.slice(0, SETTLE_SAMPLE).map((x) => ({ ...x, ...(x.policies ? { policies: x.policies.map((y) => ({ ...y })) } : {}) })) };
}
/** 按方案规则预计的全期获奖人数：各期次应兑金额对应的名单人数，人员跨期不重复计，取各期最大值 */
export function plannedWinners(s: Scheme, rt: Runtime): number {
  const ps = settlePeriods(s);
  let prev = 0, n = 0;
  ps.forEach((p) => {
    const end = rt.terminate && dayNum(rt.terminate.date) < dayNum(p.end) ? rt.terminate.date : p.end;
    const cum = costAt(s, rt, end); const part = cum - prev; prev = cum;
    if (part > 0) n = Math.max(n, settleRoster(s, p.label, part).rows.length);
  });
  return n;
}

/** 兑现单应兑金额（预算核销口径）：机构汇总合计 + 特殊调整 */
export const settleNet = (d: Doc) => sumMoney([...(d.payload.orgRows ?? []).map(x => x.amount), ...(d.payload.rows ?? []).map(x => x.adjust)]);
/** 兑现单实发金额：应兑金额扣减前期追回的下期抵扣 */
export const settlePay = (d: Doc) => sumMoney([settleNet(d), ...(d.payload.offsets ?? []).map(x => -x.amount)]);

/* ---------- 评价指标 ---------- */
/**
 * 评价指标的唯一出处。实际投入一律取已兑现净额（已兑现毛额 − 已追回）；目标实际值、产出、达标人数由 execOf 同源推导；
 * 金额类产出显示投产比，人数类产出只显示单位投入（元/人）；同类基准取同方案子类、同奖励结构已评价方案的均值（由 peers 传入），样本不足 3 个时不计算基准。
 */
/** 同类基准的最小样本数：同类已评价方案不足该数时只列示，不参与等级判定与入库判定 */
export const BENCHMARK_MIN = 3;
export { rewardShape };
export function evalMetrics(s: Scheme, rt: Runtime, today: string, opt: { masterTargets?: Master['targets']; peers?: EvalMetrics[]; /** 已通过兑现单清单汇总的获奖人数（有兑现单时由调用方传入） */ winners?: number } = {}): EvalMetrics {
  const e = execOf(s, rt, today, opt.masterTargets);
  const cost = rt.settled;
  const roiShown = e.outputUnit === '元';
  const output = e.output;
  const roi = roiShown && cost > 0 ? output / cost : 0;
  const unitCost = !roiShown && output > 0 && cost > 0 ? cost / output : null;
  const peers = (opt.peers ?? []).filter((m) => m.outputUnit === e.outputUnit && m.cost > 0 && m.output > 0);
  const enough = peers.length >= BENCHMARK_MIN;
  const reach = opt.winners ?? e.reach; const people = Math.max(e.people, reach);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    estimate: rt.estimate ?? 0, cost, budgetRate: rt.estimate ? cost / rt.estimate : 0, outputLabel: e.outputLabel, outputUnit: e.outputUnit, output,
    targetLabel: e.targetLabel, target: e.target, actual: e.actual, targetRate: e.targetRate, roi, intensity: output && cost > 0 ? cost / output : 0,
    people, reach, benchmarkRoi: roiShown && enough ? mean(peers.map((m) => m.output / m.cost)) : 0,
    gross: rt.settled + rt.clawed, clawed: rt.clawed, roiShown, unitCost, outputTarget: e.outputTarget, benchmarkN: peers.length, benchmarkUnitCost: !roiShown && enough ? mean(peers.map((m) => m.cost / m.output)) : null,
  };
}
/** 同类基准是否可用于判定：样本数达到最小样本数 */
export const benchReady = (m: Pick<EvalMetrics, 'benchmarkN'>) => (m.benchmarkN ?? 0) >= BENCHMARK_MIN;
/** 评价指标的展示文本：金额类显示投产比，人数类显示单位投入；零投入时显示“—” */
export function roiText(m: EvalMetrics): { label: string; value: string; bench: string } {
  const money = m.roiShown ?? m.outputUnit === '元';
  const few = benchReady(m) ? null : m.benchmarkN ? `同类已评价方案 ${m.benchmarkN} 个，样本不足，不参与判定` : '暂无同类已评价方案';
  if (money) return { label: '投产比', value: m.cost > 0 ? m.roi.toFixed(2) : '—', bench: few ?? `同类已评价方案均值 ${m.benchmarkRoi.toFixed(2)}（${m.benchmarkN} 个）` };
  const uc = m.unitCost ?? (m.output > 0 && m.cost > 0 ? m.cost / m.output : null);
  return { label: `单位投入（元/${m.outputUnit}）`, value: uc == null ? '—' : yuan(Math.round(uc)), bench: few ?? (m.benchmarkUnitCost != null ? `同类已评价方案均值 ${yuan(Math.round(m.benchmarkUnitCost))} 元/${m.outputUnit}（${m.benchmarkN} 个）` : '暂无同类已评价方案') };
}

/** 当前用户可查询的预算池：本级及下辖机构的预算池，以及本机构实际使用的上级（分公司）预算池 */
export const poolsFor = (lc: Pick<LCState, 'pools'>, u: User) => lc.pools.filter((p) => u.role === 'admin' || ((inOrg(u.orgId, p.orgId) || p.orgId === branchOf(u.orgId)) && (!u.channel || p.channel === u.channel)));
/** 两个期间是否重叠 */
export const overlap = (a1?: string | null, a2?: string | null, b1?: string | null, b2?: string | null) => !!a1 && !!a2 && !!b1 && !!b2 && a1 <= b2 && b1 <= a2;
