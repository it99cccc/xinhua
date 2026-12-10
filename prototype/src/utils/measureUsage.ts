import { indicators } from '@/mock/library';
import type { RewardItem, Scheme, Measure, MeasureSource, PeriodSpec, FormulaNode } from '@/types/scheme';
import { sourceBaseName } from './describe';
import { usesBase } from './formula';

type ReferenceMode = 'active' | 'retained' | 'edit';

function fieldRefs(value: unknown, visit: (ref: { measureId: string }) => void, mode: ReferenceMode = 'active') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item) => fieldRefs(item, visit, mode));
    return;
  }
  const obj = value as Record<string, unknown>;
  if (obj.kind === 'measure' && typeof obj.measureId === 'string' && obj.measureId) visit(obj as { measureId: string });
  else Object.entries(obj).forEach(([key, item]) => {
    if (mode === 'active' && key === 'sortBy' && obj.mode === 'rank' && obj.rankSource === 'verifiedList') return;
    if (mode !== 'retained' && key === 'baseStandard' && obj.mode === 'formula' && !usesBase(obj.tree as FormulaNode | undefined)) return;
    fieldRefs(item, visit, mode);
  });
}

function references(value: unknown, mode?: ReferenceMode): Set<string> {
  const ids = new Set<string>();
  fieldRefs(value, (ref) => ids.add(ref.measureId), mode);
  return ids;
}

export const measureIdsIn = (value: unknown): string[] => [...references(value)];

function sourceRefs(source: MeasureSource): string[] {
  const fields = indicators.find((item) => item.id === source.indicatorId)?.params ?? [];
  return fields.filter((p) => p.type === 'measure')
    .map((p) => source.params?.[p.key])
    .filter((v): v is string => typeof v === 'string' && !!v);
}

export function measureDependencies(measure: Measure): string[] {
  return [...new Set([...references(measure), ...sourceRefs(measure.source)])];
}

export function measuredInReward(reward: RewardItem, id: string): boolean {
  return references(reward).has(id);
}

export function replaceRewardMeasure(reward: RewardItem, previous: string, next: string) {
  fieldRefs(reward, (ref) => { if (ref.measureId === previous) ref.measureId = next; }, 'edit');
}

const dormantFormulaBases = (scheme: Scheme) => scheme.rewards.flatMap(({ standard, extraParts }) =>
  [standard, ...(extraParts ?? []).map((part) => part.standard)].flatMap((item) =>
    item.mode === 'formula' && item.baseStandard && !usesBase(item.tree) ? [item.baseStandard] : []));

const retainedRewardConfigurations = (scheme: Scheme) => [
  scheme.rewardStandardDrafts, scheme.rewardPeriodicDrafts, scheme.rewardCoefficientDrafts, scheme.rewardInstallmentDrafts,
  dormantFormulaBases(scheme),
];

export function retainedRewardMeasureIds(scheme: Scheme) {
  return includeDependencies(references(retainedRewardConfigurations(scheme), 'retained'),
    new Map(scheme.measures.map((measure) => [measure.id, measure])));
}

export function measureUsedInRewardDraft(scheme: Scheme, id: string): boolean {
  return references(retainedRewardConfigurations(scheme), 'retained').has(id);
}

/** 暂存范围及其指标仍需保留依赖，现行计奖另按生效配置统计。 */
export function measureUsedInObjectScopeDraft(scheme: Scheme, id: string): boolean {
  const draft = scheme.savedObjectScopes;
  if (draft?.draftId !== scheme.id) return false;
  return references(Object.values(draft.byObject)).has(id)
    || Object.values(draft.measuresByObject ?? {}).some((measures) =>
      measures.some((measure) => measureDependencies(measure).includes(id)));
}

function includeDependencies(ids: Set<string>, byId: Map<string, Measure>) {
  for (const id of ids) {
    const measure = byId.get(id);
    if (measure) measureDependencies(measure).forEach((dep) => ids.add(dep));
  }
  return ids;
}

export function createsMeasureCycle(changed: Measure, others: Measure[]): boolean {
  const byId = new Map(others.map((m) => [m.id, m]));
  return includeDependencies(new Set(measureDependencies(changed)), byId).has(changed.id);
}

/** 指标的一处用途：参与条件 / 奖励项 / 方案目标 / 其他指标的参数 / 兑现与控制 */
export interface MeasureUseLoc {
  kind: 'eligibility' | 'reward' | 'target' | 'measure' | 'settlement';
  label: string;
  rewardId?: string;
  indirect?: boolean;
  settlementMonth?: boolean;
  installmentCondition?: boolean;
}

/** 静态日期检查使用实际用途的取数期间。兑现月、按本期核定等在配置阶段没有固定日期。 */
export function measurePeriodForUse(scheme: Scheme, measure: Measure, location: MeasureUseLoc): PeriodSpec | undefined {
  if (location.kind === 'measure' || location.settlementMonth) return;
  if (measure.period) return measure.period;
  if (location.installmentCondition || location.kind === 'settlement' || location.indirect) return;
  if (location.kind === 'reward') {
    const reward = scheme.rewards.find(({ id }) => id === location.rewardId);
    return reward?.periodic?.periods.mode === 'relative' ? undefined : reward?.period;
  }
  return { mode: 'scheme' };
}

/** 指标被引用的位置（结构化），顺序：参与条件 → 奖励项 → 方案目标 → 其他指标 → 兑现与控制 */
export function measureUses(scheme: Scheme, id: string): MeasureUseLoc[] {
  const byId = new Map(scheme.measures.map((m) => [m.id, m]));
  const location = (loc: Omit<MeasureUseLoc, 'indirect'>, ids: Set<string>): MeasureUseLoc[] => {
    if (ids.has(id)) return [loc];
    return includeDependencies(ids, byId).has(id) ? [{ ...loc, label: loc.label + '（间接引用）', indirect: true }] : [];
  };
  return [
    ...location({ kind: 'eligibility', label: '参与条件' }, references(scheme.participants)),
    ...scheme.rewards.flatMap(({ settlementMonthEligibility, installments, ...r }) => [
      ...location({ kind: 'reward', label: `奖励项：${r.name}`, rewardId: r.id }, references(r)),
      ...location({ kind: 'reward', label: `兑现月条件 · ${r.name}`, rewardId: r.id, settlementMonth: true }, references(settlementMonthEligibility)),
      ...(installments ?? []).flatMap((phase, index) => {
        const name = phase.label.trim() || `第${index + 1}期`;
        const use = { kind: 'reward' as const, rewardId: r.id, installmentCondition: true };
        return [
          ...location({ ...use, label: `${r.name} · ${name}兑现条件` }, references(phase.condition)),
          ...location({ ...use, label: `${r.name} · ${name}追回条件` }, references(phase.recovery?.condition)),
        ];
      }),
    ]),
    ...scheme.basic.targets.flatMap((t) => location({ kind: 'target', label: `方案目标：${t.label || '未命名目标'}` }, new Set(t.measureId ? [t.measureId] : []))),
    ...scheme.measures.flatMap((m) => m.id !== id && measureDependencies(m).includes(id) ? [{ kind: 'measure' as const, label: `其他指标的参数：${sourceBaseName(m.source)}` }] : []),
    ...location({ kind: 'settlement', label: '兑现与控制' }, references(scheme.settlement)),
  ];
}

/** 指标被引用的位置（页面文字） */
export function measureLocations(scheme: Scheme, id: string): string[] {
  return measureUses(scheme, id).map((u) => u.label);
}

/** 同时列出指标取值的现行引用和切回时可恢复的引用。 */
export function measureReferences(scheme: Scheme, measures: Measure[]) {
  return measures.flatMap((measure) => {
    const active = measureLocations(scheme, measure.id);
    const saved = [
      ...(measureUsedInRewardDraft(scheme, measure.id) ? ['暂存的计奖配置'] : []),
      ...(measureUsedInObjectScopeDraft(scheme, measure.id) ? ['暂存的统计范围'] : []),
    ];
    const labels = [...new Set([...active, ...saved])];
    return labels.length ? [{ measure, labels, active: active.length > 0, saved: saved.length > 0 }] : [];
  });
}

export function scopeMeasureReferences(scheme: Scheme, scopeId: string) {
  return measureReferences(scheme, scheme.measures.filter((measure) => measure.scopeId === scopeId));
}

export function measuresWithDependencies(scheme: Scheme, ids: Iterable<string>): Measure[] {
  const byId = new Map(scheme.measures.map((m) => [m.id, m]));
  const used = includeDependencies(new Set(ids), byId);
  return scheme.measures.filter(({ id }) => used.has(id));
}

export function calculationMeasures(scheme: Scheme): Measure[] {
  return measuresWithDependencies(scheme, references([scheme.participants, scheme.rewards, scheme.settlement]));
}

export function targetMeasures(scheme: Scheme): Measure[] {
  return measuresWithDependencies(scheme, scheme.basic.targets.map(({ measureId }) => measureId));
}
