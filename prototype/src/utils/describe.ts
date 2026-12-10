import { resolveOrgParameter } from './orgParameter';
import { groupFormula, groupScopeText } from './groupInclusion';
import { usesResultList } from './recordProcessing';
/**
 * 配置的文字表述。用于：奖励项“规则预览”、区块折叠摘要、检查页“方案说明”、指标引用的系统名称。
 * 规则：只表述已配置的内容；缺值以“未填写”标出，不做推测。
 */
import type {
  Condition, ConditionGroup, Control, FieldRef, Measure, MeasureSource, Output, ParamValue, PeriodSegment, PeriodSpec,
  Range, RewardItem, Scheme, Standard, StatScope, TierRow,
} from '@/types/scheme';
import { isGroup } from '@/types/scheme';
import { installmentWhenText, recoveryTargetNames } from './installments';
import { recordStepText } from './recordProcessing';
import { verifiedRanking } from './verifiedRanking';
import type { MeasureUseLoc } from './measureUsage';
import { quotaDimension, quotaOrderBasis } from './groupQuota';
import { gateText } from './indicatorGates';
import { commonById, dimensions, indicators, orgName, paramsOfSource } from '@/mock/library';
import {
  anchorLabel, CONDITIONAL_PICK, FIRST_COME_REMAINDER, PAY_CHANNELS, POOL_CAP_ORDER, POOL_REMAINDER, rewardRelationText, SETTLE_METHODS, TIER_METHODS, channelDisplayName, dimDisplayName, labelOf, rewardPeriodBasisText,
} from './labels';

/** 缺值占位文字 */
export const TODO = '未填写';

export function firstComeLines(cap: Scheme['settlement']['schemeCap']): string[] {
  if (cap.overflow !== 'truncate') return [];
  return [
    `排序依据：${cap.firstCome?.orderBasis.trim() || '待确认'}`,
    `同序处理：${cap.firstCome?.tieBreak.trim() || '待确认'}`,
    `余额不足时：${FIRST_COME_REMAINDER.find((item) => item.value === cap.firstCome?.remainder)?.label ?? TODO}`,
  ];
}

export function carryoverLines(cap: Scheme['settlement']['schemeCap']): string[] {
  const carryover = cap.carryover;
  if (!carryover) return [];
  return [
    `前序方案 · ${carryover.sourceName || '未选择'}`,
    `共享预算总额 · ${carryover.total == null ? TODO : fmtMoney(carryover.total) + ' 元'}`,
    `前序核定金额依据 · ${carryover.amountBasis.trim() || TODO}`,
    '本方案可兑上限按共享预算总额减前序核定用费确定，差额为负时按零处理。兑现前核对实际可用预算。',
  ];
}

/** 字段引用的查找范围：方案指标引用；withPeriod=true 时可引用逐期指标 */
import { peopleConditionText } from './conditionSubjects';
import { activeBaseStandard, formulaText, usesBase } from './formula';
import { measureIdsIn } from './measureUsage';
import { targetIdsIn, targetOf, targetRefDefinition, targetRefLabel, targetRefUnit } from './targetRate';
import { achieveCountText, countModeOf, countSpanText, countSuggestName, isAchieveCount, isPeriodCount } from './achieveCount';
import { unitGrainName, periodAggText, statModeText, SCOPE_RELATIONS, milestoneLabel, objectName, personDimsOf, policyApplies, scopeName, scopeOf } from './fixedRules';

export const SETTLEMENT_MONTH_CONDITION = '兑现月条件';

type RecordGrain = Exclude<NonNullable<RewardItem['calculationGrain']>, 'object'>;
export type MCtx = { measures: Measure[]; withPeriod?: boolean; grain?: RecordGrain | null; scheme?: Scheme; reward?: RewardItem;
  reviewUse?: 'participation' | 'reward' | 'settlementMonth' | 'installment' };

export const schemeCtx = (s: Scheme, r?: RewardItem): MCtx => ({ measures: s.measures, withPeriod: !!r?.periodic, grain: r ? grainOf(r, s.measures) : null, scheme: s, reward: r });

export const periodStatLabel: Record<string, { label: string; unit: string }> = {
  periodIndex: { label: '本期序号（第几期）', unit: '期' },
  achieveSeq: { label: '本期达成序号（第几次达成）', unit: '次' },
  consecutive: { label: '截至本期连续达成期数', unit: '期' },
  achievedBefore: { label: '截至上期累计达成次数', unit: '次' },
  firstAchieved: { label: '首期是否达成', unit: '是/否' },
};

/** D04 中“是=剔除”的开关型字段 */
const EXCLUDE_SWITCH = ['D04-12', 'D04-13', 'D04-14', 'D04-15'];

export const fmtMoney = (v: number | null | undefined) =>
  v == null ? TODO : v >= 10000 && v % 100 === 0 ? `${(v / 10000).toLocaleString()}万` : v.toLocaleString();

export const fmtNum = (v: number | null | undefined, unit = '') => {
  if (v == null) return TODO;
  if (unit === '元') return `${fmtMoney(v)}元`;
  return `${v.toLocaleString()}${unit}`;
};

export const paramText = (p: ParamValue | undefined, unit = '') => {
  if (!p) return TODO;
  if (p.kind === 'single') return fmtNum(p.value, unit);
  const filled = p.rows.filter((r) => resolveOrgParameter(p, r.orgId).value != null).length;
  return `分机构设值（${filled}/${p.rows.length} 家已填）`;
};

/** 复核时按相同取值归并机构，金额为零和未填写分别呈现。 */
function reviewParamText(p: ParamValue, unit: string, detail: boolean, asRate = false): string {
  const display = (value: number | null) => asRate && value != null
    ? `${+(value * 100).toFixed(4)}%` : fmtNum(value, unit);
  if (p.kind === 'single') return display(p.value);
  const summary = paramText(p, unit);
  if (!detail) return summary;
  const groups = new Map<number | null, string[]>();
  const inheritedNames = p.rows.filter(row => row.mode === 'default').map(row => orgName(row.orgId));
  for (const { orgId, value, mode } of p.rows) {
    if (mode === 'default') continue;
    const names = groups.get(value);
    if (names) names.push(orgName(orgId));
    else groups.set(value, [orgName(orgId)]);
  }
  const lines = Array.from(groups, ([value, names]) => `${names.join('、')}：${display(value)}`);
  if (inheritedNames.length) lines.push(`${inheritedNames.join('、')}：沿用默认值（${display(p.defaultValue ?? null)}）`);
  if (p.defaultValue != null) lines.push(`其他机构默认值：${display(p.defaultValue)}`);
  return [summary, ...lines].join('；');
}

/** 方案状态（页面标签，九维 D01-12 同用） */
export const SCHEME_STATUS_TEXT: Record<Scheme['status'], string> = {
  draft: '草稿', reviewing: '审批中', approved: '已立项', running: '执行中', settling: '兑现中', terminated: '已终止', settled: '已结清', evaluated: '已评价', archived: '历史版本',
};

function measureFieldLabel(measure: Measure, ctx: MCtx): string {
  const { scheme, reviewUse } = ctx;
  if (!scheme || !reviewUse) return measureName(measure, ctx.measures);
  const reward = reviewUse === 'participation' ? undefined : ctx.reward;
  const name = measureName({ ...measure, scopeId: 'self', period: undefined }, ctx.measures);
  const scope = scopeLabelFor(measure, scheme, reward?.id);
  const period = reviewUse === 'settlementMonth' ? '兑现月'
    : reviewUse === 'installment' ? installmentMeasurePeriodText(measure, scheme)
    : reward ? rewardMeasurePeriodText(measure, reward, scheme) : periodText(measure.period ?? { mode: 'scheme' }, scheme);
  const agg = periodAggText({ ...measure, name });
  return `${name}〔${scope} · ${period}${agg ? ` · ${agg}` : ''}〕`;
}

export const fieldLabel = (ref: FieldRef | undefined, reward?: MCtx): string => {
  if (!ref) return TODO;
  if (ref.kind === 'measure') {
    const measure = reward?.measures.find((x) => x.id === ref.measureId);
    if (measure && isAchieveCount(measure)) return achieveCountText(measure.statMode, measureName({ ...measure, statMode: undefined, scopeId: 'self', period: undefined }, reward?.measures), measure.unitLabel, reward?.scheme, reward?.reward);
    const count = countModeOf(measure);
    if (measure && count) return measureName({ ...measure, scopeId: 'self', period: undefined }, reward?.measures) + countSpanText(count, reward?.reward);
    return measure && reward ? measureFieldLabel(measure, reward) : `指标${TODO}`;
  }
  if (ref.kind === 'dimension') return dimDisplayName(ref.dimensionId);
  if (ref.kind === 'period') return periodStatLabel[ref.stat]?.label ?? '未识别的逐期指标';
  if (ref.kind === 'target') {
    const t = targetOf(reward?.scheme, ref.targetId);
    return t ? targetRefLabel(t, ref.part) : '所引用方案目标（待核对）';
  }
  return `奖励项「${ref.rewardId}」的结果`;
};

export const fieldUnit = (ref: FieldRef | undefined, reward?: MCtx): string => {
  if (!ref) return '';
  if (ref.kind === 'measure') {
    const measure = reward?.measures.find((m) => m.id === ref.measureId);
    return isPeriodCount(measure) ? '次' : measure?.unitLabel ?? '';
  }
  if (ref.kind === 'dimension') return ref.dimensionId === 'D04-05' ? '年' : dimensions.find((d) => d.id === ref.dimensionId)?.unit ?? '';
  if (ref.kind === 'period') return periodStatLabel[ref.stat]?.unit ?? '';
  if (ref.kind === 'target') return targetRefUnit(targetOf(reward?.scheme, ref.targetId), ref.part);
  return '元';
};

const opText: Record<string, string> = {
  eq: '=', ne: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤', between: '介于', in: '属于', notIn: '不属于',
  contains: '包含', notContains: '不包含', isTrue: '是', isFalse: '否',
};
export const operatorLabel = (op: string) => opText[op] ?? op;

const valueText = (c: Condition, reward?: MCtx): string => {
  if (c.targetId) {
    const t = reward?.scheme?.basic.targets.find(x => x.id === c.targetId);
    return t ? '方案目标「' + t.label + '」' + (t.value.kind === 'byOrg' ? '（按机构取值）' : '') : '所引用方案目标（待核对）';
  }
  const v = c.value;
  if (c.op === 'isTrue' || c.op === 'isFalse') return '';
  if (v == null || v === '') return TODO;
  if (c.field.kind === 'dimension') {
    const { dimensionId } = c.field;
    if (dimensionId === 'D05-15') {
      if (Array.isArray(v)) return v.map((item) => channelDisplayName(String(item))).join('、');
      if (typeof v === 'string') return channelDisplayName(v);
    }
    if (['dim-org', 'D04-26', 'D05-28'].includes(dimensionId)) {
      if (Array.isArray(v)) return v.map(id => orgName(String(id))).join('、');
      if (typeof v === 'string') return orgName(v);
    }
    const dim = dimensions.find((d) => d.id === dimensionId);
    if (dim?.options && Array.isArray(v)) return v.map((x) => dim.options!.find((o) => o.value === x)?.label ?? x).join('、');
    if (dim?.options && typeof v === 'string') return dim.options.find((o) => o.value === v)?.label ?? v;
    if (dim?.id === 'dim-org' && Array.isArray(v)) return v.map((x) => orgName(String(x))).join('、');
  }
  const unit = fieldUnit(c.field, reward);
  if (Array.isArray(v) && c.op !== 'between') return v.map(String).join('、') || TODO;
  if (Array.isArray(v)) {
    const [a, b] = v as unknown[];
    const l = c.bounds?.[0] === '(' ? '（不含）' : '';
    const r = c.bounds?.[1] === ')' ? '（不含）' : '';
    return `${a ?? TODO}${l} 至 ${b ?? TODO}${r}${unit === '%' ? '%' : ''}`;
  }
  return `${typeof v === 'number' ? v.toLocaleString() : v}${unit === '%' ? '%' : unit === '元' ? '元' : unit}`;
};

export const conditionText = (c: Condition, reward?: MCtx): string => {
  const f = fieldLabel(c.field, reward);
  if (c.field.kind === 'dimension' && c.field.dimensionId === 'NEW-01') {
    if (c.op === 'isTrue') return '新人（未产生13个月继续率）';
    if (c.op === 'isFalse') return '非新人（已产生13个月继续率）';
  }
  if (c.field.kind === 'dimension' && c.field.dimensionId === 'NEW-03' && c.op === 'isFalse') return '剔除低继续率人员';
  if (c.field.kind === 'dimension' && EXCLUDE_SWITCH.includes(c.field.dimensionId)) return c.op === 'isTrue' ? `剔除${f}` : `${f}计入`;
  if (c.op === 'isTrue') return f;
  if (c.op === 'isFalse') return `非${f}`;
  return `${f} ${operatorLabel(c.op)} ${valueText(c, reward)}`;
};

export const groupText = (g: ConditionGroup, reward?: MCtx, nested = false): string => {
  if (!g.items.length) return g.label ?? '（无条件）';
  const joiner = g.logic === 'and' ? ' 且 ' : ' 或 ';
  const body = g.items.map((x) => (isGroup(x) ? groupText(x, reward, true) : conditionText(x, reward))).join(joiner);
  const wrapped = nested && g.items.length > 1 ? `（${body}）` : body;
  if (g.people) return peopleConditionText(g.people, reward?.scheme) + '满足（' + body + '）';
  return g.label && nested && !body.startsWith(g.label + '（') ? `${g.label}：${wrapped}` : wrapped;
};

/** 相对期间的截止月末（与期间编辑器用词一致）：0 当月末 / 1 次月末 / N 起点后第 N 个月末 */
export const monthEndText = (n: number) => (n <= 0 ? '当月末' : n === 1 ? '次月末' : `起点后第 ${n} 个月末`);

const periodSegmentText = (s: PeriodSegment) => {
  const dates = s.anchorDayFrom == null || s.anchorDayTo == null ? '起止日未填写' : `${s.anchorDayFrom}–${s.anchorDayTo} 日`;
  const end = s.endOffsetMonths == null ? TODO : monthEndText(s.endOffsetMonths);
  return [s.label.trim(), dates, `统计至${end}`].filter(Boolean).join(' · ');
};

export const periodText = (p: PeriodSpec, scheme?: Scheme): string => {
  switch (p.mode) {
    case 'scheme': return scheme ? `方案期间（${scheme.basic.periodStart ?? TODO} 至 ${scheme.basic.periodEnd ?? TODO}）` : '方案期间';
    case 'milestone': {
      const m = scheme?.basic.milestones.find((x) => x.id === p.milestoneId);
      return m ? milestoneLabel(m) : TODO;
    }
    case 'fixed': return p.start && p.start === p.end ? `${p.start}当日` : `${p.start ?? TODO} 至 ${p.end ?? TODO}`;
    case 'relative': {
      const anchor = anchorLabel(p.anchorDimensionId);
      const seg = p.segments?.map(periodSegmentText).join('；');
      const o = p.offset;
      const span = o ? `第${o.from}${o.to !== o.from ? `至第${o.to}` : ''}个考核${o.unit === 'quarter' ? '季' : o.unit === 'day' ? '日' : '月'}` : '';
      return span ? `${anchor}起${span}${seg ? `（${seg}）` : ''}` : `按${anchor}起算的${p.rule}${seg ? `（${seg}）` : ''}`;
    }
    case 'multi': return p.periods.map((x) => `${x.label}：${x.start ?? '…'} 至 ${x.end ?? '…'}`).join('；');
  }
};

export function statPeriodOptions(scheme: Scheme) {
  const options = (scheme.statPeriods ?? []).map((entry) => ({ value: entry.id, label: periodText(entry.spec, scheme) }));
  return options.map((option, index) => {
    const repeat = options.some((other) => other.value !== option.value && other.label === option.label);
    return repeat ? { ...option, label: `${option.label}（登记 ${index + 1}）`, registration: index + 1 } : option;
  });
}

export function rewardMeasurePeriodText(m: Measure, r: RewardItem, s: Scheme): string {
  return m.period ? periodText(m.period, s) : r.periodic ? '当前考核期' : periodText(r.period, s);
}

export const INSTALLMENT_PERIOD = '按本期核定';

export function installmentMeasurePeriodText(m: Pick<Measure, 'period'>, scheme: Scheme): string {
  return m.period ? periodText(m.period, scheme) : INSTALLMENT_PERIOD;
}

const paramExpr = (label: string) => label.match(/（(.*)）/)?.[1] ?? label;

/** 基础指标 + 指标维度取值的名称，如“首年期交保费·分红险·3年交” */
export const sourceBaseName = (src: MeasureSource): string => {
  if (src.countOf) return countSuggestName(src.countOf);
  const ind = indicators.find((i) => i.id === src.indicatorId);
  // 取自常用指标：沿用常用指标名，只附上与预设不同的维度取值
  if (src.common) { const preset = commonById(src.common.id)?.preset ?? {}; return [src.common.name, ...Object.entries(src.slices).filter(([k, v]) => v && preset[k] !== v).map(([, v]) => v)].join('·'); }
  if (!ind && src.formula) return `复合指标（${src.formula}）`;
  if (!ind) return '未选择指标';
  return [ind.name, ...Object.values(src.slices).filter(Boolean)].join('·');
};

/** 指标参数的表述，如“FYC ≥ 3,000元”“首年期交保费·分红险·3年交 ≥ 5万元” */
export const paramsText = (src: MeasureSource, measures: Measure[] = []): string => {
  if (src.countOf) return '';
  const params = paramsOfSource(src);
  // 常用指标的默认门槛：计数类指标（门槛决定计入与否）且不超过两项时写入名称；比率、金额类指标的门槛是判定标准，不写入名称，在指标口径中查看
  if (!params?.length || (src.common && (params.length > 2 || /%|元/.test(commonById(src.common.id)?.unit ?? '')))) return '';
  let basisUnit = '';
  const parts = params.map((p) => {
    const v = src.params?.[p.key];
    if (p.type === 'measure') {
      const bm = measures.find((m) => m.id === v);
      basisUnit = bm?.unitLabel ?? '';
      return bm ? sourceBaseName(bm.source) : `${p.label}${TODO}`;
    }
    const unit = p.unit ?? basisUnit;
    return `${paramExpr(p.label)} ${v == null || v === '' ? TODO : fmtNum(Number(v), unit)}`;
  });
  return parts.join(' ');
};

/** 指标来源的标注（基础指标均来自标准库，不另作标注） */
export const sourceTag = (_src: MeasureSource): string => '';

/** 指标口径表述 */
export const sourceText = (src: MeasureSource, measures: Measure[] = [], _opts: { codes?: boolean } = {}): string => {
  const pt = paramsText(src, measures);
  const tag = sourceTag(src);
  const gates = src.entryGates?.length ? '；计入门槛：' + gateText(src.entryGates) : '';
  return `${sourceBaseName(src)}${pt ? `（${pt}）` : ''}${tag ? ` ${tag}` : ''}${gates}`;
};

/**
 * 指标在方案中的名称：引用自定义指标时取其名称，直接引用基础指标时取口径全名（+参数）；后附〔本处取值：统计范围、单独期间〕。
 */
export const measureName = (m: Measure, measures: Measure[] = []): string => {
  const pt = paramsText(m.source, measures);
  const base = m.ref?.name ?? `${sourceBaseName(m.source)}${pt ? `（${pt}）` : ''}`;
  const q: string[] = [];
  if (m.scopeId && m.scopeId !== 'self') q.push(scopeIdLabel(m.scopeId));
  if (m.ownProduct) { const pl = m.filters.filter((c) => c.fixed === 'prod'); q.push(pl.length ? pl.map((c) => (Array.isArray(c.value) ? (c.value as string[]).join('、') : String(c.value ?? ''))).join('·') : '不限保单'); }
  if (m.period?.mode === 'fixed') q.push(`${m.period.start ?? '…'} 至 ${m.period.end ?? '…'}`);
  if (m.period?.mode === 'scheme') q.push('方案期间');
  return q.length ? `${base}〔${q.join('，')}〕` : base;
};

/** 期间基准类型（D04-27）存于附加筛选，但页面单独显示，不计入“附加筛选” */
export const isBasisFilter = (c: Condition) => c.field.kind === 'dimension' && c.field.dimensionId === 'D04-27';
/** 指标的附加筛选（不含期间基准类型） */
export const plainFilters = (m: Pick<Measure, 'filters'>) => m.filters.filter((c) => !isBasisFilter(c));

/** 方案目标所用指标的统计范围 */
export const TARGET_SCOPE = '方案范围（可分机构）';
/** 指标取值显示实际继承的筛选；单独展示范围定义时，只传范围编号。 */
export function scopeLabelFor(m: Pick<Measure, 'scopeId'> & Partial<Pick<Measure, 'filters'>>, scheme: Scheme, rewardId?: string): string {
  const registered = scopeOf(scheme, m.scopeId);
  const appliedMembers = m.filters?.filter((condition) => condition.fixed === 'scope');
  const scope = registered && appliedMembers ? { ...registered, members: appliedMembers } : registered;
  const reward = scheme.rewards.find((r) => r.id === rewardId);
  if (scope?.relation === 'subOrg' && reward?.calculationGrain === 'subOrg' && reward.calculationScopeId === scope.id) {
    return `当前${scopeText(scope, scheme)}`;
  }
  return scopeText(scope, scheme);
}

/** 同一字段由指标自身限定时，共用统计范围的同字段条件不生效。 */
export function scopeOverridesFor(m: Measure, scope?: StatScope): string[] {
  const own = new Set(personDimsOf(m));
  const overridden = (scope?.members ?? []).flatMap(({ field }) =>
    field.kind === 'dimension' && own.has(field.dimensionId) ? [dimDisplayName(field.dimensionId)] : []);
  return [...new Set(overridden)];
}
/** 统计范围全称：名称 +（被统计对象条件） */
export function scopeText(sc: StatScope | undefined, scheme: Scheme): string {
  const name = scopeName(sc, scheme.participants.objectType);
  const listName = sc?.memberListName?.trim();
  const filters = sc?.members?.map((c) => conditionText(c, { measures: scheme.measures })) ?? [];
  const details = [listName && `名单：${listName}`, filters.join(' 且 ')].filter(Boolean);
  return details.length ? `${name}（${details.join('，')}）` : name;
}
/** 指标名称中的统计范围后缀：按范围 id 取归集关系名称（id 形如 directRecruit、directRecruit-2） */
const scopeIdLabel = (id: string) => SCOPE_RELATIONS.find((x) => x.value === id.split('-')[0])?.label ?? '其他范围';

/** 按用途列出统计范围与统计期间；多用途时每个用途一行 */
export function measureStatRows(m: Measure, scheme: Scheme, uses: MeasureUseLoc[]): { use?: string; scope: string; period: string }[] {
  const own = m.period ? periodText(m.period, scheme) : undefined;
  const rows: { use?: string; scope: string; period: string }[] = [];
  if (uses.some((u) => u.kind === 'eligibility')) rows.push({ use: '参与条件', scope: scopeLabelFor(m, scheme), period: own ?? periodText({ mode: 'scheme' }, scheme) });
  uses.filter((u) => u.kind === 'reward').forEach((u) => {
    const r = scheme.rewards.find((x) => x.id === u.rewardId);
    rows.push({
      use: u.settlementMonth ? `奖励项「${r?.name ?? ''}」的${SETTLEMENT_MONTH_CONDITION}` : u.installmentCondition ? u.label : `奖励项「${r?.name ?? ''}」`,
      scope: scopeLabelFor(m, scheme, u.rewardId),
      period: u.settlementMonth ? '兑现月' : u.installmentCondition ? installmentMeasurePeriodText(m, scheme)
        : r ? rewardMeasurePeriodText(m, r, scheme) : own ?? '跟随奖励项统计期间',
    });
  });
  if (uses.some((u) => u.kind === 'target')) rows.push({ use: '方案目标', scope: TARGET_SCOPE, period: own ?? '方案期间' });
  if (!rows.length) rows.push({ scope: scopeLabelFor(m, scheme), period: own ?? '跟随使用位置（奖励项的统计期间或方案期间）' });
  return rows;
}

/**
 * 指标口径文字。opts.scope：统计范围文字（不传时按 reward 上下文或对象类型推导）；
 * opts.rewardId：所处奖励项（用于推导统计范围）。期间基准类型不列入附加筛选。
 */
export const measureText = (m: Measure, reward?: MCtx, scheme?: Scheme, opts: { codes?: boolean; scope?: string; rewardId?: string; stat?: boolean; periodLabel?: string } = {}): string => {
  const fl = plainFilters(m);
  const filters = fl.length ? `；筛选项：${fl.map((c) => conditionText(c, reward)).join('、')}` : '';
  const noStat = opts.stat === false;
  const periodLabel = !noStat && (opts.periodLabel ?? (m.period && periodText(m.period, scheme)));
  const period = periodLabel ? `；统计期间：${periodLabel}` : '';
  const scope = noStat ? '' : `；统计范围：${opts.scope ?? (scheme ? scopeLabelFor(m, scheme, opts.rewardId) : m.scopeId === 'self' ? '本人' : scopeIdLabel(m.scopeId))}`;
  const count = !noStat && m.source.countOf?.kind === 'periods' ? countModeOf(m) : undefined;
  const mode = (!noStat && scheme && m.statMode ? `；统计方式：${statModeText(m, scheme, m.unitLabel ?? '', reward?.reward ?? scheme.rewards.find((r) => r.id === opts.rewardId))}` : '')
    + (count ? `；起算与截至：${countSpanText(count, reward?.reward ?? scheme?.rewards.find((r) => r.id === opts.rewardId)).slice(1, -1)}` : '');
  const conv = (m.conversions?.length ? `；折算：${m.conversions.map((c) => c.label).join('、')}` : '') + mode;
  const dedupe = m.dedupe ? `；去重：${m.dedupe}` : '';
  const name = measureName(opts.periodLabel ? { ...m, period: undefined } : m, reward?.measures);
  return `${name} = ${sourceText(m.source, reward?.measures, opts)}${filters}${period}${scope}${conv}${dedupe}`;
};

/** 奖励项引用到的指标 id（资格、标准、限制、逐期设置、分期条件） */
export const rewardMeasureIds = (r: RewardItem): string[] =>
  measureIdsIn([r.eligibility, r.settlementMonthEligibility, r.standard, r.controls, r.periodic, r.installments, r.extraParts]);

/** 指标的使用位置（用于引用指标汇总页；正在使用的指标不可删除） */
export const measureUsage = (s: Scheme, id: string): string[] => {
  const key = `"measureId":"${id}"`;
  const used: string[] = [];
  if (JSON.stringify(s.participants.eligibility).includes(key)) used.push('参与条件');
  s.rewards.forEach((r) => { if (rewardMeasureIds(r).includes(id) || measureIdsIn([r.recordProcessing,r.groupInclusions]).includes(id)) used.push(r.name); });
  if (s.measures.some((m) => m.id !== id && Object.values(m.source.params ?? {}).includes(id))) used.push('其他指标参数');
  if (s.basic.targets.some((t) => t.measureId === id)) used.push('方案目标');
  return used;
};

const rangeText = (r: Range, unit: string, isEnumKey = false, enumLabel?: (v: string) => string): string => {
  if (isEnumKey || r.values) return (r.values ?? []).map((v) => (enumLabel ? enumLabel(v) : v)).join('、') || TODO;
  const lo = r.min == null ? null : `${r.bounds[0] === '[' ? '≥' : '>'}${fmtNum(r.min, unit)}`;
  const hi = r.max == null ? null : `${r.bounds[1] === ']' ? '≤' : '<'}${fmtNum(r.max, unit)}`;
  if (r.min != null && r.max != null && r.min === r.max && r.bounds === '[]') return `= ${fmtNum(r.min, unit)}`;
  if (!lo && !hi) return TODO;
  return [lo, hi].filter(Boolean).join(' 且 ');
};

export const rangeLabel = (r: Range, ref: FieldRef, reward?: MCtx) => {
  const unit = fieldUnit(ref, reward);
  const dim = ref.kind === 'dimension' ? dimensions.find((d) => d.id === ref.dimensionId) : undefined;
  const isEnum = !!dim && (dim.valueType === 'enum' || dim.valueType === 'multiEnum');
  return rangeText(r, unit, isEnum, (v) => dim?.options?.find((o) => o.value === v)?.label ?? v);
};

export const outputText = (o: Output, reward?: MCtx): string => {
  switch (o.type) {
    case 'amount': return reviewParamText(o.value, '元', !!reward?.reviewUse);
    case 'rate': {
      const v = reviewParamText(o.value, '%', !!reward?.reviewUse, true);
      return `${fieldLabel(o.base, reward)} × ${v}`;
    }
    case 'unitPrice': {
      const qty = fieldLabel(o.qty, reward);
      const cap = o.maxQuantity;
      const limited = cap === undefined ? qty : `取较小值（${qty}、${fmtNum(cap, fieldUnit(o.qty, reward))}）`;
      return `${limited} × ${reviewParamText(o.value, '元', !!reward?.reviewUse)}`;
    }
    case 'goods': return `实物：${o.name || TODO} × ${o.qty}${o.unitValue ? `（折 ${o.unitValue} 元/份）` : '（折算单价未填写）'}`;
    case 'quota': return `名额：${o.name || TODO} × ${o.qty}${o.cashAlt ? `（可折现 ${o.cashAlt} 元）` : ''}`;
    case 'honor': return `荣誉：${o.name || TODO}`;
    case 'topUp': return `补足至 ${reviewParamText(o.target, '元', !!reward?.reviewUse)}（不足部分＝${paramText(o.target, '元')} − ${fieldLabel(o.actual, reward)}，不为负）`;
    case 'lottery': return `抽奖 ${o.times} 次`;
    case 'coefficient': return `系数 ${o.value}`;
    case 'none': return '不奖励';
  }
};

/** 奖励项引用的目标达成率、超额达成值（口径列在方案目标中） */
function rewardTargetLines(r: RewardItem, scheme: Scheme): string[] {
  return [...targetIdsIn(r)].map((id) => {
    const t = targetOf(scheme, id);
    if (!t) return '所引用的方案目标已删除';
    const parts = new Set<'rate' | 'excess'>();
    JSON.stringify(r, (_k, v) => { if (v?.kind === 'target' && v.targetId === id) parts.add(v.part); return v; });
    return `${[...parts].map((p) => targetRefLabel(t, p)).join('、')}：取自方案目标「${t.label}」，口径见方案目标`;
  });
}

/** 档内递增：“，档内每满 20万元 加 1.5万元” */
export function stepUpText(row: TierRow, key: FieldRef | undefined, reward?: MCtx): string {
  if (!row.stepUp || row.output.type !== 'amount') return '';
  const unit = fieldUnit(key, reward);
  const { size, add } = row.stepUp;
  return `，档内每满 ${size == null ? TODO : fmtNum(size, unit)} 加 ${add == null ? TODO : fmtNum(add, '元')}`;
}

export const standardText = (s: Standard, reward?: MCtx): string[] => {
  switch (s.mode) {
    case 'fixed': return [s.output.type === 'amount' && s.output.value.kind === 'byOrg'
      ? `按机构确定奖励金额：${outputText(s.output, reward)}` : `统一标准：${outputText(s.output, reward)}`];
    case 'tier': {
      const keys = s.keys.map((k) => fieldLabel(k, reward)).join(' × ');
      const how = s.method === 'everyStep' ? `每满 ${s.step?.size ?? TODO} 计奖一次` : s.method === 'progressive' ? `${labelOf(TIER_METHODS, s.method)}（各段分别计算后求和）` : labelOf(TIER_METHODS, s.method);
      const lines = [`按「${keys}」分档，${how}：`];
      s.rows.forEach((r, i) => {
        const cond = r.ranges.map((rg, k) => rangeLabel(rg, s.keys[k], reward)).join('，');
        const pre = r.precondition ? `［${r.precondition.label ?? groupText(r.precondition, reward)}］` : '';
        const limit = r.recordLimit == null ? '' : `，本档合计最多 ${r.recordLimit} ${reward?.grain === 'event' ? '场' : reward?.grain === 'policy' ? '张' : '条记录'}`;
        lines.push(`  第${i + 1}档 ${pre}${cond} → ${outputText(r.output, reward)}${s.method === 'highest' ? stepUpText(r, s.keys[0], reward) : ''}${limit}`);
      });
      return lines;
    }
    case 'conditional': {
      const lines = [`按条件分档，同时满足多档时${labelOf(CONDITIONAL_PICK, s.pick)}${s.pick === 'highest' ? '（取最高档）' : '（满足的各档累加）'}：`];
      s.rows.forEach((r, i) => lines.push(`  第${i + 1}档「${r.label}」${groupText(r.condition, reward)} → ${outputText(r.output, reward)}`));
      return lines;
    }
    case 'rank': {
      const lines = [`按「${fieldLabel(s.sortBy, reward)}」${s.order === 'desc' ? '从高到低' : '从低到高'}排名${s.groupBy ? `（按${dimensions.find((d) => d.id === s.groupBy)?.name}分赛道）` : ''}，并列：${s.tieBreak || TODO}：`];
      if (s.rankSource === 'verifiedList') {
        lines[0] = `按核定名次清单「${s.verifiedRank?.listName || TODO}」计奖。排序口径：${s.verifiedRank?.orderRule || TODO}。兑现前核对实际名次，系统不会根据该说明生成名次。`;
        const { reportUnit, tracks } = s.verifiedRank ?? {};
        if (reportUnit?.enabled) lines.push(`计奖单位：按清单中的「${reportUnit.identifier.trim() || TODO}」逐个报送对象计奖`);
        if (tracks?.enabled) {
          const names = tracks.names.map((name) => name.trim()).filter(Boolean);
          lines.push(`按清单中的「${tracks.field.trim() || TODO}」分别套用名次档位${names.length ? `，适用赛道：${names.join('、')}` : ''}`);
        }
      }
      s.rows.forEach(r => {
        const hasRange = r.to != null && r.to !== r.from;
        const start = r.byPercent ? `排名百分位 ${r.from}%` : `第 ${r.from}`;
        const end = hasRange ? `–${r.to}` + (r.byPercent ? '%' : '') : '';
        const unit = r.byPercent ? '' : ' 名';
        lines.push(`  ${start}${end}${unit}${r.to == null ? '及以后' : ''} → ${outputText(r.output, reward)}`);
      });
      return lines;
    }
    case 'list': return [`按批准名单「${s.importName}」兑现：`, ...s.outputByLevel.map((x) => `  ${x.level} → ${outputText(x.output, reward)}`)];
    case 'pool': {
      const lines = [`奖金池 ${reviewParamText(s.poolAmount, '元', !!reward?.reviewUse)}，按「${fieldLabel(s.shareBy, reward)}」占比分配`];
      if (s.maxSharePct != null) lines.push(`单个对象占比上限：奖金池的 ${s.maxSharePct}%。封顶后余额：${labelOf(POOL_REMAINDER, s.shareCapRemainder) || '待确认'}`);
      if (s.amountCap) lines.push(`指标金额上限：「${fieldLabel(s.amountCap.base, reward)}」× ${s.amountCap.percent == null ? TODO : `${s.amountCap.percent}%`}。封顶后余额：${labelOf(POOL_REMAINDER, s.amountCap.remainder) || '待确认'}`);
      if (s.maxSharePct != null && s.amountCap) lines.push(`两项上限处理顺序：${labelOf(POOL_CAP_ORDER, s.capOrder) || '待确认'}`);
      return lines;
    }
    case 'formula': return s.tree
      ? [`组合计算：${formulaText(s.tree, reward)}`, ...(usesBase(s.tree) && s.baseStandard ? standardText(s.baseStandard, reward) : [])]
      : [`组合计算：${s.expression || TODO}`];
  }
};

export const isObjectTotalControl = (c: Control) => c.type === 'coefficient' && c.phase === 'objectTotal';
export const isOrganizationPayoutControl = (c: Control) => c.type === 'coefficient' && c.phase === 'organizationPayout';

export function rateCoefficient(r: RewardItem) {
  if (r.standard.mode !== 'fixed' || r.standard.output.type !== 'rate' || !r.rateSource) return;
  return r.controls.find((c): c is Extract<Control,{type:'coefficient'}> =>
    c.type === 'coefficient' && c.id === r.rateSource!.tableId && !!c.rateTable && !c.when && !c.phase);
}

export function rewardStandardLines(r: RewardItem, ctx: MCtx) {
  if (!r.rateSource || r.standard.mode !== 'fixed' || r.standard.output.type !== 'rate') return standardText(r.standard, ctx);
  const name = rateCoefficient(r)?.label || '待选择系数表';
  const base = r.rateSource.mode === 'direct' ? fieldLabel(r.standard.output.base, ctx) : outputText(r.standard.output, ctx);
  return [`计奖金额 = ${base} × ${name}`];
}

const controlStage = (c: Control) => isOrganizationPayoutControl(c) ? 2 : isObjectTotalControl(c) ? 1 : 0;

export function controlsInOrder(controls: Control[]): Control[] {
  return [...controls].sort((a, b) => controlStage(a) - controlStage(b));
}

export const quotaListLabel = (stage?: 'admission' | 'award') =>
  stage === 'admission' ? '核定入围名单' : stage === 'award' ? '核定获奖名单' : '名额核定名单';

export function admissionLists(scheme: Scheme | undefined, excludeRewardId?: string) {
  return (scheme?.rewards ?? []).filter((reward) => reward.id !== excludeRewardId).flatMap((reward) =>
    reward.controls.flatMap((control) => {
      if (control.type !== 'quota' || control.verification?.stage !== 'admission' || !control.verification.listName.trim()) return [];
      return [{ rewardId: reward.id, rewardName: reward.name, quotaId: control.id, name: control.verification.listName.trim() }];
    }),
  );
}

export function admissionListFor(control: Extract<Control, { type: 'admissionRef' }>, scheme: Scheme | undefined, excludeRewardId?: string) {
  const source = control.source;
  return source && admissionLists(scheme, excludeRewardId).find((list) => list.rewardId === source.rewardId && list.quotaId === source.quotaId);
}

export const controlText = (c: Control, reward?: MCtx): string => {
  switch (c.type) {
    case 'cap': return `${c.scope === 'perOrg' ? `每个${c.orgLevel ?? '机构'}` : c.scope === 'perPolicy' ? '每张保单' : c.scope === 'perEvent' ? '每场活动' : '每个对象'}封顶 ${paramText(c.value, c.measure === 'amount' ? '元' : '次')}`;
    case 'floor': return `保底 ${paramText(c.value, '元')}`;
    case 'times': return `${(c.window || '方案期间内').replace(/方案期内/g, '方案期间内')}最多享受 ${c.max} 次`;
    case 'quota': {
      const rule = c.verification;
      const group = c.groupBy;
      const caps = group ? `按${quotaDimension(group.dimension)?.label ?? '待确认维度'}独立分配，每组 ${group.limit ?? TODO} 个` : [
        c.total != null ? `总名额 ${c.total} 个` : '',
        c.byOrg ? `分机构名额 ${paramText(c.byOrg, '个')}` : '',
      ].filter(Boolean).join('，') || `名额${TODO}`;
      return [caps, c.order === 'firstCome' ? '先到先得' : '按排名',
        rule && `${quotaListLabel(rule.stage)}「${rule.listName.trim() || TODO}」`,
        `排序依据：${quotaOrderBasis(c)}（${c.order === 'firstCome' ? '从早到晚' : '第 1 名优先'}）`,
        rule && `同序处理：${rule.tieBreak.trim() || '待确认'}`,
      ].filter(Boolean).join(' · ');
    }
    case 'admissionRef': {
      const list = admissionListFor(c, reward?.scheme, reward?.reward?.id);
      return `引用入围名单：${list ? `「${list.name}」· 来源「${list.rewardName}」` : '来源待选择'} · 关联依据：${c.matchBasis.trim() || TODO}`;
    }
    case 'coefficient': {
      const label = c.rateTable ? '比例取值表 · ' + c.label : isOrganizationPayoutControl(c) ? `汇总到领取机构后调整 · ${c.label}`
        : isObjectTotalControl(c) ? `汇总到奖励对象后调整 · ${c.label}` : c.label;
      if (c.when) return `${label}：当 ${groupText(c.when, reward)} 时 × ${c.value ?? TODO}`;
      const basis = c.targetId ? (reward?.scheme?.basic.targets.find(t => t.id === c.targetId)?.label ?? '方案目标') + '达成率' : fieldLabel(c.keyRef, reward);
      const rangeKey = c.keyRef;
      const text = rangeKey && c.table?.map((row) => {
        const range = row.range.min == null && row.range.max == null && !row.range.values ? '全部取值' : c.targetId ? rangeText(row.range, '%') : rangeLabel(row.range, rangeKey, reward);
        return `${range} → ${row.useActualRate ? '按实际百分比' + (row.ratePrecision == null ? '' : '（系数四舍五入至' + row.ratePrecision + '位小数）') : row.factor}`;
      }).join('、');
      return `${label}：按「${basis}」查系数表${text ? `（${text}）` : `（系数表${TODO}）`}`;
    }
    case 'deduct': return `${c.label}：${groupText(c.when, reward)} 时扣减 ${paramText(c.value, '元')}`;
    case 'round': return `结果${{ up: '向上', down: '向下', half: '四舍五入' }[c.mode]}保留 ${c.digits} 位小数`;
  }
};

/** 逐期计算设置的表述（规则预览 / 九维视图） */
export const periodicText = (r: RewardItem, ctx?: MCtx): string[] => {
  const p = r.periodic;
  if (!p) return [];
  const cut = p.periods.mode === 'calendar'
    ? `${r.period.mode === 'scheme' ? '方案期间' : '统计期间'}内按自然${p.periods.unit === 'month' ? '月' : '季度'}逐期计算`
    : `自${anchorLabel(p.periods.anchorDimensionId, '个人事件')}起${p.periods.count > 0 ? `，第 1～${p.periods.count} 个考核月逐期计算` : '，考核期数未填写'}${p.periods.firstSegments?.length ? `（首期：${p.periods.firstSegments.map(periodSegmentText).join('；')}）` : ''}`;
  return [
    `${cut}，每期独立判断、独立计奖`,
    `本期达成：${p.achievement?.items.length ? groupText(p.achievement, ctx) : TODO}`,
    ...(p.stopWhen?.items.length ? [`停止享受：当 ${groupText(p.stopWhen, ctx)} 时，本期及以后不再计奖`] : []),
  ];
};

/**
 * 未设置计算单位时，沿用按分档依据识别的原有口径：分档依据为保单属性（保单类筛选项，或“单件期交保费”指标）时每张保单分别落档；
 * 为活动属性（单场到场人数）时每场活动分别落档；其余按对象汇总后计算。
 */
export const RECORD_DIM_EVENT = 'NEW-06';
export function grainOf(r: Pick<RewardItem, 'standard' | 'extraParts' | 'calculationGrain'>, measures: Measure[] = []): RecordGrain | null {
  if (r.calculationGrain) return r.calculationGrain === 'object' ? null : r.calculationGrain;
  const keys: FieldRef[] = [];
  const take = (standard: Standard) => {
    const active = activeBaseStandard(standard);
    if (active?.mode === 'tier') keys.push(...active.keys);
  };
  take(r.standard); r.extraParts?.forEach((p) => take(p.standard));
  if (keys.some((k) => k.kind === 'dimension' && k.dimensionId === RECORD_DIM_EVENT)) return 'event';
  if (keys.some((k) => (k.kind === 'dimension' && dimensions.find((d) => d.id === k.dimensionId)?.group === '保单')
    || (k.kind === 'measure' && ((src) => src?.indicatorId === 'IDX-64' || src?.common?.id === 'A-17')(measures.find((m) => m.id === k.measureId)?.source)))) return 'policy';
  return null;
}

export function calculationUnitText(grain: RecordGrain | null, unitName?: string): string {
  return grain === 'unit' ? `逐个${unitName ?? '下辖团队或网点'}` : grain === 'subOrg' ? '逐个下辖机构' : grain === 'policy' ? '逐张保单' : grain === 'event' ? '逐场活动' : '按奖励对象汇总';
}

export function recipientArrangementLines(scheme: Scheme, rewardId?: string): string[] {
  return (scheme.settlement.recipientArrangements ?? []).flatMap((rule) => {
    if (rewardId && !rule.rewardIds.includes(rewardId)) return [];
    const names = scheme.rewards.filter((item) => rule.rewardIds.includes(item.id)).map(({ name }) => name).join('、');
    return [
      ...(!rewardId ? [`适用奖励项 · ${names || TODO}`] : []),
      `正常领取人 · ${rule.primary.trim() || TODO}`,
      ...(rule.fallback ? [`代领条件 · ${rule.fallback.when.trim() || TODO}`, `代领人 · ${rule.fallback.recipient.trim() || TODO}`] : []),
      `领取核定清单 · ${rule.listName.trim() || TODO}`,
    ];
  });
}

export function organizationPayoutText(reward: RewardItem, scheme: Scheme): string | undefined {
  const payout = reward.organizationPayout;
  if (!payout?.enabled) return undefined;
  const scope = scopeOf(scheme, payout.scopeId);
  const validScope = scope?.relation === 'ownOrg' && scope.level;
  const recipient = validScope ? scopeName(scope, scheme.participants.objectType) : '领取机构待选';
  const period = payout.period === 'scheme' ? '按方案期汇总各期' : payout.period === 'calculationPeriod' ? '按每个计算周期汇总' : '汇总周期待选';
  const hasArrangement = scheme.settlement.recipientArrangements?.some(({ rewardIds }) => rewardIds.includes(reward.id));
  const handoff = hasArrangement ? '，再按领取安排兑现' : '并向该机构兑现';
  return `按人员计奖，${period}至${recipient}${handoff}`;
}

export function subOrgCalculationScope(reward: RewardItem, scheme: Scheme): string | undefined {
  if (reward.calculationGrain !== 'subOrg') return undefined;
  const scope = scopeOf(scheme, reward.calculationScopeId);
  return scope?.relation === 'subOrg' ? scopeText(scope, scheme) : undefined;
}

/**
 * 规则句式（配置主干）：对〔对象〕，在〔期间〕内，〔谁的〕〔什么业绩〕达到〔多少〕，奖励〔多少〕；多项奖励〔如何合并〕，〔何时、以何种方式发放〕。
 * 每一格注明填写位置（page = 方案配置的步骤路径），奖励项页首据此回显并可跳转。
 */
export interface RuleSlot { key: 'object' | 'period' | 'measure' | 'standard' | 'merge' | 'pay'; label: string; text: string; home: string; page: string; here?: boolean; missing?: boolean }

export function rewardRelationLines(r: RewardItem, scheme: Scheme): string[] {
  return scheme.settlement.relations.filter((x) => (x.a === r.id || x.b === r.id) && x.relation !== 'both')
    .map((x) => `与「${scheme.rewards.find((y) => y.id === (x.a === r.id ? x.b : x.a))?.name ?? '已删除的奖励项'}」${rewardRelationText(x, id => scheme.rewards.find(y => y.id === id)?.name ?? '已删除的奖励项')}`);
}

export function ruleSlots(r: RewardItem, scheme: Scheme): RuleSlot[] {
  const ctx = schemeCtx(scheme, r);
  const p = scheme.participants;
  const ids = rewardMeasureIds(r);
  const used = scheme.measures.filter((m) => ids.includes(m.id));
  const byScope = new Map<string, string[]>();
  used.forEach((m) => {
    const scope = scopeLabelFor(m, scheme, r.id);
    const overrides = scopeOverridesFor(m, scopeOf(scheme, m.scopeId));
    const label = overrides.length ? `${scope}（${overrides.join('、')}按指标设置）` : scope;
    const name = measureName({ ...m, scopeId: 'self', period: undefined }, scheme.measures);
    byScope.set(label, [...(byScope.get(label) ?? []), name]);
  });
  const measureTextLine = [...byScope.entries()].map(([scope, names]) => `${scope}的${[...new Set(names)].join('、')}`).join('；');
  const orgs = p.orgScope.length ? `${p.orgScope.map(orgName).slice(0, 2).join('、')}${p.orgScope.length > 2 ? `等${p.orgScope.length}家` : ''}` : `${orgName(scheme.basic.orgId)}全辖`;
  const st = rewardStandardLines(r, ctx);
  const grain = grainOf(r, scheme.measures);
  const unitScope = grain === 'unit' ? scopeOf(scheme, r.calculationScopeId) : undefined;
  const scopeLine = grain === 'subOrg' ? `逐个计奖范围：${subOrgCalculationScope(r, scheme) ?? '请选择下辖机构范围'}`
    : grain === 'unit' ? `计奖单位：${unitScope ? `${scopeText(unitScope, scheme)}，按每个${unitGrainName(unitScope)}` : '请选择下辖团队或网点'}` : '';
  const grainSummary = grain === 'policy' ? '，每张保单分别落档' : grain === 'event' ? '，每场活动分别落档' : grain === 'subOrg' ? '，每家下辖机构分别计奖' : grain === 'unit' ? `，每个${unitGrainName(unitScope)}分别计奖` : '';
  const stRows = r.standard.mode === 'tier' || r.standard.mode === 'conditional' || r.standard.mode === 'rank' ? `（${r.standard.rows.length} 档）` : '';
  const conds = [r.eligibility.length ? `本项条件 ${r.eligibility.length} 组；` : '', r.settlementMonthEligibility ? `含${SETTLEMENT_MONTH_CONDITION}；` : ''].join('');
  const ctrl = r.controls.length ? `；${controlsInOrder(r.controls).map((c) => controlText(c, ctx)).join('；')}` : '';
  const rel = rewardRelationLines(r, scheme);
  const stl = scheme.settlement;
  const rank = verifiedRanking(r.standard);
  const reported = rank?.reportUnit;
  const win = stl.windowNode ? scheme.basic.milestones.find((m) => m.id === stl.windowNode)?.name : stl.window?.start || stl.window?.end ? `${stl.window?.start ?? '…'} 至 ${stl.window?.end ?? '…'}` : undefined;
  const pay = [organizationPayoutText(r, scheme), ...recipientArrangementLines(scheme, r.id), stl.method ? labelOf(SETTLE_METHODS, stl.method) : undefined, stl.channels.length ? stl.channels.map((c) => labelOf(PAY_CHANNELS, c)).join('、') : undefined, win ? `兑现时间 ${win}` : undefined].filter(Boolean) as string[];
  return [
    { key: 'object', label: '对象', home: reported?.enabled ? '本页 · 奖励标准' : '对象与范围', page: reported?.enabled ? '' : 'participants',
      text: reported?.enabled ? `名次清单中的报送对象（${reported.identifier.trim() || TODO}）` : `${orgs}${objectName(scheme)}${p.population.mode === 'list' ? '（按报送名单）' : ''}` },
    { key: 'period', label: '期间', home: r.period.mode === 'scheme' ? '基本信息' : '本页 · 统计期间', page: r.period.mode === 'scheme' ? 'basic' : '', here: r.period.mode !== 'scheme',
      text: `${r.period.mode === 'scheme' ? `方案期间 ${scheme.basic.periodStart ?? TODO} 至 ${scheme.basic.periodEnd ?? TODO}` : periodText(r.period, scheme)}${r.periodic ? '（逐期计算）' : ''}` },
    { key: 'measure', label: '统计谁的、什么业绩', home: '对象与范围 · 统计范围；指标在下方引用', page: 'participants',
      text: [scopeLine, measureTextLine].filter(Boolean).join('；') || (rank ? `按核定名次清单「${rank.listName.trim() || TODO}」取值` : '尚未引用指标'),
      missing: !used.length && !rank && r.standard.mode !== 'fixed' && r.standard.mode !== 'list' },
    { key: 'standard', label: '达到多少、奖励多少', home: '本页', page: '', here: true, text: `${conds}${st[0].replace(/：$/, '')}${stRows}${grainSummary}${ctrl}` },
    { key: 'merge', label: '如何合并', home: '兑现与控制', page: 'settlement', text: rel.length ? rel.join('；') : scheme.rewards.length > 1 ? '与其他奖励项可重复享受' : '本方案仅一个奖励项' },
    { key: 'pay', label: '何时、如何发放', home: '兑现与控制', page: 'settlement', text: pay.length ? pay.join('，') : '尚未设置', missing: !pay.length },
  ];
}
/** 规则句式的一行文字（列表、检查页使用） */
export function ruleSentence(r: RewardItem, scheme: Scheme): string {
  const s = Object.fromEntries(ruleSlots(r, scheme).map((x) => [x.key, x.text]));
  return `对${s.object}，在${s.period}内，统计${s.measure}；${s.standard}；${s.merge}；${s.pay}。`;
}

export function recordProcessingLines(reward: RewardItem, scheme: Scheme): string[] {
  const rule = reward.recordProcessing;
  if (!rule) return [];
  const metric = rewardMeasureIds(reward).includes(rule.measureId ?? '')
    ? scheme.measures.find((measure) => measure.id === rule.measureId) : undefined;
  return [
    `指标：${metric ? measureName(metric, scheme.measures) : '待选本奖励项引用的指标'}`,
    ...(rule.sourceName.trim() ? [`原始明细来源：${rule.sourceName.trim()}`] : []),
    ...rule.steps.map((step, index) => {
      const input = step.kind === 'countGroup' && step.qualifyingMeasure
        ? scheme.measures.find((measure) => measure.id === step.qualifyingMeasure?.measureId && measure.unitLabel === '人')
        : undefined;
      return `${index + 1}. ${recordStepText(step, input && measureName(input, scheme.measures))}`;
    }),
    ...(usesResultList(rule) ? [`核定结果清单：${rule.listName.trim() || TODO}`] : []),
  ];
}

export const rewardNarrative = (r: RewardItem, scheme: Scheme): { title: string; lines: string[] }[] => {
  const ctx = schemeCtx(scheme, r);
  const rewardReview: MCtx = { ...ctx, reviewUse: 'reward' };
  const payoutReview: MCtx = { ...ctx, reviewUse: 'settlementMonth' };
  const installmentReview: MCtx = { ...ctx, reviewUse: 'installment' };
  const effectText = (g: ConditionGroup) => (g.effect === 'precondition' ? '（兑现前判定）' : g.effect === 'coefficient' ? '（不满足时按系数调整）' : '');
  const pe = scheme.participants.eligibility;
  const eligLines = [
    `方案参与条件：${pe.items.length ? groupText(pe, { ...schemeCtx(scheme), reviewUse: 'participation' }) : '不限'}`,
    ...r.eligibility.map((g) => `${g.label ? g.label + '：' : ''}${groupText(g, rewardReview)}${effectText(g)}`),
    ...(r.settlementMonthEligibility ? [`${SETTLEMENT_MONTH_CONDITION}：${groupText(r.settlementMonthEligibility, payoutReview)}`] : []),
  ];
  const ids = rewardMeasureIds(r);
  const used = scheme.measures.filter((m) => ids.includes(m.id));
  const payoutMeasures = new Set(measureIdsIn(r.settlementMonthEligibility));
  const installmentMeasures = new Set(measureIdsIn(r.installments));
  const otherMeasures = new Set(rewardMeasureIds({ ...r, settlementMonthEligibility: undefined, installments: undefined }));
  const basis = rewardPeriodBasisText(scheme.measures, ids,
    used.some(m => policyApplies(m.source.indicatorId)) ? TODO : '');
  const timing = [
    r.periodic && r.period.mode === 'scheme' ? '' : `统计期间：${periodText(r.period, scheme)}`,
    basis && `业绩归属日期：${basis}`,
  ].filter(Boolean).join('；');
  const flags = flagsText(r);
  const relations = rewardRelationLines(r, scheme);
  const grain = grainOf(r, scheme.measures);
  const payout = organizationPayoutText(r, scheme);
  const reported = verifiedRanking(r.standard)?.reportUnit;
  const arrangement = recipientArrangementLines(scheme, r.id);
  const recipient = payout ?? (arrangement.length ? '按领取安排核定实际领取人'
    : reported?.enabled ? '按核定名次清单核对实际领取方' : `奖励发给对象${scheme.participants.objectType === 'org' ? '机构' : '本人'}`);
  const grainLines = grain === 'subOrg'
    ? [`逐个下辖机构独立判断、计奖，结果汇总至所属${objectName(scheme)}`, `计奖范围：${subOrgCalculationScope(r, scheme) ?? TODO}`]
    : grain === 'unit' ? ((sc) => [`逐个${unitGrainName(sc)}独立判断、计奖，结果汇总至${objectName(scheme)}`, `计奖范围：${sc ? scopeText(sc, scheme) : TODO}`])(scopeOf(scheme, r.calculationScopeId))
    : grain ? [`${calculationUnitText(grain)}独立判断、计奖`] : [];
  return [
    { title: '对象与统计期间', lines: [
      `计奖对象：${reported?.enabled ? `名次清单中的报送对象（${reported.identifier.trim() || TODO}）` : objectName(scheme)}`,
      recipient, ...grainLines, ...(timing ? [timing] : []), ...periodicText(r, ctx),
    ] },
    { title: '参与条件与本项条件', lines: eligLines },
    { title: '奖励标准', lines: [...rewardStandardLines(r, rewardReview), ...(r.extraParts ?? []).flatMap((p) => [`另加「${p.label}」：`, ...standardText(p.standard, rewardReview)])] },
    { title: '用到的指标', lines: used.length ? used.map((m) => {
      const periodParts = [
        payoutMeasures.has(m.id) ? '兑现月条件取兑现月' : '',
        installmentMeasures.has(m.id) ? `分期条件${installmentMeasurePeriodText(m, scheme)}` : '',
      ].filter(Boolean);
      if (periodParts.length && otherMeasures.has(m.id)) periodParts.unshift(`其他用途为${rewardMeasurePeriodText(m, r, scheme)}`);
      const periodLabel = periodParts.join(' · ') || undefined;
      return measureText(m, ctx, scheme, { codes: false, rewardId: r.id, periodLabel });
    }).concat(rewardTargetLines(r, scheme)) : rewardTargetLines(r, scheme).length ? rewardTargetLines(r, scheme) : ['未用到指标'] },
    ...(r.groupInclusions ?? []).map(rule => ({ title: '营业组计入条件', lines: [groupScopeText(rule), groupFormula(rule, row => {
      const m = scheme.measures.find(x => x.id === row.field.measureId);
      return m ? measureName(m, scheme.measures) : '待选指标';
    }, id => scheme.measures.find(m => m.id === id)?.unitLabel)] })),
    ...(r.recordProcessing ? [{ title: '统计明细处理', lines: recordProcessingLines(r, scheme) }] : []),
    { title: '限制与调整', lines: r.controls.length ? controlsInOrder(r.controls).map((c) => controlText(c, ctx)) : ['无'] },
    ...(arrangement.length ? [{ title: '领取安排', lines: arrangement }] : []),
    ...(relations.length ? [{ title: '与其他奖励项的关系', lines: relations }] : []),
    ...(r.installments?.length ? [{ title: '分期兑现', lines: [
      ...(r.installmentBalance ? [
        `预兑现核定依据：${r.installmentBalance.advanceBasis || TODO}`,
        r.installmentBalance.difference === 'deduct' ? '终核以核定金额扣除实际已兑现额，已兑超过核定金额时复核差额' : '终核时预兑冲抵口径待确认',
      ] : []),
      ...r.installments.flatMap((x, _, parts) => [
        `${x.label}：${r.installmentBalance ? '' : `${x.pct}%，`}${installmentWhenText(x, scheme.basic.milestones)}${x.condition?.items.length ? `，兑现条件：${groupText(x.condition, installmentReview)}` : ''}`,
        ...(x.recovery ? [`${x.label}核对追回条件：${x.recovery.condition?.items.length ? groupText(x.recovery.condition, installmentReview) : TODO}，触发时追回「${recoveryTargetNames(parts, x)}」已兑金额`] : []),
      ]),
      ...(!r.installmentBalance && r.installments.length > 1 && r.installmentRemainder === 'last' ? ['分币尾差调整末期金额'] : []),
    ] }] : []),
    ...(Object.values(r.flags).some(Boolean) ? [{ title: '兑现结果计入', lines: [flags] }] : []),
  ];
};

/** 兑现结果计入（D06-32 句式）；默认均不计提、不计入 */
export const FLAG_LABELS: Record<keyof RewardItem['flags'], string> = {
  basicLawBenefit: '计提、计入基本法附加利益', promotionAssessment: '计入维持晋升考核', achievementRate: '计入达成率', costBase: '计入费用基数',
};
export const flagsText = (r: Pick<RewardItem, 'flags'>) => {
  const on = (Object.keys(FLAG_LABELS) as (keyof RewardItem['flags'])[]).filter((k) => r.flags?.[k]).map((k) => FLAG_LABELS[k]);
  return on.length ? on.join('；') : '均不计提、不计入';
};

export function schemeTargetLines(scheme: Scheme, detail = false): string[] {
  const { targets, qualitativeTarget, noTarget, noTargetReason } = scheme.basic;
  const rows = targets.map((target) => {
    const measure = scheme.measures.find((item) => item.id === target.measureId);
    const targetValue = target.value.kind === 'byOrg' && !detail ? '分机构下达' : reviewParamText(target.value, target.unit, detail);
    const note = target.basisNote?.trim() ? `（目标来源：${target.basisNote.trim()}）` : '';
    const agg = measure ? periodAggText({ ...measure, name: measureName(measure, scheme.measures) }) : '';
    return `${target.label || TODO}：${measure ? measureName(measure, scheme.measures) : TODO}${agg ? `（${agg}）` : ''}，目标值 ${targetValue}${note}`;
  });
  // 奖励项引用的目标达成率、超额达成值：列出口径
  const used = targetIdsIn(scheme.rewards);
  if (detail) targets.filter((t) => used.has(t.id)).forEach((t) => {
    const measure = scheme.measures.find((item) => item.id === t.measureId);
    const label = measure ? measureName({ ...measure, scopeId: 'self', period: undefined }, scheme.measures) : TODO;
    const parts = new Set<'rate' | 'excess'>();
    JSON.stringify(scheme.rewards, (_k, v) => { if (v?.kind === 'target' && v.targetId === t.id) parts.add(v.part); return v; });
    parts.forEach((part) => rows.push(targetRefDefinition(scheme, t, part, label)));
  });
  if (scheme.basic.parentObjective) rows.push(...scheme.basic.parentObjective.lines.map(line => `主方案整体目标：${line}`));
  if (qualitativeTarget) rows.push(`定性目标：${qualitativeTarget.objective || TODO}`, `评价依据：${qualitativeTarget.evidence || TODO}`);
  if (!rows.length) rows.push(noTarget ? `本方案不设方案目标（${noTargetReason || '原因未填写'}）` : TODO);
  return rows;
}

/**
 * 录入页面显示标准说明时，把标准编码替换为名称（如“IDX-36 参会率”→“参会率”），九维视图与标准库页面仍显示编码。
 */
export const plainCodes = (text: string): string => text
  .replace(/(?:V2|V3\.1)\s*(?=(?:IDX|D\d\d|NEW)-)/g, '')
  .replace(/\b((?:NEW-)?IDX-\d+|D\d\d-\d+|NEW-\d+)\s?/g, (_m, code: string) => {
    const name = indicators.find((x) => x.id === code)?.name ?? dimensions.find((x) => x.id === code)?.name;
    return name ? `\u0000${name}\u0001` : '';
  })
  .replace(/\s\u0000/g, '\u0000')
  .replace(/\u0000([^\u0001]+)\u0001\1/g, '“$1”')
  .replace(/\u0000([^\u0001]+)\u0001/g, '“$1”');

/** 预算金额表述：不设预算上限 / 金额 */
export const budgetText = (b: Scheme['basic']) => (b.sharedBudget ? `共享预算「${b.sharedBudget.name}」${fmtMoney(b.sharedBudget.amount)}元` : b.budgetUnlimited ? '不设预算上限' : b.budgetAmount == null ? TODO : `${fmtMoney(b.budgetAmount)}元`);

/**
 * 方案一句话摘要。budget：现行预算（已立项方案由调用方传入立项预算）；
 * 未传入时取配置页预算金额，非草稿方案未登记预算金额的不显示预算段。
 */
export const schemeOneLine = (s: Scheme, budget?: number | null) => {
  const head = `${orgName(s.basic.orgId)}｜${channelDisplayName(s.basic.channel)}｜方案期间 ${s.basic.periodStart ?? TODO} 至 ${s.basic.periodEnd ?? TODO}`;
  if (budget != null) return `${head}｜预算金额 ${fmtMoney(budget)}元`;
  if (s.status !== 'draft' && !s.basic.sharedBudget && !s.basic.budgetUnlimited && s.basic.budgetAmount == null) return head;
  return `${head}｜预算金额 ${budgetText(s.basic)}`;
};

/* ------------------------------------------------------------------ */
/* 版本与提交                                                           */
/* ------------------------------------------------------------------ */

const EFFECTIVE_STATUS: Scheme['status'][] = ['approved', 'running', 'settling', 'terminated', 'settled', 'evaluated', 'archived'];

/** 同一方案编码的各版本（新建方案在提交立项前尚无编码，只含自身） */
export const sameCode = (a: Scheme, b: Scheme) => a.id === b.id || (!!a.code && !a.code.startsWith('（') && a.code === b.code);

/** 版本标签：变更草稿 / 审批中 / 已生效 / 已失效（已生效 = 同编码中版本号最高的已立项及以后状态的版本） */
export function versionLabel(v: Scheme, all: Scheme[]): { text: string; color: string } {
  if (v.status === 'draft') return v.change || v.version > 1 ? { text: '变更草稿', color: 'gold' } : { text: '草稿', color: 'default' };
  if (v.status === 'reviewing') return { text: '审批中', color: 'processing' };
  const effective = all.filter((x) => sameCode(x, v) && EFFECTIVE_STATUS.includes(x.status)).sort((a, b) => b.version - a.version)[0];
  return effective?.id === v.id ? { text: '已生效', color: 'green' } : { text: '已失效', color: 'default' };
}

/** 立项预算与变更前后预算对比 */
export const budgetOccupyText = (s: Scheme, from?: Scheme) => {
  if (from && s.change) {
    const held = budgetText(from.basic);
    if (s.basic.budgetUnlimited || from.basic.budgetUnlimited) return `原版本预算 ${held}；变更后 ${budgetText(s.basic)}`;
    if (s.basic.budgetAmount == null || from.basic.budgetAmount == null) return `原版本已占用 ${held}；本次变更调整 ${TODO}`;
    const diff = s.basic.budgetAmount - from.basic.budgetAmount;
    return `原版本已占用 ${held}；本次变更调整 ${diff === 0 ? '无调整' : `${diff > 0 ? '+' : '−'}${fmtMoney(Math.abs(diff))}元`}`;
  }
  return budgetText(s.basic);
};
