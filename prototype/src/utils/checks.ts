import { policyDateProblems } from './policyDates';
import { missingOrgParameters, parameterOrgIds, resolveOrgParameter } from './orgParameter';
import { targetIdsIn, targetScopeOrgIds } from './targetRate';
import { achieveCountProblems, countModeOf } from './achieveCount';
import { scopeUnit as scopeUnitOf } from './fixedRules';
import { groupProblems, groupTarget } from './groupInclusion';
import { usesResultList } from './recordProcessing';
/**
 * 配置检查（页面即时检查；提交时后端再做一次同样的检查）
 * level: error 必须处理（阻止提交）/ warn 提交时需说明 / info 提示（页面文案见 utils/labels.ts ISSUE_LEVELS）
 *
 * 每条问题带 path（字段位置）与 focus（页面区块锚点）；path 命名与锚点见 utils/labels.ts 文件头。
 * 检查文字使用页面字段名。非草稿状态的方案不得有“必须处理”项（样例回归见 tests/scenarios.ts）。
 */
import { isGroup } from '@/types/scheme';
import type { Condition, ConditionGroup, Control, FieldRef, Measure, Output, PeriodSpec, Range, RankRow, Scheme, Standard, StatScope } from '@/types/scheme';
import { gateProblem } from './indicatorGates';
import { commonById, dimensions, indicators, paramsOfSource } from '@/mock/library';
import budgetSubjects from '@/components/finance-subject-options.json';
import { admissionListFor, fieldLabel, fieldUnit, grainOf, isObjectTotalControl, isOrganizationPayoutControl, measureName, periodText, rateCoefficient, rewardMeasureIds, sameCode } from './describe';
import { installmentPlanProblems, installmentWhenText, type Installment } from './installments';
import { copiedListKey, copiedListKeys, dataAvailability, recipientListInput } from './dataReadiness';
import { calculationMeasures, measureIdsIn, measurePeriodForUse, measuresWithDependencies, measureUses, retainedRewardMeasureIds, targetMeasures } from './measureUsage';
import { activeBaseStandard, formulaDiagnostics, usesBase } from './formula';
import { peopleSources, targetOps } from './conditionSubjects';
import { groupedQuotaProblem } from './groupQuota';
import { conditionValueProblem } from './conditions';
import { recordStepProblems } from './recordProcessing';
import { verifiedRanking } from './verifiedRanking';
import { milestoneLabel, registeredPeriod, scopeAttributionKey, scopeMember, canPickMember, UNIT_GRAIN_RELATIONS } from './fixedRules';
import { multiPeriodOverlap, periodSegmentProblem, relativePeriodProblem } from './periodSegments';
import { priorityCycle, rewardComparisonScope, rewardPairKey, rewardPairScopeProblems, validPriority } from './rewardRelations';
import { copyScopeReview } from './copyScope';
import { budgetYear } from './lc';
import { CROSS_SCHEME_RELATIONS, coefficientRangeControl, effectivePayChannels, focusOfPath, ISSUE_FOCUS, labelOf, PARTICIPANT_ROSTER_NAME, rewardStandardControl } from './labels';
import { SCOPE_RELATIONS, SELF_SCOPE, applyDates, applyMembers, caliberKey, deadlineSubject, milestoneKind, objectConditionConflicts, objectLevelFilterProblem, objectThresholds, policyDeadlines, samePeriodAsUse, scopeMemberUseChanges, scopeName, scopeOf, scopeUsers, subordinateScopeProblem, takeKey, timeLimits } from './fixedRules';

type RCtx = { measures: Measure[]; orgIds?: string[]; scheme?: Scheme };

export interface Issue {
  level: 'error' | 'warn' | 'info';
  code?: 'calculation-unit' | 'calculation-period' | 'condition-value';
  section: 'basic' | 'participants' | 'measures' | 'rewards' | 'settlement';
  rewardId?: string;
  /** 指标类问题：引用该指标的奖励项（问题在这些奖励项中提示，不重复计数） */
  rewardIds?: string[];
  /** 字段位置，如 basic.budgetAmount、rewards.r1.standard、settlement.schemeCap */
  path?: string;
  /** 页面区块锚点（元素 id），如 basic-overview、reward-standard、scheme-cap */
  focus?: string;
  /** 区块内可直接编辑的输入框。 */
  controlFocus?: string;
  /** 组合计算中需要复核的步骤或输入框。 */
  formulaFocus?: string;
  /** 提示文字相同时，用实际配置判断原提交说明是否仍适用。 */
  explanationScope?: string;
  text: string;
}

/* ------------------------------------------------------------------ */
/* 共用规则（页面也使用）                                               */
/* ------------------------------------------------------------------ */

/** 方案总额控制是否生效：填写了预算金额（> 0）且未勾选“不设预算上限”。上限依据固定为预算金额 */
export const schemeCapActive = (s: Pick<Scheme, 'basic'>) =>
  !s.basic.sharedBudget && !s.basic.budgetUnlimited && s.basic.budgetAmount != null && Number.isFinite(s.basic.budgetAmount) && s.basic.budgetAmount > 0;

/** 结余只在同一预算归属内引用，变更稿按原方案身份参与校验。 */
export const canLinkBudgetPredecessor = (scheme: Scheme, source: Scheme) =>
  !source.change && !sameCode(scheme, source) && source.id !== scheme.change?.fromId
  && scheme.basic.orgId === source.basic.orgId && scheme.basic.channel === source.basic.channel
  && budgetYear(scheme) === budgetYear(source);

/** 定额逐场或逐单计奖的全方案上界，口径无法证明时返回空。 */
export function cappedTierTotal(scheme: Scheme): number | undefined {
  let total = 0;
  if (!scheme.rewards.length) return;
  for (const reward of scheme.rewards) {
    const { standard, controls, extraParts } = reward;
    if (standard.mode !== 'tier' || standard.method !== 'highest' || !standard.rows.length
      || controls.length || extraParts?.length || !grainOf(reward, scheme.measures)) return;
    for (const row of standard.rows) {
      const count = row.recordLimit;
      const amount = row.output.type === 'amount' && row.output.value.kind === 'single' ? row.output.value.value : null;
      if (count == null || !Number.isSafeInteger(count) || count < 1 || amount == null || !Number.isFinite(amount) || amount < 0) return;
      total += count * amount;
    }
  }
  return Number.isFinite(total) ? total : undefined;
}

/** 同步方案总额控制的启用状态 */
export const syncSchemeCap = (draft: Scheme) => {
  draft.settlement.schemeCap.enabled = schemeCapActive(draft);
  draft.settlement.schemeCap.base = 'budget';
};

/** “本方案不设方案目标”只对基础管理类、客户活动类开放 */
export const noTargetAllowed = (b: Pick<Scheme['basic'], 'category' | 'subCategory'>) => b.category === 'JG' || b.subCategory === 'KH-02';

const subjectValues = new Set(budgetSubjects.map((x) => `${x.code} ${x.name}`));
/** 预算科目是否在科目表中 */
export const budgetSubjectKnown = (v: string | null | undefined) => !!v && subjectValues.has(v);

/* ------------------------------------------------------------------ */
/* 复制、沿用方案的日期核对                                             */
/* ------------------------------------------------------------------ */

/**
 * 复制带入日期的键（Scheme.copyReview）：
 *   basic.milestones.<节点id> / settlement.window / rewards.<奖励项id>.period / measures.<指标id>.period
 *   conditions.<条件id>（指标附加筛选、参与条件、本项条件、档位前置条件等中的日期型条件值）
 * 页面用法：copyDatePending(scheme, key) 判断是否显示“已按新方案期间预填，待核对”；
 *          点“确认”时 update((x) => confirmCopyDate(x, key))。
 */
export const copyDateKey = {
  milestone: (id: string) => `basic.milestones.${id}`,
  window: 'settlement.window',
  reward: (rid: string) => `rewards.${rid}.period`,
  installment: (rid: string, partId: string) => `rewards.${rid}.installments.${partId}`,
  measure: (mid: string) => `measures.${mid}.period`,
  condition: (cid: string) => `conditions.${cid}`,
  /** 复制带入的数值（非日期）：预算金额、方案目标、奖励标准 */
  budget: 'basic.budgetAmount',
  targets: 'basic.targets',
  standard: (rid: string) => `rewards.${rid}.standard`,
  rewardItem: (rid: string) => `rewards.${rid}.copy`,
};
export const copyDatePending = (s: Pick<Scheme, 'copyReview'>, key: string) => !!s.copyReview?.includes(key);
export const confirmCopyDate = (draft: Scheme, key: string) => {
  draft.copyReview = (draft.copyReview ?? []).filter((k) => k !== key);
};

const hasFixedDates = (p?: PeriodSpec) => !!p && ((p.mode === 'fixed' && !!(p.start || p.end)) || (p.mode === 'multi' && p.periods.some((x) => x.start || x.end)));

export function confirmCopiedList(scheme: Scheme, key: string, expectedSignature: string): boolean {
  const input = dataAvailability(scheme).inputs.find((item) => copiedListKey(item) === key);
  const { periodStart, periodEnd } = scheme.basic;
  if (!input?.copiedPending || !input.name.trim() || input.copySignature !== expectedSignature
    || !periodStart || !periodEnd || periodStart > periodEnd) return false;
  (scheme.copiedListConfirmations ??= {})[key] = expectedSignature;
  confirmCopyDate(scheme, key);
  return true;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 遍历任意配置对象中的条件（含嵌套条件组） */
export const eachCondition = (x: unknown, fn: (c: Condition) => void) => {
  if (Array.isArray(x)) { x.forEach((y) => eachCondition(y, fn)); return; }
  if (!x || typeof x !== 'object') return;
  const o = x as Record<string, unknown>;
  if (o.field && typeof o.op === 'string' && typeof o.id === 'string') fn(o as unknown as Condition);
  Object.entries(o).forEach(([k, v]) => { if (k !== 'field') eachCondition(v, fn); });
};

/** 复制同一方案内的奖励项。方案级指标和统计范围仍按原引用选用。 */
export function copyRewardItem(draft: Scheme, sourceId: string, copyId: string) {
  const sourceIndex = draft.rewards.findIndex((reward) => reward.id === sourceId);
  if (sourceIndex < 0) return;
  const copy = structuredClone(draft.rewards[sourceIndex]);
  copy.id = copyId;
  copy.name += '（复制）';
  // 条件的日期确认在方案内按条件 ID 定位，复制项须使用新的 ID。
  let conditionIndex = 0;
  eachCondition(copy, (condition) => { condition.id = `${copyId}-c${++conditionIndex}`; });
  draft.rewards.splice(sourceIndex + 1, 0, copy);
  (draft.copyReview ??= []).push(copyDateKey.rewardItem(copyId), ...copiedListKeys(draft, copyId));
  for (const arrangement of draft.settlement.recipientArrangements ?? []) {
    if (!arrangement.rewardIds.includes(sourceId)) continue;
    arrangement.rewardIds.push(copyId);
    const key = copiedListKey(recipientListInput(arrangement.id));
    if (arrangement.listName.trim() && !draft.copyReview.includes(key)) draft.copyReview.push(key);
  }
}
const dateDims = new Set(dimensions.filter((d) => d.valueType === 'date' || d.valueType === 'dateRange').map((d) => d.id));
/** 日期型条件：标准库日期字段，且取值中含日期 */
export const isDateCondition = (c: Condition) =>
  c.field.kind === 'dimension' && dateDims.has(c.field.dimensionId)
  && (typeof c.value === 'string' ? DATE_RE.test(c.value) : Array.isArray(c.value) && c.value.some((v) => typeof v === 'string' && DATE_RE.test(v)));

function ownPolicyDates(s: Scheme): Condition[] {
  return (s.policy?.dates ?? []).filter(isDateCondition);
}

/** 历史复制稿可能留有沿用业绩认定的指标日期标记。它们一并在业绩认定核对。 */
export function policyCopyDateKeys(s: Scheme): string[] {
  const dates = ownPolicyDates(s);
  if (!dates.length) return [];
  const inherited = s.measures.filter((measure) => !measure.ownTime).flatMap(timeLimits).filter(isDateCondition);
  return [...new Set([...dates, ...inherited].map((condition) => copyDateKey.condition(condition.id)))];
}

function ownScopeDates(scope?: StatScope): Condition[] {
  return scope?.id === SELF_SCOPE ? [] : (scope?.members ?? []).filter(isDateCondition);
}

function isInheritedScopeDate(condition: Condition, dates: Condition[]) {
  const { field } = condition;
  return condition.fixed === 'scope' && field.kind === 'dimension' && isDateCondition(condition)
    && dates.some((item) => item.field.kind === 'dimension' && item.field.dimensionId === field.dimensionId);
}

/** 核对来源条件，同时识别旧复制稿中随指标展开的日期标记。 */
export function scopeCopyDateKeys(s: Scheme, scope: StatScope): string[] {
  const dates = ownScopeDates(scope);
  if (!dates.length) return [];
  const inherited = scopeUsers(s, scope.id).flatMap((measure) => measure.filters.filter((condition) => isInheritedScopeDate(condition, dates)));
  return [...new Set([...dates, ...inherited].map((condition) => copyDateKey.condition(condition.id)))];
}

export function scopeCopyDatesNeedSync(s: Scheme, scope: StatScope): boolean {
  const dates = ownScopeDates(scope);
  return dates.length > 0 && scopeUsers(s, scope.id).some((measure) => scopeMemberUseChanges(
    measure, measure.filters.filter((condition) => isInheritedScopeDate(condition, dates)), dates,
  ));
}

export function measureCopyDateConditions(s: Scheme, measure: Measure): Condition[] {
  const dates: Condition[] = [];
  const inheritsPolicy = !measure.ownTime && ownPolicyDates(s).length > 0;
  const scopeDates = ownScopeDates(scopeOf(s, measure.scopeId));
  eachCondition([measure.filters, measure.conversions], (condition) => {
    if (!(inheritsPolicy && condition.fixed === 'time') && !isInheritedScopeDate(condition, scopeDates) && isDateCondition(condition)) dates.push(condition);
  });
  return dates;
}

type CalendarWindow = { start?: string | null; end?: string | null };

/** 日期型条件覆盖的自然日范围。开区间端点不计入对应日期。 */
const dateCondRange = (c: Condition): CalendarWindow | null => {
  const v = c.value;
  const bound = (date: unknown, shift: number) => typeof date === 'string' && DATE_RE.test(date) ? shiftDate(date, shift) : undefined;
  if (c.op === 'between' && Array.isArray(v)) {
    return { start: bound(v[0], c.bounds?.[0] === '(' ? 1 : 0), end: bound(v[1], c.bounds?.[1] === ')' ? -1 : 0) };
  }
  if (typeof v !== 'string') return null;
  if (c.op === 'gte' || c.op === 'gt') return { start: bound(v, c.op === 'gt' ? 1 : 0) };
  if (c.op === 'lte' || c.op === 'lt') return { end: bound(v, c.op === 'lt' ? -1 : 0) };
  if (c.op === 'eq') return { start: v, end: v };
  return null;
};

/** 条件所在位置（检查结果中的说明与定位） */
type CondOwner = { section: Issue['section']; path: string; rewardId?: string; scopeId?: string; label: string };
export function conditionOwners(s: Scheme): Map<string, CondOwner> {
  const out = new Map<string, CondOwner>();
  s.measures.forEach((m) => eachCondition([m.filters, m.conversions], (c) => out.set(c.id, { section: 'measures', path: `measures.${m.id}`, label: `指标「${measureName(m, s.measures)}」的时间限定` })));
  policyCopyDateKeys(s).forEach((key) => out.set(key.slice('conditions.'.length), { section: 'participants', path: 'participants.policy', label: '业绩认定' }));
  s.participants.scopes.forEach((scope) => scopeCopyDateKeys(s, scope).forEach((key) => out.set(key.slice('conditions.'.length), {
    section: 'participants', path: `participants.scopeFilters.${scope.id}`, scopeId: scope.id,
    label: `统计范围「${scopeName(scope, s.participants.objectType)}」的筛选`,
  })));
  eachCondition(s.participants.eligibility, (c) => out.set(c.id, { section: 'participants', path: 'participants.eligibility', label: '参与条件' }));
  s.rewards.forEach((r) => {
    const standards = [r.standard, ...(r.extraParts ?? []).map((part) => part.standard)].map(activeBaseStandard);
    eachCondition([r.eligibility, r.settlementMonthEligibility, standards, r.controls, r.periodic], (c) => out.set(c.id, {
      section: 'rewards', path: `rewards.${r.id}.eligibility`, rewardId: r.id, label: `奖励项「${r.name}」的条件`,
    }));
    eachCondition(r.installments, (c) => out.set(c.id, {
      section: 'settlement', path: `rewards.${r.id}.installments`, rewardId: r.id, label: `奖励项「${r.name}」的分期兑现或追回条件`,
    }));
  });
  return out;
}

/**
 * 时间节点的登记位置：节点在引用处就地登记（奖励项、指标的统计期间；业绩认定的签收、回单截止），
 * 与节点有关的检查、核对提示落在引用它的位置。未被引用的节点不参与检查。
 */
export function nodeOwner(s: Scheme, id: string): { section: Issue['section']; path: string; rewardId?: string; label: string } | null {
  // 统计期间、业绩认定都在“对象与范围”登记
  if (s.statPeriods?.some((x) => x.spec.mode === 'milestone' && x.spec.milestoneId === id)) return { section: 'participants', path: 'participants.periods', label: '统计期间' };
  const dl = policyDeadlines(s.policy).find((x) => x.nodeId === id);
  if (dl) return { section: 'participants', path: 'participants.periods', label: `业绩认定的${deadlineSubject(dl.dimensionId)}截止` };
  const r = s.rewards.find((x) => x.period.mode === 'milestone' && x.period.milestoneId === id);
  if (r) return { section: 'rewards', path: `rewards.${r.id}.period`, rewardId: r.id, label: `奖励项「${r.name}」的统计期间` };
  const m = s.measures.find((x) => x.period?.mode === 'milestone' && x.period.milestoneId === id);
  if (m) return { section: 'measures', path: `measures.${m.id}`, label: '指标的统计期间' };
  return null;
}

/** 方案中含固定日期、复制时需要偏移并核对的位置 */
export function copyDateKeys(s: Scheme): string[] {
  const conds = [...ownPolicyDates(s), ...s.participants.scopes.flatMap(ownScopeDates), ...s.measures.flatMap((measure) => measureCopyDateConditions(s, measure))]
    .map((condition) => copyDateKey.condition(condition.id));
  eachCondition([s.participants.eligibility, s.rewards], (c) => { if (isDateCondition(c)) conds.push(copyDateKey.condition(c.id)); });
  return [
    ...s.basic.milestones.filter((m) => (m.start || m.end) && nodeOwner(s, m.id)).map((m) => copyDateKey.milestone(m.id)),
    ...(s.settlement.window && (s.settlement.window.start || s.settlement.window.end) ? [copyDateKey.window] : []),
    ...s.rewards.filter((r) => hasFixedDates(r.period)).map((r) => copyDateKey.reward(r.id)),
    ...s.rewards.flatMap((r) => (r.installments ?? [])
      .filter((part) => part.whenNodeId || part.when.trim()).map((part) => copyDateKey.installment(r.id, part.id))),
    ...s.measures.filter((m) => hasFixedDates(m.period)).map((m) => copyDateKey.measure(m.id)),
    ...[...new Set(conds)],
  ];
}

/** 核对本期期次安排以及本期兑现、追回条件中的复制日期。 */
export function installmentCopyReviewKeys(rewardId: string, part: Installment): string[] {
  const keys = part.whenNodeId || part.when.trim() ? [copyDateKey.installment(rewardId, part.id)] : [];
  eachCondition([part.condition, part.recovery?.condition], (condition) => {
    if (isDateCondition(condition)) keys.push(copyDateKey.condition(condition.id));
  });
  return keys;
}

/** 按天数平移日期字符串（YYYY-MM-DD） */
export const shiftDate = (d: string | null | undefined, days: number): string | null | undefined => {
  if (!d || !days) return d;
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime())) return d;
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

/** 两个方案期间起日的相差天数（新 - 原）；任一为空返回 0 */
export const dayOffset = (fromStart: string | null | undefined, toStart: string | null | undefined) => {
  if (!fromStart || !toStart) return 0;
  return Math.round((Date.parse(`${toStart}T00:00:00Z`) - Date.parse(`${fromStart}T00:00:00Z`)) / 86400000);
};

export type DateShifter = (d: string | null | undefined) => string | null | undefined;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m 为 0 起
const ymd = (d: string) => d.split('-').map(Number) as [number, number, number];
/** 按整月平移：原日期为月末时保持月末，否则保留日号（超出目标月天数时取月末） */
export const shiftMonths = (d: string, n: number) => {
  const [y, m, day] = ymd(d);
  const t = y * 12 + (m - 1) + n;
  const ty = Math.floor(t / 12), tm = t % 12;
  const end = lastDay(ty, tm);
  const td = day === lastDay(y, m - 1) ? end : Math.min(day, end);
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(td).padStart(2, '0')}`;
};
/**
 * 复制日期的平移规则：
 *   1. 与原方案期间起日、止日相同的日期，直接对应新方案期间起日、止日；
 *   2. 新旧方案期间起日的日号相同（如同为月初）时，按整月平移（月末保持月末）；
 *   3. 其余按起日相差天数平移。
 */
export function makeDateShifter(from: { start?: string | null; end?: string | null }, to: { start?: string | null; end?: string | null }): DateShifter {
  const days = dayOffset(from.start, to.start);
  const months = from.start && to.start && DATE_RE.test(from.start) && DATE_RE.test(to.start) && ymd(from.start)[2] === ymd(to.start)[2]
    ? (ymd(to.start)[0] - ymd(from.start)[0]) * 12 + (ymd(to.start)[1] - ymd(from.start)[1]) : null;
  return (d) => {
    if (!d || !DATE_RE.test(d)) return d;
    if (from.start && to.start && d === from.start) return to.start;
    if (from.end && to.end && d === from.end) return to.end;
    if (months != null) return months ? shiftMonths(d, months) : d;
    return shiftDate(d, days);
  };
}

const shiftPeriod = (p: PeriodSpec | undefined, f: DateShifter) => {
  if (!p) return;
  if (p.mode === 'fixed') { p.start = f(p.start) ?? null; p.end = f(p.end) ?? null; }
  if (p.mode === 'multi') p.periods.forEach((x) => { x.start = f(x.start) ?? null; x.end = f(x.end) ?? null; });
};

/** 复制或沿用：把固定日期（含条件中的日期）按平移规则预填，并登记为待核对；参数为天数时按天数平移 */
export function prefillCopiedDates(draft: Scheme, shift: DateShifter | number) {
  const f: DateShifter = typeof shift === 'number' ? (d) => shiftDate(d, shift) : shift;
  const sourceMilestones = draft.basic.milestones.map((m) => ({ oldLabel: milestoneLabel(m), node: m }));
  draft.basic.milestones.forEach((m) => {
    m.start = f(m.start) ?? null;
    m.end = f(m.end) ?? null;
  });
  if (draft.settlement.window) draft.settlement.window = { start: f(draft.settlement.window.start) ?? null, end: f(draft.settlement.window.end) ?? null };
  draft.rewards.forEach((r) => {
    shiftPeriod(r.period, f);
    r.installments?.forEach((part) => {
      if (part.whenNodeId) {
        if (draft.basic.milestones.some(({ id }) => id === part.whenNodeId)) part.when = installmentWhenText(part, draft.basic.milestones);
        return;
      }
      const when = part.when.trim();
      if (DATE_RE.test(when)) {
        part.when = f(when) ?? part.when;
        return;
      }
      const matches = sourceMilestones.filter(({ oldLabel }) => oldLabel === when);
      if (matches.length === 1) part.when = milestoneLabel(matches[0].node);
    });
  });
  draft.measures.forEach((m) => shiftPeriod(m.period, f));
  draft.statPeriods?.forEach((x) => shiftPeriod(x.spec, f));
  // 条件中的日期：同时保证条件 id 在方案内唯一，以便逐条确认
  const seen = new Set<string>();
  let n = 0;
  eachCondition([draft.policy?.dates, draft.participants.scopes, draft.measures, draft.participants.eligibility, draft.rewards], (c) => {
    if (seen.has(c.id)) c.id = `${c.id}-cp${++n}`;
    seen.add(c.id);
    if (!isDateCondition(c)) return;
    c.value = Array.isArray(c.value) ? c.value.map((v) => (typeof v === 'string' ? f(v) ?? null : v)) : f(c.value as string);
  });
  if (ownPolicyDates(draft).length) applyDates(draft);
  if (draft.participants.scopes.some((scope) => ownScopeDates(scope).length)) applyMembers(draft);
  // 新方案独立核对复制带入的日期、参数和名单。
  delete draft.copiedListConfirmations;
  draft.copyReview = [
    ...copyDateKeys(draft),
    ...(draft.basic.budgetAmount != null && !draft.basic.budgetUnlimited ? [copyDateKey.budget] : []),
    ...(draft.basic.targets.length || draft.basic.qualitativeTarget ? [copyDateKey.targets] : []),
    ...draft.rewards.map((r) => copyDateKey.standard(r.id)),
    ...copiedListKeys(draft),
  ];
}

/* ------------------------------------------------------------------ */
/* 期间                                                                 */
/* ------------------------------------------------------------------ */

/** 保留逐段窗口，多个期间的空档没有统计日期。相对期间无法做静态比较。 */
function periodWindows(p: PeriodSpec | undefined, s: Scheme): CalendarWindow[] {
  if (!p) return [];
  if (p.mode === 'scheme') return [{ start: s.basic.periodStart, end: s.basic.periodEnd }];
  if (p.mode === 'milestone') {
    const m = s.basic.milestones.find((node) => node.id === p.milestoneId);
    return m ? [{ start: m.start, end: m.end }] : [];
  }
  if (p.mode === 'fixed') return [{ start: p.start, end: p.end }];
  if (p.mode === 'multi' && !hasIncompletePeriod(p)) return p.periods;
  return [];
}
/** 固定期间和多个期间必须逐段填写起止。共用时间节点另在节点处校验。 */
function hasIncompletePeriod(period: PeriodSpec | undefined): boolean {
  if (period?.mode !== 'fixed' && period?.mode !== 'multi') return false;
  const ranges = period.mode === 'multi' ? period.periods : [period];
  return !ranges.length || ranges.some(({ start, end }) => !start || !end || start > end);
}

const outsideScheme = (r: CalendarWindow | null, s: Scheme) => {
  const { periodStart: ps, periodEnd: pe } = s.basic;
  if (!r || !ps || !pe) return false;
  return (!!r.start && r.start < ps) || (!!r.end && r.end > pe) || (!!r.start && r.start > pe) || (!!r.end && r.end < ps);
};

function missesEveryWindow(filter: CalendarWindow, windows: readonly CalendarWindow[]) {
  const known = windows.filter(({ start, end }) => (start || end) && (!start || !end || start <= end));
  if (!known.length) return false;
  if (filter.start && filter.end && filter.start > filter.end) return true;
  return known.every(({ start, end }) =>
    (filter.start && end && filter.start > end) || (filter.end && start && filter.end < start));
}

/* ------------------------------------------------------------------ */
/* 奖励标准                                                             */
/* ------------------------------------------------------------------ */

const refOk = (ref: FieldRef | undefined, r: RCtx) => !!ref && (ref.kind === 'target'
  ? !r.scheme || r.scheme.basic.targets.some((t) => t.id === ref.targetId && !!t.measureId)
  : ref.kind !== 'measure' || r.measures.some((m) => m.id === ref.measureId));

export function groupConditionProblems(group: ConditionGroup | undefined, ctx: RCtx, required = false): string[] {
  if (!group?.items.length) return required ? ['请设置至少一条条件'] : [];
  const groupIssues: string[] = [];
  if (group.people && ctx.scheme) {
    const p=group.people;
    if (!peopleSources(ctx.scheme).some(s=>s.value===p.source)) groupIssues.push('关联人员范围已失效，请重新选择');
    if (p.match==='atLeast' && (!Number.isInteger(p.minimum) || (p.minimum ?? 0)<1)) groupIssues.push('请填写大于零的达标人数');
  }
  return groupIssues.concat(group.items.flatMap((item) => {
    if (isGroup(item)) return groupConditionProblems(item, ctx, true);
    if (item.targetId && ctx.scheme) {
      const target=ctx.scheme.basic.targets.find(t=>t.id===item.targetId);
      if (!target || item.field.kind!=='measure' || target.measureId!==item.field.measureId || target.unit!==fieldUnit(item.field, ctx) || !targetOps.includes(item.op))
        return ['所引用的方案目标已失效，请核对指标、比较方式和目标'];
      const v=target.value;
      if (v.kind==='single' && v.value==null || missingOrgParameters(v,ctx.orgIds)) return ['所引用方案目标有未填写的值'];
    }
    if (!refOk(item.field, ctx)) return ['请选择条件指标'];
    const problem = conditionValueProblem(item);
    return problem ? [`「${fieldLabel(item.field, ctx)}」${problem}`] : [];
  }));
}

const outputIssues = (o: Output, r: RCtx, where: string, directRate = false): string[] => {
  const out: string[] = [];
  const pv = o.type === 'topUp' ? o.target : o.type === 'amount' || o.type === 'unitPrice' || (o.type === 'rate' && !directRate) ? o.value : undefined;
  const orgIssue = pv && missingOrgParameters(pv, r.orgIds);
  if (orgIssue) out.push(where + orgIssue);
  if ((o.type === 'amount' || (o.type === 'rate' && !directRate) || o.type === 'unitPrice') && o.value.kind === 'single' && o.value.value == null) out.push(`${where}请填写奖励值`);
  if (o.type === 'rate' && !refOk(o.base, r)) out.push(`${where}的比例基数请选择指标（或所选指标已被删除）`);
  if (o.type === 'unitPrice') {
    if (!refOk(o.qty, r)) out.push(`${where}的数量请选择指标（或所选指标已被删除）`);
    const cap = o.maxQuantity;
    if (cap !== undefined && (cap === null || !Number.isFinite(cap) || cap < 0)) out.push(`${where}的计价数量上限须填写大于或等于 0 的数值`);
  }
  if (o.type === 'topUp' && o.target.kind === 'single' && o.target.value == null) out.push(`${where}请填写差额补足标准`);
  if (o.type === 'topUp' && !refOk(o.actual, r)) out.push(`${where}的差额补足比较值请选择指标`);
  if (o.type === 'goods' && !o.unitValue) out.push(`${where}的实物请登记折算单价（预算与费效需要）`);
  return out;
};

type StandardIssue = Pick<Issue, 'level' | 'text' | 'code' | 'formulaFocus' | 'controlFocus' | 'explanationScope'>;
const standardIssues = (s: Standard, r: RCtx, directRate = false): StandardIssue[] => {
  const res: StandardIssue[] = [];
  const checkConditions = (group: ConditionGroup | undefined, where: string, required = false) => {
    groupConditionProblems(group, r, required).forEach((text) => res.push({ level: 'error', code: 'condition-value', text: `${where}${text}` }));
  };
  const checkOutput = (output: Output, where: string) => {
    outputIssues(output, r, where, directRate).forEach((text) => res.push({ level: 'error', text }));
    const invalidUnit = (text: string) => res.push({ level: 'error', code: 'calculation-unit', text: `${where}${text}` });
    if (output.type === 'rate' && refOk(output.base, r) && fieldUnit(output.base, r) !== '元') {
      invalidUnit('的比例基数须为金额指标（元）');
    }
    if (output.type === 'topUp' && refOk(output.actual, r) && fieldUnit(output.actual, r) !== '元') {
      invalidUnit('的差额补足比较值须为金额指标（元）');
    }
    if (output.type === 'unitPrice' && refOk(output.qty, r) && fieldUnit(output.qty, r) === '是/否') {
      invalidUnit('的计价数量须为数值指标');
    }
  };
  if (s.mode === 'pool') {
    const issue = missingOrgParameters(s.poolAmount, r.orgIds);
    if (issue) res.push({ level: 'error', text: '奖金池' + issue });
  }
  if (s.mode === 'tier') {
    if (!s.keys.length) res.push({ level: 'error', text: '请选择分档依据' });
    if (!s.rows.length) res.push({ level: 'error', text: '档位表为空' });
    s.keys.forEach((k) => { if (!refOk(k, r)) res.push({ level: 'error', text: '分档依据请选择指标（或所选指标已被删除）' }); });
    s.rows.forEach((row, i) => {
      if (s.method !== 'everyStep' && row.ranges.length !== s.keys.length) res.push({ level: 'error', text: `第${i + 1}档区间数量与分档依据不一致` });
      if (s.method !== 'everyStep') row.ranges.forEach((rg, index) => {
        const control = rewardStandardControl.tier(row.id, index);
        const label = `第${i + 1}档`;
        if ((!rg.values && rg.min == null && rg.max == null) || rg.values?.length === 0) {
          res.push({ level: 'error', text: `${label}请填写区间`, controlFocus: `${control}-min` });
        }
        if (rg.min != null && rg.max != null && (rg.min > rg.max || (rg.min === rg.max && rg.bounds !== '[]'))) {
          const field = rg.min > rg.max ? 'max' : rg.bounds[0] === '(' ? 'lower-edge' : 'upper-edge';
          res.push({ level: 'error', text: `${label}区间为空，请检查上下限和开闭边界`, controlFocus: `${control}-${field}` });
        }
      });
      if (row.recordLimit != null && (!Number.isSafeInteger(row.recordLimit) || row.recordLimit < 1)) {
        res.push({ level: 'error', text: `第${i + 1}档的数量上限须填写正整数` });
      }
      checkConditions(row.precondition, `第${i + 1}档前置条件`);
      checkOutput(row.output, `第${i + 1}档`);
      if (row.stepUp) {
        const { size, add } = row.stepUp;
        if (s.method !== 'highest' || row.output.type !== 'amount') res.push({ level: 'error', text: `第${i + 1}档的档内递增仅适用于“命中一档”且奖励值为定额的档位` });
        else if (!(size != null && size > 0) || add == null) res.push({ level: 'error', text: `第${i + 1}档的档内递增请填写大于 0 的“每满”数值和加奖金额` });
        else if (row.ranges[0]?.min == null || row.ranges[0]?.values) res.push({ level: 'error', text: `第${i + 1}档设置了档内递增，请填写本档下限` });
      }
    });
    if (s.method === 'everyStep' && (s.keys.length !== 1 || s.rows.length !== 1 || !(s.step?.size && s.step.size > 0))) {
      res.push({ level: 'error', text: '累计方式为“每满 N 计奖”时，需要一个数值分档依据、一条奖励标准和大于 0 的步长' });
    }
    if (s.method === 'progressive' && (s.keys.length !== 1 || s.rows.some(x => x.precondition?.items.length || x.output.type !== 'rate' || x.ranges[0]?.values))) {
      res.push({ level: 'error', text: '累计方式为“分段累进”时，需要一个数值分档依据，且各档奖励值类型为比例' });
    }
    // 单一数值依据、无前置条件、各档至少填写一个边界时检查重叠（区间未填写时只提示“请填写区间”）
    if (s.method !== 'everyStep' && s.keys.length === 1 && s.rows.every(x => !x.precondition && x.ranges[0] && !x.ranges[0].values && (x.ranges[0].min != null || x.ranges[0].max != null))) {
      const sorted = s.rows.map(row => ({ id: row.id, range: row.ranges[0] }))
        .sort((a, b) => (a.range.min ?? -Infinity) - (b.range.min ?? -Infinity));
      for (let i = 1; i < sorted.length; i++) {
        const prev = sorted[i - 1].range, next = sorted[i].range;
        const lower = rewardStandardControl.tier(sorted[i].id, 0);
        const touchClosed = next.min === prev.max && prev.bounds[1] === ']' && next.bounds[0] === '[';
        if (prev.max == null || next.min == null || next.min < prev.max || touchClosed) {
          const controlFocus = `${lower}-${touchClosed ? 'lower-edge' : 'min'}`;
          res.push(s.method === 'highest'
            ? { level: 'warn', text: '档位区间存在重叠，同时满足多档时取最高档', controlFocus }
            : { level: 'error', text: '分段累进的档位区间重叠，请调整边界，避免重复计奖', controlFocus });
        } else if (next.min > prev.max || (prev.bounds[1] === ')' && next.bounds[0] === '(')) {
          // 空档：两档之间有数值不落入任何档位
          res.push({ level: 'warn', text: next.min > prev.max
            ? `档位之间存在空档：${prev.max}～${next.min} 不在任何档位内，落入空档不计奖，请核对边界`
            : `档位之间存在空档：恰好等于 ${next.min} 时不在任何档位内，请核对开闭边界`,
          controlFocus: `${lower}-${next.min === prev.max ? 'lower-edge' : 'min'}` });
        }
      }
    }
  }
  if (s.mode === 'conditional') {
    if (!s.rows.length) res.push({ level: 'error', text: '条件分档的档位表为空' });
    s.rows.forEach((row, i) => {
      checkConditions(row.condition, `第${i + 1}档条件`, true);
      checkOutput(row.output, `第${i + 1}档`);
    });
  }
  if (s.mode === 'fixed') checkOutput(s.output, '统一标准');
  if (s.mode === 'rank') {
    if (s.rankSource === 'verifiedList') {
      const list = s.verifiedRank;
      if (!list?.listName.trim()) res.push({ level: 'error', text: '请填写名次清单名称' });
      if (!list?.orderRule.trim()) res.push({ level: 'error', text: '请填写排序口径' });
      if (list?.reportUnit?.enabled && !list.reportUnit.identifier.trim()) res.push({ level: 'error', text: '请填写清单中的计奖对象标识' });
      if (list?.tracks?.enabled && !list.tracks.field.trim()) res.push({ level: 'error', text: '请填写清单中的赛道字段' });
      res.push({ level: 'warn', text: '兑现前须提供核定名次清单，系统不会根据排序说明生成名次',
        explanationScope: list?.reportUnit?.enabled || list?.tracks?.enabled ? JSON.stringify(list) : undefined });
    } else {
      if (!refOk(s.sortBy, r)) res.push({ level: 'error', text: '排名依据请选择指标（或所选指标已被删除）' });
      if (!s.tieBreak) res.push({ level: 'warn', text: '未设置并列名次处理规则' });
    }
    if (!s.rows.length) res.push({ level: 'error', text: '请设置名次段与奖励标准' });
    const validRows: { row: RankRow; index: number }[] = [];
    s.rows.forEach((row, i) => {
      const fromInvalid = !Number.isFinite(row.from) || row.from <= 0 || (row.byPercent && row.from > 100);
      const toInvalid = row.to != null && (!Number.isFinite(row.to) || row.to < row.from || (row.byPercent && row.to > 100));
      const control = rewardStandardControl.rank(row.id);
      if (fromInvalid || toInvalid) {
        res.push({ level: 'error', text: `名次段${i + 1}的范围无效`, controlFocus: `${control}-${fromInvalid ? 'from' : 'to'}` });
      } else {
        const previous = validRows.find(({ row: other }) => Boolean(row.byPercent) === Boolean(other.byPercent) &&
          Math.max(other.from, row.from) <= Math.min(other.to ?? Infinity, row.to ?? Infinity));
        if (previous) res.push({ level: 'warn', text: `第 ${previous.index + 1} 段与第 ${i + 1} 段的名次区间重叠，请核对同一名次适用的奖励`,
          controlFocus: `${control}-${row.from >= previous.row.from ? 'from' : 'to'}`, explanationScope: JSON.stringify(s) });
        validRows.push({ row, index: i });
      }
      checkOutput(row.output, `名次段${i + 1}`);
    });
  }
  if (s.mode === 'formula') {
    res.push(...formulaDiagnostics(s, r).map(({ text, focus }) => ({ level: 'error' as const, text, formulaFocus: focus })));
    if (usesBase(s.tree) && s.baseStandard) {
      for (const issue of standardIssues(s.baseStandard, r)) {
        res.push({ level: issue.level, text: issue.text, code: issue.code, explanationScope: issue.explanationScope });
      }
    }
  }
  if (s.mode === 'list') {
    if (!s.importName.trim()) res.push({ level: 'error', text: '请填写批准名单名称' });
    if (!s.outputByLevel.length) res.push({ level: 'error', text: '请设置名单等级的奖励标准' });
    const levels = s.outputByLevel.map((row) => row.level.trim());
    if (levels.some((level) => !level)) res.push({ level: 'error', text: '请填写每行的名单等级名称' });
    const namedLevels = levels.filter(Boolean);
    if (new Set(namedLevels).size !== namedLevels.length) res.push({ level: 'error', text: '名单等级名称有重复，请为同一等级保留一条奖励标准' });
    s.outputByLevel.forEach((x) => checkOutput(x.output, x.level || '名单奖励'));
  }
  if (s.mode === 'pool') {
    if (s.poolAmount.kind === 'single' && !(s.poolAmount.value && s.poolAmount.value > 0)) res.push({ level: 'error', text: '奖金池总额须大于 0' });
    if (!refOk(s.shareBy, r)) res.push({ level: 'error', text: '请选择奖金池分配依据' });
    if (s.maxSharePct != null && !(s.maxSharePct > 0 && s.maxSharePct <= 100)) {
      res.push({ level: 'error', text: '单个对象占比上限须大于 0 且不超过 100%', controlFocus: 'pool-share-percent' });
    }
    const review = (text: string, controlFocus: string) => res.push({ level: 'warn', text, controlFocus, explanationScope: JSON.stringify(s) });
    if (s.maxSharePct != null && (!s.shareCapRemainder || s.shareCapRemainder === 'review')) {
      review('占比封顶后的余额处理待核对，请说明核定依据', 'pool-share-remainder');
    }
    if (s.amountCap) {
      const { base, percent, remainder } = s.amountCap;
      if (base.kind !== 'measure' || !refOk(base, r) || fieldUnit(base, r) !== '元') {
        res.push({ level: 'error', text: '指标金额上限请选择已引用的金额指标（元）' });
      }
      if (percent == null || !Number.isFinite(percent) || percent <= 0) {
        res.push({ level: 'error', text: '指标金额上限比例须大于 0', controlFocus: 'pool-amount-percent' });
      }
      if (!remainder || remainder === 'review') review('指标金额封顶后的余额处理待核对，请说明核定依据', 'pool-amount-remainder');
      if (s.maxSharePct != null) {
        if (!s.capOrder || s.capOrder === 'review') review('两项上限的处理顺序待核对，请说明核定依据', 'pool-cap-order');
        if (s.capOrder === 'together' && s.shareCapRemainder && s.shareCapRemainder !== 'review'
          && remainder && remainder !== 'review' && s.shareCapRemainder !== remainder) {
          res.push({ level: 'error', text: '同时应用两项上限时，余额处理方式须一致', controlFocus: 'pool-cap-order' });
        }
      }
    }
  }
  return res;
};

function coefficientTableIssues(control: Extract<Control, { type: 'coefficient' }>): StandardIssue[] {
  const issues: StandardIssue[] = [];
  const valid: { index: number; min: number; max: number; bounds: Range['bounds'] }[] = [];
  (control.table ?? []).forEach(({ range }, index) => {
    if (range.values) return;
    const min = range.min ?? -Infinity, max = range.max ?? Infinity;
    const bounds = range.bounds;
    const invalidMin = range.min != null && !Number.isFinite(range.min);
    const invalidMax = range.max != null && !Number.isFinite(range.max);
    const field = invalidMin ? 'min'
      : invalidMax || min > max ? 'max'
      : min === max && bounds !== '[]' ? (bounds[0] === '(' ? 'lower-edge' : 'upper-edge') : undefined;
    const id = coefficientRangeControl(control.id, index);
    if (field) {
      issues.push({ level: 'error', text: `系数表第 ${index + 1} 档区间为空或边界无效，请核对上下限`, controlFocus: `${id}-${field}` });
      return;
    }
    const previous = valid.find(item => {
      const left = Math.max(item.min, min), right = Math.min(item.max, max);
      return left < right || (left === right &&
        (min !== left || bounds[0] === '[') && (max !== right || bounds[1] === ']') &&
        (item.min !== left || item.bounds[0] === '[') && (item.max !== right || item.bounds[1] === ']'));
    });
    if (previous) {
      const edge = min === previous.max ? 'lower-edge' : max === previous.min ? 'upper-edge'
        : min >= previous.min && range.min != null ? 'min' : range.max != null ? 'max' : 'min';
      issues.push({ level: 'warn', text: `系数表第 ${previous.index + 1} 档与第 ${index + 1} 档区间重叠，请调整边界或说明同时命中的处理依据`,
        controlFocus: `${id}-${edge}` });
    }
    valid.push({ index, min, max, bounds });
  });
  return issues;
}

/* ------------------------------------------------------------------ */
/* 方案检查                                                             */
/* ------------------------------------------------------------------ */

export function checkScheme(s: Scheme, schemes?: readonly Scheme[]): Issue[] {
  const issues: Issue[] = [];
  const push = (i: Issue) => issues.push({ ...i, focus: i.focus ?? focusOfPath(i.path) });
  const reviewedWindows = new Set<string>();
  const checkWindowOverlap = (period: PeriodSpec | undefined, owner: Pick<Issue, 'section' | 'path' | 'rewardId' | 'rewardIds'>) => {
    const text = multiPeriodOverlap(period);
    if (!text) return;
    const entry = registeredPeriod(s, period);
    if (entry && reviewedWindows.has(entry.id)) return;
    if (entry) reviewedWindows.add(entry.id);
    push({ ...owner, level: 'warn', text: `${text}的取数安排`, explanationScope: JSON.stringify(period),
      ...(entry && { section: 'participants', path: 'participants.periods', focus: `stat-period-${entry.id}` }) });
  };
  const bAdd = (level: Issue['level'], path: string, text: string, explanationScope?: string) =>
    push({ level, section: 'basic', path, text, ...(explanationScope ? { explanationScope } : {}),
      ...(path === 'basic.budgetAmount' && { controlFocus: s.basic.budgetUnlimited ? 'budget-unlimited-reason' : 'budget-amount-input' }),
      ...(path === 'basic.budgetSubject' && { controlFocus: 'budget-subject-input' }),
    });
  const b = s.basic;
  const st = s.settlement;
  const p = s.participants;
  const dataExplanationContext = [b.orgId, b.channel, b.periodStart, b.periodEnd, b.orgBasis,
    p.objectType, p.orgLevel, [...(p.orgScope ?? [])].sort()];
  const takeForExplanation = (measure?: Measure) => measure ? measuresWithDependencies(s, [measure.id]).map((item) =>
    [item, scopeOf(s, item.scopeId), periodWindows(item.period, s)]) : [];

  /* ---------- 基本信息 ---------- */
  if (!b.name.trim()) bAdd('error', 'basic.name', '请填写方案名称');
  if (!b.subCategory) bAdd('error', 'basic.subCategory', '请选择方案子类（大类 / 子类）');
  if (!b.periodStart || !b.periodEnd) bAdd('error', 'basic.period', '请填写方案期间');
  if (b.periodStart && b.periodEnd && b.periodStart > b.periodEnd) bAdd('error', 'basic.period', '方案期间起日晚于止日');

  // 方案目标
  if (b.qualitativeTarget && (!b.qualitativeTarget.objective.trim() || !b.qualitativeTarget.evidence.trim())) {
    bAdd('error', 'basic.targets', '请填写定性目标和评价依据');
  }
  if (!b.targets.length && !b.qualitativeTarget && !b.parentObjective?.lines.length) {
    if (!b.noTarget) bAdd('error', 'basic.targets', noTargetAllowed(b) ? '请添加量化或定性目标，或说明不设目标的原因' : '请添加量化或定性目标');
    else if (!noTargetAllowed(b)) bAdd('error', 'basic.targets', '当前子类不适用“本方案不设方案目标”，请添加方案目标');
    else if (!b.noTargetReason?.trim()) bAdd('error', 'basic.targets', '勾选“本方案不设方案目标”时，请填写原因');
  }
  const rateTargetIds = targetIdsIn([s.rewards, s.participants.eligibility]);
  b.targets.forEach((t) => {
    const name = t.label || '未命名';
    const measure = s.measures.find((m) => m.id === t.measureId);
    const targetExplanation = () => JSON.stringify([dataExplanationContext, t, takeForExplanation(measure)]);
    if (!measure) bAdd('error', `basic.targets.${t.id}`, `方案目标「${name}」请选择衡量指标（或所选指标已被删除）`);
    const relativeIssue = relativePeriodProblem(measure?.period);
    if (relativeIssue) {
      bAdd('error', `basic.targets.${t.id}`, `方案目标「${name}」${relativeIssue}`);
    } else if (hasIncompletePeriod(measure?.period)) {
      bAdd('error', `basic.targets.${t.id}`, `方案目标「${name}」请填写有效的统计起止日期`);
    } else if (measure?.period && periodWindows(measure.period, s).some((window) => outsideScheme(window, s))) {
      bAdd('warn', `basic.targets.${t.id}`, `方案目标「${name}」的统计期间超出方案期间，请核对目标口径`, targetExplanation());
    }
    checkWindowOverlap(measure?.period, { section: 'basic', path: `basic.targets.${t.id}` });
    const orgIssue = missingOrgParameters(t.value, targetScopeOrgIds(s));
    if (orgIssue) bAdd('error', `basic.targets.${t.id}`, `方案目标「${name}」${orgIssue}`);
    if (t.value.kind === 'single' && t.value.value == null) {
      // 奖励项按目标达成率、超额达成值计奖时，目标值必填
      if (rateTargetIds.has(t.id)) bAdd('error', `basic.targets.${t.id}`, `方案目标「${name}」用于计算目标达成率，请填写目标值`);
      else bAdd('warn', `basic.targets.${t.id}`, `方案目标「${name}」未填写目标值`, targetExplanation());
    }
    if (rateTargetIds.has(t.id) && t.value.kind === 'byOrg' && !orgIssue && t.value.rows.some((row) => resolveOrgParameter(t.value as Extract<typeof t.value, { kind: 'byOrg' }>, row.orgId).value === 0)) {
      bAdd('error', `basic.targets.${t.id}`, `方案目标「${name}」用于计算目标达成率，分机构目标值不能为 0`);
    }
  });
  // 奖励项、参与条件引用了已删除的方案目标
  [...rateTargetIds].filter((id) => !b.targets.some((t) => t.id === id)).forEach(() =>
    bAdd('error', 'basic.targets', '奖励项引用的方案目标已删除，请在奖励项中重新选择目标达成率或超额达成值'));

  // 预算
  if (b.sharedBudget) {
    if (!(b.sharedBudget.amount > 0)) bAdd('error', 'basic.budgetAmount', '请在主方案核对共享预算金额');
  } else if (b.budgetUnlimited) {
    if (!b.budgetUnlimitedReason?.trim()) bAdd('error', 'basic.budgetAmount', '勾选“不设预算上限”时，请填写原因');
  } else if (b.budgetAmount == null) bAdd('error', 'basic.budgetAmount', '请填写预算金额，或勾选不设预算上限并说明原因');
  else if (!Number.isFinite(b.budgetAmount) || b.budgetAmount <= 0) bAdd('error', 'basic.budgetAmount', '预算金额须大于 0；不设上限时请勾选“不设预算上限”并说明原因');
  if (!b.budgetSubject) bAdd('warn', 'basic.budgetSubject', '请选择预算科目');
  else if (!budgetSubjectKnown(b.budgetSubject)) bAdd('warn', 'basic.budgetSubject', '预算科目不在科目表中，请重新选择');

  // 承接关系、上级发文、报备
  if (b.undertake === '02' && !b.parentDoc?.title?.trim()) bAdd('error', 'basic.parentDoc', '承接关系为总分联动型时，请填写上级发文名称');
  if (b.undertake === '02' && !b.parentDoc?.docNo?.trim()) bAdd('error', 'basic.parentDoc', '承接关系为总分联动型时，请填写上级发文文号');
  if (b.filing?.status === '已报备' && !b.filing.date) bAdd('warn', 'basic.filing', '报备状态为已报备时，请填写报备日期');
  if ((s.participants.objectType === 'org' || effectivePayChannels(s).includes('预算划拨')) && b.undertake !== '02') {
    bAdd('info', 'basic.undertake', '机构对象与预算划拨通常适用总分联动型，请核对承接关系');
  }

  // 时间节点
  const calc = calculationMeasures(s);
  const targets = targetMeasures(s);
  const active = [...calc, ...targets];
  const activeIds = new Set(active.map(({ id }) => id));
  const retained = retainedRewardMeasureIds(s);
  const usesByMeasure = new Map(s.measures.map((measure) => [measure.id, measureUses(s, measure.id)
    .map((location) => ({ location, period: measurePeriodForUse(s, measure, location) }))]));
  const usesOwnPeriod = (measure: Measure) => !!measure.period && (usesByMeasure.get(measure.id) ?? [])
    .some(({ period }) => period === measure.period);
  const usedPeriods = new Set([...s.rewards.map(({ period }) => period), ...active.filter(usesOwnPeriod).map(({ period }) => period)]
    .flatMap((period) => period?.mode === 'milestone' ? [period.milestoneId] : []));
  b.milestones.forEach((m) => {
    const o = nodeOwner(s, m.id);
    if (!o) return;
    const nAdd = (level: Issue['level'], text: string) => push({ level, section: o.section, path: o.path, rewardId: o.rewardId, text });
    const name = m.name || '未命名';
    if (usedPeriods.has(m.id) && !m.name?.trim()) nAdd('info', `${o.label}：指定期间尚未命名`);
    if (usedPeriods.has(m.id) && (!m.start || !m.end)) {
      const entry = s.statPeriods?.find(({ spec }) => spec.mode === 'milestone' && spec.milestoneId === m.id);
      const applies = (period?: PeriodSpec) => period?.mode === 'milestone' && period.milestoneId === m.id;
      const rewardIds = [...new Set([
        ...s.rewards.filter((reward) => applies(reward.period)).map(({ id }) => id),
        ...[...usesByMeasure.values()].flatMap((uses) => uses.flatMap(({ location, period }) =>
          location.rewardId && applies(period) ? [location.rewardId] : [])),
      ])];
      push({ level: 'error', section: o.section, path: o.path, ...(entry ? { focus: `stat-period-${entry.id}` } : {}),
        rewardIds, code: 'calculation-period', text: `${o.label}：指定期间「${name}」未填写起止日期` });
    }
    else if (m.start && m.end && m.start > m.end) nAdd('error', `期间「${name}」起日晚于止日`);
    // 只提示被用作统计期间的节点；回执签收截止等截止类节点本就在方案期间之后，不提示
    else if (usedPeriods.has(m.id) && outsideScheme({ start: m.start, end: m.end }, s)) nAdd('info', `期间「${name}」用作统计期间，但超出方案期间，请核对`);
  });

  // 复制来源与当前归属不同时，独立确认预算和对象范围。
  const scopeReview = copyScopeReview(s);
  if (scopeReview?.budget) push({
    level: 'error', section: 'basic', path: 'basic.copyScope', focus: 'copy-scope-budget',
    text: scopeReview.recheck.budget ? '请按当前配置重新核对预算归属和科目' : '复制来源与当前渠道或机构不同，请核对预算归属和科目',
  });
  if (scopeReview?.audience) push({
    level: 'error', section: 'participants', path: 'participants.copyScope', focus: 'copy-scope-audience',
    text: scopeReview.recheck.audience ? '请按当前配置重新核对奖励对象和统计范围' : '复制来源与当前渠道或机构不同，请核对奖励对象和统计范围',
  });

  // 复制带入的日期
  const review = s.copyReview ?? [];
  if (review.length) {
    const msName = (id: string) => b.milestones.find((m) => m.id === id)?.name || '未命名';
    const owners = conditionOwners(s);
    const usedScopes = new Set(active.map(({ scopeId }) => scopeId));
    s.rewards.forEach((reward) => {
      if ((reward.calculationGrain === 'subOrg' || reward.calculationGrain === 'unit') && reward.calculationScopeId) usedScopes.add(reward.calculationScopeId);
      if (reward.organizationPayout?.enabled && reward.organizationPayout.scopeId) usedScopes.add(reward.organizationPayout.scopeId);
    });
    const usedMilestones = new Set([...usedPeriods, ...policyDeadlines(s.policy).map(({ nodeId }) => nodeId)]);
    if (st.windowNode) usedMilestones.add(st.windowNode);
    const groups = new Map<string, { section: Issue['section']; path: string; rewardId?: string; labels: string[]; count?: number; standby?: boolean }>();
    const values: { section: Issue['section']; path: string; rewardId?: string; controlFocus?: string; text: string }[] = [];
    review.forEach((key) => {
      const [sec, id, field, phaseId] = key.split('.');
      if (key === copyDateKey.budget) { values.push({ section: 'basic', path: key, controlFocus: 'budget-copy-confirm', text: '复制带入的预算金额尚未核对' }); return; }
      if (key === copyDateKey.targets) { values.push({ section: 'basic', path: key, text: '复制带入的方案目标尚未核对' }); return; }
      if (sec === 'rewards' && key === copyDateKey.rewardItem(id)) {
        const r = s.rewards.find((x) => x.id === id);
        if (r) values.push({ section: 'rewards', path: key, rewardId: id, text: `「${r.name}」复制内容尚未核对，请确认统计范围、条件、奖励标准和兑现设置` });
        return;
      }
      if (sec === 'rewards' && field === 'standard') {
        const r = s.rewards.find((x) => x.id === id);
        if (r) values.push({ section: 'rewards', path: key, rewardId: id, text: `「${r.name}」复制带入的奖励标准（档位、金额、比例）尚未核对` });
        return;
      }
      if (sec === 'rewards' && field === 'installments') {
        const reward = s.rewards.find((item) => item.id === id);
        const part = reward?.installments?.find((item) => item.id === phaseId);
        if (reward && part) values.push({ section: 'settlement', path: `rewards.${id}.installments`, rewardId: id,
          text: `「${reward.name}」复制带入的「${part.label || '未命名期次'}」兑现安排尚未核对` });
        return;
      }
      if (sec === 'basic') {
        const nid = key.split('.')[2]; const o = nodeOwner(s, nid);
        if (!o) return;
        const standby = !usedMilestones.has(nid);
        const gk = `n:${o.path}:${standby}`;
        const g = groups.get(gk) ?? { section: o.section, path: o.path, rewardId: o.rewardId, labels: [], standby };
        g.labels.push(o.label.startsWith('业绩认定') ? o.label : `期间「${msName(nid)}」`); groups.set(gk, g);
      } else if (sec === 'settlement') {
        groups.set('settlement', { section: 'settlement', path: 'settlement.window', labels: ['兑现窗口'] });
      } else if (sec === 'rewards') {
        const r = s.rewards.find((x) => x.id === id);
        if (r) groups.set(key, { section: 'rewards', path: `rewards.${id}.period`, rewardId: id, labels: [`奖励项「${r.name}」的统计期间`] });
      } else if (sec === 'conditions') {
        const o = owners.get(key.slice('conditions.'.length));
        if (!o) return;
        const gk = `c:${o.path}`;
        const g = groups.get(gk) ?? { section: o.section, path: o.path, rewardId: o.rewardId, labels: [],
          standby: o.scopeId ? !usedScopes.has(o.scopeId) : o.section === 'measures' && !activeIds.has(o.path.slice('measures.'.length)) };
        if (!g.labels.length) g.labels.push(`${o.label}中的日期`);
        g.count = (g.count ?? 0) + 1;
        groups.set(gk, g);
      } else if (sec === 'measures') {
        const m = s.measures.find((x) => x.id === id);
        if (m) groups.set(key, { section: 'measures', path: `measures.${id}`, labels: [`指标「${measureName(m, s.measures)}」的统计期间`],
          standby: !activeIds.has(id) || !usesOwnPeriod(m) });
      }
    });
    groups.forEach((g) => push({
      level: g.standby ? 'info' : 'error', section: g.section, path: g.path, rewardId: g.rewardId,
      text: g.standby ? `${g.labels.join('、')}来自原方案，选用时请核对日期。`
        : g.path === 'participants.policy' || g.path.startsWith('participants.scopeFilters.')
        ? `复制带入的${g.labels.join('、')}尚未核对`
        : `复制带入的日期尚未核对（${g.count ?? g.labels.length} 处）：${g.labels.join('、')}`,
    }));
    values.forEach((v) => push({ level: 'error', ...v }));
  }

  /* ---------- 指标口径（D03 + D04） ---------- */
  const ctx: RCtx = { measures: s.measures, scheme:s, orgIds: parameterOrgIds(s) };
  // 参与、计奖和兑现所用指标（含间接引用）。
  const calcIds = new Set(calc.map(({ id }) => id));
  s.measures.forEach((m) => {
    const name = measureName(m, s.measures);
    const rewardIds = s.rewards.filter((r) => rewardMeasureIds(r).includes(m.id)).map((r) => r.id);
    const mAdd = (level: Issue['level'], text: string, affected = rewardIds, explanationScope?: string) =>
      push({ level, section: 'measures', text, path: `measures.${m.id}`, ...(explanationScope ? { explanationScope } : {}),
        ...(affected.length ? { rewardIds: affected } : {}) });
    if (!activeIds.has(m.id)) {
      mAdd('info', retained.has(m.id) ? `「${name}」仅用于暂存的计奖配置，恢复时请核对取数口径` : `「${name}」未被引用`);
      return;
    }
    if (commonById(m.source.common?.id)?.mode === 'complex' && !m.source.formula?.trim()) {
      mAdd('error', `「${name}」仅登记了组合定义，请在指标中心配置计算公式后重新引用`);
      return;
    }
    const ind = indicators.find((i) => i.id === m.source.indicatorId);
    // 达标次数（旧写法为统计方式，新写法为达标统计类指标 + 起算月份）：门槛、起算月份
    const countMode = countModeOf(m);
    if (countMode) {
      achieveCountProblems(countMode, s).forEach((text) => mAdd(text.includes('晚于') ? 'warn' : 'error', `「${name}」${text}`));
      const start = b.periodStart?.slice(0, 7);
      if (countMode.from && start && countMode.from < start) mAdd('info', `「${name}」的达标次数自方案期间之前起算，兑现时须取得起算月份以来的逐月数据`);
    }
    // 达标人数（个数）：按统计对象逐个计数
    const countOf = m.source.countOf;
    if (countOf) {
      if (countOf.value == null) mAdd('error', `「${name}」的达标门槛未填写`);
      if (!countOf.base.id) mAdd('error', `「${name}」未选择基础指标`);
    }
    if (countOf?.kind === 'objects' && rewardIds.length) {
      const sc = scopeOf(s, m.scopeId);
      const unit = sc && sc.relation !== 'self' ? scopeUnitOf(sc) : '';
      if (!sc || sc.relation === 'self') mAdd('info', `「${name}」统计对象为本人（本机构），取值为 1 或 0；如需统计下辖或增员人员，请在指标旁“调整”中选择统计对象`);
      else if (unit && countOf.objectUnit && unit !== countOf.objectUnit && !(unit === '人' && countOf.objectUnit === '人')) mAdd('warn', `「${name}」按“${countOf.objectUnit}”计数，统计对象的单位为“${unit}”，请核对`);
    }
    // 复合指标：口径为公式，组成指标的参数与数据情况在各自的指标上核对
    if (!ind && m.source.formula) return;
    if (!ind) { mAdd('error', '请选择指标'); return; }
    const gateError = gateProblem(m.source.entryGates);
    if (gateError) mAdd('error', `「${name}」${gateError}`);
    paramsOfSource(m.source)?.forEach((p) => {
      const v = m.source.params?.[p.key];
      if (v == null || v === '') mAdd('error', `「${name}」请填写参数“${p.label}”`);
      if (p.type === 'measure' && v != null && !s.measures.some((x) => x.id === v)) mAdd('error', `「${name}」的参数“${p.label}”请选择指标（或所选指标已被删除）`);
    });
    const measureExplanation = (details?: unknown) => JSON.stringify([dataExplanationContext, takeForExplanation(m), details]);
    if (m.dataStatus === 'gap') mAdd('warn', `「${name}」无数据源，不能自动兑现`, rewardIds, measureExplanation(rewardIds));
    if (m.dataStatus === 'import') mAdd('info', `「${name}」需在兑现前导入数据`);
    const explicitPeriod = usesOwnPeriod(m) ? m.period : undefined;
    const locations = usesByMeasure.get(m.id) ?? [];
    const periodUses = explicitPeriod ? locations.filter(({ period }) => period === explicitPeriod) : [];
    const periodRewardIds = [...new Set(periodUses.flatMap(({ location }) => location.rewardId ? [location.rewardId] : []))];
    if (m.period && samePeriodAsUse(s, m, rewardIds)) mAdd('info', `「${name}」单独设置的统计期间与使用位置相同，无需单独设置`);
    const relativeIssue = relativePeriodProblem(explicitPeriod);
    if (calcIds.has(m.id) && relativeIssue) {
      mAdd('error', `「${name}」${relativeIssue}`, periodRewardIds);
    } else if (calcIds.has(m.id) && hasIncompletePeriod(explicitPeriod)) {
      mAdd('error', `「${name}」请逐段填写有效的统计起止日期`, periodRewardIds);
    } else if (explicitPeriod && periodWindows(explicitPeriod, s).some((window) => outsideScheme(window, s))) {
      if (calcIds.has(m.id)) {
        const baseName = measureName({ ...m, scopeId: 'self', period: undefined }, s.measures);
        const scope = scopeName(scopeOf(s, m.scopeId), s.participants.objectType);
        mAdd('warn', `「${baseName}〔${scope} · ${periodText(explicitPeriod, s)}〕」使用方案期外数据，提交时请说明取数依据`, periodRewardIds,
          measureExplanation(periodRewardIds));
      } else if (!b.targets.some((t) => t.measureId === m.id)) {
        mAdd('warn', `「${name}」的统计期间超出方案期间，请核对时间口径`, rewardIds, measureExplanation());
      }
    }
    checkWindowOverlap(explicitPeriod, { section: 'measures', path: `measures.${m.id}`, rewardIds: periodRewardIds });
    // 每个使用位置独立核对。同一位置有多个窗口时，筛选日期只要和其中任一窗口相交就有可能取到数据。
    const uses = locations.flatMap(({ location, period }) => period ? [{
      name: location.label, rewardId: location.rewardId, windows: periodWindows(period, s),
    }] : []);
    m.filters.filter(isDateCondition).forEach((c) => {
      const fr = dateCondRange(c);
      if (!fr) return;
      const missed = uses.filter(({ windows }) => missesEveryWindow(fr, windows));
      if (missed.length) {
        const dn = c.field.kind === 'dimension' ? dimensions.find((d) => d.id === (c.field as { dimensionId: string }).dimensionId)?.name : '';
        const locations = [...new Set(missed.map((use) => use.name))].join('、');
        push({ level: 'warn', section: 'measures', path: `measures.${m.id}`,
          rewardIds: [...new Set(missed.flatMap(({ rewardId }) => rewardId ? [rewardId] : []))], explanationScope: measureExplanation([fr, missed]),
          text: `「${name}」的时间限定“${dn}”与统计期间不重叠${locations ? `（${locations}）` : ''}，请核对日期` });
      }
    });
  });
  // 与检查页数据准备采用相同口径。
  const avail = dataAvailability(s);
  avail.inputs.filter((input) => input.copiedPending).forEach((input) => push({
    level: 'error', section: input.section, rewardId: input.rewardId, path: copiedListKey(input), focus: ISSUE_FOCUS.dataPreparation,
    text: `复制带入的${input.kind}「${input.name.trim() || '名称待填写'}」${input.copiedRecheck ? '适用范围已变化，请重新核对' : '尚未核对适用范围'}`,
  }));
  if (avail.pendingCount || avail.eligibility.length || avail.statistics.length || avail.rewardFields.length || avail.controlFields.length) {
    push({ level: 'info', section: 'measures', focus: ISSUE_FOCUS.dataPreparation, text: avail.text });
  }

  /* ---------- 业绩认定的日期要求 ---------- */
  {
    const pAdd = (text: string) => push({ level: 'error', section: 'participants', path: 'participants.periods', text });
    policyDateProblems(s.policy).forEach(text => pAdd('业绩认定：' + text));
    policyDeadlines(s.policy).forEach((x) => { const m = s.basic.milestones.find((y) => y.id === x.nodeId); if (m && milestoneKind(m) === 'deadline' && !m.end) pAdd(`业绩认定：${deadlineSubject(x.dimensionId)}截止请填写日期`); });
    (s.policy?.dates ?? []).forEach((c) => { const v = c.value as unknown; if (v == null || v === '' || (Array.isArray(v) && (v.length < 2 || v.some((y) => !y)))) pAdd(`业绩认定：日期要求「${dimensions.find((d) => c.field.kind === 'dimension' && d.id === c.field.dimensionId)?.name ?? ''}」请填写日期`); });
  }

  /* ---------- 方案对象 ---------- */
  const thresholds = { ...s.participants.eligibility, items: objectThresholds(s) };
  for (const text of new Set(groupConditionProblems(thresholds, ctx))) {
    push({ level: 'error', section: 'participants', path: 'participants.thresholds', focus: 'participants-thresholds', text: `参加门槛${text}` });
  }
  const filters = { ...s.participants.eligibility, items: s.participants.eligibility.items.filter((item) => !isGroup(item) && item.field.kind === 'dimension') };
  groupConditionProblems(filters, ctx).forEach((text) => push({ level: 'error', section: 'participants', path: 'participants.eligibility', text: `参与对象筛选${text}` }));
  const filterConflicts = objectConditionConflicts(filters.items, s.participants.objectType);
  const thresholdConflicts = objectConditionConflicts(thresholds.items, s.participants.objectType);
  const levelConflict = objectLevelFilterProblem(s);
  if (filterConflicts.length) push({ level: 'error', section: 'participants', path: 'participants.eligibility', text: `参与对象筛选中的「${filterConflicts.join('、')}」与当前奖励对象不匹配，请调整条件。` });
  if (levelConflict) push({ level: 'error', section: 'participants', path: 'participants.eligibility', text: levelConflict });
  if (thresholdConflicts.length) push({ level: 'error', section: 'participants', path: 'participants.thresholds', focus: 'participants-thresholds', text: `参加门槛中的「${thresholdConflicts.join('、')}」与当前奖励对象不匹配，请调整条件。` });
  if (s.productDedupes?.some((d) => !d.rule.key.trim())) push({ level: 'error', section: 'participants', path: 'participants.product', focus: 'product-dedupes', text: '方案去重未选择去重对象（按谁去重），请补全或删除' });
  const staleScope = [...(s.productConversions ?? []), ...(s.productDedupes ?? [])].some((x) => x.measureIds?.some((id) => !s.measures.some((m) => m.id === id)));
  if (staleScope) push({ level: 'warn', section: 'participants', path: 'participants.product', focus: 'product-conversions', text: '方案折算或方案去重的适用指标中有已删除的指标，请核对' });
  const refMissing = (json: string) => [...json.matchAll(/"measureId":"([^"]*)"/g)].map((x) => x[1]).filter((id) => !s.measures.some((m) => m.id === id));
  if (JSON.stringify(s.participants.eligibility).includes('"dimensionId":"D05-27"')) push({ level: 'warn', section: 'participants', path: 'participants.eligibility', text: '参与条件使用了“对象资格条件”（兑现时离职/解约）；参加资格请用“在职状态”，兑现时的处理在“兑现与控制 → 退出、追回与补还”中设置' });
  if (refMissing(JSON.stringify(s.participants.eligibility)).length) push({ level: 'error', section: 'participants', path: 'participants.eligibility', text: '参与条件请选择指标（或所选指标已被删除）' });
  /* ---------- 统计范围 ---------- */
  {
    const p = s.participants;
    const sAdd = (level: Issue['level'], text: string) => push({ level, section: 'participants', path: 'participants.scopes', text });
    if (!p.scopes.length) sAdd('error', '请至少登记一个统计范围');
    p.scopes.forEach((sc) => {
      const rel = SCOPE_RELATIONS.find((x) => x.value === sc.relation);
      const name = scopeName(sc, p.objectType);
      groupConditionProblems({ id: sc.id, logic: 'and', items: sc.members ?? [] }, ctx).forEach((text) => push({
        level: 'error', section: 'participants', path: 'participants.scopes', focus: `person-box-${sc.id}`,
        text: `统计范围「${name}」的${text}`,
      }));
      if (!rel || !rel.forType.includes(p.objectType)) sAdd('error', `统计范围「${name}」不适用于当前对象类型，请重新选择归集关系`);
      else if (rel.levels && !sc.level) sAdd('error', `统计范围「${name}」请选择层级`);
      if (scopeMember(sc) && !canPickMember(sc, p.objectType)) sAdd('error', `统计范围「${name}」不适用成员范围，请改为全体成员`);
      if (sc.relation === 'eventOutlet') {
        const uses = s.measures.filter((m) => m.scopeId === sc.id).flatMap((m) => measureUses(s, m.id));
        const activeUses = uses.filter((u) => u.kind !== 'measure');
        const checked = new Set<string>();
        activeUses.forEach((u) => {
          const useKey = u.rewardId ?? u.label;
          if (checked.has(useKey)) return;
          checked.add(useKey);
          const reward = u.kind === 'reward' && s.rewards.find((r) => r.id === u.rewardId);
          if (!reward) {
            sAdd('error', `「${name}」须在按场次计算的奖励项中取值。请核对：${u.label}`);
          } else if (grainOf(reward, s.measures) !== 'event') {
            push({
              level: 'error', section: 'rewards', rewardId: reward.id, path: `rewards.${reward.id}.period`,
              text: `「${reward.name}」使用了「${name}」，须在按场次计算时取值，请核对计算单位`,
            });
          }
        });
        if (activeUses.length) sAdd('warn', `统计范围「${name}」需要活动记录的归属网点编码和同网点业务数据，兑现前请核对关联`);
      }
      if (sc.relation === 'subOrg' && p.objectType === 'org') {
        const problem = subordinateScopeProblem(sc, p.orgLevel);
        if (problem) push({
          level: 'error', section: 'participants', path: `participants.scopes.${sc.id}`, focus: `scope-${sc.id}`,
          rewardIds: s.rewards.filter((reward) => reward.calculationGrain === 'subOrg' && reward.calculationScopeId === sc.id).map((reward) => reward.id),
          text: problem === 'level' ? `统计范围「${name}」的层级与奖励对象不匹配，请重新选择或清除原层级并填写报送名单` : '请为下辖机构选择层级或填写报送名单名称',
        });
        if (sc.memberListName?.trim()) sAdd('warn', `统计范围「${name}」按「${sc.memberListName.trim()}」取数，兑现前需提供名单并核对机构归属`);
      }
    });
    const dup = p.scopes.filter((a, i) => p.scopes.findIndex((b) => b.relation === a.relation
      && (b.level ?? '') === (a.level ?? '') && scopeMember(b) === scopeMember(a) && (b.memberListName?.trim() ?? '') === (a.memberListName?.trim() ?? '')
      && scopeAttributionKey(b) === scopeAttributionKey(a) && JSON.stringify(b.members ?? []) === JSON.stringify(a.members ?? [])) !== i);
    if (dup.length) sAdd('warn', `统计范围「${scopeName(dup[0], p.objectType)}」重复登记，请合并`);
    s.measures.filter((m) => !p.scopes.some((x) => x.id === m.scopeId)).forEach((m) => sAdd('error', `指标「${measureName(m, s.measures)}」选用的统计范围已不存在，请重新选择`));
    if (p.objectType === 'org' && !p.orgLevel) push({ level: 'error', section: 'participants', path: 'participants.object', text: '对象为机构时，请选择机构层级' });
    if (p.objectType === 'org' && s.rewards.length && !s.settlement.redistribution?.trim()) push({ level: 'warn', section: 'settlement', path: 'settlement.redistribution', text: '对象为机构，请说明奖励到机构后的分配办法（不再分配的请注明）' });
  }
  if (s.participants.population.mode === 'list' && !s.participants.population.listName.trim()) push({
    level: 'error', section: 'participants', path: 'participants.population', controlFocus: PARTICIPANT_ROSTER_NAME,
    text: '使用报送名单时，请填写名单名称',
  });

  /* ---------- 奖励项 ---------- */
  if (!s.rewards.length) push({ level: 'error', section: 'rewards', focus: ISSUE_FOCUS.rewardAdd, text: '请至少添加一个奖励项' });
  const rewardIdSet = new Set(s.rewards.map(r => r.id));
  const { objectType, orgLevel, orgScope } = s.participants;
  s.rewards.forEach((r) => {
    const explanationFor = (configuration: unknown) => JSON.stringify([
      b.orgId, b.channel, b.periodStart, b.periodEnd, [...(orgScope ?? [])].sort(),
      objectType, orgLevel, periodText(r.period, s), r.periodic?.periods, configuration,
    ]);
    const add = (level: Issue['level'], field: string, text: string, code?: Issue['code'], explanationScope?: string) =>
      push({ level, section: 'rewards', rewardId: r.id, path: `rewards.${r.id}.${field}`, text: `「${r.name}」${text}`, ...(code ? { code } : {}), ...(explanationScope ? { explanationScope } : {}) });
    // 分期兑现、兑现结果计入、计税在“兑现与控制 → 各奖励项的兑现设置”中设置
    const relAdd = (level: Issue['level'], field: string, text: string, explanationScope?: string) =>
      push({ level, section: 'settlement', path: `rewards.${r.id}.${field}`, text: `「${r.name}」${text}`, ...(explanationScope ? { explanationScope } : {}) });
    const addConditions = (group: ConditionGroup | undefined, field: string, label: string, required = false) => {
      groupConditionProblems(group, ctx, required).forEach((text) => add('error', field, `${label}${text}`, 'condition-value'));
    };
    const relativeIssue = relativePeriodProblem(r.period);
    if (relativeIssue) add('error', 'period', relativeIssue, 'calculation-period');
    else if (hasIncompletePeriod(r.period)) add('error', 'period', '请逐段填写有效的统计起止日期');
    else if (periodWindows(r.period, s).some((window) => outsideScheme(window, s))) add('error', 'period', '奖励项统计期间超出方案期间');
    checkWindowOverlap(r.period, { section: 'rewards', path: `rewards.${r.id}.period`, rewardId: r.id });
    if (r.calculationGrain === 'unit') {
      const scope = s.participants.scopes.find((item) => item.id === r.calculationScopeId);
      if (!scope || !UNIT_GRAIN_RELATIONS.includes(scope.relation)) add('error', 'period', '计奖单位为逐个下辖团队或网点时，请选择下辖团队或网点');
      else if (UNIT_GRAIN_RELATIONS.includes(scope.relation) && scope.relation === 'subTeam' && !scope.level) add('error', 'period', '请选择计奖单位的团队层级');
    }
    if (r.calculationGrain === 'subOrg') {
      const scope = s.participants.scopes.find((item) => item.id === r.calculationScopeId && item.relation === 'subOrg');
      if (s.participants.objectType !== 'org' || !scope) add('error', 'period', '逐个下辖机构计奖须设置机构为奖励对象，并选择下辖机构统计范围');
      else if (!subordinateScopeProblem(scope, s.participants.orgLevel)) add('info', 'period', '兑现前按下辖机构逐家核对结果，再归集至所属奖励机构');
    }
    eligibilityHints(s, r).forEach((t) => add('warn', 'eligibility', t));
    if (r.eligibility.some((g) => g.effect === 'coefficient')) add('warn', 'eligibility', '本项条件中有“不满足按系数调整”的旧设置，请改在“限制与调整”中添加系数');
    if (JSON.stringify(r.eligibility).includes('"dimensionId":"D05-27"')) add('warn', 'eligibility', '本项条件使用了“对象资格条件”（兑现时离职/解约），请改在“兑现与控制 → 退出、追回与补还”中统一设置');
    const rewardRefs = Array.from(JSON.stringify([r.standard, r.extraParts, r.eligibility, r.settlementMonthEligibility, r.controls]).matchAll(/"kind":"reward","rewardId":"([^"]+)"/g));
    if (rewardRefs.some(x => x[1] === r.id)) add('error', 'standard', '不能引用本奖励项自身的计算结果');
    r.eligibility.forEach((group, index) => addConditions(group, 'eligibility', `本项条件第${index + 1}组`, true));
    if (r.settlementMonthEligibility) {
      addConditions(r.settlementMonthEligibility, 'eligibility', '兑现月条件', true);
      add('info', 'eligibility', '正式兑现前需按该批次所属月份核对兑现月条件');
    }
    addConditions(r.periodic?.achievement, 'periodic', '本期达成条件');
    addConditions(r.periodic?.stopWhen, 'periodic', '停止享受条件');
    const reported = verifiedRanking(r.standard)?.reportUnit;
    if (reported?.enabled) {
      if (grainOf(r, s.measures)) add('error', 'period', '按报送对象计奖时，请将计算单位改为按奖励对象汇总', 'calculation-unit');
      if (r.organizationPayout?.enabled) push({
        level: 'error', section: 'settlement', rewardId: r.id, path: `rewards.${r.id}.organizationPayout`,
        text: `「${r.name}」按报送对象计奖，请取消按人员所属机构汇总，实际领取方可在领取安排中登记`,
      });
    }
    const boundRate = r.standard.mode === 'fixed' && r.standard.output.type === 'rate' && r.rateSource;
    if (boundRate && !rateCoefficient(r)) add('error', 'standard', '请选择有效的比例取值系数表');
    standardIssues(r.standard, ctx, !!boundRate && boundRate.mode === 'direct').forEach(issue => push({
      ...issue, section: 'rewards', rewardId: r.id, path: `rewards.${r.id}.standard`, text: `「${r.name}」${issue.text}`,
      ...(issue.explanationScope ? { explanationScope: explanationFor(issue.explanationScope) } : {}),
    }));
    for (const rule of r.groupInclusions ?? []) {
      const output = s.measures.find(m => m.id === rule.target.measureId && groupTarget(m) && rewardMeasureIds(r).includes(m.id));
      const errors = output ? groupProblems(rule, s) : ['该营业组数已移出本项，请恢复引用或移除计入条件'];
      errors.forEach(error => add('error', 'recordProcessing', '营业组计入条件：' + error));
    }
    const processing = r.recordProcessing;
    if (processing) {
      const measure = s.measures.find((item) => item.id === processing.measureId && rewardMeasureIds(r).includes(item.id));
      const problems = [
        !measure && '请选择本奖励项正在引用的指标',
        usesResultList(processing) && !processing.listName.trim() && '请填写核定结果清单',
        !processing.steps.length && !processing.detailsOnly && !r.groupInclusions?.some(rule => rule.target.measureId === processing.measureId) && '请至少添加一个处理步骤',
        ...processing.steps.flatMap((step, index) => {
          const fields = recordStepProblems(step);
          if (step.kind === 'countGroup' && step.qualifyingMeasure) {
            const id = step.qualifyingMeasure.measureId;
            if (id === processing.measureId || !s.measures.some((item) => item.id === id && item.unitLabel === '人')) {
              fields.push('选择有效的组内人员口径');
            }
          }
          return fields.length ? [`第${index + 1}步请${fields.join('、')}`] : [];
        }),
      ].filter(Boolean);
      problems.forEach((problem) => add('error', 'recordProcessing', `统计明细处理：${problem}`));
      if (!problems.length && usesResultList(processing)) add('warn', 'recordProcessing',
        '统计明细处理须按核定清单供数，请说明核验安排',
        undefined, explanationFor([processing, measure, ...measuresWithDependencies(s, measureIdsIn(processing)),
          s.participants.scopes, s.productScope, s.policy, s.statPeriods]));
    }
    const limitedTiers = [r.standard, ...(r.extraParts ?? []).map((part) => part.standard)].flatMap((std) => {
      const base = activeBaseStandard(std);
      return base?.mode === 'tier' && base.rows.some((row) => row.recordLimit != null) ? [base] : [];
    });
    if (limitedTiers.length) {
      if (!grainOf(r, s.measures) || limitedTiers.some((tier) => tier.method !== 'highest')) add('error', 'standard', '档位数量上限适用于逐明细的整档计奖，请核对计算单位与分档方式');
      else add('warn', 'standard', '兑现前按全期记录复核各档计奖数量和超限时的选择依据');
    }
    r.extraParts?.forEach(part => standardIssues(part.standard, ctx).forEach(x => add(x.level, 'extraParts', `追加计算「${part.label}」${x.text}`, x.code,
      x.explanationScope ? explanationFor(x.explanationScope) : undefined)));
    const payout = r.organizationPayout;
    const payoutScope = payout?.enabled && payout.scopeId ? scopeOf(s, payout.scopeId) : undefined;
    if (payout?.enabled) {
      const payoutIssue = (text: string) => push({
        level: 'error', section: 'settlement', rewardId: r.id,
        path: `rewards.${r.id}.organizationPayout`, text: `「${r.name}」${text}`,
      });
      if (s.participants.objectType !== 'person') payoutIssue('仅人员计奖时可归集到所属机构');
      if (payoutScope?.relation !== 'ownOrg' || !payoutScope.level) payoutIssue('请选择带机构层级的领取机构范围');
      if (!payout.period) payoutIssue('请选择金额汇总周期');
    }
    r.controls.forEach((c) => {
      const pv = c.type === 'cap' || c.type === 'floor' || c.type === 'deduct' ? c.value : c.type === 'quota' && !c.groupBy ? c.byOrg : undefined;
      const orgIssue = pv && missingOrgParameters(pv, ctx.orgIds);
      if (orgIssue) add('error', 'controls', orgIssue);
      if (c.type === 'admissionRef') {
        if (!admissionListFor(c, s, r.id)) add('error', 'controls', '请选择有效的来源入围名单');
        if (!c.matchBasis.trim()) add('error', 'controls', '请填写入围名单与本奖励项的关联依据');
      }
      if (c.type === 'quota') {
        const groupError = groupedQuotaProblem(c);
        if (groupError) add('error', 'controls', groupError);
        const byOrg = c.groupBy ? undefined : c.byOrg;
        const orgLimits = byOrg?.kind === 'byOrg' ? [byOrg.defaultValue, ...byOrg.rows.map((row) => row.value)] : [byOrg?.value];
        if (!c.groupBy && c.total != null && (!Number.isSafeInteger(c.total) || c.total <= 0)) add('error', 'controls', '总名额须填写为正整数');
        if (orgLimits.some((limit) => limit != null && (!Number.isSafeInteger(limit) || limit < 0))) {
          add('error', 'controls', '分机构名额须填写为非负整数');
        }
        if (!c.groupBy && c.total == null && !orgLimits.some((limit) => limit != null)) {
          add(c.verification ? 'error' : 'warn', 'controls', '名额上限尚未填写，请核对总名额或分机构名额',
            undefined, c.verification ? undefined : explanationFor(c));
        }
        if (c.verification) {
          const rule = c.verification;
          if (!rule.stage) add('error', 'controls', '请选择名额核定阶段');
          if (!rule.listName.trim()) add('error', 'controls', '请填写名额核定名单名称');
          if (!rule.tieBreak.trim()) add('warn', 'controls', '名额同序处理待确认，请补充或说明核定依据', undefined, explanationFor(c));
        }
      }
      if (c.type === 'coefficient' && c.rateTable && rateCoefficient(r)?.id !== c.id) return;
      if (c.type === 'coefficient' && !c.when && !c.table?.length) add('error', 'controls', `「${c.label}」请填写系数表`);
      const afterTotal = isObjectTotalControl(c) || isOrganizationPayoutControl(c);
      if (c.type === 'coefficient' || c.type === 'deduct') {
        addConditions(c.when, 'controls', `限制与调整「${c.label}」`, afterTotal && !!c.when);
      }
      if (c.type === 'coefficient') {
        if (!c.when && (c.keyRef || c.table?.length) && !refOk(c.keyRef, ctx)) add('error', 'controls', `「${c.label}」请选择调节依据`);
        if (!c.when) coefficientTableIssues(c).forEach(issue => push({
          ...issue, section: 'rewards', rewardId: r.id, path: `rewards.${r.id}.controls`, text: `「${r.name}」「${c.label}」${issue.text}`,
          ...(issue.level === 'warn' ? { explanationScope: explanationFor(c) } : {}),
        }));
        if (afterTotal && c.when && !Number.isFinite(c.value)) add('error', 'controls', `「${c.label}」请填写系数`);
        if (!c.when && c.targetId) {
          const target = s.basic.targets.find(t => t.id === c.targetId);
          if (!target || c.keyRef?.kind !== 'measure' || c.keyRef.measureId !== target.measureId)
            add('error','controls', '目标或对应的实际指标已变更，请重新选择系数分档依据');
          else {
            const values = target.value.kind === 'single' ? [target.value.value]
              : [...target.value.rows.map(row => row.value), ...(target.value.defaultValue == null ? [] : [target.value.defaultValue])];
            if (!values.length || values.some(v => v == null || !Number.isFinite(v) || v <= 0))
              add('error','controls', '用于计算达成率的目标值须大于零，请核对方案目标');
          }
        }
        if (!c.when && !c.targetId && c.table?.some((row) => row.useActualRate) && fieldUnit(c.keyRef, ctx) !== '%') {
          add('error', 'controls', `「${c.label}」按实际百分比调整时，分档依据须为百分比指标`);
        }
        if (isObjectTotalControl(c) && grainOf(r, s.measures)) add('info', 'controls', `「${c.label}」须先汇总到奖励对象，再按各奖励对象的指标核对调整结果`);
        if (isOrganizationPayoutControl(c)) {
          if (!payout?.enabled) {
            add('error', 'controls', `「${c.label}」请先在领取与分配中配置所属机构归集，或修改系数作用阶段`);
            return;
          }
          const fields: FieldRef[] = [];
          if (c.when) eachCondition(c.when, ({ field }) => fields.push(field));
          else if (c.keyRef) fields.push(c.keyRef);
          const references = fields.map((field) => field.kind === 'measure' ? s.measures.find((measure) => measure.id === field.measureId) : undefined);
          if (payoutScope && references.some((measure) => measure?.scopeId !== payoutScope.id)) {
            add('error', 'controls', `「${c.label}」请选择与领取机构范围一致的指标`);
          }
          if (payout.period === 'scheme' && r.periodic && references.some((measure) => measure && !measure.period)) {
            add('error', 'controls', `「${c.label}」按方案期汇总各期时，请单独指定机构调整指标的统计期间`);
          }
          add('info', 'controls', `「${c.label}」按领取机构汇总后的金额核对调整结果`);
        }
      }
    });
    if (r.periodic) {
      const usesStat = /"kind":"period","stat":"(achieveSeq|consecutive|achievedBefore|firstAchieved)"/.test(JSON.stringify([r.standard, r.eligibility, r.controls, r.periodic.stopWhen]));
      if (usesStat && !r.periodic.achievement?.items.length) add('error', 'periodic', '引用了达成序号、连续达成、累计达成或首期达成，请设置“本期达成标准”', 'calculation-period');
      if (r.periodic.periods.mode === 'relative') {
        if (!Number.isInteger(r.periodic.periods.count) || r.periodic.periods.count < 1) {
          add('error', 'periodic', '逐期计算请填写有效的考核期数', 'calculation-period');
        }
        const firstIssue = periodSegmentProblem(r.periodic.periods.firstSegments);
        if (firstIssue) add('error', 'periodic', `首期${firstIssue}`, 'calculation-period');
      }
    } else if (JSON.stringify([r.standard, r.eligibility, r.controls, r.extraParts]).includes('"kind":"period"')) {
      add('error', 'periodic', '本项仍使用逐期指标。请恢复逐期计算，或调整相关条件和奖励标准。', 'calculation-period');
    }
    if (r.installments?.length || r.installmentBalance) {
      (r.installments ?? []).forEach((part, index) => {
        groupConditionProblems(part.condition, ctx).forEach((text) => relAdd('error', 'installments', `第${index + 1}期兑现条件${text}`));
        groupConditionProblems(part.recovery?.condition, ctx).forEach((text) => relAdd('error', 'installments', `第${index + 1}期追回条件${text}`));
      });
      installmentPlanProblems(r.installments ?? [], r.installmentBalance, b.milestones).forEach((text) => relAdd('error', 'installments', text));
      if (r.installmentBalance?.difference === 'review') {
        relAdd('warn', 'installments', '预兑现款在终核时的冲抵口径待确认，请说明处理依据',
          explanationFor([r.installmentBalance, r.installments?.map((part) => [part, installmentWhenText(part, b.milestones)]),
            r.standard, r.eligibility, r.settlementMonthEligibility]));
      }
    }
  });

  /* ---------- 兑现与控制 ---------- */
  const sAdd = (level: Issue['level'], path: string, text: string) => push({ level, section: 'settlement', path, text });
  const assigned = new Set<string>();
  for (const [index, arrangement] of (st.recipientArrangements ?? []).entries()) {
    const { id, rewardIds, primary, fallback, listName } = arrangement;
    const focus = recipientListInput(id).focus;
    const path = `settlement.recipientArrangements.${id}`;
    const invalid = [
      !rewardIds.length && '请选择适用奖励项',
      rewardIds.some((rewardId) => !rewardIdSet.has(rewardId)) && '请移除已删除的奖励项',
      rewardIds.some((rewardId) => assigned.has(rewardId)) && '相同奖励项已有另一项领取安排',
      !primary.trim() && '请填写正常领取人',
      fallback && (!fallback.when.trim() || !fallback.recipient.trim()) && '请填写代领条件和代领人',
      !listName.trim() && '请填写领取核定清单',
    ].filter(Boolean);
    rewardIds.forEach((rewardId) => assigned.add(rewardId));
    const label = `第${index + 1}项领取安排`;
    if (invalid.length) {
      invalid.forEach((problem) => push({ level: 'error', section: 'settlement', path, focus, text: `${label}：${problem}` }));
    } else {
      push({ level: 'warn', section: 'settlement', path, focus,
        text: `${label}按「${listName.trim()}」核定已获奖对象及实际领取人，请说明核验安排`,
        explanationScope: JSON.stringify([b.orgId, b.channel, b.periodStart, b.periodEnd, orgScope, arrangement, st.window, st.channels,
          s.rewards.filter((reward) => rewardIds.includes(reward.id)).map(({ id, organizationPayout, settlementMonthEligibility, installments }) => [id, organizationPayout, settlementMonthEligibility, installments])]) });
    }
  }
  if (st.proxyNote?.trim() && !assigned.size) {
    push({ level: 'warn', section: 'settlement', path: 'settlement.proxyNote', focus: ISSUE_FOCUS.settlementPayee,
      text: '已登记原方案级代领说明，请核对适用奖励项及实际领取人',
      explanationScope: JSON.stringify([b.orgId, b.periodStart, b.periodEnd, st.proxyNote, s.rewards.map(({ id }) => id)]) });
  }
  if (st.method === 'reimburse' && st.channels.length && (st.channels.length !== 1 || st.channels[0] !== '费用报销')) {
    sAdd('error', 'settlement.method', '报销制仅使用费用报销通道，请调整兑现方式或核对主方案指定的通道');
  }
  if (st.window?.start && st.window.end && st.window.start > st.window.end) sAdd('error', 'settlement.window', '兑现窗口起日晚于止日');
  if (st.window?.start && b.periodEnd && st.window.start < b.periodEnd) sAdd('error', 'settlement.window', '兑现窗口起日早于方案期间止日');

  const capIssue = (text: string, controlFocus?: string) => push({ level: 'error', section: 'settlement', path: 'settlement.schemeCap', text, controlFocus });
  const carryover = st.schemeCap.carryover;
  if (carryover) {
    const { sourceId, total, amountBasis } = carryover;
    const source = schemes?.find(scheme => scheme.id === sourceId);
    if (!schemeCapActive(s)) capIssue('使用前序方案结余时，请在基本信息填写本方案预算金额');
    if (!sourceId) capIssue('请选择前序方案', 'budget-predecessor');
    else if (sourceId === s.id || sourceId === s.change?.fromId || (schemes && (!source || !canLinkBudgetPredecessor(s, source)))) {
      capIssue('前序方案已不可用或预算归属不一致，请重新选择', 'budget-predecessor');
    } else if (source?.settlement.schemeCap.carryover || schemes?.some(peer => {
      const priorId = peer.settlement.schemeCap.carryover?.sourceId;
      return !!priorId && peer.status !== 'archived' && !sameCode(peer, s) && peer.id !== s.change?.fromId
        && peer.change?.fromId !== s.id && (priorId === sourceId || priorId === s.id || priorId === s.change?.fromId);
    })) {
      capIssue('前序结余已有其他引用或属于另一项结余回补，请核对共享范围', 'budget-predecessor');
    }
    if (total == null || !Number.isFinite(total) || total <= 0) capIssue('请填写大于 0 的共享预算总额', 'shared-budget-total');
    else if (schemeCapActive(s) && total < b.budgetAmount!) capIssue('共享预算总额不能低于本方案预算金额', 'shared-budget-total');
    if (!amountBasis.trim()) capIssue('请填写前序方案扣减金额的核定依据', 'predecessor-amount-basis');
    push({ level: 'warn', section: 'settlement', path: 'settlement.schemeCap',
      text: '使用前序方案结余时，兑现前须核对前序核定金额及本方案可用预算，请说明核对依据',
      explanationScope: JSON.stringify([carryover, b.budgetAmount, st.schemeCap.overflow, source?.basic.budgetAmount, source?.settlement.schemeCap, source?.version]),
    });
  }
  if (schemeCapActive(s)) {
    const tierTotal = cappedTierTotal(s);
    const budget = st.schemeCap.base === 'custom' ? st.schemeCap.value : b.budgetAmount;
    if (!st.schemeCap.overflow && (carryover || !(tierTotal != null && budget != null && tierTotal <= budget))) capIssue('请选择预算超出时的处理方式');
    if (st.schemeCap.base === 'custom' && (st.schemeCap.value == null || !Number.isFinite(st.schemeCap.value) || st.schemeCap.value <= 0)) capIssue('请填写大于 0 的方案总额上限');
    if (st.schemeCap.overflow === 'priority' && (!st.schemeCap.priorityRewardIds?.length || st.schemeCap.priorityRewardIds.some(id => !rewardIdSet.has(id)))) capIssue('分层兑付请选择仍有效的全额兑付奖励项');
    if (st.schemeCap.overflow === 'truncate') {
      const rule = st.schemeCap.firstCome;
      if (!rule?.remainder) capIssue('请选择先到先得在余额不足时的处理方式');
      if (!rule?.orderBasis.trim() || !rule?.tieBreak.trim()) sAdd('warn', 'settlement.schemeCap', '先到先得的排序依据或同序处理待确认，请补充或说明核定依据');
      sAdd('info', 'settlement.schemeCap', '先到先得的批量顺序及尾笔金额须按核定清单复核');
    }
  }
  const seenRewardPairs = new Map<string, Scheme['settlement']['relations'][number]['relation']>();
  const rewardsById = new Map(s.rewards.map((reward) => [reward.id, reward]));
  const comparisonScopes = new Map(s.rewards.map((reward) => [reward.id, rewardComparisonScope(s, reward)]));
  st.relations.forEach((relation) => {
    if (relation.a === relation.b || !rewardIdSet.has(relation.a) || !rewardIdSet.has(relation.b)) {
      sAdd('error', 'settlement.relations', '奖励项之间的关系须选择两个不同且有效的奖励项');
      return;
    }
    const key = rewardPairKey(relation.a, relation.b);
    const names = `「${rewardsById.get(relation.a)!.name}」与「${rewardsById.get(relation.b)!.name}」`;
    const previous = seenRewardPairs.get(key);
    if (previous) {
      sAdd('error', 'settlement.relations', previous === relation.relation
        ? `${names}登记了多条兑现关系，请核对后保留一条`
        : `${names}的兑现关系不一致，请核对后保留一条`);
      return;
    }
    seenRewardPairs.set(key, relation.relation);
    if (relation.relation === 'both') return;
    if (relation.relation === 'exclusive' && !validPriority(relation)) sAdd('error', 'settlement.relations', `${names}不可兼得，请指定同时达标时优先发哪项`);
    const left = comparisonScopes.get(relation.a)!;
    const right = comparisonScopes.get(relation.b)!;
    if (relation.relation === 'highestEach' && (!left.grain || left.grain !== right.grain)) {
      sAdd('error', 'settlement.relations', `${names}按被统计单位择高时须使用同一明细单位`);
    }
    const problems = rewardPairScopeProblems(left, right);
    if (problems.length) {
      sAdd('warn', 'settlement.relations', `${names}${problems.join('')}提交时请说明比较对象、批次及使用的金额。`);
    }
  });
  if (priorityCycle(st.relations)) sAdd('error', 'settlement.relations', '奖励项兑现优先顺序形成循环，请调整优先项');
  if (!st.crossSchemePolicy) sAdd('error', 'settlement.crossScheme', '请选择与同期其他方案的关系');
  else if (st.crossSchemePolicy === 'specified' && !st.crossScheme.length) sAdd('error', 'settlement.crossScheme', '请登记至少一个指定方案及兼得关系');
  if (st.crossSchemePolicy === 'specified') st.crossScheme.forEach((c) => {
    if (c.schemeId) return;
    if (!c.schemeName.trim()) sAdd('error', 'settlement.crossScheme', '请选择已收录方案或填写外部方案名称');
    else if (c.relation !== 'both') sAdd('warn', 'settlement.crossScheme', `与外部方案「${c.schemeName.trim()}」的关系需人工核对兑现历史（${labelOf(CROSS_SCHEME_RELATIONS, c.relation)}）`);
  });
  (st.removedPresets ?? []).forEach((x) => { if (!x.reason.trim()) sAdd('error', 'settlement.clawbacks', `删除预置的“${x.trigger}”处理时，请填写原因`); });

  /* ---------- 待明确事项 ---------- */
  const secOf = (path: string): Issue['section'] => (['rewards', 'settlement', 'measures', 'participants'].find((k) => path.startsWith(k)) as Issue['section']) ?? 'basic';
  s.pending.filter((p) => !p.resolved).forEach((p) => push({ level: 'info', section: secOf(p.path), path: p.path, text: `待明确：${p.text.replace(/^待(?:确认|明确)[：:]?/, '')}` }));
  return issues;
}

/** 问题是否属于某个奖励项（含该奖励项引用的指标的问题） */
export const issueOfReward = (i: Issue, rid: string) => i.rewardId === rid || !!i.rewardIds?.includes(rid);

/**
 * 本项条件与其他位置重复的提醒：
 *   与“对象与范围”的参加门槛用了同一指标——门槛已对全部奖励项生效；
 *   与本项分档依据用了同一指标——起奖线直接写为第一档的起点。
 */
export function eligibilityHints(s: Scheme, r: Scheme['rewards'][number]): string[] {
  const ids = (v: unknown) => Array.from(JSON.stringify(v ?? null).matchAll(/"kind":"measure","measureId":"([^"]+)"/g)).map((x) => x[1]);
  const sig = (id: string) => { const m = s.measures.find((x) => x.id === id); return m ? `${caliberKey(m)}|${takeKey(m)}` : id; };
  const mine = [...new Set(ids(r.eligibility))];
  if (!mine.length) return [];
  const name = (id: string) => { const m = s.measures.find((x) => x.id === id); return m ? measureName(m, s.measures) : '指标'; };
  // 参加门槛：同一指标且要求相同才算重复（本项要求更高属于正常情形）
  const leaves = (v: unknown): Condition[] => (Array.isArray(v) ? v.flatMap(leaves) : v && typeof v === 'object' ? ('items' in v ? leaves((v as { items: unknown }).items) : 'field' in v ? [v as Condition] : []) : []);
  const req = (c: Condition) => (c.field.kind === 'measure' ? `${sig(c.field.measureId)}|${c.op}|${JSON.stringify(c.targetId ? {target:c.targetId} : c.value ?? null)}` : '');
  const gate = new Set(leaves(objectThresholds(s)).map(req).filter(Boolean));
  const std = activeBaseStandard(r.standard);
  // 只提醒单一分档依据的情形；两个分档依据交叉时起奖线写进档位并不更清楚
  const simpleGate = r.eligibility.length === 1 && r.eligibility[0].items.length === 1 && !isGroup(r.eligibility[0].items[0]) && !r.eligibility[0].items[0].targetId && !r.eligibility[0].people && ['gt','gte'].includes(r.eligibility[0].items[0].op);
  const tier = new Set(simpleGate && std?.mode === 'tier' && std.method !== 'progressive' && std.keys.length === 1 ? ids(std.keys).map(sig) : []);
  const out: string[] = [];
  leaves(r.eligibility).filter((c) => gate.has(req(c))).forEach((c) => out.push(`本项条件中的「${c.field.kind === 'measure' ? name(c.field.measureId) : ''}」与“对象与范围”的参加门槛相同，门槛已对全部奖励项生效，请在本项删除`));
  mine.filter((id) => tier.has(sig(id))).forEach((id) => out.push(`本项条件中的「${name(id)}」与分档依据是同一指标，起奖线请直接写为第一档的起点`));
  return out;
}
