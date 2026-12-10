/**
 * 条件构建器（公共组件）
 * 用于：参与条件、本项条件、指标附加筛选、档位前置条件、系数触发条件、条件分档、逐期达成标准与停止享受条件。
 *
 * 一行 = [字段] [比较符] [值]；多行之间为“全部满足 / 满足任一”；支持子组（最多两层嵌套）。
 * 字段来源：方案指标引用（scheme.measures）+ 筛选项（保单筛选、人员筛选，可按分组或编码限定）+ 逐期指标（逐期计算时）。
 * 下拉分组：指标 / 逐期指标 / 保单筛选 / 人员筛选 / 机构筛选 / 活动属性；只有一组筛选项可选时直接平铺为下拉（可搜索）。
 * 已移出筛选的非属性项（Dimension.retired）不提供选择，已有配置仍可回显。
 * 只读：外层 ConfigProvider componentDisabled 时隐藏新增、删除类按钮（useLocked）。
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import DisabledContext from 'antd/es/config-provider/DisabledContext';
import { Alert, Button, Cascader, DatePicker, Flex, Input, InputNumber, Modal, Segmented, Select, Space, Tag, Tooltip, Typography, type SelectProps } from 'antd';
import { DeleteOutlined, PlusOutlined, BranchesOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Condition, ConditionGroup, Dimension, FieldRef, Measure, Operator, StatScope } from '@/types/scheme';
import { isGroup } from '@/types/scheme';
import { peopleSources, personScopeRelations, targetOps } from '@/utils/conditionSubjects';
import { inOrg } from '@/utils/lc';
import { dimensions, flatOrgs, indicators } from '@/mock/library';
import { fieldUnit, grainOf, INSTALLMENT_PERIOD, installmentMeasurePeriodText, measureName, operatorLabel, periodStatLabel, periodText, statPeriodOptions, scopeLabelFor, scopeOverridesFor, type MCtx } from '@/utils/describe';
import { periodDates, SCOPE_GROUPS, MEMBER_OPTIONS, scopeMember, canPickMember, scopeLevels, measureNature, periodAggOptions, PERIOD_AGG_LABEL, defaultPeriodAgg, periodAggText, wholeMonths, SELF_SCOPE, caliberKey, periodFromEntry, registeredPeriod, relationChoices, scopeGroupOf, scopeName, scopeOf, statModeText } from '@/utils/fixedRules';
import { ONE_PAGE } from '@/utils/onePage';
import { PERIOD_BASIS, channelDisplayName, dimDisplayName } from '@/utils/labels';
import { changeConditionOperator, conditionValueProblem } from '@/utils/conditions';
import { DataStatusTag } from './common';
import { targetRefLabel, targetRefUnit } from '@/utils/targetRate';
import { countModeOf, countSpanText, isPeriodCount } from '@/utils/achieveCount';
import { useMeasureHub, useMeasureUse } from './MeasureHub';

let n = 0;
export const newId = (p = 'id') => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

/**
 * 复制带入日期的核对（由方案工作区提供）：条件中的日期在复制时按新方案期间预填，
 * 条件行旁显示“已按新方案期间预填，待核对”，点“确认”后移除。
 */
export const CopyReviewCtx = createContext<{ pending: (conditionId: string) => boolean; confirm: (conditionId: string) => void } | null>(null);

/** 条件默认值（由方案工作区提供）：新增“业务渠道”条件时取方案主渠道，可修改 */
export const ConditionDefaultsCtx = createContext<{ channel?: string } | null>(null);

/** 只读状态（外层 ConfigProvider componentDisabled）：隐藏新增、删除、排序类按钮 */
export const useLocked = () => useContext(DisabledContext);

/** 补充项标签 */
export const ProposedTag = ({ text = '补充项' }: { text?: string }) => <Tag color="purple" variant="filled" style={{ marginLeft: 4, marginInlineEnd: 0, fontSize: 11, lineHeight: '16px', padding: '0 4px' }}>{text}</Tag>;

/** 筛选项分组的页面名称（顺序即下拉顺序） */
const GROUP_LABEL: Record<Dimension['group'], string> = { 保单: '保单筛选', 人员: '人员筛选', 组织: '机构筛选', 活动: '活动属性' };
const GROUP_ORDER: Dimension['group'][] = ['保单', '人员', '组织', '活动'];

/**
 * D05 中的数值型业绩字段：业绩量只用指标表达。下拉中提示“请使用业绩指标表达”；
 * 在可引用指标的位置选择时，改为打开指标抽屉并带出对应的标准指标（无明确对应时由经办人选择）。
 */
export const PERF_DIMENSIONS: Record<string, { indicatorId?: string; scopeId?: 'self' | 'ownOrg' }> = {
  'D05-18': {},
  'D05-21': { indicatorId: 'IDX-66', scopeId: 'self' },
  'D05-30': { indicatorId: 'IDX-05', scopeId: 'ownOrg' },
  'D05-31': { indicatorId: 'IDX-01', scopeId: 'ownOrg' },
  'D05-32': { indicatorId: 'IDX-39', scopeId: 'ownOrg' },
  'D05-33': { indicatorId: 'IDX-15', scopeId: 'ownOrg' },
  'D05-34': { scopeId: 'ownOrg' },
  'D05-35': { scopeId: 'ownOrg' },
  'D05-36': { scopeId: 'ownOrg' },
};
const aggregateOf = (a?: string): Measure['aggregate'] => (a === 'RATIO' ? 'ratio' : a === 'COUNT' ? 'count' : a?.startsWith('COUNT DISTINCT') ? 'countDistinct' : a === 'MAX' ? 'max' : a === 'AVG' ? 'avg' : 'sum');
const perfSeed = (dimensionId: string): Partial<Measure> | undefined => {
  const map = PERF_DIMENSIONS[dimensionId];
  const ind = map?.indicatorId ? indicators.find((i) => i.id === map.indicatorId) : undefined;
  if (!map) return undefined;
  return {
    ...(map.scopeId ? { scopeId: map.scopeId } : {}),
    ...(ind ? { source: { indicatorId: ind.id, slices: {} }, unitLabel: ind.unit, aggregate: aggregateOf(ind.aggregate), dataStatus: ind.dataStatus } : {}),
  };
};

export interface FieldScope {
  subjects?: boolean;
  memberLabel?: string;
  targetComparison?: boolean;
  measures?: Measure[];
  pickMeasure?: (apply: (id: string) => void, search?: string) => void;
  requiredMeasureUnit?: string;
  confirmMeasureUnitChange?: boolean;
  /** 允许的维度分组；不传=全部 */
  groups?: Dimension['group'][];
  /** 允许的维度 id；优先于 groups */
  dimensionIds?: string[];
  /** 是否提供“逐期指标”（奖励项为逐期计算时） */
  periodic?: boolean;
  /** 置灰不可选的维度：{ 维度 id: 说明 }（如指标附加筛选中“已由口径切片限定”的 D04 字段） */
  disabledDimensions?: Record<string, string>;
}

const fieldKey = (f: FieldRef) => (f.kind === 'measure' ? `m:${f.measureId}` : f.kind === 'dimension' ? `d:${f.dimensionId}` : f.kind === 'period' ? `p:${f.stat}` : f.kind === 'target' ? `t:${f.targetId}:${f.part}` : `r:${f.rewardId}`);
const parseKey = (k: string): FieldRef => {
  if (k.startsWith('t:')) { const [, targetId, part] = k.split(':'); return { kind: 'target', targetId, part: part as 'rate' | 'excess' }; }
  return k.startsWith('m:') ? { kind: 'measure', measureId: k.slice(2) } : k.startsWith('d:') ? { kind: 'dimension', dimensionId: k.slice(2) } : k.startsWith('p:') ? { kind: 'period', stat: k.slice(2) as never } : { kind: 'reward', rewardId: k.slice(2) };
};

const NEW_MEASURE = 'm:__new__';

/**
 * 字段选择：级联“指标 / 逐期指标 / 保单筛选 / 人员筛选 / 机构筛选 / 活动属性”
 * 只要该位置允许引用指标（scope.measures 已传入，即使为空），“指标”分组列出本方案已引用的指标，末尾提供
 * “＋ 从指标库选择…”，打开选择指标窗口（可当场新建），选定后自动填入当前位置。
 */
export function rewardConditionScope(ctx: MCtx): FieldScope {
  const groups: FieldScope['groups'] = ['人员', '组织'];
  if (ctx.grain === 'policy') groups.push('保单');
  if (ctx.grain === 'event') groups.push('活动');
  return { groups, measures: ctx.measures, periodic: ctx.withPeriod };
}

export function FieldPicker({ value, onChange, onTakeChange, scope, label, width = 220 }: { value?: FieldRef; onChange: (f: FieldRef) => void; onTakeChange?: (f: FieldRef) => void; scope: FieldScope; label?: string; width?: number }) {
  const hub = useMeasureHub();
  const use = useMeasureUse();
  const [lookupText, setLookupText] = useState('');
  const lookupKey = NEW_MEASURE + lookupText.trim();
  // 可新增的字段按当前位置确定。旧字段在下方单独回显。
  const dims = dimensions.filter((d) => !d.retired && d.id !== 'D05-27' && (scope.dimensionIds ? scope.dimensionIds.includes(d.id) : !scope.groups || scope.groups.includes(d.group)));
  const groups = GROUP_ORDER.filter((g) => dims.some((d) => d.group === g));
  const canAdd = !!scope.measures && (!!scope.pickMeasure || (!!hub && !hub.readonly));
  type Opt = { value: string; label: ReactNode; text: string; children?: Opt[]; disabled?: boolean };
  // 同一口径只列一项（口径名不含统计范围、统计期间；取值方式在右侧单独选择）
  const currentMeasure = value?.kind === 'measure' ? scope.measures?.find((m) => m.id === value.measureId) : undefined;
  const permitsMeasure = (measure: Measure) => !scope.requiredMeasureUnit || measure.unitLabel === scope.requiredMeasureUnit;
  const all = (scope.measures ?? []).filter((m) => permitsMeasure(m) || m.id === currentMeasure?.id);
  const keyOf = new Map(all.map((m) => [m.id, `${caliberKey(m)}\u0000${m.unitLabel}`]));
  const reps = all.filter((m, i) => all.findIndex((x) => keyOf.get(x.id) === keyOf.get(m.id)) === i);
  const repOf = (id: string) => reps.find((r) => keyOf.get(r.id) === keyOf.get(id))?.id ?? id;
  const measureChildren: Opt[] = [
    ...reps.map((m) => {
      const text = measureName({ ...m, scopeId: SELF_SCOPE, period: undefined }, all);
      return { value: `m:${m.id}`, text, label: text, disabled: !permitsMeasure(m) };
    }),
    ...(canAdd ? [{ value: lookupKey, label: '＋ 从指标库选择…', text: '从指标库选择' }] : []),
  ];
  const dimOption = (d0: Dimension): Opt & { disabled?: boolean } => {
    const d = { ...d0, name: dimDisplayName(d0.id) };
    const off = scope.disabledDimensions?.[d.id];
    if (off) return { value: `d:${d.id}`, text: d.name, disabled: true, label: <span>{d.name}<Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 4 }}>（{off}）</Typography.Text></span> };
    if (PERF_DIMENSIONS[d.id]) return { value: `d:${d.id}`, text: d.name, label: <span>{d.name}<Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 4 }}>（请引用指标表达）</Typography.Text></span> };
    return { value: `d:${d.id}`, text: d.name, label: d.name };
  };
  let retainedLabel: string | undefined;
  if (value?.kind === 'dimension' && !dims.some((d) => d.id === value.dimensionId)) {
    retainedLabel = dimDisplayName(value.dimensionId);
  } else if (value?.kind === 'period' && (!scope.periodic || !periodStatLabel[value.stat])) {
    retainedLabel = periodStatLabel[value.stat]?.label ?? '未识别的逐期指标';
  } else if (value?.kind === 'reward') {
    const reward = value.schemeId && value.schemeId !== hub?.scheme.id ? undefined : hub?.scheme.rewards.find((r) => r.id === value.rewardId);
    retainedLabel = reward ? `${reward.name}的结果` : '其他奖励项结果';
  }
  // 方案目标派生的目标达成率、超额达成值（可引用指标的位置提供；方案目标自身的指标选择不提供）
  const schemeTargets = scope.measures && hub && use?.kind !== 'target' ? hub.scheme.basic.targets.filter((t) => t.measureId) : [];
  const targetChildren: Opt[] = schemeTargets.flatMap((t) => (['rate', 'excess'] as const)
    .filter((part) => !scope.requiredMeasureUnit || targetRefUnit(t, part) === scope.requiredMeasureUnit)
    .map((part) => ({ value: `t:${t.id}:${part}`, text: targetRefLabel(t, part), label: targetRefLabel(t, part) })));
  if (value?.kind === 'target' && !targetChildren.some((o) => o.value === fieldKey(value))) {
    const t = hub?.scheme.basic.targets.find((x) => x.id === value.targetId);
    retainedLabel = t ? targetRefLabel(t, value.part) : '原方案目标已删除，请重选';
  }
  const retained: Opt[] = value && retainedLabel ? [{ value: fieldKey(value), text: retainedLabel, label: retainedLabel, disabled: true }] : [];
  const options: Opt[] = [
    ...measureChildren,
    ...(targetChildren.length ? [{ value: 'tg', label: '方案目标', text: '方案目标', children: targetChildren }] : []),
    ...(scope.periodic ? [{ value: 'p', label: '逐期指标', text: '逐期指标', children: Object.entries(periodStatLabel).map(([k, v]) => ({ value: `p:${k}`, label: v.label, text: v.label })) }] : []),
    ...groups.map((g) => ({ value: g, label: GROUP_LABEL[g], text: GROUP_LABEL[g], children: dims.filter((d) => d.group === g).map(dimOption) })),
    ...retained,
  ];
  // 指标尚未选择（新建档位表、比例基数的初始状态）或已被删除时显示占位，而不是内部键值
  const missing = value?.kind === 'measure' && !(scope.measures ?? []).some((m) => m.id === value.measureId);
  const cur = value && !missing ? (value.kind === 'measure' ? `m:${repOf(value.measureId)}` : fieldKey(value)) : undefined;
  const path = cur && (cur.startsWith('m:') || retained.length) ? [cur] : cur ? [cur.startsWith('m:') ? 'm' : cur.startsWith('p:') ? 'p' : cur.startsWith('t:') ? 'tg' : dims.find((d) => `d:${d.id}` === cur)?.group ?? '', cur] : undefined;
  // 只有一组筛选项可选（不可引用指标、无逐期指标）时平铺为可搜索下拉，一步选定
  const flat = !measureChildren.length && !scope.periodic && groups.length === 1;
  if (flat) {
    return (
      <Select aria-label={label ?? '选择筛选项'} style={{ width }} showSearch optionFilterProp="text" popupMatchSelectWidth={false} placeholder="选择筛选项"
        value={cur} options={[...(options[0].children ?? []), ...retained]} onChange={(k: string) => onChange(parseKey(k))} />
    );
  }
  return (<>
    <Cascader
      aria-label={label ?? '选择条件字段'}
      style={{ width, maxWidth: '100%' }}
      status={currentMeasure && !permitsMeasure(currentMeasure) ? 'error' : missing ? 'warning' : undefined}
      options={options}
      value={path}
      popupMatchSelectWidth={false}
      placeholder={scope.measures && !groups.length ? '选择指标' : '选择指标或条件'}
      showSearch={{ onSearch: setLookupText, filter: (input, path) => path.at(-1)?.value === lookupKey || path.some((o) => String((o as Opt).text ?? '').toLowerCase().includes(input.toLowerCase())), render: (input, path) => path.at(-1)?.value === lookupKey ? `在指标库搜索「${input}」` : path.map((o) => String((o as Opt).text ?? '')).join(' / ') }}
      expandTrigger="hover"
      displayRender={(labels) => labels[labels.length - 1]}
      onChange={(v) => {
        if (!v) return;
        const k = String(v[v.length - 1]);
        const useNow = use?.kind === 'reward' ? {
          ...use, label: label ?? use.label, requiredUnit: scope.requiredMeasureUnit,
          previousUnit: scope.confirmMeasureUnitChange ? currentMeasure?.unitLabel : undefined,
        } : use;
        if (k.startsWith(NEW_MEASURE)) {
          const select = (id: string) => onChange({ kind: 'measure', measureId: id });
          const search = k.slice(NEW_MEASURE.length);
          if (scope.pickMeasure) scope.pickMeasure(select, search);
          else hub?.openNew(select, useNow, undefined, search);
          return;
        }
        // 数值型业绩字段：可引用指标的位置改为选用对应指标
        if (k.startsWith('d:') && PERF_DIMENSIONS[k.slice(2)] && canAdd) {
          const select = (id: string) => onChange({ kind: 'measure', measureId: id });
          if (scope.pickMeasure) scope.pickMeasure(select, dimDisplayName(k.slice(2)));
          else hub?.openNew(select, useNow, perfSeed(k.slice(2)));
          return;
        }
        if (k.startsWith('m:')) {
          // 选用口径：同口径已有多种取值时，优先取“本人 · 统计期间跟随使用位置”
          const members = all.filter((m) => keyOf.get(m.id) === keyOf.get(k.slice(2)));
          const pick = members.length > 1 ? members.find((m) => m.scopeId === SELF_SCOPE && !m.period && !m.statMode) ?? members.find((m) => m.scopeId === SELF_SCOPE && !m.period) ?? members[0] : members[0];
          if (value?.kind === 'measure' && members.some((m) => m.id === value.measureId)) return;
          const apply = () => onChange({ kind: 'measure', measureId: pick?.id ?? k.slice(2) });
          if (scope.confirmMeasureUnitChange && hub) hub.confirmUnitChange(currentMeasure?.unitLabel, pick?.unitLabel, apply);
          else apply();
          return;
        }
        onChange(parseKey(k));
      }}
      allowClear={false}
    />
    {value?.kind === 'measure' && !missing && <TakeChip measureId={value.measureId} onChange={(id) => (onTakeChange ?? onChange)({ kind: 'measure', measureId: id })} />}
  </>);
}

/**
 * 指标旁的取值选择：统计范围、统计期间都在“对象与范围”页登记，这里只选用。
 *   只登记了“本人”一个统计范围时不显示范围选择；未登记方案期间以外的统计期间时不显示期间选择。
 * 选用不同范围或期间时，同口径的指标在方案内另存一份取值（hub.variant）。
 */
export function TakeChip({ measureId, onChange }: { measureId: string; onChange: (id: string) => void }) {
  const hub = useMeasureHub();
  const use = useMeasureUse();
  const locked = useLocked();
  const [adjust, setAdjust] = useState(false);
  const s = hub?.scheme;
  const m = s?.measures.find((x) => x.id === measureId);
  if (!hub || !s || !m) return null;
  if (use?.kind === 'target') {
    /* 方案目标的实际值：统计范围为方案范围合计，统计方式可选（如月均鑫人力） */
    const name = measureName(m, s.measures);
    const nature = measureNature({ ...m, name });
    const opts = periodAggOptions(nature);
    const def = defaultPeriodAgg(nature);
    const agg = periodAggText({ ...m, name });
    const canEdit = !locked && !hub.readonly && opts.length > 0;
    return <span className="take-inline">
      <span className="take-chip static">方案范围合计 · {m.period ? periodText(m.period, s) : '方案期间'}{!canEdit && agg ? ` · ${agg}` : ''}</span>
      {canEdit && <Select size="small" variant="filled" aria-label="统计方式" popupMatchSelectWidth={false} value={m.periodAgg ?? def}
        options={opts.map((v) => ({ value: v, label: PERIOD_AGG_LABEL[v], disabled: v === 'monthAvg' && !wholeMonths(s, m.period) && m.periodAgg !== 'monthAvg' }))}
        onChange={(v) => onChange(hub.variant(m.id, { periodAgg: v === def ? null : v }))} />}
    </span>;
  }
  const rid = use?.kind === 'reward' ? use.rewardId : undefined;
  const reward = rid ? s.rewards.find((r) => r.id === rid) : undefined;
  const settlementMonth = use?.kind === 'reward' && use.settlementMonth;
  const installmentCondition = use?.kind === 'reward' && use.installmentCondition;
  const scopes = s.participants.scopes;
  const periods = s.statPeriods ?? [];
  /** 可编辑时始终显示取值方式：用到其他统计范围、统计期间时在这里直接新增，不必回“对象与范围”页 */
  const editable = !locked && !hub.readonly;
  const showScope = editable || scopes.length > 1 || m.scopeId !== SELF_SCOPE;
  const showPeriod = !settlementMonth && (editable || periods.length > 0 || !!m.period);
  const overrides = scopeOverridesFor(m, scopeOf(s, m.scopeId));
  const countMode = m.source.countOf?.kind === 'periods' ? countModeOf(m) : undefined;
  const mName = measureName(m, s.measures);
  const modeText = [periodAggText({ ...m, name: mName }), statModeText(m, s, m.unitLabel ?? '', reward), countMode ? countSpanText(countMode, reward).slice(1, -1) : ''].filter(Boolean).join(' · ');
  const scopeCaption = `统计${scopeLabelFor(m, s, rid)}${overrides.length ? ` · ${overrides.join('、')}按指标设置` : ''}${modeText ? ` · ${modeText}` : ''}`;
  /** 达标次数类指标的起算月份：放在统计期间旁，可早于方案期间 */
  const countFromRow = countMode && <div className="stat-take-row"><span className="stat-take-label">起算月份</span>
    <CountFromField value={countMode.from ?? null} periodic={!!reward?.periodic} unit={countMode.unit} onChange={(countFrom) => onChange(hub.variant(m.id, { countFrom }))} /></div>;
  if (locked || hub.readonly) {
    const parts = [showScope || installmentCondition ? scopeCaption : '', settlementMonth ? '兑现月' : installmentCondition ? installmentMeasurePeriodText(m, s) : m.period ? periodText(m.period, s) : ''].filter(Boolean);
    return parts.length ? <span className="take-chip static">{parts.join(' · ')}</span> : null;
  }
  if (!showScope && !showPeriod && !settlementMonth && !installmentCondition) return null;
  const byEvent = reward && grainOf(reward, s.measures) === 'event';
  const scopeOpts = scopes.map((sc) => {
    const disabled = sc.relation === 'eventOutlet' && !byEvent;
    return {
      value: sc.id,
      label: `统计${scopeLabelFor({ scopeId: sc.id }, s, rid)}${disabled ? '（按场次计奖时可选）' : ''}`,
      disabled,
    };
  });
  if (!scopeOpts.some((o) => o.value === m.scopeId)) scopeOpts.push({ value: m.scopeId, label: `统计${scopeLabelFor(m, s, rid)}`, disabled: false });
  /** 尚未登记的统计范围：选中即登记到“对象与范围 · 统计范围”并选用 */
  const NEW_SCOPE = 'new:';
  const fresh = relationChoices(s.participants.objectType).filter((rel) => rel.value !== 'self').flatMap((rel) => {
    const levels = rel.levels ? scopeLevels(rel.value, s.basic.channel) : undefined;
    const free = levels?.filter((l) => !scopes.some((sc) => sc.relation === rel.value && sc.level === l && !scopeMember(sc)));
    if (levels ? !free?.length : scopes.some((sc) => sc.relation === rel.value && !scopeMember(sc))) return [];
    const disabled = rel.value === 'eventOutlet' && !byEvent;
    /* 一屏版列出全部可选层级；分步版每次只列下一个未登记的层级 */
    return (levels ? (ONE_PAGE ? free! : free!.slice(0, 1)) : [undefined]).map((level) => ({ value: `${NEW_SCOPE}${rel.value}${level ? `:${level}` : ''}`, disabled, label: `${scopeName({ relation: rel.value, level: level as StatScope['level'] }, s.participants.objectType)}${disabled ? '（按场次计奖时可选）' : ''}`, desc: rel.desc }));
  });
  const scopeGroups: SelectProps['options'] = fresh.length ? [{ label: '已登记', options: scopeOpts }, { label: '新增统计范围', options: fresh }] : scopeOpts;
  const pickScope = (v: string) => {
    if (!v.startsWith(NEW_SCOPE)) return onChange(hub.variant(m.id, { scopeId: v }));
    const [relation, level] = v.slice(NEW_SCOPE.length).split(':');
    onChange(hub.variant(m.id, { newScope: { relation: relation as StatScope['relation'], level: level as StatScope['level'] } }));
  };
  const NEW_PERIOD = '__new';
  const hit = registeredPeriod(s, m.period);
  const pv = !m.period ? '' : m.period.mode === 'scheme' ? 'scheme' : hit?.id ?? 'own';
  const periodOpts = [
    { value: '', label: installmentCondition ? INSTALLMENT_PERIOD : reward?.periodic ? '本考核期' : reward && reward.period.mode !== 'scheme' ? '沿用本项期间' : reward ? '方案期间' : '沿用方案期间' },
    ...(installmentCondition || reward?.periodic || (reward && reward.period.mode !== 'scheme') || pv === 'scheme' ? [{ value: 'scheme', label: reward?.periodic ? '方案期间累计' : '方案期间' }] : []),
    ...statPeriodOptions(s),
    ...(pv === 'own' && m.period ? [{ value: 'own', label: '指定起止日期 · ' + periodText(m.period, s) }] : []),
    { value: NEW_PERIOD, label: '＋ 新增统计期间…' },
  ];
  const pickPeriod = (v: string) => {
    if (v === 'own') return;
    if (v === NEW_PERIOD) return hub.newPeriod((period) => onChange(hub.variant(m.id, { period })));
    const entry = periods.find((x) => x.id === v);
    const spec = v === '' ? null : v === 'scheme' ? { mode: 'scheme' as const } : entry && periodFromEntry(entry);
    if (spec !== undefined) onChange(hub.variant(m.id, { period: spec }));
  };
  const own = periodDates(s, m.period ?? undefined); const sch = periodDates(s, undefined);
  const outside = !!own && !!sch && !!m.period && (own[0] < sch[0] || own[1] > sch[1]);
  /** 成员范围：统计对象为团队或机构时选择全体成员、主管本人或不含主管本人 */
  const curScope = scopeOf(s, m.scopeId);
  const canMember = canPickMember(curScope, s.participants.objectType);
  const memberRow = canMember && curScope && <div className="stat-take-row"><span className="stat-take-label">成员范围</span>
    <Select aria-label="成员范围" style={{ width: 200 }} value={scopeMember(curScope) ?? 'all'} options={MEMBER_OPTIONS}
      onChange={(v: string) => onChange(hub.variant(m.id, { newScope: { relation: curScope.relation, level: curScope.level, member: v === 'all' ? undefined : v as StatScope['member'] } }))} /></div>;
  /** 统计方式：累计 / 期末 / 月均；旧设置“按每个X统计”“达标人数/次数”只读回显 */
  const aggRow = <div className="stat-take-row"><span className="stat-take-label">统计方式</span>
    <PeriodAggFields m={m} name={mName} monthsOk={wholeMonths(s, m.period ?? (reward?.period.mode === 'scheme' ? undefined : reward?.period))}
      legacyText={statModeText(m, s, m.unitLabel ?? '', reward)} clearLegacy={() => onChange(hub.variant(m.id, { statMode: null }))}
      setAgg={(periodAgg) => onChange(hub.variant(m.id, { periodAgg }))} /></div>;
  /* 一屏版：指标旁只读显示统计范围与统计方式，点“调整”在口径窗口内设置 */
  if (ONE_PAGE && !settlementMonth && !installmentCondition) {
    const relOf = (value: string) => value.startsWith(NEW_SCOPE) ? value.slice(NEW_SCOPE.length).split(':')[0] as StatScope['relation'] : scopeOf(s, value)?.relation ?? 'self';
    const flat = [...scopeOpts, ...fresh.map(({ value, label, disabled, desc }) => ({ value, label: `统计${label}`, disabled, desc }))];
    const grouped: SelectProps['options'] = SCOPE_GROUPS[s.participants.objectType].flatMap((group): NonNullable<SelectProps['options']> => {
      const options = flat.filter((o) => scopeGroupOf(relOf(String(o.value))) === group);
      return !options.length ? [] : group ? [{ label: group, options }] : options;
    });
    const periodLabel = periodOpts.find((o) => o.value === pv)?.label ?? '方案期间';
    return (
      <span className="take-inline">
        <span className="take-chip static" title="统计对象 · 统计方式 · 统计期间">{scopeCaption} · {periodLabel}</span>
        <Button size="small" type="link" style={{ padding: '0 4px' }} aria-label={`调整${measureName(m, s.measures)}的统计范围与统计方式`} onClick={() => setAdjust(true)}>调整</Button>
        <Modal title={`指标口径 · ${measureName(m, s.measures)}`} open={adjust} width={560} footer={<Flex justify="space-between">
          <Button type="link" style={{ padding: 0 }} onClick={() => { setAdjust(false); hub.openEdit(m.id, rid ? { rewardId: rid } : undefined); }}>查看完整口径</Button>
          <Button type="primary" onClick={() => setAdjust(false)}>完成</Button>
        </Flex>} onCancel={() => setAdjust(false)} destroyOnHidden>
          <div className="stat-take">
            <div className="stat-take-group">统计范围</div>
            <div className="stat-take-row"><span className="stat-take-label">统计对象</span>
              <Select aria-label="统计对象" style={{ flex: 1 }} popupMatchSelectWidth={false} value={m.scopeId} options={grouped}
                optionRender={(o) => ('desc' in o.data && o.data.desc ? <span>{o.label}<span style={{ color: '#9ca3af', fontSize: 12, marginLeft: 8 }}>{String(o.data.desc)}</span></span> : o.label)}
                onChange={pickScope} /></div>
            {memberRow}
            <div className="stat-take-row"><span className="stat-take-label">统计期间</span>
              <Select aria-label="统计期间" style={{ flex: 1 }} popupMatchSelectWidth={false} value={pv} options={periodOpts} onChange={pickPeriod} /></div>
            {outside && <div className="stat-take-row"><span className="stat-take-label" /><Typography.Text type="secondary" style={{ fontSize: 12 }}>统计期间超出方案期间，请确认用于资格判定或期后观察。</Typography.Text></div>}
            {countFromRow}
            <div className="stat-take-group">统计方式</div>
            {aggRow}
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '12px 0 0' }}>只算哪些保单、哪些人员等筛选条件，在“查看完整口径”中调整；对全部业绩都生效的条件在“条件限制”设置。</Typography.Paragraph>
          </div>
        </Modal>
      </span>
    );
  }
  return (
    <span className="take-inline">
      {showScope && <Select size="small" variant="filled" aria-label="统计范围" popupMatchSelectWidth={false} value={m.scopeId} options={scopeGroups}
        labelRender={() => <span title={scopeCaption}>{scopeCaption}</span>}
        optionRender={(o) => ('desc' in o.data && o.data.desc ? <span>{o.label}<span style={{ color: '#9ca3af', fontSize: 12, marginLeft: 8 }}>{String(o.data.desc)}</span></span> : o.label)}
        onChange={pickScope} />}
      {installmentCondition && !showScope && <span className="take-chip static">{scopeCaption}</span>}
      {showPeriod && <Select size="small" variant="filled" aria-label="统计期间" popupMatchSelectWidth={false} style={{ maxWidth: 200 }} value={pv} options={periodOpts} onChange={pickPeriod} />}
      {settlementMonth && <span className="take-chip static">兑现月</span>}
      {installmentCondition && !showPeriod && <span className="take-chip static">{INSTALLMENT_PERIOD}</span>}
      {!settlementMonth && !installmentCondition && <>
        <Button size="small" type="link" style={{ padding: '0 4px' }} aria-label={`设置${measureName(m, s.measures)}的统计方式`} onClick={() => setAdjust(true)}>统计方式</Button>
        <Modal title={`${canMember ? '成员范围与统计方式' : '统计方式'}${countMode ? '、起算月份' : ''} · ${mName}`} open={adjust} width={600} onCancel={() => setAdjust(false)} destroyOnHidden
          footer={<Button type="primary" onClick={() => setAdjust(false)}>完成</Button>}>
          <div className="stat-take">
            {memberRow}
            {aggRow}
            {countFromRow}
          </div>
        </Modal>
      </>}
    </span>
  );
}

/** 起算月份（达标次数类指标）：不设为方案期间起点，可早于方案期间 */
function CountFromField({ value, periodic, unit, onChange }: { value: string | null; periodic: boolean; unit: 'month' | 'quarter'; onChange: (v: string | null) => void }) {
  return (
    <Flex vertical gap={4} style={{ flex: 1 }}>
      <DatePicker aria-label="起算月份" picker="month" allowClear placeholder="方案期间起点" style={{ width: 200 }} value={value ? dayjs(`${value}-01`) : null}
        onChange={(d) => onChange(d ? d.format('YYYY-MM') : null)} />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        可早于方案期间。{periodic ? `本奖励项逐期计算，次数统计截至${unit === 'quarter' ? '当季' : '当月'}。` : '次数统计截至统计期末。'}
      </Typography.Text>
    </Flex>
  );
}

/**
 * 统计方式（规范第五章）：累计 / 期末 / 月均，不改变计量单位。默认值由指标性质决定（流量类累计、存量类期末）；
 * 比率类、达标统计类指标的汇总方式在指标定义中确定，这里不提供选择。
 * 旧设置“按每个X统计”“达标人数/个数”“达标次数”照常显示与计算，可一键清除；按单位分别计奖改在奖励项“计奖单位”中选择。
 */
function PeriodAggFields({ m, name, monthsOk, legacyText, clearLegacy, setAgg }: { m: Measure; name: string; monthsOk: boolean; legacyText: string; clearLegacy: () => void; setAgg: (v: Measure['periodAgg'] | null) => void }) {
  const nature = measureNature({ ...m, name });
  const opts = periodAggOptions(nature);
  const def = defaultPeriodAgg(nature);
  const value = m.periodAgg ?? def;
  return (
    <Flex vertical gap={8} style={{ flex: 1 }}>
      {opts.length ? <Select aria-label="统计方式" style={{ width: 200 }} value={value}
        options={opts.map((v) => ({ value: v, label: `${PERIOD_AGG_LABEL[v]}${v === def ? '（默认）' : ''}`, disabled: v === 'monthAvg' && !monthsOk && value !== 'monthAvg' }))}
        onChange={(v) => setAgg(v === def ? null : v)} />
        : <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{nature === 'ratio' ? '比率类指标的分子、分母汇总方式在指标定义中确定。' : '达标统计类指标按指标定义逐期或逐个判定后计数。'}</Typography.Text>}
      {opts.length > 0 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {value === 'monthAvg' ? '各自然月数值之和除以月数；存量类取各月末值。' : value === 'end' ? '取统计期间最后一日的时点值；期初值请将统计期间截至期初前一日。' : '统计期间内发生值之和。'}
        {!monthsOk && value !== 'monthAvg' ? ' 统计期间由完整自然月组成且跨月时可选月均。' : ''}
      </Typography.Text>}
      {m.statMode && <Alert type="info" showIcon title={`原设置：${legacyText}`}
        description="按单位分别计奖请在奖励项“计奖单位”中选择；达标人数、达标次数请改用达标统计类指标。原设置照常计算。"
        action={<Button size="small" onClick={clearLegacy}>清除原设置</Button>} />}
    </Flex>
  );
}

const CHANNEL_DIM = 'D05-15';
const numericOps: Operator[] = ['gte', 'gt', 'lte', 'lt', 'eq', 'ne', 'between'];

const metaOf = (f: FieldRef | undefined, scope: FieldScope): { ops: Operator[]; dim?: Dimension; unit?: string; type: string } => {
  if (!f) return { ops: ['eq'], type: 'text' };
  if (f.kind === 'measure') {
    const m = scope.measures?.find((x) => x.id === f.measureId);
    if (isPeriodCount(m)) return { ops: numericOps, unit: '次', type: 'number' };
    if (m?.unitLabel === '是/否') return { ops: ['isTrue', 'isFalse'], type: 'bool' };
    return { ops: numericOps, unit: m?.unitLabel, type: 'number' };
  }
  if (f.kind === 'target') return { ops: numericOps, unit: f.part === 'rate' ? '%' : undefined, type: 'number' };
  if (f.kind === 'dimension') {
    const d = dimensions.find((x) => x.id === f.dimensionId);
    return { ops: d?.operators ?? ['eq'], dim: d, unit: fieldUnit(f), type: d?.valueType ?? 'text' };
  }
  if (f.kind === 'period') {
    if (f.stat === 'firstAchieved') return { ops: ['isTrue', 'isFalse'], type: 'bool' };
    const ops: Operator[] = ['eq', 'gte', 'lte', 'between', 'gt', 'lt'];
    if (f.stat === 'periodIndex') ops.push('in', 'notIn');
    return { ops, unit: periodStatLabel[f.stat]?.unit, type: 'number' };
  }
  return { ops: numericOps, unit: '元', type: 'number' };
};

function EnumValueInput({ options, value, multiple, onChange }: {
  options: NonNullable<Dimension['options']>;
  value?: string | string[];
  multiple: boolean;
  onChange: (value: string | string[]) => void;
}) {
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  const [original] = useState(() => [...selected]);
  const available = new Set(options.map((option) => option.value));
  // 原条件中的值可在本次编辑期间选回，来源字典仍使用现行版本。
  const existing = [...new Set([...original, ...selected])].filter((item) => typeof item === 'string' && item && !available.has(item));
  return <Select mode={multiple ? 'multiple' : undefined} style={{ minWidth: 220 }}
    value={value} onChange={onChange} options={[...options, ...existing.map((item) => ({ value: item, label: item }))]} placeholder="选择" />;
}

function ValueInput({ cond, onChange, scope }: { cond: Condition; onChange: (v: Partial<Condition>) => void; scope: FieldScope }) {
  const meta = metaOf(cond.field, scope);
  const { dim } = meta;
  const hub = useMeasureHub();
  if (cond.field.kind === 'period' && cond.field.stat === 'periodIndex' && (cond.op === 'in' || cond.op === 'notIn')) {
    return <Select aria-label="考核期序号" mode="tags" placeholder="选择或输入期数" style={{minWidth:180}} tokenSeparators={['，', ',']} options={Array.from({length:12},(_,i)=>({value:String(i+1),label:'第'+(i+1)+'期'}))} value={Array.isArray(cond.value) ? cond.value.map(String) : []} onChange={v=>onChange({value:v})} />;
  }
  if (cond.op === 'isTrue' || cond.op === 'isFalse') return null;
  if (dim && ['D04-26', 'D05-28'].includes(dim.id)) {
    const root = hub?.scheme.basic.orgId;
    const allowed = (id: string) => !root || inOrg(root,id);
    const selected = Array.isArray(cond.value) ? cond.value.map(String) : cond.value ? [String(cond.value)] : [];
    const multiple = cond.op === 'in' || cond.op === 'notIn';
    return <Select aria-label="选择机构" showSearch optionFilterProp="search" mode={multiple ? 'multiple' : undefined} style={{ minWidth: 220 }} value={multiple ? selected : selected[0]} onChange={(v) => onChange({ value: v })} options={flatOrgs.filter(o => allowed(o.id) || selected.includes(o.id)).map(o => ({ value: o.id, label: o.name, search: o.name+' '+o.id }))} placeholder="机构名称或编码" />;
  }
  if (dim?.id === 'D04-27') {
    // 期间基准类型：标准枚举 + 扩展取值（签约日、事件日）
    const multi = cond.op === 'in' || cond.op === 'notIn';
    return <Select mode={multi ? 'multiple' : undefined} style={{ minWidth: 180 }} value={cond.value as string | string[]} onChange={(v) => onChange({ value: v })} placeholder="选择"
      options={PERIOD_BASIS.map((x) => ({ value: x.value, label: <Tooltip title={x.tip} placement="right"><span>{x.label}</span></Tooltip> }))} />;
  }
  if (dim?.options) {
    const options = dim.id === CHANNEL_DIM ? dim.options.map((o) => ({ ...o, label: channelDisplayName(o.value) })) : dim.options;
    return <EnumValueInput key={dim.id} options={options} value={cond.value as string | string[] | undefined}
      multiple={cond.op === 'in' || cond.op === 'notIn'} onChange={(value) => onChange({ value })} />;
  }
  if (dim && (dim.valueType === 'multiEnum' || dim.valueType === 'enum')) {
    // 字典型字段（险种代码、职级码等）：取值来自码表，支持输入
    return <Select mode="tags" style={{ minWidth: 260 }} value={(Array.isArray(cond.value) ? cond.value : cond.value ? [cond.value] : []) as string[]} onChange={(v) => onChange({ value: v })} placeholder="输入或从码表选择" open={false} />;
  }
  if (meta.type === 'date' || meta.type === 'dateRange') {
    if (cond.op === 'between') {
      const v = (cond.value as [string, string]) ?? [];
      return <DatePicker.RangePicker allowEmpty={[true, true]} value={[v[0] ? dayjs(v[0]) : null, v[1] ? dayjs(v[1]) : null]} onChange={(d) => onChange({ value: [d?.[0]?.format('YYYY-MM-DD') ?? null, d?.[1]?.format('YYYY-MM-DD') ?? null] })} />;
    }
    return <DatePicker value={cond.value ? dayjs(String(cond.value)) : null} onChange={(d) => onChange({ value: d?.format('YYYY-MM-DD') })} />;
  }
  if (meta.type === 'number') {
    if (cond.op === 'between') {
      const v = (cond.value as [number, number]) ?? [];
      return (
        <Space.Compact>
          <InputNumber style={{ width: 100 }} value={v[0]} onChange={(x) => onChange({ value: [x, v[1]] })} placeholder="下限" />
          <Select style={{ width: 92 }} value={cond.bounds ?? '[)'} onChange={(b) => onChange({ bounds: b })} options={[{ value: '[)', label: '含下不含上' }, { value: '[]', label: '都含' }, { value: '(]', label: '含上不含下' }, { value: '()', label: '都不含' }]} />
          <InputNumber style={{ width: 100 }} value={v[1]} onChange={(x) => onChange({ value: [v[0], x] })} placeholder="上限" suffix={meta.unit} />
        </Space.Compact>
      );
    }
    return <InputNumber style={{ width: 124 }} value={cond.value as number} onChange={(x) => onChange({ value: x })} suffix={meta.unit} placeholder="值" />;
  }
  return <Input style={{ width: 200 }} value={cond.value as string} onChange={(e) => onChange({ value: e.target.value })} placeholder="值" />;
}

function ConditionRow({ cond, onChange, onRemove, scope }: { cond: Condition; onChange: (c: Condition) => void; onRemove: () => void; scope: FieldScope }) {
  const meta = metaOf(cond.field, scope);
  const locked = useLocked();
  const copyReview = useContext(CopyReviewCtx);
  const defaults = useContext(ConditionDefaultsCtx);
  const hub = useMeasureHub();
  const use = useMeasureUse();
  const field = cond.field;
  const targets = scope.targetComparison && field.kind === 'measure' && targetOps.includes(cond.op) ? hub?.scheme.basic.targets.filter(t => t.measureId === field.measureId && t.unit === meta.unit) ?? [] : [];
  const lowRetention = field.kind === 'dimension' && field.dimensionId === 'NEW-03';
  const owner = scope.memberLabel || (scope.subjects && meta.dim?.group === '人员' ? (hub?.scheme.participants.objectType === 'person' ? '奖励对象本人' : '人员属性') : scope.subjects && meta.dim?.group === '保单' ? '当前保单' : undefined);
  // 比较符下拉须包含当前取值（已有数据中字段可用比较符之外的取值，如 ≠），保证回显
  const ops = meta.ops.includes(cond.op) ? meta.ops : [...meta.ops, cond.op];
  const perf = cond.field.kind === 'dimension' && !!PERF_DIMENSIONS[cond.field.dimensionId];
  const status = cond.field.kind === 'dimension' ? meta.dim?.dataStatus : scope.measures?.find((m) => cond.field.kind === 'measure' && m.id === cond.field.measureId)?.dataStatus;
  const valueProblem = cond.field.kind === 'measure' && !status ? undefined : conditionValueProblem(cond);
  return (
    <Flex gap={8} align="center" wrap className="cond-row">
      <FieldPicker value={cond.field} scope={scope} onTakeChange={(field) => onChange({ ...cond, field, targetId: undefined })} onChange={(f) => {
        const m = metaOf(f, scope);
        const op = f.kind === 'dimension' && m.ops.includes('in') ? 'in' : m.ops[0];
        // 业务渠道：按方案主渠道预填（主渠道为通用或不在取值范围内时不预填）
        const ch = defaults?.channel;
        const chOk = f.kind === 'dimension' && f.dimensionId === CHANNEL_DIM && !!ch && !!m.dim?.options?.some((o) => o.value === ch);
        onChange({ ...cond, targetId: undefined, field: f, op, value: chOk ? (op === 'in' || op === 'notIn' ? [ch] : ch) : undefined });
      }} />
      {owner && <span className="take-chip static">{owner}{use?.kind === 'reward' && use.settlementMonth ? ' · 兑现月' : ''}</span>}
      <Select aria-label="比较符" style={{ width: lowRetention ? 175 : 82 }} value={cond.op} onChange={(op) => onChange(changeConditionOperator({ ...cond, targetId: targetOps.includes(op) ? cond.targetId : undefined }, op))} options={ops.map((o) => ({ value: o, label: lowRetention && o === 'isFalse' ? '剔除低继续率人员' : lowRetention && o === 'isTrue' ? '仅低继续率人员' : operatorLabel(o) }))} />
      {(targets.length > 0 || cond.targetId) && <Select aria-label="比较值来源" popupMatchSelectWidth={false} value={cond.targetId || ''} options={[{value:'',label:'填写数值'}, ...targets.map(t=>({value:t.id,label:'方案目标 · '+t.label})), ...(cond.targetId && !targets.some(t=>t.id===cond.targetId) ? [{value:cond.targetId,label:'原目标已失效，请重选',disabled:true}] : [])]} onChange={targetId=>onChange({...cond,targetId:targetId || undefined,value:undefined})} />}
      {!cond.targetId && <ValueInput cond={cond} scope={scope} onChange={(p) => onChange({ ...cond, ...p })} />}
      {valueProblem ? <Typography.Text type="danger" style={{ fontSize: 12 }}>{valueProblem}</Typography.Text> : status && <DataStatusTag status={status} />}
      {copyReview?.pending(cond.id) && <Space size={4}>
        <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>已按新方案期间预填，待核对</Tag>
        {!locked && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => copyReview.confirm(cond.id)}>确认</Button>}
      </Space>}
      {perf && <Tooltip title="业绩量请引用指标表达：在“指标”中引用对应指标后删除本条件"><Tag color="warning" variant="filled">请引用指标表达</Tag></Tooltip>}
      {!locked && <Tooltip title="删除条件"><Button type="text" size="small" aria-label="删除条件" icon={<DeleteOutlined />} onClick={onRemove} /></Tooltip>}
    </Flex>
  );
}

/** 新条件行：默认字段为第一个可选指标，否则为第一个可选条件字段 */
export function blankCondition(scope: FieldScope): Condition {
  const field: FieldRef = scope.measures ? { kind: 'measure', measureId: '' } : { kind: 'dimension', dimensionId: (scope.dimensionIds?.[0] ?? dimensions.find((d) => !d.retired && d.id !== 'D05-27' && (!scope.groups || scope.groups.includes(d.group)))?.id) ?? 'D05-08' };
  return { id: newId('c'), field, op: metaOf(field, scope).ops[0] };
}

export function ConditionBuilder(props: {
  value: ConditionGroup; onChange: (g: ConditionGroup) => void; scope: FieldScope;
  depth?: number; onRemove?: () => void; showLabel?: boolean; emptyText?: string; noGroups?: boolean;
  /** 顶层固定为“全部满足”（与固定区域条件并列时使用） */
  lockLogic?: boolean;
  /** 顶层“添加条件”按钮文字 */
  addText?: string;
  /** 不显示新增按钮（由使用位置自行提供添加入口） */
  hideAdd?: boolean;
}) {
  const { value: g, onChange, depth = 0 } = props;
  const hub = useMeasureHub();
  const sources = peopleSources(hub?.scheme);
  const availableRelations = hub?.registerPeopleScope ? relationChoices(hub.scheme.participants.objectType)
    .filter(rel => personScopeRelations.has(rel.value) && !hub.scheme.participants.scopes.some(s => s.relation === rel.value)) : [];
  const sourceOptions = [...sources, ...availableRelations.map(rel => ({ value: 'new:' + rel.value, label: rel.label + '（登记并使用）' }))];
  const selectSource = (value: string) => {
    const relation = availableRelations.find(rel => 'new:' + rel.value === value);
    const id = relation && hub?.registerPeopleScope?.(relation.value);
    if (relation && !id) return;
    onChange({ ...g, people: { source: id ? 'scope:' + id : value, match: 'any' } });
  };
  const chosen = sources.find(x => x.value === g.people?.source);
  const scope: FieldScope = g.people ? { groups: ['人员'], memberLabel: chosen?.label || '关联人员' } : props.scope;
  const locked = useLocked();
  const set = (items: ConditionGroup['items']) => {
    if (!items.length && props.onRemove && !g.master && !g.fixed) props.onRemove();
    else onChange({ ...g, items });
  };
  const addPeople = () => {
    if (!sources.length) return;
    const initial = blankCondition({groups:['人员'],dimensionIds:['D05-04']});
    const group: ConditionGroup = { id: newId('g'), logic:'and', people:{source:sources[0].value, match:'any'}, items:[initial] };
    const existing = g.items.filter(item => isGroup(item) || item.field.kind !== 'measure' || !!item.field.measureId || item.value != null || item.fixed || item.master);
    set([...existing, group]);
  };
  // 新增条件行：可引用指标的位置字段留空待选择（避免默认带入无关指标）；只能选条件字段的位置取第一个可选字段
  const defaultField: FieldRef = scope.measures ? { kind: 'measure', measureId: '' } : { kind: 'dimension', dimensionId: (scope.dimensionIds?.[0] ?? dimensions.find((d) => !d.retired && d.id !== 'D05-27' && (!scope.groups || scope.groups.includes(d.group)))?.id) ?? 'D05-08' };
  const row = (): Condition => ({ id: newId('c'), field: defaultField, op: metaOf(defaultField, scope).ops[0] });
  const addCond = () => set([...g.items, row()]);
  const addGroup = () => set([...g.items, { id: newId('g'), logic: g.logic === 'and' ? 'or' : 'and', items: [row()] }]);
  // “或”条件组：满足以下任一分支，每个分支内全部满足，如（新人且出勤率≥60%）或（非新人且出勤率≥40%）
  const addOrBranches = () => set([...g.items, {
    id: newId('g'), logic: 'or', label: '满足以下任一组',
    items: [
      { id: newId('g'), logic: 'and', label: '第一组', items: [row()] },
      { id: newId('g'), logic: 'and', label: '第二组', items: [row()] },
    ],
  }]);
  const inGroup = depth > 0;

  return (
    <div className={inGroup ? `cond-group nested${g.logic === 'or' ? ' or' : ''}` : 'cond-group'}>
      {(() => {
        const head = props.showLabel || inGroup;
        const logic = !props.lockLogic && (g.items.length > 1 || (inGroup && !props.noGroups));
        if (!head && !logic) return null;
        return (
          <Flex className="cond-head" gap={8} align="center" wrap>
            {head && <Input size="small" variant="filled" className="cond-name" value={g.label} placeholder={inGroup ? '组名称（选填，如：新人、豁免情形）' : '条件组名称'} onChange={(e) => onChange({ ...g, label: e.target.value })} />}
            {logic && <>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{inGroup ? '组内' : '条件关系'}</Typography.Text>
              <Segmented size="small" value={g.logic} onChange={(v) => onChange({ ...g, logic: v as 'and' | 'or' })} options={[{ value: 'and', label: '全部满足' }, { value: 'or', label: '满足任一' }]} />
            </>}
            {head && props.onRemove && !locked && <Tooltip title="删除此组"><Button size="small" type="text" danger className="cond-del" aria-label="删除此组" icon={<DeleteOutlined />} onClick={props.onRemove} /></Tooltip>}
          </Flex>
        );
      })()}
      {g.people && <Flex gap={8} align="center" wrap style={{marginBottom:8}}>
        <span>判断谁</span><Select aria-label="判断哪个关联人员" value={g.people.source} options={sourceOptions} onChange={selectSource} />
        {!chosen?.single && <Select aria-label="多少人须满足" value={g.people.match} options={[{value:'any',label:'至少一人满足'},{value:'all',label:'所有人均满足'},{value:'atLeast',label:'满足人数至少为'}]} onChange={match=>onChange({...g,people:{...g.people!,match,minimum:match==='atLeast' ? g.people?.minimum ?? 1 : undefined}})} />}
        {g.people.match==='atLeast' && <InputNumber aria-label="最少符合人数" min={1} precision={0} suffix="人" value={g.people.minimum} onChange={n=>onChange({...g,people:{...g.people!,minimum:n ?? undefined}})} />}
      </Flex>}
      {!g.items.length && <div className="cond-empty">{props.emptyText ?? '暂无条件'}</div>}
      {g.items.map((it, idx) => (
        <div key={it.id} className="cond-item">
          {idx > 0 && <div className={`cond-join ${g.logic}`}><span>{g.logic === 'and' ? '且' : '或'}</span></div>}
          {isGroup(it) ? (
            <ConditionBuilder value={it} scope={scope} depth={depth + 1}
              onChange={(ng) => set(g.items.map((x) => (x.id === it.id ? ng : x)))}
              onRemove={() => set(g.items.filter((x) => x.id !== it.id))} />
          ) : (
            <ConditionRow cond={it} scope={scope}
              onChange={(nc) => set(g.items.map((x) => (x.id === it.id ? nc : x)))}
              onRemove={() => set(g.items.filter((x) => x.id !== it.id))} />
          )}
        </div>
      ))}
      {!locked && !props.hideAdd && <Space size={4} wrap className="cond-add">
        <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={addCond}>{inGroup ? '本组添加条件' : props.addText ?? '添加条件'}</Button>
        {scope.subjects && sources.length>0 && depth<2 && !props.noGroups && <Button size="small" type="dashed" onClick={addPeople}>添加关联人员条件</Button>}
        {depth < 2 && !props.noGroups && <Button size="small" type="dashed" icon={<BranchesOutlined />} onClick={addGroup}>{inGroup ? '本组添加子组' : '添加子组'}</Button>}
        {depth === 0 && (g.logic === 'and' || props.lockLogic) && !props.noGroups && (
          <Tooltip title="用于“满足以下任一组”的组合，如（新人且出勤率≥60%）或（非新人且出勤率≥40%）：每组内条件全部满足，组与组之间满足任一即可">
            <Button size="small" type="dashed" icon={<BranchesOutlined />} onClick={addOrBranches}>添加“或”条件组</Button>
          </Tooltip>
        )}
      </Space>}
    </div>
  );
}

/** 平铺条件列表（指标附加筛选、折算条件使用：多条件为“全部满足”） */
export function ConditionList(props: { value: Condition[]; onChange: (v: Condition[]) => void; scope: FieldScope; emptyText?: string; addText?: string; hideAdd?: boolean }) {
  return (
    <ConditionBuilder
      value={{ id: 'flat', logic: 'and', items: props.value }}
      scope={props.scope}
      emptyText={props.emptyText}
      addText={props.addText}
      hideAdd={props.hideAdd}
      noGroups lockLogic
      onChange={(g) => props.onChange(g.items.filter((x): x is Condition => !isGroup(x)))}
    />
  );
}
