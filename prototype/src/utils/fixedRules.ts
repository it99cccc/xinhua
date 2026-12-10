/**
 * 对象条件、业绩认定时间；指标的“口径”与“取值方式”
 *
 * 1. 对象条件（participants.eligibility，全部满足）：属性筛选（人员筛选 / 机构筛选）＋参加门槛（指标达到多少）。
 *    都是普通条件，页面按“字段是属性还是指标”分两处展示；applyPerson 是常用项的简写，供样例数据使用。
 * 2. 业绩认定时间（scheme.policy：归属日期、签收与回单截止）→ 展开为业绩类指标的时间筛选（带 fixed 标记）；
 *    只对业绩类指标生效（保费、佣金、件数及按 FYC 判定的人力），见 policyApplies。在“基本信息 · 时间安排”中设置。
 * 3. 指标 = 口径 + 取值方式：
 *    口径（指标、切片、参数、筛选项、折算、去重）即“什么算数”，在指标中心定义为自定义指标，方案引用；
 *    取值方式（选用哪个统计范围、统计期间、时间限定）在使用位置设置；统计范围本身在“对象与范围”页登记（participants.scopes）。口径相同、取值不同的指标互为“同口径”（caliberKey 相同）。
 * 展开结果仍是普通条件与筛选，计算、检查、描述沿用原有逻辑。
 */
import { policyDateSummary } from './policyDates';
import { normalizeFormula } from './compositeFormula';
import { achieveCountText } from './achieveCount';
import type { Condition, ConditionGroup, FieldRef, Measure, Milestone, OrgLevel, PeriodicSpec, PeriodSpec, PolicyConversion, PolicyRule, RewardItem, Scheme, ScopeRelation, StatScope, IndicatorStat } from '@/types/scheme';
import { dimensions, indicators } from '@/mock/library';

let n = 0;
const fid = (p: string) => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;
const D = (id: string): FieldRef => ({ kind: 'dimension', dimensionId: id });
const M = (id: string): FieldRef => ({ kind: 'measure', measureId: id });

/* ------------------------------------------------------------------ */
/* 对象条件：人员筛选（属性）与参加门槛（指标达到多少）                   */
/* ------------------------------------------------------------------ */

export const ATT_ID = 'ATT';
export const CONT_ID = 'CONT';

/** 确保门槛用到的人员指标存在（出勤率、继续率：统计本人，统计期间跟随使用位置），返回指标 id */
export function ensurePersonMeasure(s: Scheme, indicatorId: string, preferId: string): string {
  const hit = s.measures.find((m) => m.source.indicatorId === indicatorId && m.scopeId === 'self' && !m.period && !m.filters.length);
  if (hit) return hit.id;
  let id = preferId;
  for (let suffix = s.measures.length + 1; schemeMeasureIdUsed(s, id); suffix++) id = `${preferId}${suffix}`;
  const ind = indicators.find((i) => i.id === indicatorId);
  s.measures.push({ id, source: { indicatorId, slices: {} }, filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: ind?.unit ?? '%', dataStatus: 'pending' });
  return id;
}

/** 参加门槛：引用指标的条件，或条件组（如新人、非新人分设标准）；其余为属性筛选 */
export const isThreshold = (x: Condition | ConditionGroup) => 'items' in x || x.field.kind !== 'dimension';
/** 对象的属性筛选（人员筛选 / 机构筛选） */
export const objectFilters = (s: Scheme) => s.participants.eligibility.items.filter((x): x is Condition => !isThreshold(x));
/** 对象的参加门槛 */
export const objectThresholds = (s: Scheme) => s.participants.eligibility.items.filter(isThreshold);
/** 只核对直接限定参与对象的属性。指标和统计范围另按各自的数据对象校验。 */
export function objectConditionConflicts(items: (Condition | ConditionGroup)[], type: ObjectType): string[] {
  const names = items.flatMap((item) => {
    if ('items' in item) return objectConditionConflicts(item.items, type);
    if (item.field.kind !== 'dimension') return [];
    const { dimensionId } = item.field;
    const dimension = dimensions.find(({ id }) => id === dimensionId);
    return dimension?.objectTypes?.length && !dimension.objectTypes.includes(type) ? [dimension.name] : [];
  });
  return [...new Set(names)];
}

/** 只检查直接参与筛选中的机构层级。下辖机构和指标条件有独立的统计对象。 */
export function objectLevelFilterProblem(s: Scheme, level = s.participants.orgLevel): string | undefined {
  const { objectType, eligibility } = s.participants;
  if (objectType !== 'org' || !level || eligibility.logic !== 'and') return;
  for (const condition of objectFilters(s)) {
    if (condition.field.kind !== 'dimension' || condition.field.dimensionId !== 'D05-29') continue;
    const values = condition.op === 'eq' ? [condition.value] : condition.op === 'in' ? condition.value : [];
    if (!Array.isArray(values) || !values.length || !values.every((value) => typeof value === 'string' && value.trim())) continue;
    if (!values.includes(level)) {
      return `奖励对象层级为「${level}」，参与条件限定「${values.join('、')}」。请核对机构层级。`;
    }
  }
}

/** 写回对象条件：属性筛选在前、参加门槛在后，全部满足 */
export function setObjectConditions(s: Scheme, filters: Condition[], thresholds: (Condition | ConditionGroup)[]) {
  s.participants.eligibility = { ...s.participants.eligibility, logic: 'and', items: [...filters, ...thresholds] };
}

/** 新人、非新人分设出勤率门槛（满足任一组） */
export function attendanceSplit(s: Scheme, newPct: number | null, oldPct: number | null, att = ensurePersonMeasure(s, 'IDX-66', ATT_ID)): ConditionGroup {
  return {
    id: fid('g'), logic: 'or', label: newPct == null || oldPct == null ? '新人、非新人分设出勤率' : `出勤率：新人≥${newPct}%、非新人≥${oldPct}%`, items: [
      { id: fid('g'), logic: 'and', label: '新人', items: [{ id: fid('c'), field: D('NEW-01'), op: 'isTrue' }, { id: fid('c'), field: M(att), op: 'gte', value: newPct ?? undefined }] },
      { id: fid('g'), logic: 'and', label: '非新人', items: [{ id: fid('c'), field: D('NEW-01'), op: 'isFalse' }, { id: fid('c'), field: M(att), op: 'gte', value: oldPct ?? undefined }] },
    ],
  };
}

/**
 * 常用对象条件的简写（样例数据与测试使用）：展开为普通条件，与页面上逐项添加的结果相同。
 * 属性类（在职、渠道、入司时间、签约类型、职级、低继续率人员）为人员筛选；出勤率、继续率为参加门槛。
 */
export interface PersonPreset {
  activeOnly?: boolean; //                    仅限在职
  channel?: boolean; //                       限方案主渠道
  sign?: { mode: 'scheme' } | { mode: 'range'; start: string | null; end: string | null } | null; // 入司时间
  firstSignOnly?: boolean; //                 仅首次签约（不含再次入司）
  ranks?: string[]; //                        职级
  excludeLowCont?: boolean; //                低继续率人员不享受
  /** 出勤率门槛：新人 ≥ newPct，非新人 ≥ oldPct；只填一项时对全部对象适用 */
  attendance?: { newPct: number | null; oldPct: number | null } | null;
  /** 继续率门槛 ≥ （%） */
  continuation?: number | null;
}

function presetItems(s: Scheme, r: PersonPreset): (Condition | ConditionGroup)[] {
  const out: (Condition | ConditionGroup)[] = [];
  const c = (field: FieldRef, op: Condition['op'], value?: unknown, bounds?: Condition['bounds']): Condition => ({ id: fid('c'), field, op, value, bounds });
  if (r.activeOnly) out.push(c(D('D05-08'), 'eq', '在职'));
  if (r.channel && s.basic.channel !== '通用') out.push(c(D('D05-15'), 'eq', s.basic.channel));
  if (r.sign) {
    const range = r.sign.mode === 'scheme' ? [s.basic.periodStart, s.basic.periodEnd] : [r.sign.start, r.sign.end];
    out.push(c(D('D05-03'), 'between', range, '[]'));
  }
  if (r.firstSignOnly) out.push(c(D('D05-09'), 'in', ['首次入司']));
  if (r.ranks?.length) out.push(c(D('D05-04'), 'in', r.ranks));
  if (r.excludeLowCont) out.push(c(D('NEW-03'), 'isFalse'));
  const a = r.attendance;
  if (a && (a.newPct != null || a.oldPct != null)) {
    if (a.newPct != null && a.oldPct != null) out.push(attendanceSplit(s, a.newPct, a.oldPct));
    else out.push(c(M(ensurePersonMeasure(s, 'IDX-66', ATT_ID)), 'gte', a.newPct ?? a.oldPct));
  }
  if (r.continuation != null) out.push(c(M(ensurePersonMeasure(s, 'IDX-34', CONT_ID)), 'gte', r.continuation));
  return out;
}

/** 按简写重建对象条件：替换此前由简写生成的条件（id 以 fp 开头），保留其余条件 */
export function applyPerson(s: Scheme, r: PersonPreset | undefined) {
  const others = s.participants.eligibility.items.filter((x) => !x.id.startsWith('fp'));
  // 生成条件的 id 按位置确定，保证同一配置每次展开结果一致（初始数据标识、复制后的日期核对标记依赖于此）
  let k = 0;
  const stamp = (x: Condition | ConditionGroup): Condition | ConditionGroup => ('items' in x ? { ...x, id: `fp${k++}`, items: x.items.map(stamp) } : { ...x, id: `fp${k++}` });
  const all = [...(r ? presetItems(s, r).map(stamp) : []), ...others];
  setObjectConditions(s, all.filter((x): x is Condition => !isThreshold(x)), all.filter(isThreshold));
}

/* ------------------------------------------------------------------ */
/* 业绩认定时间（方案时间安排的一部分）                                 */
/* ------------------------------------------------------------------ */

/** 按业绩判定的人力类指标：举绩人力、合格人力、绩优人力、开单人力 */
const POLICY_PERSON_INDICATORS = new Set(['IDX-11', 'IDX-12', 'IDX-13', 'IDX-48', 'B-HR-10']);
/** 业绩认定时间适用的指标：保费、佣金、件数类及按 FYC 判定的人力类 */
export const policyApplies = (indicatorId: string) => {
  const ind = indicators.find((i) => i.id === indicatorId);
  return !!ind && (!!ind.perf || POLICY_PERSON_INDICATORS.has(indicatorId));
};

export const emptyPolicy = (): PolicyRule => ({ basis: '承保日' });
const isBasisDim = (c: Condition) => c.field.kind === 'dimension' && c.field.dimensionId === 'D04-27';
const dimOf = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');

/* ---------- 时间安排节点 ---------- */

/** 节点类型（未显式设置时按内容判断） */
export const milestoneKind = (m: Milestone): 'range' | 'deadline' | 'monthly' => m.kind ?? (m.rule ? 'monthly' : m.start ? 'range' : 'deadline');
/** 节点的时间文字：区间“起 至 止”、截止日“止日”、滚动“统计月次月5日” */
export function milestoneTime(m: Milestone): string {
  const k = milestoneKind(m);
  if (k === 'monthly') { const r = m.rule ?? { monthOffset: 1, day: 1 }; return `统计月${r.monthOffset === 0 ? '当月' : r.monthOffset === 1 ? '次月' : `后第${r.monthOffset}个月`}${r.day}日`; }
  if (k === 'deadline') return m.end ?? '未填写';
  return `${m.start ?? '…'} 至 ${m.end ?? '…'}`;
}
export const milestoneLabel = (m: Milestone) => `${m.name || '未命名节点'}（${milestoneTime(m)}）`;

/** 截止类条件的取值：截止日为止日，滚动节点为规则文字 */
const deadlineValue = (m: Milestone | undefined) => (!m ? undefined : milestoneKind(m) === 'monthly' ? milestoneTime(m) : m.end ?? m.start ?? undefined);

/** 同时保留当前分期和暂存分期对时间节点的引用。 */
function installmentNodeRewards(scheme: Scheme, id: string) {
  return scheme.rewards.filter((reward) => [
    ...(reward.installments ?? []), ...(scheme.rewardInstallmentDrafts?.[reward.id]?.installments ?? []),
  ].some((part) => part.whenNodeId === id));
}

/** 新增时间节点，返回 id */
export function addMilestone(s: Scheme, ms: Omit<Milestone, 'id'>): string {
  let id = `ms-${s.basic.milestones.length + 1}`;
  while (s.basic.milestones.some((m) => m.id === id) || installmentNodeRewards(s, id).length) id = `${id}x`;
  s.basic.milestones.push({ id, ...ms });
  return id;
}

/** 业绩认定时间中直接填写的截止（客户签收、回单录入）所对应的节点：不在时间节点表中重复登记 */
export const SIGN_DIM = 'NEW-04';
export const RECEIPT_DIM = 'D04-21';
/** 业绩认定的截止要求（哪个日期须在何时之前）：客户签收、回单录入与其他日期统一成一张表 */
export const policyDeadlines = (p: PolicyRule | undefined): { dimensionId: string; nodeId: string }[] => (!p ? [] : [
  ...(p.signNode ? [{ dimensionId: SIGN_DIM, nodeId: p.signNode }] : []),
  ...(p.receiptNode ? [{ dimensionId: RECEIPT_DIM, nodeId: p.receiptNode }] : []),
  ...(p.deadlines ?? []),
]);
/** 截止要求中的事项名称：客户签收、回单录入、回访成功…… */
export const deadlineSubject = (dimensionId: string) => (dimensionId === SIGN_DIM ? '客户签收' : dimensionId === RECEIPT_DIM ? '回单录入' : (dimensions.find((d) => d.id === dimensionId)?.name ?? dimensionId).replace(/(日期|时间|年月)$/, ''));
const policyOrNone = (p: PolicyRule) => (p.additionalDateWindow || p.coolingCutoff || p.basis || p.signNode || p.receiptNode || p.deadlines?.length || p.dates?.length ? p : undefined);
export const policyNodeIds = (s: Scheme): string[] => policyDeadlines(s.policy).map((x) => x.nodeId);
/** 时间节点表中登记的节点（培训班期间、考核期等供别处引用的时间） */
export const listedMilestones = (s: Scheme) => { const hide = new Set(policyNodeIds(s)); return s.basic.milestones.filter((m) => !hide.has(m.id)); };

export type DeadlineValue = null | { kind: 'deadline'; end: string | null } | { kind: 'monthly'; monthOffset: number; day: number };
/** 设置客户签收 / 回单录入截止：不限、固定日期、按统计月滚动 */
export const setDeadline = (s: Scheme, key: 'signNode' | 'receiptNode', v: DeadlineValue) => setDeadlineFor(s, key === 'signNode' ? SIGN_DIM : RECEIPT_DIM, v);
/** 设置某个日期的截止要求（日期字段取自指标库）：null 为取消；每个日期一条 */
export function setDeadlineFor(s: Scheme, dimensionId: string, v: DeadlineValue) {
  const p: PolicyRule = { ...(s.policy ?? { basis: null }) };
  const cur = policyDeadlines(p).find((x) => x.dimensionId === dimensionId)?.nodeId;
  const write = (id: string | null) => {
    if (dimensionId === SIGN_DIM) p.signNode = id;
    else if (dimensionId === RECEIPT_DIM) p.receiptNode = id;
    else { const rest = (p.deadlines ?? []).filter((x) => x.dimensionId !== dimensionId); const next = id ? [...rest, { dimensionId, nodeId: id }] : rest; if (next.length) p.deadlines = next; else delete p.deadlines; }
  };
  if (!v) {
    if (cur) s.basic.milestones = s.basic.milestones.filter((m) => m.id !== cur);
    write(null);
  } else {
    const id = cur && s.basic.milestones.some((m) => m.id === cur) ? cur : addMilestone(s, { name: `${deadlineSubject(dimensionId)}截止`, kind: v.kind });
    const m = s.basic.milestones.find((x) => x.id === id)!;
    m.kind = v.kind; m.start = null;
    if (v.kind === 'monthly') { m.rule = { kind: 'monthly', monthOffset: v.monthOffset, day: v.day }; m.end = null; } else { delete m.rule; m.end = v.end; }
    write(id);
  }
  setPolicy(s, policyOrNone(p));
}

/** 折算规则是否适用于该指标 */
export const conversionApplies = (cv: PolicyConversion, indicatorId: string) => {
  const ind = indicators.find((i) => i.id === indicatorId);
  return (cv.applyTo.includes('FYC') && (indicatorId === 'IDX-05' || indicatorId === 'B-CM-01')) || (cv.applyTo.includes('保费') && !!ind?.perf && ind.category === '保费类');
};

/**
 * 旧结构归并：方案级的保单筛选（回访、剔除项、其他筛选、险种折算）属于“什么算数”，并入各适用指标自身的口径；
 * 截止日期改为引用时间节点。归并后方案只保留认定时间（归属日期、签收与回单截止）。
 */
function foldPolicy(s: Scheme, p: PolicyRule) {
  if (p.signBy && !p.signNode) p.signNode = addMilestone(s, { name: '客户签收截止', kind: 'deadline', end: p.signBy });
  if (p.receiptBy && !p.receiptNode) p.receiptNode = addMilestone(s, { name: '回单录入截止', kind: 'deadline', end: p.receiptBy });
  delete p.signBy; delete p.receiptBy;
  const c = (dimensionId: string, op: Condition['op'], value?: unknown): Condition => ({ id: fid('c'), field: D(dimensionId), op, value });
  const add: Condition[] = [];
  if (p.visitOk) add.push(c('D04-11', 'in', ['回访成功']));
  if (p.excludeCooling) add.push(c('D04-12', 'isTrue'));
  if (p.excludeMonthSurrender) add.push(c('D04-13', 'isTrue'));
  if (p.excludeSplit) add.push(c('NEW-05', 'isFalse'));
  if (p.excludeSelf) add.push(c('D04-14', 'isTrue'));
  if (p.excludeMutual) add.push(c('D04-15', 'isTrue'));
  (p.extra ?? []).forEach((x) => add.push({ ...structuredClone(x), fixed: undefined }));
  const conv: PolicyConversion[] = p.conversions ?? (p.healthPct != null && p.healthPct !== 100 ? [{ id: 'cv1', scope: ['健康险主险'], pct: p.healthPct, applyTo: ['保费', 'FYC'] }] : []);
  const active = conv.filter((x) => x.scope.length && x.pct != null && x.pct !== 100 && x.applyTo.length);
  if (add.length || active.length) s.measures.forEach((m) => {
    if (!policyApplies(m.source.indicatorId)) return;
    const have = new Set(m.filters.filter((x) => !x.fixed).map(dimOf));
    m.filters = [...m.filters, ...add.filter((x) => !have.has(dimOf(x))).map((x) => ({ ...structuredClone(x), id: `fo-${m.id}-${dimOf(x)}` }))];
    const own = (m.conversions ?? []).filter((x) => !x.fixed);
    const extra = active.filter((cv) => conversionApplies(cv, m.source.indicatorId) && !own.some((o) => o.factor === (cv.pct ?? 100) / 100))
      .map((cv, i) => ({ label: `${cv.scope.join('、')}按${cv.pct}%计入`, condition: [{ id: `fo-${m.id}-cv${own.length + i}`, field: D('D04-03'), op: 'in' as const, value: [...cv.scope] }], factor: (cv.pct ?? 100) / 100 }));
    if (own.length || extra.length) m.conversions = [...own, ...extra]; else delete m.conversions;
  });
  delete p.visitOk; delete p.excludeCooling; delete p.excludeMonthSurrender; delete p.excludeSplit; delete p.excludeSelf; delete p.excludeMutual;
  delete p.extra; delete p.conversions; delete p.healthPct;
}

/* ---------- 认定时间展开 ---------- */

/** 业绩认定时间 → 指标的时间筛选（带 fixed 标记）；ownBasis：指标口径已自带归属日期时不再追加 */
export function policyFilters(p: PolicyRule, s?: Scheme, ownBasis = false): Condition[] {
  const out: Condition[] = [];
  const node = (id?: string | null) => s?.basic.milestones.find((m) => m.id === id);
  const c = (fixed: string, field: FieldRef, op: Condition['op'], value?: unknown): Condition => ({ id: fid('c'), field, op, value, fixed });
  if (p.basis && !ownBasis) out.push(c('basis', D('D04-27'), 'eq', p.basis));
  policyDeadlines(p).forEach((x) => {
    const v = deadlineValue(node(x.nodeId));
    if (v) out.push(c(x.dimensionId === SIGN_DIM ? 'signBy' : x.dimensionId === RECEIPT_DIM ? 'receiptBy' : `dl-${x.dimensionId}`, D(x.dimensionId), 'lte', v));
  });
  return out;
}

/** 业绩认定时间的文字摘要 */
export function policyText(p: PolicyRule | undefined, s?: Scheme): string {
  if (!p) return '未设置';
  const t: string[] = [];
  const node = (id?: string | null) => s?.basic.milestones.find((m) => m.id === id);
  if (p.basis) t.push(`按${p.basis}归属统计期间`);
  t.push(...policyDateSummary(p, s?.id.startsWith('MR-') ? undefined : s?.participants.objectType));
  policyDeadlines(p).forEach((x) => { const m = node(x.nodeId); if (m) t.push(`${milestoneTime(m)}前${deadlineSubject(x.dimensionId)}`); });
  (p.dates ?? []).forEach((c) => { const d = dimensions.find((x) => x.id === condDim(c)); const v = c.value as unknown; t.push(`${d?.name ?? ''}${c.op === 'between' && Array.isArray(v) ? ` ${v[0] ?? '…'} 至 ${v[1] ?? '…'}` : c.op === 'lte' ? ` 不晚于 ${v ?? '…'}` : c.op === 'gte' ? ` 不早于 ${v ?? '…'}` : ` ${Array.isArray(v) ? v.join('、') : v ?? ''}`}`); });
  return t.join('；') || '未设置';
}

/** 指标是否适用方案的业绩认定时间 */
export const inheritsPolicy = (m: Measure, s: Scheme) => !!s.policy && policyApplies(m.source.indicatorId);

/** 指标自身的口径筛选（不含系统展开的认定时间、时间限定） */
export const ownFilters = (m: Pick<Measure, 'filters'>) => m.filters.filter((c) => !c.fixed);
/** 本处取值的时间限定（取值方式的一部分） */
export const timeLimits = (m: Pick<Measure, 'filters'>) => m.filters.filter((c) => c.fixed === 'time');

/** 把方案的业绩认定时间展开到全部业绩类指标（保留指标自身口径与时间限定） */
export function applyPolicy(s: Scheme) {
  if (s.policy) foldPolicy(s, s.policy);
  s.measures.forEach((m) => {
    const keep = m.filters.filter((c) => !c.fixed || c.fixed === 'time' || c.fixed === 'prod');
    const conv = (m.conversions ?? []).filter((c) => !c.fixed);
    if (conv.length) m.conversions = conv; else delete m.conversions;
    delete m.basis;
    m.filters = inheritsPolicy(m, s) ? [...policyFilters(s.policy!, s, keep.some((c) => !c.fixed && isBasisDim(c))).map((c) => ({ ...c, id: `fx-${m.id}-${c.fixed}` })), ...keep] : keep;
  });
  applyDates(s);
  applyProduct(s);
}

/* ------------------------------------------------------------------ */
/* 产品范围                                                             */
/*   分界线：指标库里的“指标维度”在方案里选，其余筛选（有效性、剔除、折算、去重）在指标里定。 */
/*   保单类维度 = 产品范围：“对象与范围”页设全方案默认，个别指标在引用处单独设置。              */
/* ------------------------------------------------------------------ */

export const dimOfCode = (code?: string) => dimensions.find((d) => !d.retired && !!code && d.enumSource === code && !/推荐人|销售机构/.test(d.name));
/** 认定规则类筛选项（保单是否有效、是否剔除、归属日期）：属于指标口径，不进入保单范围 */
export const QUALITY_DIM_IDS = ['D04-01', 'D04-11', 'D04-12', 'D04-13', 'D04-14', 'D04-15', 'D04-27', 'NEW-05'];
/** 保单范围的常用项：指标库保单类维度（P-xx）对应的筛选项 */
export const PRODUCT_COMMON_IDS: string[] = dimensions.filter((d) => !d.retired && d.group === '保单' && /^P-/.test(d.enumSource ?? '')).map((d) => d.id);
/** 保单范围可用的筛选项：全部保单属性（不含日期与认定规则类） */
export const PRODUCT_DIM_IDS: string[] = [...PRODUCT_COMMON_IDS, ...dimensions.filter((d) => !d.retired && d.group === '保单' && !/^P-/.test(d.enumSource ?? '') && !QUALITY_DIM_IDS.includes(d.id) && d.valueType !== 'date' && d.valueType !== 'dateRange').map((d) => d.id)];
/** 保单状态与剔除保单：与产品、险种同属保单筛选，指标与方案的保单范围均可设置 */
export const RULE_DIM_IDS = ['D04-11', 'D04-12', 'D04-13', 'D04-14', 'D04-15', 'NEW-05'];
const PRODUCT_SET = new Set(PRODUCT_DIM_IDS);
const RULE_SET = new Set(RULE_DIM_IDS);
const condDim = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
/** 产品范围适用的指标：带保单类维度的指标，以及按业绩判定的人力类指标 */
export const productApplies = (indicatorId: string) => {
  const ind = indicators.find((i) => i.id === indicatorId);
  return !!ind && (ind.slices.some((x) => /^P-/.test(x.code ?? '')) || policyApplies(indicatorId));
};
/** 基础指标定义已限定的保单属性（如新单保费的“新单”）：产品范围中的同名限定对该指标不重复生效 */
const builtInProduct = (indicatorId: string) => new Set((indicators.find((i) => i.id === indicatorId)?.slices ?? []).filter((x) => x.role.startsWith('定义内含')).map((x) => dimOfCode(x.code)?.id).filter(Boolean) as string[]);
const filled = (c: Condition) => (Array.isArray(c.value) ? c.value.length > 0 : c.value != null && c.value !== '') || c.op === 'isTrue' || c.op === 'isFalse';
/** 指标在本处生效的产品范围（方案默认或本处单独设置） */
export const productLimits = (m: Pick<Measure, 'filters'>) => m.filters.filter((c) => c.fixed === 'prod');
/** 产品范围的简短文字：只列取值，如“分红险·3年交”；空 = 不限 */
export const productText = (list: Condition[] = []) => list.map((c) => (Array.isArray(c.value) ? (c.value as unknown[]).join('、') : c.value == null || c.value === '' ? '' : String(c.value))).filter(Boolean).join('·') || '不限';

/** 指标自身已限定的保单维度（指标维度取值或对保单属性的限定）：方案的保单范围对这些维度不再生效 */
export const fixedDimsOf = (m: Pick<Measure, 'source' | 'filters'>): string[] => {
  const ind = indicators.find((i) => i.id === m.source.indicatorId);
  const bySlice = (ind?.slices ?? []).filter((x) => x.role.startsWith('可选') && m.source.slices?.[x.dimension]).map((x) => dimOfCode(x.code)?.id).filter((x): x is string => !!x && PRODUCT_SET.has(x));
  return [...new Set([...bySlice, ...m.filters.filter((c) => !c.fixed && (PRODUCT_SET.has(condDim(c)) || RULE_SET.has(condDim(c)))).map(condDim)])];
};
/** 把方案的产品范围展开到适用的指标；本处单独设置的保持不变 */
export function applyProduct(s: Scheme) {
  const scope = (s.productScope ?? []).filter(filled);
  s.measures.forEach((m) => {
    const rest = m.filters.filter((c) => c.fixed !== 'prod');
    if (!productApplies(m.source.indicatorId)) { m.filters = rest; delete m.ownProduct; return; }
    if (m.ownProduct) return;
    const skip = builtInProduct(m.source.indicatorId);
    // 分步版：指标已限定的维度不再叠加；一屏版：方案约束与指标自己的条件同时满足
    if (!(typeof __ONE_PAGE__ !== 'undefined' && __ONE_PAGE__)) fixedDimsOf(m).forEach((id) => skip.add(id));
    m.filters = [...rest, ...scope.filter((c) => !skip.has(condDim(c))).map((c) => ({ ...structuredClone(c), id: `pd-${m.id}-${condDim(c)}`, fixed: 'prod' }))];
  });
  applyConversions(s);
  applyDedupes(s);
  applyMembers(s);
}
/** 可折算的指标：业绩类且适用保单范围 */
const convertible = (indicatorId: string) => !!indicators.find((i) => i.id === indicatorId)?.perf && productApplies(indicatorId);
/**
 * 方案级折算写入各适用指标（fixed 为 'scheme'）：指标口径自带的折算保留在前，方案规定的排在后；
 * 指标自带了相同条件的折算时以指标为准，不重复叠加。
 */
export function applyConversions(s: Scheme) {
  const list = (s.productConversions ?? []).filter((c) => c.label && c.factor !== 1);
  const sig = (c: Condition[]) => JSON.stringify(c.map((x) => [condDim(x), x.op, Array.isArray(x.value) ? [...x.value].map(String).sort() : x.value ?? null]).sort());
  s.measures.forEach((m) => {
    const own = (m.conversions ?? []).filter((c) => c.fixed !== 'scheme');
    const add = convertible(m.source.indicatorId)
      ? list.filter((c) => (!c.measureIds || c.measureIds.includes(m.id)) && !own.some((o) => sig(o.condition) === sig(c.condition))).map((c) => ({ condition: structuredClone(c.condition).map((x, i) => ({ ...x, id: `cv-${m.id}-${c.id}-${i}` })), factor: c.factor, label: c.label, fixed: 'scheme' }))
      : [];
    if (own.length || add.length) m.conversions = [...own, ...add]; else delete m.conversions;
  });
}
export function setProductConversions(s: Scheme, list: NonNullable<Scheme['productConversions']>) {
  if (list.length) s.productConversions = list; else delete s.productConversions;
  applyConversions(s);
}
/**
 * 方案级去重写入各适用业绩指标（fixed 标记在 dedupeRule 外，以 schemeDedupe 记录来源）：
 * 指标口径自带去重时以指标为准，不覆盖；方案去重只写到自身未设去重的指标上。
 */
export function applyDedupes(s: Scheme) {
  const list = (s.productDedupes ?? []).filter((d) => d.rule.key);
  s.measures.forEach((m) => {
    // 指标口径自带的去重（随口径带入）保留；方案去重只写到自身无去重的适用业绩指标
    if (m.dedupeRule || m.dedupe) { delete m.schemeDedupe; return; }
    const hit = convertible(m.source.indicatorId) ? list.find((d) => !d.measureIds || d.measureIds.includes(m.id)) : undefined;
    if (hit) m.schemeDedupe = { rule: structuredClone(hit.rule) }; else delete m.schemeDedupe;
  });
}
export function setProductDedupes(s: Scheme, list: NonNullable<Scheme['productDedupes']>) {
  if (list.length) s.productDedupes = list; else delete s.productDedupes;
  applyDedupes(s);
}
/** 指标自带的人员限定所在字段（人员维度取值或对人员、机构属性的限定） */
export const personDimsOf = (m: Pick<Measure, 'source' | 'filters'>): string[] => {
  const ind = indicators.find((i) => i.id === m.source.indicatorId);
  const isPerson = (id?: string) => { const g = dimensions.find((d) => d.id === id)?.group; return g === '人员' || g === '组织'; };
  const bySlice = (ind?.slices ?? []).filter((x) => x.role.startsWith('可选') && m.source.slices?.[x.dimension]).map((x) => dimOfCode(x.code)?.id).filter((x): x is string => !!x && isPerson(x));
  return [...new Set([...bySlice, ...m.filters.filter((c) => !c.fixed && isPerson(condDim(c))).map(condDim)])];
};

/** 指标只继承自身尚未限定的人员、机构筛选。 */
export function inheritedScopeMembers(measure: Measure, members: Condition[]): Condition[] {
  const own = new Set(personDimsOf(measure));
  return members.filter((condition) => condition.field.kind === 'dimension' && filled(condition) && !own.has(condDim(condition)));
}

export function scopeMemberUseChanges(measure: Measure, before: Condition[], after: Condition[]): boolean {
  return JSON.stringify(condSet(inheritedScopeMembers(measure, before))) !== JSON.stringify(condSet(inheritedScopeMembers(measure, after)));
}

/**
 * 统计范围的人员筛选（“对象与范围 · 人员筛选”中按统计范围分设）：展开到选用该范围的指标（fixed: 'scope'），不入口径；
 * 指标自带的同一字段以指标为准。“本人”范围的人员筛选即参加条件，不在此展开。
 */
export function applyMembers(s: Scheme) {
  s.measures.forEach((m) => {
    const rest = m.filters.filter((c) => c.fixed !== 'scope');
    const sc = m.scopeId && m.scopeId !== 'self' ? s.participants.scopes.find((x) => x.id === m.scopeId) : undefined;
    m.filters = [...rest, ...inheritedScopeMembers(m, sc?.members ?? []).map((c) => ({ ...structuredClone(c), id: `ms-${m.id}-${condDim(c)}`, fixed: 'scope' }))];
  });
}
/** 写入某个统计范围的人员筛选并展开 */
export function setScopeMembers(s: Scheme, scopeId: string, list: Condition[]) {
  const sc = s.participants.scopes.find((x) => x.id === scopeId);
  if (!sc || sc.id === 'self') return;
  if (list.length) sc.members = list.map((c) => ({ ...c, fixed: undefined })); else delete sc.members;
  applyMembers(s);
}
/** 暂停使用报送名单时保留录入内容，切回后可继续填写。 */
export function setPopulationMode(s: Scheme, mode: Scheme['participants']['population']['mode']) {
  const current = s.participants.population;
  if (mode === current.mode) return;
  s.participants.population = current.mode === 'list'
    ? { mode: 'rule', savedList: current }
    : current.savedList ?? { mode: 'list', listName: '', dataStatus: 'import' };
}
/** 写入方案的产品范围并展开 */
export function setProductScope(s: Scheme, list: Condition[]) {
  if (list.length) s.productScope = list.map((c) => ({ ...c, fixed: undefined })); else delete s.productScope;
  applyProduct(s);
}
/**
 * 旧结构归并：写在指标口径里的保单类维度（指标维度取值、对产品/险种等的筛选）移为产品范围。
 * 方案内全部适用指标的产品限定一致时上收为方案的产品范围，否则保留为各指标本处单独设置。
 */
export function liftProduct(s: Scheme) {
  const backup = structuredClone(s.measures);
  const apps = s.measures.filter((m) => productApplies(m.source.indicatorId));
  apps.forEach((m) => {
    const ind = indicators.find((i) => i.id === m.source.indicatorId);
    const moved: Condition[] = [];
    const slices = { ...m.source.slices };
    (ind?.slices ?? []).forEach((x) => {
      const d = dimOfCode(x.code); const v = slices[x.dimension];
      if (!d || !PRODUCT_SET.has(d.id) || !v || !x.role.startsWith('可选')) return;
      moved.push({ id: `pd-${m.id}-${d.id}`, field: { kind: 'dimension', dimensionId: d.id }, op: 'in', value: v.split('、').filter(Boolean), fixed: 'prod' });
      delete slices[x.dimension];
    });
    const rest = m.filters.filter((c) => {
      if (c.fixed || !PRODUCT_SET.has(condDim(c)) || moved.some((y) => condDim(y) === condDim(c))) return true;
      moved.push({ ...c, id: `pd-${m.id}-${condDim(c)}`, fixed: 'prod' });
      return false;
    });
    if (!moved.length) return;
    m.source = { ...m.source, slices }; m.filters = [...rest, ...moved]; m.ownProduct = true;
  });
  const sig = (m: Measure) => JSON.stringify(productLimits(m).map((c) => [condDim(c), c.op, Array.isArray(c.value) ? [...c.value].sort() : c.value]).sort());
  const perf = apps.filter((m) => policyApplies(m.source.indicatorId));
  if (!s.productScope && perf.length && perf.every((m) => m.ownProduct) && new Set(perf.map(sig)).size === 1 && apps.every((m) => !m.ownProduct || sig(m) === sig(perf[0]))) {
    s.productScope = productLimits(perf[0]).map((c) => ({ ...structuredClone(c), id: `ps-${condDim(c)}`, fixed: undefined }));
    apps.forEach((m) => { delete m.ownProduct; });
  } else if (apps.some((m) => m.ownProduct)) {
    s.measures = backup; // 各指标限定不一致：属于指标自身的维度，留在指标里
  }
  applyProduct(s);
}

/* ------------------------------------------------------------------ */
/* 日期要求：全方案一份（业绩认定），个别指标在引用处单独设置           */
/* ------------------------------------------------------------------ */
export function applyDates(s: Scheme) {
  const dates = (s.policy?.dates ?? []).filter(filled);
  s.measures.forEach((m) => {
    if (m.ownTime) return;
    const rest = m.filters.filter((c) => c.fixed !== 'time');
    m.filters = policyApplies(m.source.indicatorId) ? [...rest, ...dates.map((c, i) => ({ ...structuredClone(c), id: `tm-${m.id}-${i}`, fixed: 'time' }))] : rest;
  });
}
const usedByReward = (s: Scheme, id: string) => JSON.stringify(s.rewards).includes(`"measureId":"${id}"`);
/**
 * 旧结构归并：写在各指标取值上的日期要求。奖励项所用的业绩类指标日期要求一致时上收为方案的业绩认定，
 * 其余不一致的保留为本处单独设置。
 */
export function liftDates(s: Scheme) {
  s.measures.forEach((m) => { if (timeLimits(m).length) m.ownTime = true; else delete m.ownTime; });
  const sig = (m: Measure) => JSON.stringify(timeLimits(m).map(condSig).sort());
  const apps = s.measures.filter((m) => policyApplies(m.source.indicatorId));
  const inReward = apps.filter((m) => usedByReward(s, m.id));
  const used = inReward.length ? inReward : apps;
  if (!s.policy?.dates?.length && used.length && used.every((m) => m.ownTime) && new Set(used.map(sig)).size === 1) {
    const k = sig(used[0]);
    // 与回单录入截止相同的回单日期要求不重复保留
    const receipt = deadlineValue(s.basic.milestones.find((n) => n.id === s.policy?.receiptNode));
    const dates = timeLimits(used[0]).filter((c) => !(receipt && condDim(c) === 'D04-21' && c.op === 'lte' && c.value === receipt)).map((c, i) => ({ ...structuredClone(c), id: `pt-${i}`, fixed: undefined }));
    s.policy = { ...(s.policy ?? { basis: null }), ...(dates.length ? { dates } : {}) };
    apps.forEach((m) => { if (m.ownTime && sig(m) === k) delete m.ownTime; });
  }
  s.measures.forEach((m) => { if (m.ownTime && !timeLimits(m).length) delete m.ownTime; });
  applyDates(s);
}
const rangeOf = (p: PeriodSpec | undefined, s: Scheme): string | null => {
  if (!p) return null;
  const r = p.mode === 'scheme' ? [s.basic.periodStart, s.basic.periodEnd] : p.mode === 'fixed' ? [p.start, p.end]
    : p.mode === 'milestone' ? (() => { const n = s.basic.milestones.find((x) => x.id === p.milestoneId); return n ? [n.start, n.end] : null; })() : null;
  return r && r[0] && r[1] ? `${r[0]}~${r[1]}` : null;
};

/** 比较同一统计周期时，固定日期和命名期间按生效日期识别。 */
export function rewardPeriodKey(scheme: Scheme, reward: RewardItem): string {
  const period = reward.period;
  const dates = rangeOf(period, scheme);
  const periodKey = dates ?? (period.mode === 'multi'
    ? period.periods.map(({ start, end }) => [start, end]) : periodDefinition(period));
  const cycle = reward.periodic?.periods;
  const cycleKey = cycle?.mode === 'relative'
    ? { ...cycle, firstSegments: cycle.firstSegments?.map(({ anchorDayFrom, anchorDayTo, endOffsetMonths }) => [anchorDayFrom, anchorDayTo, endOffsetMonths]) }
    : cycle;
  return JSON.stringify(sortKeys([periodKey, cycleKey]));
}

export function rewardUsesSchemePeriod(s: Scheme, r: RewardItem): boolean {
  if (r.periodic) return false;
  if (r.period.mode === 'scheme') return true;
  const rewardRange = rangeOf(r.period, s);
  return rewardRange !== null && rewardRange === rangeOf({ mode: 'scheme' }, s);
}

/** 切换逐期方式时保留另一种设置，当前条件仍由同一奖励项使用。 */
export function switchRewardPeriodMode(scheme: Scheme, rewardId: string, mode: PeriodicSpec['periods']['mode']) {
  const current = scheme.rewards.find((reward) => reward.id === rewardId)?.periodic;
  if (!current || current.periods.mode === mode) return;
  const drafts = scheme.rewardPeriodModeDrafts ??= {};
  const saved = drafts[rewardId];
  drafts[rewardId] = current.periods;
  current.periods = saved?.mode === mode ? saved : mode === 'calendar'
    ? { mode: 'calendar', unit: 'month' }
    : { mode: 'relative', anchorDimensionId: 'D05-03', count: 0, unit: 'month' };
}
/** 指标单独设置的统计期间是否与它各使用位置的默认期间完全相同（奖励项内 = 奖励项统计期间；其他位置 = 方案期间） */
export function samePeriodAsUse(s: Scheme, m: Measure, rewardIds: string[]): boolean {
  const own = rangeOf(m.period, s);
  if (!own) return false;
  if (s.rewards.some(r => r.periodic && rewardIds.includes(r.id))) return false;
  const elsewhere = !rewardIds.length || JSON.stringify([s.participants, s.settlement]).includes(`"measureId":"${m.id}"`);
  const uses = [...s.rewards.filter((r) => rewardIds.includes(r.id)).map((r) => rangeOf(r.period, s)), ...(elsewhere ? [rangeOf({ mode: 'scheme' } as PeriodSpec, s)] : [])];
  return uses.every((u) => u === own);
}
/** 与使用位置相同、无需单独设置的统计期间：返回可以去掉单独期间的指标 */
export function redundantPeriods(s: Scheme, same: (m: Measure, rewardIds: string[]) => boolean): Measure[] {
  return s.measures.filter((m) => {
    if (!m.period) return false;
    const rids = s.rewards.filter((r) => JSON.stringify(r).includes(`"measureId":"${m.id}"`)).map((r) => r.id);
    if (!same(m, rids)) return false;
    const k = caliberKey(m); const tk = takeKey({ ...m, period: undefined });
    return !s.measures.some((x) => x.id !== m.id && caliberKey(x) === k && takeKey(x) === tk);
  });
}

/**
 * 旧结构归并：人力、人数、组织类指标口径中的人员维度（指标维度取值、人员筛选）移到统计范围的“只统计其中部分人员”。
 */
export function liftPerson(s: Scheme) {
  s.measures.forEach((m) => {
    const ind = indicators.find((i) => i.id === m.source.indicatorId);
    if (!ind || ind.perf) return;
    const moved: Condition[] = [];
    const slices = { ...m.source.slices };
    ind.slices.forEach((x) => {
      const d = dimensions.find((y) => !y.retired && !!x.code && y.enumSource === x.code && y.group !== '保单' && !/推荐人|销售机构/.test(y.name)); const v = slices[x.dimension];
      if (!d || !v || !x.role.startsWith('可选')) return;
      moved.push({ id: `mb-${d.id}`, field: { kind: 'dimension', dimensionId: d.id }, op: 'in', value: v.split('、').filter(Boolean) });
      delete slices[x.dimension];
    });
    const rest = m.filters.filter((c) => {
      const g = dimensions.find((d) => d.id === condDim(c))?.group;
      if (c.fixed || (g !== '人员' && g !== '组织') || moved.some((y) => condDim(y) === condDim(c))) return true;
      moved.push({ ...c, id: `mb-${condDim(c)}` });
      return false;
    });
    if (!moved.length) return;
    const cur = scopeOf(s, m.scopeId) ?? { id: SELF_SCOPE, relation: 'self' as ScopeRelation };
    const members = [...(cur.members ?? []).filter((c) => !moved.some((y) => condDim(y) === condDim(c))), ...moved];
    const key = (list: Condition[]) => JSON.stringify(list.map(condSig).sort());
    let hit = s.participants.scopes.find((x) => x.relation === cur.relation && x.level === cur.level
      && scopeMember(x) === scopeMember(cur) && x.memberListName === cur.memberListName
      && scopeAttributionKey(x) === scopeAttributionKey(cur) && key(x.members ?? []) === key(members));
    if (!hit) {
      let id = `${cur.relation}-p`; for (let k = 2; s.participants.scopes.some((x) => x.id === id); k++) id = `${cur.relation}-p${k}`;
      hit = { ...cur, id, members };
      s.participants.scopes.push(hit);
    }
    m.source = { ...m.source, slices }; m.filters = rest; m.scopeId = hit.id;
  });
}

/* ------------------------------------------------------------------ */
/* 统计期间（方案公共配置）：默认方案期间，另可登记多条                 */
/* ------------------------------------------------------------------ */
function periodDefinition({ registryId, ...definition }: PeriodSpec): PeriodSpec {
  return definition;
}

export const periodSig = (p: PeriodSpec | undefined) => JSON.stringify(sortKeys(p ? periodDefinition(p) : { mode: 'scheme' }));
type StatPeriodEntry = NonNullable<Scheme['statPeriods']>[number];

export function registeredPeriod(s: Scheme, period: PeriodSpec | undefined): StatPeriodEntry | undefined {
  if (!period || period.mode === 'scheme' || period.registryId === null) return;
  const entries = s.statPeriods ?? [];
  if (period.registryId) return entries.find((entry) => entry.id === period.registryId);
  const matching = entries.filter((entry) => periodSig(entry.spec) === periodSig(period));
  if (matching.length === 1) return matching[0];
}

export const periodFromEntry = (entry: StatPeriodEntry): PeriodSpec => ({
  ...structuredClone(entry.spec), registryId: entry.id,
});

/** 旧结构归并：把奖励项、指标上用到的非方案期间登记为方案的统计期间 */
export function liftPeriods(s: Scheme) {
  const list = [...(s.statPeriods ?? [])];
  const add = (p: PeriodSpec | undefined) => {
    if (!p || p.mode === 'scheme' || p.registryId !== undefined || list.some((x) => periodSig(x.spec) === periodSig(p))) return;
    let id = `sp${list.length + 1}`;
    while (list.some((x) => x.id === id)) id += 'x';
    list.push({ id, spec: structuredClone(p) });
  };
  s.rewards.forEach((r) => add(r.period));
  s.measures.forEach((m) => add(m.period));
  if (list.length) s.statPeriods = list; else delete s.statPeriods;
}
/** 分开返回现行和暂存的统计期间引用。 */
export function periodUsers(s: Scheme, spec: PeriodSpec, entryId?: string) {
  const signature = periodSig(spec);
  const usesPeriod = ({ period }: { period?: PeriodSpec }) => !!period &&
    (entryId ? registeredPeriod(s, period)?.id === entryId : periodSig(period) === signature);
  return {
    rewards: s.rewards.filter(usesPeriod),
    measures: s.measures.filter(usesPeriod),
    savedMeasures: Object.values(savedObjectScopeDraft(s)?.measuresByObject ?? {}).flat().filter(usesPeriod),
    installmentRewards: spec.mode === 'milestone' ? installmentNodeRewards(s, spec.milestoneId) : [],
  };
}

/** 期间编辑前保留旧引用的归属。无法唯一匹配的旧取值保留为独立期间。 */
function preservePeriodLinks(s: Scheme, spec: PeriodSpec) {
  const users = periodUsers(s, spec);
  [...users.rewards, ...users.measures, ...users.savedMeasures].forEach((owner) => {
    const period = owner.period;
    if (period && period.registryId === undefined) {
      owner.period = { ...period, registryId: registeredPeriod(s, period)?.id ?? null };
    }
  });
}

/**
 * 登记一个统计期间并返回可直接选用的期间（带登记 id）。
 * 在奖励项、指标等使用位置就地新增时调用；登记结果与“对象与范围 · 统计期间”是同一份。
 */
export type NewStatPeriod = { kind: 'range'; name: string; start: string | null; end: string | null; follow?: 'lastYear' | 'ytd' } | { kind: 'spec'; spec: PeriodSpec };
/** 随方案期间变化的区间的起止日期 */
export function followRange(s: Scheme, follow: 'lastYear' | 'ytd'): [string | null, string | null] {
  const { periodStart: a, periodEnd: b } = s.basic;
  if (!a || !b) return [null, null];
  const shift = (d: string) => { const y = Number(d.slice(0, 4)) - 1; const rest = d.slice(4) === '-02-29' ? '-02-28' : d.slice(4); return `${y}${rest}`; };
  return follow === 'lastYear' ? [shift(a), shift(b)] : [`${b.slice(0, 4)}-01-01`, b];
}
/** 统计期间的起止日期（能确定时）：方案期间、指定日期、业务节点；个人考核期等无法确定时返回 null */
export function periodDates(s: Scheme, spec: PeriodSpec | undefined): [string, string] | null {
  const p = spec ?? { mode: 'scheme' as const };
  if (p.mode === 'scheme') return s.basic.periodStart && s.basic.periodEnd ? [s.basic.periodStart, s.basic.periodEnd] : null;
  if (p.mode === 'fixed') return p.start && p.end ? [p.start, p.end] : null;
  if (p.mode === 'milestone') { const m = s.basic.milestones.find((x) => x.id === p.milestoneId); return m?.start && m.end ? [m.start, m.end] : null; }
  return null;
}
/** 统计期间是否由完整自然月组成且跨越一个月以上（月均的适用条件）；无法确定起止时视为适用 */
export function wholeMonths(s: Scheme, spec: PeriodSpec | undefined): boolean {
  const d = periodDates(s, spec);
  if (!d) return true;
  const [a, b] = d;
  const last = new Date(Number(b.slice(0, 4)), Number(b.slice(5, 7)), 0).getDate();
  return a.slice(8, 10) === '01' && Number(b.slice(8, 10)) === last && a.slice(0, 7) !== b.slice(0, 7);
}
/** 方案期间修改后，同步“上年同期”“本年累计”的起止日期 */
export function syncFollowPeriods(s: Scheme) {
  s.basic.milestones.forEach((m) => {
    if (!m.follow) return;
    const [start, end] = followRange(s, m.follow);
    if (start && end && (m.start !== start || m.end !== end)) { m.start = start; m.end = end; }
  });
}
export function addStatPeriod(s: Scheme, input: NewStatPeriod): PeriodSpec {
  const spec: PeriodSpec = input.kind === 'range'
    ? { mode: 'milestone', milestoneId: addMilestone(s, { name: input.name.trim(), kind: 'range', start: input.start, end: input.end, ...(input.follow ? { follow: input.follow } : {}) }) }
    : structuredClone(input.spec);
  const list = s.statPeriods ?? (s.statPeriods = []);
  let id = `sp${list.length + 1}`; while (list.some((y) => y.id === id)) id += 'x';
  list.push({ id, spec });
  return periodFromEntry({ id, spec });
}

/** 修改登记的统计期间：选用它的奖励项、指标同步 */
export function setStatPeriod(s: Scheme, id: string, spec: PeriodSpec) {
  const item = s.statPeriods?.find((x) => x.id === id);
  if (!item) return;
  if (item.spec.mode === 'milestone' && (spec.mode !== 'milestone' || spec.milestoneId !== item.spec.milestoneId)
      && periodUsers(s, item.spec, id).installmentRewards.length) return;
  const currentSignature = periodSig(item.spec);
  const nextSignature = periodSig(spec);
  const nextHasTwin = s.statPeriods?.some((entry) => entry.id !== id && periodSig(entry.spec) === nextSignature);
  if (s.statPeriods?.some((entry) => entry.id !== id && periodSig(entry.spec) === currentSignature)) {
    preservePeriodLinks(s, item.spec);
  }
  if (nextHasTwin) preservePeriodLinks(s, spec);
  const u = periodUsers(s, item.spec, id);
  const updatePeriod = (period: PeriodSpec | undefined) => period?.registryId || nextHasTwin
    ? periodFromEntry({ id, spec }) : structuredClone(spec);
  u.rewards.forEach((r) => { r.period = updatePeriod(r.period); });
  [...u.measures, ...u.savedMeasures].forEach((m) => { m.period = updatePeriod(m.period); });
  item.spec = spec;
}
/** 删除登记的统计期间：选用它的奖励项回到方案期间，指标回到跟随使用位置 */
export function removeStatPeriod(s: Scheme, id: string) {
  const item = s.statPeriods?.find((x) => x.id === id);
  if (!item) return;
  const u = periodUsers(s, item.spec, id);
  if (u.savedMeasures.length || u.installmentRewards.length) return;
  if (s.statPeriods?.some((entry) => entry.id !== id && periodSig(entry.spec) === periodSig(item.spec))) {
    preservePeriodLinks(s, item.spec);
  }
  u.rewards.forEach((r) => { r.period = { mode: 'scheme' }; });
  u.measures.forEach((m) => { delete m.period; });
  s.statPeriods = s.statPeriods!.filter((x) => x.id !== id);
  if (!s.statPeriods.length) delete s.statPeriods;
}

/**
 * 旧结构归并：统计范围上的“被统计对象条件”移到选用该范围的指标的人员维度（成为指标口径的一部分），
 * 指标改用同一归集关系、不带条件的范围；带条件的范围随之取消。
 */
export function sinkMembers(s: Scheme) {
  const withMembers = s.participants.scopes.filter((x) => x.members?.length);
  if (!withMembers.length) return;
  withMembers.forEach((sc) => {
    // 已有同一归集关系的普通范围时并入；没有时原范围保留（去掉条件），标识不变
    const twin = sc.relation === 'self' ? SELF_SCOPE : s.participants.scopes.find((x) => x !== sc && x.relation === sc.relation && (x.level ?? null) === (sc.level ?? null) && !x.members?.length)?.id;
    const plain = twin ?? sc.id;
    s.measures.filter((m) => m.scopeId === sc.id).forEach((m) => {
      const add = sc.members!.filter((c) => c.field.kind === 'dimension' && !m.filters.some((y) => !y.fixed && condDim(y) === condDim(c)));
      m.filters = [...m.filters, ...add.map((c) => ({ ...structuredClone(c), id: `mb-${m.id}-${condDim(c)}`, fixed: undefined }))];
      m.scopeId = plain;
    });
    if (twin) sc.relation = '__drop' as never; else delete sc.members;
  });
  s.participants.scopes = s.participants.scopes.filter((x) => (x.relation as string) !== '__drop');
}

/** 写入业绩认定时间并展开 */
export function setPolicy(s: Scheme, p: PolicyRule | undefined) {
  s.policy = p;
  applyPolicy(s);
}

/* ------------------------------------------------------------------ */
/* 口径与取值方式                                                       */
/* ------------------------------------------------------------------ */

const sortKeys = (v: unknown): unknown => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v);
/** 条件签名：多选取值不分先后 */
const condSig = (c: Condition) => ({ f: c.field, o: c.op, v: Array.isArray(c.value) && c.op !== 'between' ? [...c.value].map((x) => JSON.stringify(x)).sort() : c.value ?? null, b: c.bounds ?? null });
/** 一组“全部满足”的条件：不分先后 */
const condSet = (list: Condition[]) => list.map((c) => JSON.stringify(sortKeys(condSig(c)))).sort();

/** 指标维度签名：未选（空）不计；多选取值不分先后 */
const sliceSig = (sl: Record<string, string>) => Object.fromEntries(Object.entries(sl).filter(([, v]) => v && v !== '不限').map(([k, v]) => [k, v.split('、').filter(Boolean).sort().join('、')]));
/**
 * 指标维度与筛选项是同一套字典：同一限定写成“常用筛选（指标维度）”或“添加的筛选项”应视为同一口径。
 * 查重前把等价的筛选项（取值来源相同、包含于、指标维度未选）归并为指标维度取值。
 */
function unifySlices(m: Pick<Measure, 'source' | 'filters'>): { slices: Record<string, string>; filters: Condition[] } {
  const ind = indicators.find((i) => i.id === m.source.indicatorId);
  const slices = { ...m.source.slices };
  const filters = ownFilters(m).filter((c) => {
    if (c.field.kind !== 'dimension' || (c.op !== 'in' && c.op !== 'eq')) return true;
    const id = c.field.dimensionId;
    const d = dimensions.find((x) => x.id === id);
    const sl = d?.enumSource ? ind?.slices.find((x) => x.code === d.enumSource && x.role.startsWith('可选')) : undefined;
    const vals = (Array.isArray(c.value) ? c.value : c.value == null ? [] : [c.value]).map(String);
    if (!sl || slices[sl.dimension] || !vals.length || (!sl.multi && vals.length > 1) || /推荐人|销售机构/.test(d?.name ?? '')) return true;
    slices[sl.dimension] = [...vals].sort().join('、');
    return false;
  });
  return { slices, filters };
}
/** 口径签名：指标、指标维度、参数、筛选项、折算、去重；不含统计范围、统计期间与时间限定、适用渠道 */
export const caliberKey = (m: Pick<Measure, 'source' | 'filters' | 'conversions' | 'dedupe'>) => { const n = unifySlices(m); return JSON.stringify(sortKeys({
  i: m.source.indicatorId, sl: sliceSig(n.slices), p: m.source.params ?? {}, ...(m.source.common ? { cm: m.source.common.id } : {}), ...(m.source.formula ? { fx: normalizeFormula(m.source.formula), fr: m.source.formulaRefs ?? {}, ...(Object.keys(m.source.formulaRefVersions ?? {}).length ? { fv:m.source.formulaRefVersions } : {}), ...(Object.keys(m.source.formulaCommonDefs ?? {}).length ? { fc:m.source.formulaCommonDefs } : {}) } : {}),
  ...(m.source.entryGates?.length ? { gates: [...new Set(m.source.entryGates.map(g => JSON.stringify([g.indicatorId, g.op, g.value, ...(g.reference ? [g.reference.version ?? g.reference.commonDef] : []), ...(g.conversions?.some(c => c.factor !== 1) ? [g.conversions.filter(c => c.condition.length || c.factor !== 1).map(c => [condSet(c.condition), c.factor])] : [])])))].sort() } : {}),
  ...(m.source.groupScope ? { groupScope: m.source.groupScope } : {}),
  ...(m.source.countOf ? { cnt: [m.source.countOf.kind, m.source.countOf.op, m.source.countOf.value, m.source.countOf.unit ?? '', m.source.countOf.streak ?? '', m.source.countOf.objectUnit ?? ''] } : {}),
  f: condSet(n.filters),
  c: (m.conversions ?? []).filter((x) => !('fixed' in x && x.fixed)).map((x) => JSON.stringify({ f: x.factor, c: condSet(x.condition) })), d: (m.dedupe ?? '').trim(),
})); };

/** 取值方式：选用的统计范围、统计期间、时间限定 */
export const takeOf = (m: Pick<Measure, 'scopeId' | 'period' | 'filters' | 'ownProduct' | 'ownTime'> & Pick<Partial<Measure>, 'statMode' | 'countFrom' | 'periodAgg'>) => ({ ...(m.statMode ? { mode: m.statMode } : {}), ...(m.periodAgg ? { agg: m.periodAgg } : {}), ...(m.countFrom ? { from: m.countFrom } : {}), scope: m.scopeId, period: m.period ?? null, times: m.ownTime ? timeLimits(m).map(condSig) : null, prod: m.ownProduct ? productLimits(m).map(condSig) : null });
export const takeKey = (m: Pick<Measure, 'scopeId' | 'period' | 'filters' | 'ownProduct' | 'ownTime'> & Pick<Partial<Measure>, 'statMode' | 'countFrom' | 'periodAgg'>) => JSON.stringify(sortKeys(takeOf(m)));

/** 同口径的全部指标（含自身） */
export const sameCaliber = (s: Scheme, m: Measure) => { const k = caliberKey(m); return s.measures.filter((x) => caliberKey(x) === k); };

/** 方案内的口径清单：同口径只列一项（取第一项为代表） */
export function caliberList(s: Scheme): { key: string; rep: Measure; members: Measure[] }[] {
  const map = new Map<string, Measure[]>();
  s.measures.forEach((m) => { const k = caliberKey(m); map.set(k, [...(map.get(k) ?? []), m]); });
  return [...map.entries()].map(([key, members]) => ({ key, rep: members[0], members }));
}

/** 取值方式；newScope：选用尚未登记的归集关系，先在“对象与范围”的统计范围中登记再选用 */
export interface Take { /** 统计方式：null = 合计；不传 = 保持不变 */ statMode?: Measure['statMode'] | null; scopeId?: string; newScope?: Pick<StatScope, 'relation' | 'level' | 'member'>; /** 统计方式（累计/期末/月均）：null = 按指标性质默认；不传 = 保持不变 */ periodAgg?: Measure['periodAgg'] | null; period?: PeriodSpec | null; /** 日期要求：数组 = 本处单独设置；null = 按方案的业绩认定；不传 = 保持不变 */ times?: Condition[] | null; /** 保单范围：数组 = 本处单独设置（空数组为不限）；null = 跟随方案；不传 = 保持不变 */ product?: Condition[] | null; /** 达标次数类指标的起算月份：null = 方案期间起点；不传 = 保持不变 */ countFrom?: string | null }

/**
 * 取得“与 baseId 同口径、取值方式为 take”的指标 id；不存在时新建（复制口径，改取值方式）。
 * 用于：使用位置改选统计范围、统计期间；引用指标时按使用位置的默认取值落到具体指标。
 */
export function ensureVariant(s: Scheme, baseId: string, take: Take): string {
  const base = s.measures.find((m) => m.id === baseId);
  if (!base) return baseId;
  const scopeId = take.newScope ? addScope(s, take.newScope.relation, take.newScope.level, take.newScope.member) : take.scopeId ?? base.scopeId;
  const ownT = take.times === undefined ? !!base.ownTime : take.times !== null;
  const times = (take.times === undefined ? (ownT ? timeLimits(base) : []) : take.times ?? []).map((c) => ({ ...c, fixed: 'time' }));
  const own = take.product === undefined ? !!base.ownProduct : take.product !== null;
  const prod = (take.product === undefined ? (own ? productLimits(base) : []) : take.product ?? []).map((c) => ({ ...c, fixed: 'prod' }));
  const statMode = take.statMode === undefined ? (scopeId === base.scopeId ? base.statMode : undefined) : take.statMode ?? undefined;
  const countFrom = take.countFrom === undefined ? base.countFrom ?? undefined : take.countFrom ?? undefined;
  const periodAgg = take.periodAgg === undefined ? base.periodAgg ?? undefined : take.periodAgg ?? undefined;
  const want: Pick<Measure, 'scopeId' | 'period' | 'filters' | 'ownProduct' | 'ownTime'> & Pick<Partial<Measure>, 'statMode' | 'countFrom' | 'periodAgg'> = { statMode, countFrom, periodAgg, scopeId, period: take.period === undefined ? base.period : take.period ?? undefined, filters: [...times, ...prod], ownProduct: own || undefined, ownTime: ownT || undefined };
  const k = caliberKey(base);
  const hit = s.measures.find((m) => caliberKey(m) === k && takeKey(m) === takeKey(want));
  if (hit) return hit.id;
  let id = `${baseId}_${s.measures.length + 1}`;
  while (schemeMeasureIdUsed(s, id)) id = `${id}x`;
  const copy: Measure = { ...structuredClone(base), id, scopeId, filters: [...base.filters.filter((c) => c.fixed !== 'time' && c.fixed !== 'prod').map((c) => structuredClone(c)), ...structuredClone(times), ...structuredClone(prod).map((c) => ({ ...c, id: `pd-${id}-${condDim(c)}` }))] };
  if (want.period) copy.period = want.period; else delete copy.period;
  if (statMode) copy.statMode = statMode; else delete copy.statMode;
  if (countFrom) copy.countFrom = countFrom; else delete copy.countFrom;
  if (periodAgg) copy.periodAgg = periodAgg; else delete copy.periodAgg;
  if (own) copy.ownProduct = true; else delete copy.ownProduct;
  if (ownT) copy.ownTime = true; else delete copy.ownTime;
  s.measures.push(copy);
  if (!ownT) applyDates(s);
  if (!own) applyProduct(s);
  applyMembers(s);
  return id;
}

/* ------------------------------------------------------------------ */
/* 统计范围（归集关系）                                                 */
/* ------------------------------------------------------------------ */

export const SELF_SCOPE = 'self';
type ObjectType = Scheme['participants']['objectType'];

/**
 * 统计对象（归集关系）字典，口径见《统计范围与统计方式专项规范》第三章。
 *   label 页面名称；desc 一句话说明；forType 适用的对象类型（判定已有设置是否有效）；
 *   offer 新选择框中列示的对象类型（抽样无依据的关系不再列示，已有设置照常回显与计算）；
 *   levels 可选层级；canMember 可选成员范围（全体成员 / 主管本人 / 不含主管本人）。
 */
export const SCOPE_RELATIONS: { value: ScopeRelation; label: string; desc: string; forType: ObjectType[]; offer: ObjectType[]; levels?: string[]; canMember?: boolean; canExcludeSelf?: boolean }[] = [
  { value: 'self', label: '本人', desc: '对象自己名下的业务', forType: ['person', 'org'], offer: ['person', 'org'] },
  { value: 'ownTeam', label: '所在团队', desc: '对象所在的团队；对主管即其直辖组、直辖部', forType: ['person'], offer: ['person'], canMember: true, canExcludeSelf: true, levels: ['营业组', '营业部', '营业区', '网点'] },
  { value: 'ownOrg', label: '所在机构', desc: '对象所在的机构', forType: ['person', 'org'], offer: ['person'], canMember: true, levels: ['支公司', '中支', '分公司'] },
  { value: 'team', label: '所辖团队', desc: '主管管理的全部团队，含直辖团队与育成团队', forType: ['person'], offer: ['person'], canMember: true, canExcludeSelf: true },
  { value: 'outlet', label: '所辖网点', desc: '本人负责维护的银行网点', forType: ['person'], offer: ['person'] },
  { value: 'directRecruit', label: '直接增员', desc: '由本人直接推荐入司的人员', forType: ['person'], offer: ['person'] },
  { value: 'bredTeam', label: '育成团队', desc: '由本人团队分出并已独立的团队', forType: ['person'], offer: ['person'], canMember: true },
  { value: 'eventOutlet', label: '本场活动归属网点', desc: '按活动记录登记的归属网点', forType: ['person', 'org'], offer: ['person'] },
  { value: 'subOrg', label: '下辖机构', desc: '本机构的下级机构', forType: ['person', 'org'], offer: ['org'] },
  { value: 'subTeam', label: '下辖团队', desc: '本机构下辖的营业区、营业部或营业组', forType: ['org'], offer: ['org'], canMember: true, levels: ['营业区', '营业部', '营业组'] },
  { value: 'subOutlet', label: '下辖网点', desc: '本机构下辖的银行网点', forType: ['org'], offer: ['org'] },
  { value: 'system', label: '全系统', desc: '全系统合计，常用于整体增长、折比发放', forType: ['person', 'org'], offer: ['org'] },
  /* 以下为已有设置的回显：新选择框不再列示 */
  { value: 'directGroup', label: '直辖组', desc: '主管直接管理的营业组（新设置请选“所在团队 · 营业组”）', forType: ['person'], offer: [], canMember: true, canExcludeSelf: true },
  { value: 'allRecruit', label: '直接及间接增员', desc: '本人直接推荐的人员及其再推荐的人员', forType: ['person'], offer: [] },
];
const relationOf = (r: ScopeRelation) => SCOPE_RELATIONS.find((x) => x.value === r);

/** 统计对象分组（本人、本机构不分组）。“往上”“往下”只是沟通用语，不出现在系统中。 */
export const SCOPE_GROUPS: Record<ObjectType, string[]> = { person: ['', '所在', '所辖', '增员关系', '育成关系', '活动'], org: ['', '下辖', '全系统'] };
export const scopeGroupOf = (r: ScopeRelation): string => (
  r === 'self' ? '' : r === 'system' ? '全系统' : r === 'directRecruit' || r === 'allRecruit' ? '增员关系' : r === 'bredTeam' ? '育成关系'
    : r === 'ownTeam' || r === 'ownOrg' || r === 'directGroup' ? '所在' : r === 'team' || r === 'outlet' ? '所辖' : r === 'eventOutlet' ? '活动' : '下辖');

/** 成员范围：旧数据 excludeSelf=true 读作“不含主管本人” */
export const scopeMember = (sc: Pick<StatScope, 'member' | 'excludeSelf'> | undefined): StatScope['member'] => sc?.member ?? (sc?.excludeSelf ? 'exceptLeader' : undefined);
export const MEMBER_OPTIONS: { value: 'all' | NonNullable<StatScope['member']>; label: string }[] = [
  { value: 'all', label: '全体成员' }, { value: 'leader', label: '主管本人' }, { value: 'exceptLeader', label: '不含主管本人' },
];
export const memberText = (member: StatScope['member']) => member === 'leader' ? '主管本人' : member === 'exceptLeader' ? '不含主管本人' : '';
/** 可选成员范围的统计对象（机构对象的“本机构”也可选） */
export const canPickMember = (sc: Pick<StatScope, 'relation'> | undefined, objectType: ObjectType) => !!sc && (sc.relation === 'self' ? objectType === 'org' : !!relationOf(sc.relation)?.canMember);
/** 层级选项：“网点”只在银代、财富渠道列示 */
export const scopeLevels = (r: ScopeRelation, channel?: string) => (relationOf(r)?.levels ?? []).filter((l) => l !== '网点' || channel === '银代' || channel === '财富');

/** 可按单位分别统计的统计对象：返回单位名称（网点、营业部、机构、人）；不适用时为空。仅用于旧设置“按每个X统计”的回显 */
export function scopeUnit(sc: Pick<StatScope, 'relation' | 'level'> | undefined): string {
  if (!sc) return '';
  if (sc.relation === 'outlet' || sc.relation === 'subOutlet') return '网点';
  if (sc.relation === 'subOrg') return sc.level ?? '机构';
  if (sc.relation === 'subTeam') return sc.level ?? '团队';
  if (sc.relation === 'team') return '团队';
  if (sc.relation === 'bredTeam') return '育成团队';
  if (sc.relation === 'directRecruit' || sc.relation === 'allRecruit') return '人';
  return '';
}

/* ---------- 统计方式：累计 / 期末 / 月均（规范第五章） ---------- */
export type MeasureNature = 'flow' | 'stock' | 'ratio' | 'count';
/** 指标性质：比率类、达标统计类不适用统计方式；存量类（在册人力、合格人力、有效保单、余额等）默认期末；其余为流量类，默认累计 */
export function measureNature(m: Pick<Measure, 'aggregate' | 'unitLabel' | 'source'> & { name?: string }): MeasureNature {
  /* 达标人数（个数）：可在统计期间内一次判定（累计），或逐月判定后取月均（如月均鑫人力） */
  if (m.source.countOf?.kind === 'objects') return 'flow';
  if (m.source.countOf || m.aggregate === 'consecutive' || m.aggregate === 'times') return 'count';
  if (m.aggregate === 'ratio' || m.unitLabel === '%' || m.unitLabel === '是/否') return 'ratio';
  const name = [m.name, m.source.common?.name, indicators.find((i) => i.id === m.source.indicatorId)?.name].filter(Boolean).join(' ');
  if (/在册|在职|人力|规模|架构|余额|有效保单|有效客户|存量|期末|网点数/.test(name) && !/新增|净增|增员|入司|新人/.test(name)) return 'stock';
  return 'flow';
}
export const PERIOD_AGG_LABEL: Record<NonNullable<Measure['periodAgg']>, string> = { sum: '累计', end: '期末', monthAvg: '月均' };
export const defaultPeriodAgg = (nature: MeasureNature): NonNullable<Measure['periodAgg']> | undefined => nature === 'flow' ? 'sum' : nature === 'stock' ? 'end' : undefined;
/** 可选统计方式：流量类 累计/月均；存量类 期末/月均；比率、达标统计类不显示 */
export const periodAggOptions = (nature: MeasureNature) => nature === 'flow' ? (['sum', 'monthAvg'] as const) : nature === 'stock' ? (['end', 'monthAvg'] as const) : ([] as const);
/** 统计方式文字：默认值时为空（显示文字只写非默认值） */
export function periodAggText(m: Pick<Measure, 'periodAgg' | 'aggregate' | 'unitLabel' | 'source'> & { name?: string }): string {
  const nature = measureNature(m);
  if (!m.periodAgg || m.periodAgg === defaultPeriodAgg(nature)) return '';
  return PERIOD_AGG_LABEL[m.periodAgg];
}

/** 计奖单位“逐个下辖团队或网点”可选的统计对象：机构下辖团队、下辖网点；人员所辖网点 */
export const UNIT_GRAIN_RELATIONS: ScopeRelation[] = ['subTeam', 'subOutlet', 'outlet'];
/** 计奖单位名称：营业部、网点… */
export const unitGrainName = (sc: Pick<StatScope, 'relation' | 'level'> | undefined) => !sc ? '统计单位' : sc.relation === 'subTeam' ? sc.level ?? '团队' : '网点';
/** 旧写法“按每个X统计”：新设置改在奖励项“计奖单位”中选择 */
export const statModeOptions = (unit: string): { value: 'sum' | 'each'; label: string }[] => [
  { value: 'sum', label: '合计' },
  ...(unit ? [{ value: 'each' as const, label: unit === '人' ? '按每人统计' : `按每个${unit}统计` }] : []),
];
/** 旧写法（统计方式“按每个X统计”“达标人数/个数”“达标次数”）：只读回显，不再新增 */
export const isLegacyStatMode = (m: Pick<Measure, 'statMode'>) => !!m.statMode;
/** 统计方式的文字：合计时为空 */
export function statModeText(m: Pick<Measure, 'scopeId' | 'statMode'>, s: Scheme, unitLabel = '', reward?: Pick<RewardItem, 'periodic'>): string {
  if (!m.statMode) return '';
  if (m.statMode.kind === 'achieveCount') return '达标次数：' + achieveCountText(m.statMode, '', unitLabel, s, reward).trim();
  const unit = scopeUnit(scopeOf(s, m.scopeId)) || '单位';
  if (m.statMode.kind === 'each') return unit === '人' ? '按每人统计' : `按每个${unit}统计`;
  const cond = m.statMode.value == null ? '达标条件未填写' : `${m.statMode.op} ${m.statMode.value.toLocaleString()}${unitLabel}`;
  return `${unit === '人' ? '达标人数' : `达标${unit}个数`}（${cond}）`;
}
/** 指标构建页可选的统计对象（按分组） */
export const STAT_OBJECT_CHOICES = SCOPE_RELATIONS.flatMap((rel) => (rel.levels ?? ['']).map((level) => ({
  value: `${rel.value}|${level}`, relation: rel.value, level: level || undefined,
  label: rel.value === 'self' ? '本人（本机构）' : scopeName({ relation: rel.value, ...(level ? { level: level as StatScope['level'] } : {}) }, rel.forType.includes('person') ? 'person' : 'org'),
  group: scopeGroupOf(rel.value) || '本人（本机构）',
})));
export const STAT_PERIOD_TEXT = { scheme: '方案期间', lastYear: '上年同期', ytd: '年度累计' } as const;
/** 指标默认统计范围、统计方式的文字 */
export function indicatorStatLines(stat: IndicatorStat, unitLabel = ''): { label: string; text: string }[] {
  const object = STAT_OBJECT_CHOICES.find((x) => x.relation === stat.relation && (x.level ?? '') === (stat.level ?? ''))?.label ?? stat.relation;
  const unit = scopeUnit({ relation: stat.relation, level: stat.level as StatScope['level'] }) || '单位';
  const mode = !stat.mode ? '合计' : stat.mode.kind === 'each' ? (unit === '人' ? '按每人统计' : `按每个${unit}统计`)
    : `${unit === '人' ? '达标人数' : `达标${unit}个数`}（${stat.mode.value == null ? '达标条件未填写' : `${stat.mode.op} ${stat.mode.value.toLocaleString()}${unitLabel}`}）`;
  return [{ label: '统计范围', text: `统计对象：${object}；统计期间：${STAT_PERIOD_TEXT[stat.period ?? 'scheme']}` }, { label: '统计方式', text: mode }];
}
/** 方案引用带默认统计范围的指标时，换算为本方案内的取值方式 */
export function takeOfIndicatorStat(s: Scheme, stat: IndicatorStat): Take {
  const take: Take = {};
  if (stat.relation !== 'self' && relationChoices(s.participants.objectType).some((x) => x.value === stat.relation)) take.newScope = { relation: stat.relation, ...(stat.level ? { level: stat.level as StatScope['level'] } : {}) };
  if (stat.period) {
    const follow = stat.period;
    const entry = s.statPeriods?.find((x) => x.spec.mode === 'milestone' && s.basic.milestones.find((ms) => ms.id === (x.spec as { milestoneId: string }).milestoneId)?.follow === follow);
    const [start, end] = followRange(s, follow);
    take.period = entry ? periodFromEntry(entry) : addStatPeriod(s, { kind: 'range', name: STAT_PERIOD_TEXT[follow], start, end, follow });
  }
  if (stat.mode && (take.newScope || stat.relation === 'self')) take.statMode = structuredClone(stat.mode);
  return take;
}
/** 对象类型可选的归集关系 */
export const relationChoices = (objectType: ObjectType) => SCOPE_RELATIONS.filter((x) => x.offer.includes(objectType));

export function subordinateLevels(level?: OrgLevel): OrgLevel[] {
  if (level === '总公司') return ['分公司', '中支', '支公司', '服务部'];
  if (level === '分公司') return ['中支', '支公司', '服务部'];
  if (level === '中支') return ['支公司', '服务部'];
  return [];
}

export function subordinateScopeProblem(scope: StatScope, objectLevel?: OrgLevel) {
  if (scope.level && !subordinateLevels(objectLevel).includes(scope.level as OrgLevel)) return 'level';
  if (!scope.level && !scope.memberListName?.trim()) return 'coverage';
  return undefined;
}

/** 统计范围名称（不含被统计对象条件）：本人 / 本机构 / 直接增员 / 所在营业组 … */
export function scopeName(sc: Pick<StatScope, 'relation' | 'level'> & Partial<Pick<StatScope, 'member' | 'excludeSelf'>> | undefined, objectType: ObjectType): string {
  if (!sc) return '未登记的统计范围';
  const member = memberText(scopeMember(sc));
  const base = sc.relation === 'self' ? (objectType === 'org' ? '本机构' : '本人')
    : sc.relation === 'ownTeam' ? (sc.level ? `所在${sc.level}` : '所在团队')
    : sc.relation === 'ownOrg' ? (sc.level ? `所在${sc.level}` : objectType === 'org' ? '上级机构' : '所在机构')
    : sc.relation === 'subOrg' && objectType === 'org' ? (sc.level ? `下辖${sc.level}` : '下辖机构')
    : sc.relation === 'subOrg' ? '所辖机构'
    : sc.relation === 'subTeam' ? (sc.level ? `下辖${sc.level}` : '下辖团队')
    : relationOf(sc.relation)?.label ?? sc.relation;
  return member ? `${base} · ${member}` : base;
}

export const scopeOf = (s: Scheme, id: string | undefined) => s.participants.scopes.find((x) => x.id === (id ?? SELF_SCOPE));

/** 旧草稿中只靠原归属登记区分的范围，保留各自的引用。 */
export const scopeAttributionKey = (scope: StatScope) => JSON.stringify([
  scope.attribution?.at.trim() ?? '', scope.attribution?.listName.trim() ?? '',
]);

const savedObjectScopeDraft = (s: Scheme) => s.savedObjectScopes?.draftId === s.id ? s.savedObjectScopes : undefined;

export function schemeMeasureIdUsed(s: Scheme, id: string): boolean {
  return s.measures.some((measure) => measure.id === id)
    || Object.values(savedObjectScopeDraft(s)?.measuresByObject ?? {}).some((measures) => measures.some((measure) => measure.id === id));
}

function nextScopeId(s: Scheme, relation: ScopeRelation) {
  const saved = Object.values(savedObjectScopeDraft(s)?.byObject ?? {}).flat();
  const taken = new Set([...s.participants.scopes, ...saved].map(({ id }) => id));
  let id: string = relation;
  for (let k = 2; taken.has(id); k++) id = `${relation}-${k}`;
  return id;
}

/** 登记一个统计范围（已有相同关系、相同层级且无被统计对象条件的直接返回），返回 id */
export function addScope(s: Scheme, relation: ScopeRelation, level?: StatScope['level'], member?: StatScope['member']): string {
  const hit = s.participants.scopes.find((x) => x.relation === relation && (x.level ?? null) === (level ?? null)
    && (scopeMember(x) ?? null) === (member ?? null) && !x.members?.length && !x.memberListName?.trim());
  if (hit) return hit.id;
  const id = nextScopeId(s, relation);
  s.participants.scopes.push({ id, relation, ...(level ? { level } : {}), ...(member ? { member } : {}) });
  return id;
}

/** 保证默认范围存在、指标引用的范围均已登记（引用了未登记的归集关系时补登记，否则退回默认范围） */
export function ensureScopes(s: Scheme) {
  const p = s.participants;
  p.scopes = p.scopes ?? [];
  if (!p.scopes.some((x) => x.id === SELF_SCOPE)) p.scopes.unshift({ id: SELF_SCOPE, relation: 'self' });
  s.measures.forEach((m) => {
    if (!m.scopeId) m.scopeId = SELF_SCOPE;
    if (p.scopes.some((x) => x.id === m.scopeId)) return;
    const rel = SCOPE_RELATIONS.find((x) => x.value === m.scopeId);
    if (rel) p.scopes.push({ id: rel.value, relation: rel.value }); else m.scopeId = SELF_SCOPE;
  });
}

/** 引用某统计范围的指标 */
export const scopeUsers = (s: Scheme, scopeId: string) => s.measures.filter((m) => m.scopeId === scopeId);

/** 删除统计范围：引用它的指标退回默认范围 */
export function removeScope(s: Scheme, scopeId: string) {
  if (scopeId === SELF_SCOPE) return;
  s.participants.scopes = s.participants.scopes.filter((x) => x.id !== scopeId);
  s.measures.forEach((m) => { if (m.scopeId === scopeId) m.scopeId = SELF_SCOPE; });
  applyMembers(s);
}

export function objectScopeChanges(s: Scheme, next: ObjectType) {
  const suspend = s.participants.scopes.filter((scope) => !relationOf(scope.relation)?.forType.includes(next)
    || (next === 'person' && scope.relation === 'subOrg' && (scope.level || scope.memberListName?.trim())));
  const saved = savedObjectScopeDraft(s);
  return { suspend, restore: saved?.byObject[next] ?? [], restoreMeasures: saved?.measuresByObject?.[next] ?? [] };
}

/** 调用前须先确认暂存的范围没有被正在使用的规则引用。 */
export function applyObjectScopeChanges(s: Scheme, next: ObjectType) {
  const { suspend, restore, restoreMeasures } = objectScopeChanges(s, next);
  if (!suspend.length && !restore.length) return;
  const { objectType } = s.participants;
  const saved = savedObjectScopeDraft(s);
  const byObject = { ...saved?.byObject };
  const measuresByObject = { ...saved?.measuresByObject };
  delete byObject[next];
  delete measuresByObject[next];
  if (suspend.length) {
    const scopeIds = new Set(suspend.map((scope) => scope.id));
    byObject[objectType] = suspend;
    measuresByObject[objectType] = s.measures.filter((measure) => scopeIds.has(measure.scopeId));
    s.measures = s.measures.filter((measure) => !scopeIds.has(measure.scopeId));
  }
  s.savedObjectScopes = Object.keys(byObject).length ? { draftId: s.id, byObject, measuresByObject } : undefined;
  suspend.forEach((scope) => removeScope(s, scope.id));
  const restoredIds = new Map<string, string>();
  restore.forEach((scope) => {
    const id = scopeOf(s, scope.id) ? nextScopeId(s, scope.relation) : scope.id;
    restoredIds.set(scope.id, id);
    s.participants.scopes.push({ ...scope, id });
  });
  if (restoreMeasures.length) {
    const restored = restoreMeasures.map((measure) => ({ ...measure, scopeId: restoredIds.get(measure.scopeId) ?? measure.scopeId }));
    s.measures.push(...restored);
    // 恢复指标自己的配置，按当前方案更新其继承的业绩认定、保单范围和统计筛选。
    applyDates({ ...s, measures: restored });
    applyProduct({ ...s, measures: restored });
  }
}

/* ------------------------------------------------------------------ */
/* 对象                                                                 */
/* ------------------------------------------------------------------ */

export function savedOrgSettings(s: Scheme) {
  const saved = s.participants.savedOrgSettings;
  return saved?.draftId === s.id ? saved : undefined;
}

/** 切为人员时暂存机构专属字段，切回同一草稿的机构对象时恢复。 */
export function setRewardObjectType(s: Scheme, next: ObjectType) {
  const p = s.participants;
  if (p.objectType === next) return;
  if (next === 'person') {
    p.savedOrgSettings = { draftId: s.id, level: p.orgLevel, redistribution: s.settlement.redistribution };
    delete p.orgLevel;
    delete s.settlement.redistribution;
  } else {
    const saved = savedOrgSettings(s);
    p.orgLevel = saved?.level ?? p.orgLevel ?? '中支';
    if (saved?.redistribution !== undefined) s.settlement.redistribution = saved.redistribution;
    delete p.savedOrgSettings;
  }
  p.objectType = next;
}

/** 主管职级：职级名称含 主任 / 经理 / 总监 / 主管（职级码以公司职级字典为准） */
const LEADER_RANK = /主任|经理|总监|主管/;
/** 对象的职级限定：人员筛选中的“职级”取值 */
export function objectRanks(s: Scheme): string[] {
  const hit = s.participants.eligibility.items.find((x): x is Condition => !('items' in x) && x.field.kind === 'dimension' && x.field.dimensionId === 'D05-04' && x.op === 'in' && Array.isArray(x.value));
  return hit ? (hit.value as string[]) : [];
}
/**
 * 对象码（D02）：机构 03；人员按职级限定区分——限定职级且全部为主管职级为 02 主管，其余为 01 业务员/营销员。
 * 报送名单类对象（如准业务经理名单）按 participants.population 的名单名称判断。
 */
export function objectCode(s: Scheme): '01' | '02' | '03' {
  if (s.participants.objectType === 'org') return '03';
  const ranks = objectRanks(s);
  if (ranks.length && ranks.every((r) => LEADER_RANK.test(r))) return '02';
  const pop = s.participants.population;
  if (!ranks.length && pop.mode === 'list' && LEADER_RANK.test(pop.listName)) return '02';
  return '01';
}
/** 对象名称：机构（层级）/ 主管 / 业务员、营销员；人员同时含主管与营销员时为“人员” */
export function objectName(s: Scheme): string {
  if (s.participants.objectType === 'org') return s.participants.orgLevel ?? '机构';
  if (s.basic.channel === '银代') {
    const ranks = objectRanks(s);
    if (ranks.length) return ranks.join('、');
    return s.participants.population.mode === 'list' ? s.participants.population.listName || '银保业务人员' : '银保业务人员';
  }
  const code = objectCode(s);
  if (code === '02') return '主管';
  const ranks = objectRanks(s);
  return ranks.some((r) => LEADER_RANK.test(r)) ? '营销员及主管' : '营销员';
}
