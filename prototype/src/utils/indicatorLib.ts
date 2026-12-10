import { conversionProblem, convText, dedupeReady, dedupeText, effectiveConversions } from './caliberRules';
import { gateProblem, gateText } from './indicatorGates';
import { groupScopeText } from './groupInclusion';
/**
 * 指标中心：自定义指标的口径、可见范围、办理动作，以及方案对自定义指标的引用
 *
 * 分工：
 *   指标中心定义“什么算数”——基础指标（含口径切片、参数）+ 筛选项（保单属性、人员属性）+ 折算 + 去重，命名后入库；
 *   方案在使用位置设置“统计谁、哪段时间、达到多少”。日期类字段不进入指标口径，由方案的时间安排与取值方式设置。
 * 归属：我的（仅本人）/ 本机构（本机构及下级）/ 总部下发（全辖可引用、不可修改，可复制为本机构指标后调整）。
 * 版本：启用后的指标修改即生成新版本；方案引用时把口径写入方案并记录版本号，指标中心此后的修改不影响已引用的方案。
 * 复核：总部下发的指标须经复核后启用；机构自建指标不单独审批，方案审批时展示所引用指标的口径全文。
 */
import type { Condition, CountOf, CustomIndicator, IndicatorDef, IndicatorGate, IndicatorLevel, Measure, MeasureUse, Scheme } from '@/types/scheme';
import type { LCState, User } from '@/types/lifecycle';
import { activeIndicators, baseSearchAliases, allThresholdParams, commonById, commonIndicators, dimensions, indicators, orgName, paramsOfSource, projectCommonSeeds, provinceOrgId, thresholdParams, type CommonIndicator, type LibChannel } from '@/mock/library';
import { BizError, type Ctx } from './engine';
import { hasPerm } from './guard';
import { conditionText, paramsText, sourceBaseName } from './describe';
import { copyDateKey, copyDatePending, eachCondition } from './checks';
import { measuredInReward, measureUsedInObjectScopeDraft, measureUsedInRewardDraft, measureUses, replaceRewardMeasure } from './measureUsage';
import { ensureVariant, indicatorStatLines, takeOfIndicatorStat, applyPolicy, dimOfCode, productApplies, caliberKey, liftDates, liftPeriods, liftProduct, schemeMeasureIdUsed, sinkMembers, ownFilters, redundantPeriods, samePeriodAsUse } from './fixedRules';
import { activeUsers } from './effectiveUsers';
import { userOf } from '@/mock/users';
import { countDefLines, countDefProblem, countSuggestName } from './achieveCount';
import { COMPOSITE_ID, analyzeFormula, normalizeFormula, type FormulaRef, type FormulaResolver } from './compositeFormula';

const fail: (m: string) => never = (m) => { throw new BizError(m); };

export const LEVEL_TEXT: Record<IndicatorLevel, string> = { hq: '总部下发', org: '本机构', mine: '我的' };
export const STATUS_TEXT: Record<CustomIndicator['status'], { text: string; color: string }> = {
  draft: { text: '草稿', color: 'default' }, reviewing: { text: '待复核', color: 'gold' }, active: { text: '启用', color: 'green' }, disabled: { text: '停用', color: 'red' },
};

/** 所属分公司（或总公司） */
export const topOrg = provinceOrgId;

const dimById = (id: string) => dimensions.find((d) => d.id === id);
const dimId = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
/** 日期类筛选（不含期间基准类型）：属于时间，不进入指标口径 */
/** 业绩日期类筛选（承保、回单、回访等）：不进入指标口径。人员属性日期（入司时间、转正日期等）属于人员维度，可用于指标 */
export const isDateFilter = (c: Condition) => { const d = dimById(dimId(c)); return !!d && d.group !== '人员' && (d.valueType === 'date' || d.valueType === 'dateRange'); };
export const DATE_DIMENSIONS: Record<string, string> = Object.fromEntries(dimensions.filter((d) => d.group !== '人员' && (d.valueType === 'date' || d.valueType === 'dateRange')).map((d) => [d.id, '时间在方案中设置']));

/* ------------------------------------------------------------------ */
/* 口径                                                                 */
/* ------------------------------------------------------------------ */

export const blankDef = (): IndicatorDef => ({ source: { indicatorId: '', slices: {} }, filters: [], aggregate: 'sum', unitLabel: '', dataStatus: 'pending' });

/** 方案指标的口径部分 */
export const defOfMeasure = (m: Measure): IndicatorDef => structuredClone({
  source: m.source, filters: ownFilters(m), ...(m.conversions?.length ? { conversions: m.conversions.filter((c) => !c.fixed).map((c) => ({ condition: c.condition, factor: c.factor, label: c.label })) } : {}),
  ...(m.dedupe ? { dedupe: m.dedupe } : {}), ...(m.dedupe && m.dedupeRule ? { dedupeRule: m.dedupeRule } : {}), aggregate: m.aggregate, unitLabel: m.unitLabel, dataStatus: m.dataStatus,
});
const baseKey = (d: IndicatorDef) => caliberKey({ source: d.source, filters: d.filters, conversions: d.conversions, dedupe: d.dedupe });
export const defKey = (d: IndicatorDef) => baseKey(d) + (d.stat ? `|stat:${JSON.stringify([d.stat.relation, d.stat.level ?? '', d.stat.period ?? '', d.stat.mode ?? ''])}` : '');
/** 未加任何限定的基础指标 */
export const isBareDef = (d: IndicatorDef) => !d.source.countOf && !d.source.formula && !d.source.common && !d.source.entryGates?.length && !Object.values(d.source.slices).some(Boolean) && !Object.values(d.source.params ?? {}).some((v) => v != null && v !== '') && !d.filters.length && !d.conversions?.length && !d.dedupe && !d.stat;

const groupOf = (c: Condition) => dimById(dimId(c))?.group;
export const policyFiltersOf = (d: IndicatorDef) => d.filters.filter((c) => dimId(c) !== 'D04-27' && groupOf(c) !== '人员' && groupOf(c) !== '组织' && !personNew(c));
export const personFiltersOf = (d: IndicatorDef) => d.filters.filter((c) => groupOf(c) === '人员' || groupOf(c) === '组织' || personNew(c));
const personNew = (_c: Condition) => false;
/** 人员筛选、保单筛选可选的筛选项（不含已移出的非属性项） */
export const PERSON_DIM_IDS = dimensions.filter((d) => !d.retired && (d.group === '人员' || d.group === '组织')).map((d) => d.id);
export const POLICY_DIM_IDS = dimensions.filter((d) => !d.retired && d.group === '保单').map((d) => d.id);

/** 口径全文：逐项列出，供构建预览、引用选择与方案审批核对 */
export function defLines(d: IndicatorDef, lib: CustomIndicator[] = [], paramRefs?: Record<string, string>): { label: string; text: string }[] {
  if (d.source.countOf) {
    // 达标统计：先列计数方式，再列基础指标本身的口径
    const { countOf, ...source } = d.source;
    const baseLines = defLines({ ...d, source, stat: undefined }, lib, paramRefs).filter((x) => x.label !== '基础指标' && x.label !== '常用指标' && x.label !== '统计范围');
    return [...countDefLines(countOf), ...baseLines.map((x) => ({ ...x, label: x.label === '构成方式' ? '判定指标构成' : x.label }))];
  }
  const ind = indicators.find((i) => i.id === d.source.indicatorId);
  if (isComposite(d)) {
    const a = analyzeFormula(d.source.formula ?? '', formulaResolver(lib, d.source.formulaRefs, undefined, d.source.formulaRefVersions, [], d.source.formulaCommonDefs));
    const components = a.refs.flatMap(ref => {
      const ci = lib.find(item => item.id === ref.id);
      const def = ci && versionOf(ci, ref.version)?.def;
      return def ? [{ name: ref.name, def }] : [];
    });
    const componentRules = components.flatMap(({ name, def }) => def.dedupe ? [name + '：' + def.dedupe] : []);
    const componentConversions = components.flatMap(({ name, def }) => def.conversions?.length
      ? [name + '：' + def.conversions.map(rule => rule.label || convText(rule.condition, rule.factor)).join('，')] : []);
    const cm = commonById(d.source.common?.id);
    const cmParams = cm ? (paramsOfSource(d.source) ?? []).map((p) => { const v = d.source.params?.[p.key]; return `${p.label} ${v == null || v === '' ? '未填写' : `${v}${p.unit ?? ''}`}`; }) : [];
    return [
      ...(cm ? [{ label: '常用指标', text: `${cm.name}（${cm.id}）：${cm.definition}` }] : []),
      ...(cm?.combo ? [{ label: '组合定义', text: cm.combo }] : []),
      ...(cmParams.length ? [{ label: '默认门槛', text: cmParams.join('；') }] : []),
      { label: '构成方式', text: '复合指标（由已有指标按公式组合）' },
      { label: '计算公式', text: d.source.formula || '未填写' },
      ...(d.source.groupScope ? [{ label: '分组口径', text: groupScopeText(d.source.groupScope) }] : []),
      ...(a.ok ? [{ label: '口径说明', text: a.text }] : [{ label:'口径待核', text:a.issues.filter(i => i.level === 'error').map(i => i.text).join('；') || '请填写计算公式' }]),
      ...(a.refs.length ? [{ label: '组成指标', text: a.refs.map((r) => `${r.name}（${r.from}${r.version ? (d.source.formulaRefVersions?.[r.name] ? ' v' + r.version : '，历史版本未登记') : ''}${r.unit ? `，${r.unit}` : ''}）`).join('；') }] : []),
      ...(componentConversions.length ? [{ label: '组成指标折算', text: componentConversions.join('；') }] : []),
      ...(componentRules.length ? [{ label: '组成指标去重', text: componentRules.join('；') }] : []),
      ...Object.entries(d.source.formulaCommonDefs ?? {}).map(([name, part]) => ({ label: name + ' · 常用指标', text:
        [part.source.common?.id, part.source.formula || indicators.find(i => i.id === part.source.indicatorId)?.name,
          ...Object.entries(part.source.slices).map(([k,v]) => k + '：' + v), ...(paramsOfSource(part.source) ?? []).map(p => p.label + ' ' + part.source.params?.[p.key] + (p.unit ?? ''))].filter(Boolean).join('；') })),
      { label: '统计范围', text: '统计谁、统计哪段时间在方案引用处选择；各组成指标按同一统计范围与期间取值' },
    ];
  }
  if (!ind) return [{ label: '基础指标', text: '未选择' }];
  const cm = commonById(d.source.common?.id);
  const out: { label: string; text: string }[] = cm
    ? [{ label: '常用指标', text: `${cm.name}（${cm.id}）：${cm.definition}` }, { label: '基础指标', text: `${ind.name}（${ind.id}）` }]
    : [{ label: '基础指标', text: `${ind.name}（${ind.definition}）` }];
  // 写法复杂的组合指标：按指标库的组合定义执行，只读
  if (cm?.mode === 'complex' && cm.combo) out.push({ label: '口径说明', text: `${cm.combo}${cm.objects.length > 1 ? `（涉及基础指标：${cm.objects.map((o) => indicators.find((i) => i.id === o)?.name ?? o).join('、')}）` : ''}` });
  const dims = ind.slices.filter((x) => d.source.slices[x.dimension]).map((x) => `${x.dimension}：${d.source.slices[x.dimension]}`);
  if (dims.length) out.push({ label: cm ? '过滤维度' : '指标维度', text: dims.join('；') });
  if (cm?.notes.length) out.push({ label: '指标库口径', text: cm.notes.map((n) => `${n.name}：${n.value}${n.why ? `（${n.why}）` : ''}`).join('；') });
  const pt = (paramsOfSource(d.source) ?? []).map((p) => {
    const v = d.source.params?.[p.key];
    if (p.type === 'measure') { const rid = paramRefs?.[p.key]; return `${p.label}：${lib.find((x) => x.id === rid)?.name ?? indicators.find((i) => i.id === rid)?.name ?? '未选择'}`; }
    return paramsText({ ...d.source, params: { [p.key]: v ?? null } }).trim() ? `${p.label} ${v == null || v === '' ? '未填写' : `${v}${p.unit ?? ''}`}` : '';
  }).filter(Boolean);
  if (pt.length) out.push({ label: cm ? '默认门槛' : '指标参数', text: pt.join('；') });
  if (d.source.entryGates?.length) out.push({ label: '计入门槛', text: gateText(d.source.entryGates) });
  const basis = d.filters.find((c) => dimId(c) === 'D04-27');
  const pol = policyFiltersOf(d); const per = personFiltersOf(d);
  if (pol.length) out.push({ label: '保单筛选', text: pol.map(filterText).join('；') });
  if (per.length) out.push({ label: '人员筛选', text: per.map((c) => conditionText(c)).join('；') });
  if (basis) out.push({ label: '业绩归属日期', text: `按${String(basis.value)}归属统计期间` });
  if (d.conversions?.length) out.push({ label: '折算', text: d.conversions.map((c) => c.label || `按 ${Math.round(c.factor * 100)}% 计入`).join('；') });
  if (d.dedupe) out.push({ label: '去重', text: d.dedupe });
  if (d.stat) out.push(...indicatorStatLines(d.stat, d.unitLabel));
  return out;
}
/* ---- 复合指标 ---- */
export const isComposite = (d: IndicatorDef) => d.source.indicatorId === COMPOSITE_ID;
export const blankComposite = (): IndicatorDef => ({ source: { indicatorId: COMPOSITE_ID, slices: {}, formula: '' }, filters: [], aggregate: 'sum', unitLabel: '', dataStatus: 'pending' });
const refOfBase = (i: (typeof indicators)[number]): FormulaRef => ({ id: i.id, name: i.name, unit: i.unit, alias: i.alias ?? '', kind: 'base', from: '基础指标', org: i.category === '组织类', depth: 0 });
const versionOf = (ci: CustomIndicator, version?: number) => version == null || ci.version === version ? ci : ci.history.find(item => item.version === version);

function refOfCustom(ci: CustomIndicator, lib: CustomIndicator[], version?: number, trail: string[] = []): FormulaRef | undefined {
  const snapshot = versionOf(ci, version);
  if (!snapshot || trail.includes(ci.id)) return;
  const def = snapshot.def;
  const resolver = formulaResolver(lib, def.source.formulaRefs, undefined, def.source.formulaRefVersions, [...trail, ci.id], def.source.formulaCommonDefs);
  const part = isComposite(def) ? analyzeFormula(def.source.formula ?? '', resolver) : undefined;
  if (part && !part.ok) return;
  return { id: ci.id, name: snapshot.name, unit: def.unitLabel, kind: 'custom', from: LEVEL_TEXT[ci.level],
    org: indicators.find(i => i.id === def.source.indicatorId)?.category === '组织类', version: snapshot.version,
    result: def.source.formulaResult ?? part?.result ?? 'num', depth: part ? 1 + Math.max(0,...part.refs.map(r => r.depth)) : 0 };
}
function commonOperand(def: IndicatorDef): FormulaRef | undefined {
  const common = def.source.common;
  if (!common || !def.source.indicatorId || Object.values(def.source.params ?? {}).some(v => v == null)) return;
  const formula = isComposite(def) ? analyzeFormula(def.source.formula ?? '', formulaResolver([], def.source.formulaRefs)) : undefined;
  if (formula && !formula.ok) return;
  return { ...common, kind: 'common', from: '常用指标', unit: def.unitLabel,
    alias: commonById(common.id)?.alias.join(' '), org: indicators.find(i => i.id === def.source.indicatorId)?.category === '组织类',
    result: formula?.result ?? 'num', depth: formula ? 1 + Math.max(0,...formula.refs.map(r => r.depth)) : 0 };
}
export interface CatalogIndicator extends FormulaRef {
  code: string;
  displayName: string;
  unavailable?: string;
}

/** 构建来源可从未补齐的定义开始，作为公式或门槛的取值时则须具备可引用口径。 */
export function indicatorCatalog(lib: CustomIndicator[], user: User, selfId?: string, channel?: string, schemeOrgId?: string): CatalogIndicator[] {
  const rows: CatalogIndicator[] = [];
  const add = (ref: FormulaRef, code: string, unavailable?: string) => rows.push({ ...ref, code, displayName: ref.name, unavailable });
  for (const i of activeIndicators) {
    add({ ...refOfBase(i), alias: baseSearchAliases(i) }, i.id, i.params?.length ? '须先设置参数' : undefined);
  }
  for (const ci of lib) {
    if (ci.id === selfId || !usableBy(ci, user) || (channel && channel !== '通用' && ci.channel && ci.channel !== channel)) continue;
    const ref = refOfCustom(ci, lib);
    add(ref ?? { id: ci.id, name: ci.name, unit: ci.def.unitLabel, kind: 'custom', from: LEVEL_TEXT[ci.level], depth: 0 }, ci.code, ref ? undefined : '须先补全计算公式');
  }
  for (const c of commonVisibleTo(commonIndicators, user).filter(c => commonFitsChannel(c, channel) && (!schemeOrgId || commonFitsOrg(c, schemeOrgId)))) {
    const ref = commonOperand(commonDef(c, channel));
    add(ref ?? { id: c.id, name: c.name, alias: c.alias.join(' '), unit: c.unit, kind: 'common', from: '常用指标', depth: 0 },
      c.id, ref ? undefined : c.mode === 'complex' ? '须先补全计算公式' : '须先补全指标口径');
  }
  // 优先保留可引用项的历史公式名称，遇到同名项时以编号区分。
  const taken = new Set<string>();
  for (const row of [...rows.filter(r => !r.unavailable), ...rows.filter(r => r.unavailable)]) {
    let name = row.name.replace(/[\[【]/g, '「').replace(/[\]】]/g, '」');
    while (taken.has(name)) name += ' · ' + row.id;
    taken.add(name);
    row.name = name;
  }
  return rows;
}

export const compositionCandidates = (lib: CustomIndicator[], user: User, selfId?: string, channel?: string) =>
  indicatorCatalog(lib, user, selfId, channel).filter(row => !row.unavailable);

export function gateReference(row: CatalogIndicator, channel?: string): IndicatorGate['reference'] {
  if (row.kind === 'base') return;
  return { kind: row.kind, name: row.displayName, unit: row.unit, result: row.result,
    ...(row.kind === 'common' ? { commonDef: commonDef(commonById(row.id)!, channel) } : { version: row.version }) };
}

export function commonOperandDefs(refs: FormulaRef[], before: Measure['source'] | undefined, channel?: string) {
  return Object.fromEntries(refs.filter(r => r.kind === 'common').map(r => {
    const saved = before?.formulaCommonDefs?.[r.name];
    return [r.name, saved?.source.common?.id === r.id ? saved : commonDef(commonById(r.id)!, channel)];
  }));
}
/** 公式中可引用的指标：不带参数的基础指标 + 当前用户可引用的自定义指标（不含自身） */
export function formulaCandidates(lib: CustomIndicator[], u: User, selfId?: string): FormulaRef[] {
  const bases = activeIndicators.filter((i) => !i.params?.length).map(refOfBase);
  const taken = new Set(bases.map((b) => b.name));
  return [...lib.filter((x) => x.id !== selfId && usableBy(x, u) && !taken.has(x.name) && !/[\[\]【】]/.test(x.name)).map((x) => refOfCustom(x, lib)).filter((ref): ref is FormulaRef => !!ref), ...bases];
}
/** 换版只停用依赖旧标准的库条目；方案已保存的指标及其版本不参与修改。 */
export function hasRetiredBasis(def: IndicatorDef, paramRefs: CustomIndicator['paramRefs'], lib: CustomIndicator[], trail = new Set<string>()): boolean {
  const source = def.source;
  if (indicators.some(i => i.id === source.indicatorId && i.retired)) return true;
  if (source.entryGates?.some(g => indicators.some(i => i.id === g.indicatorId && i.retired))) return true;
  const parts = Object.entries(source.formulaRefs ?? {}).map(([name, id]) => ({ id, version: source.formulaRefVersions?.[name] }));
  if (source.formula && !Object.keys(source.formulaRefs ?? {}).length) {
    const refs = analyzeFormula(source.formula, formulaResolver(lib)).refs;
    parts.push(...refs.map(ref => ({ id: ref.id, version: ref.version })));
  }
  for (const gate of source.entryGates ?? []) {
    if (gate.reference?.kind === 'custom') parts.push({ id: gate.indicatorId, version: gate.reference.version });
  }
  parts.push(...Object.values(paramRefs ?? {}).map(id => ({ id, version: undefined })));
  return parts.some(({ id, version }) => {
    if (indicators.some(i => i.id === id && i.retired)) return true;
    const dep = lib.find(x => x.id === id);
    const key = id + '@' + (version ?? dep?.version);
    if (!dep || trail.has(key)) return false;
    const snap = versionOf(dep, version);
    return !!snap && hasRetiredBasis(snap.def, snap === dep ? dep.paramRefs : undefined, lib, new Set([...trail, key]));
  });
}
export function retireLegacyDefinitions(lib: CustomIndicator[]): number {
  const retired = lib.filter(ci => ci.status === 'active' && hasRetiredBasis(ci.def, ci.paramRefs, lib));
  for (const ci of retired) ci.status = 'disabled';
  return retired.length;
}

/** 按名称找指标：已保存的公式按当时记下的 id 找（指标改名后仍能对应），否则按名称找 */
export function formulaResolver(lib: CustomIndicator[], saved?: Record<string, string>, candidates?: FormulaRef[], versions?: Record<string, number>, trail: string[] = [], commonDefs?: Measure['source']['formulaCommonDefs']): FormulaResolver {
  return (name) => {
    const id = saved?.[name];
    if (id && (commonDefs?.[name]?.source.common?.id === id || commonById(id))) {
      if (candidates && !candidates.some(r => r.id === id)) return;
      const snapshot = commonDefs?.[name];
      const ref = snapshot?.source.common?.id === id ? commonOperand(snapshot) : candidates?.find(r => r.id === id) ?? commonOperand(commonDef(commonById(id)!));
      return ref && { ...ref, name };
    }
    if (id) { const b = indicators.find((i) => i.id === id); if (b && !b.params?.length) return { ...refOfBase(b), name }; const c = lib.find((x) => x.id === id); if (!c || (candidates && !candidates.some(r => r.id === id))) return;
      const ref = refOfCustom(c, lib, versions?.[name], trail);
      return ref ? { ...ref, name } : undefined;
    }
    if (candidates) return candidates.find((x) => x.name === name);
    // 未登记组成指标 id 的历史公式按名称对应：同名时先取上一版基础指标，保持历史口径不变
    const b = indicators.find((i) => i.retired && i.name === name && !i.params?.length) ?? activeIndicators.find((i) => i.name === name); if (b) return refOfBase(b);
    const c = lib.find((x) => x.name === name && x.status === 'active') ?? lib.find(x => x.name === name && x.status === 'disabled'); return c ? refOfCustom(c, lib, undefined, trail) : undefined;
  };
}

/** 保留已有公式的已锁定引用。停用后的旧版本可继续使用，新公式仍从可用候选中选择。 */
export function formulaInputResolver(lib: CustomIndicator[], candidates: FormulaRef[], source: IndicatorDef['source'], before?: IndicatorDef['source']): FormulaResolver {
  const ids = source.formulaRefs ?? before?.formulaRefs;
  const versions = source.formulaRefVersions ?? before?.formulaRefVersions;
  const current = formulaResolver(lib, ids, candidates, versions, [], before?.formulaCommonDefs);
  return (name) => {
    const allowed = current(name);
    if (allowed) return allowed;
    const id = ids?.[name];
    if (id && before?.formulaRefs?.[name] === id && before.formulaCommonDefs?.[name]?.source.common?.id === id)
      return formulaResolver(lib, ids, undefined, versions, [], before.formulaCommonDefs)(name);
    const version = versions?.[name];
    if (!id || !version || before?.formulaRefs?.[name] !== id || before?.formulaRefVersions?.[name] !== version) return;
    return formulaResolver(lib, ids, undefined, versions)(name);
  };
}

/** 一句话口径 */
export const defText = (d: IndicatorDef, lib: CustomIndicator[] = [], paramRefs?: Record<string, string>) => d.source.countOf ? `达标统计：${countSuggestName(d.source.countOf)}` : isComposite(d) ? `${d.source.common ? `${d.source.common.name}，` : ''}复合指标：${d.source.formula ?? ''}` : defLines(d, lib, paramRefs).map((x, i) => (i === 0 ? d.source.common?.name ?? indicators.find((b) => b.id === d.source.indicatorId)?.name ?? x.text : `${x.label}：${x.text}`)).join('；');

/** 保单有效性类筛选（回访成功、剔除撤单退保、自保互保、拆单）：名称中归纳为“有效保单” */
const QUALITY_DIMS = new Set(['D04-11', 'D04-12', 'D04-13', 'D04-14', 'D04-15', 'NEW-05']);
/** 保单状态所用字段（业务状态，如回访成功） */
export const VISIT_DIM = 'D04-11';
export const isStatusCond = (c: Condition) => dimId(c) === VISIT_DIM && c.op === 'in';
export const isExcludeCond = (c: Condition) => EXCLUDE_ITEMS.some((x) => x.dimensionId === dimId(c) && x.op === c.op);
/** 筛选条件的业务读法：剔除项读作“剔除××”，回访成功读作“须回访成功”，其余按“字段 比较 取值” */
export function filterText(c: Condition): string {
  const ex = EXCLUDE_ITEMS.find((x) => x.dimensionId === dimId(c) && x.op === c.op);
  if (ex) return `剔除${ex.label}`;
  if (isStatusCond(c) && Array.isArray(c.value) && c.value.length === 1 && c.value[0] === '回访成功') return '须回访成功';
  return conditionText(c);
}
/** 常用剔除项：构建界面以勾选方式提供 */
export const EXCLUDE_ITEMS: { dimensionId: string; label: string; op: 'isTrue' | 'isFalse' }[] = [
  { dimensionId: 'D04-12', label: '犹豫期撤单', op: 'isTrue' }, { dimensionId: 'D04-13', label: '当月退保', op: 'isTrue' },
  { dimensionId: 'D04-14', label: '自保件', op: 'isTrue' }, { dimensionId: 'D04-15', label: '互保件', op: 'isTrue' }, { dimensionId: 'NEW-05', label: '拆单件', op: 'isFalse' },
];

/** 按口径生成的建议名称 */
export function suggestName(d: IndicatorDef): string {
  if (d.source.countOf) return countSuggestName(d.source.countOf);
  const base = sourceBaseName(d.source);
  const bits: string[] = [];
  const short = (c: Condition) => (Array.isArray(c.value) ? (c.value as string[]).slice(0, 2).join('、') : conditionText(c).replace(/\s/g, ''));
  const prod = d.filters.find((c) => ['D04-02', 'D04-03', 'D04-06'].includes(dimId(c)) && Array.isArray(c.value) && (c.value as string[]).length);
  if (prod) bits.push(short(prod));
  const term = d.filters.find((c) => dimId(c) === 'D04-05');
  if (term) bits.push(conditionText(term).replace(/\s/g, '').replace('（年）', ''));
  if (d.source.entryGates?.length) bits.push(gateText(d.source.entryGates));
  const th = d.source.params?.threshold;
  if (th != null && th !== '') bits.push(`门槛${th}`);
  personFiltersOf(d).forEach((c) => bits.push(short(c)));
  if (d.filters.some((c) => QUALITY_DIMS.has(dimId(c)))) bits.push('有效保单');
  if (d.filters.some((c) => dimId(c) === 'NEW-05')) bits.push('不含拆单件');
  (d.conversions ?? []).forEach((c) => bits.push((c.label || `按${Math.round(c.factor * 100)}%折算`).replace(/（.*$/, '')));
  if (d.dedupe) bits.push('去重');
  return bits.length ? `${base}（${bits.join('，')}）` : base;
}

/* ------------------------------------------------------------------ */
/* 可见范围与权限                                                       */
/* ------------------------------------------------------------------ */

const sameOrg = (ci: CustomIndicator, u: User) => topOrg(ci.orgId) === topOrg(u.orgId);
/** 可见：我的仅本人；本机构为本机构及下级；总部下发启用后全辖可见，启用前仅总公司可见 */
export const visibleTo = (ci: CustomIndicator, u: User) => (ci.level === 'mine' ? ci.owner === u.id : ci.level === 'org' ? sameOrg(ci, u) : ci.status === 'active' || ci.status === 'disabled' || u.orgId === 'HQ');
/** 可引用：可见且启用 */
export const usableBy = (ci: CustomIndicator, u: User) => visibleTo(ci, u) && ci.status === 'active';
type PermLC = Pick<LCState, 'settings'>;
/** 可维护：本人创建的；本机构指标由本机构具备构建权限的人员维护；总部下发指标由总公司具备下发申请权限的人员维护 */
export const canEdit = (lc: PermLC, ci: CustomIndicator, u: User) => hasPerm(lc, u, 'ind.build') && ci.status !== 'reviewing'
  && (ci.level === 'mine' ? ci.owner === u.id : ci.level === 'org' ? sameOrg(ci, u) : u.orgId === 'HQ' && hasPerm(lc, u, 'ind.publish'));
export const canReview = (lc: PermLC, ci: CustomIndicator, u: User) => ci.status === 'reviewing' && u.orgId === 'HQ' && hasPerm(lc, u, 'ind.review') && ci.review?.by !== u.id;
/** 可选归属层级：总公司人员可建总部下发指标 */
export const levelChoices = (lc: PermLC, u: User): IndicatorLevel[] => (u.orgId === 'HQ' && hasPerm(lc, u, 'ind.publish') ? ['mine', 'org', 'hq'] : ['mine', 'org']);

/** 使用位置是否适用：方案目标只引用可汇总的业绩、人力、人数、组织类指标 */
export function fitsUse(indicatorId: string, use?: MeasureUse['kind']): boolean {
  if (use !== 'target') return true;
  const ind = indicators.find((i) => i.id === indicatorId);
  return !!ind && (!!ind.perf || (['人力类', '人数类', '客户类', '组织类'].includes(ind.category) && !/RATIO|AVG|MIN/.test(ind.aggregate)));
}

/** 引用情况：哪些方案引用了该指标（按方案、版本） */
export function usageOf(schemes: Scheme[], id: string): { scheme: Scheme; version: number }[] {
  return schemes.flatMap((s) => { const m = s.measures.find((x) => x.ref?.id === id); return m ? [{ scheme: s, version: m.ref!.version }] : []; });
}

const RANK: Record<IndicatorLevel, number> = { mine: 0, org: 1, hq: 2 };
const sameRefs = (a?: Record<string, string>, b?: Record<string, string>) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());

/**
 * 查重结果（口径相同 = 基础指标、口径切片、指标参数、筛选项、折算、去重规则全部一致，筛选项与多选取值不分先后；名称不参与比较）
 *   base    未加任何限定，与基础指标本身相同 → 直接引用基础指标，不建立
 *   block   在拟建归属的可用范围内已有同口径指标（同级或更大范围）→ 不建立，使用已有指标
 *   revive  同口径指标已停用且本人可启用 → 不建立，启用原指标
 *   widen   已有同口径指标但可用范围更小（如“我的”）→ 允许建立为更大范围的指标，并提示停用原指标
 * 只在当前用户可见的指标内查重：他人的个人指标、其他机构的本机构指标既不可用也不提示。
 */
export interface DupResult { base: boolean; block: CustomIndicator[]; revive: CustomIndicator[]; widen: CustomIndicator[] }
export function checkDuplicate(lc: PermLC & { indicators: CustomIndicator[] }, u: User, input: { def: IndicatorDef; paramRefs?: Record<string, string>; level: IndicatorLevel; id?: string }): DupResult {
  const out: DupResult = { base: false, block: [], revive: [], widen: [] };
  if (!input.def.source.indicatorId) return out;
  out.base = (isBareDef(input.def) && !Object.keys(input.paramRefs ?? {}).length) || sameAsCommon(input.def);
  const k = defKey(input.def);
  lc.indicators.filter((x) => x.id !== input.id && visibleTo(x, u) && defKey(x.def) === k && sameRefs(x.paramRefs, input.paramRefs)).forEach((x) => {
    const covers = RANK[x.level] >= RANK[input.level];
    if (x.status === 'disabled') { if (covers && canEdit(lc, x, u)) out.revive.push(x); return; }
    (covers ? out.block : out.widen).push(x);
  });
  return out;
}
export const isDuplicate = (r: DupResult) => r.base || r.block.length > 0 || r.revive.length > 0;

/** 总部已下发同口径指标的本机构、个人指标（提示改用总部指标） */
export const hqTwinOf = (lib: CustomIndicator[], ci: CustomIndicator) => (ci.level === 'hq' ? undefined
  : lib.find((x) => x.level === 'hq' && x.status === 'active' && defKey(x.def) === defKey(ci.def) && sameRefs(x.paramRefs, ci.paramRefs)));

/* ------------------------------------------------------------------ */
/* 办理动作                                                             */
/* ------------------------------------------------------------------ */

const who = (c: Ctx) => `${c.user.name}（${c.user.dept}）`;
const log = (c: Ctx, action: string, target: string) => { c.w.lc.logs.unshift({ time: c.now, user: who(c), action, target }); };
const notify = (c: Ctx, to: string, text: string) => { c.w.lc.notices.unshift({ id: `N${++c.w.lc.seq}`, time: c.now, to, text, link: '/library/custom' }); };
const ciOf = (c: Ctx, id: string) => c.w.lc.indicators.find((x) => x.id === id) ?? fail('指标不存在');

const PREFIX: Record<IndicatorLevel, string> = { hq: 'ZB', org: 'JG', mine: 'GR' };

export interface IndicatorInput { id?: string; name: string; desc?: string; level: IndicatorLevel; /** 适用渠道：不填 = 不分渠道 */ channel?: string; def: IndicatorDef; paramRefs?: Record<string, string>; note?: string; /** 以已有指标为基础调整而来 */ copiedFrom?: CustomIndicator['copiedFrom'] }

/** 保存自定义指标：新建，或修改（启用后的指标口径或名称有变化时生成新版本） */
export function saveIndicator(c: Ctx, input: IndicatorInput): string {
  const lc = c.w.lc;
  if (!hasPerm(lc, c.user, 'ind.build')) fail('当前岗位不具备自定义指标构建权限');
  const name = input.name.trim();
  if (!name) fail('请填写指标名称');
  if (!input.def.source.indicatorId) fail('请选择基础指标');
  if (input.def.source.countOf) { const problem = countDefProblem(input.def.source.countOf); if (problem) fail(problem); }
  const original = lc.indicators.find(item => item.id === input.id);
  const parent = input.copiedFrom && lc.indicators.find(item => item.id === input.copiedFrom!.id && usableBy(item, c.user));
  const inherited = original || (parent && versionOf(parent, input.copiedFrom?.version));
  if (input.def.source.entryGates?.some(g => g.reference || !activeIndicators.some(i => i.id === g.indicatorId))) {
    const catalog = indicatorCatalog(lc.indicators, c.user, input.id, input.channel);
    const gates = input.def.source.entryGates.map(g => {
      const pinned = inherited?.def.source.entryGates?.find(old => old.indicatorId === g.indicatorId &&
        old.reference && JSON.stringify(old.reference) === JSON.stringify(g.reference));
      if (pinned) return g;
      const row = catalog.find(item => item.id === g.indicatorId && !item.unavailable);
      if (!row) return fail('门槛指标不可引用，请重新选取指标');
      if (row.kind === 'custom' && g.reference?.version && g.reference.version !== row.version)
        return fail('门槛指标已有新版本，请重新选择并核对口径');
      return { ...g, reference: gateReference(row, input.channel) };
    });
    input = { ...input, def: { ...input.def, source: { ...input.def.source, entryGates: gates } } };
  }
  const gateError = gateProblem(input.def.source.entryGates);
  if (gateError) fail(gateError);
  const invalidConversion = conversionProblem(input.def.conversions);
  if (invalidConversion) fail(invalidConversion);
  const rule = input.def.dedupeRule;
  if (rule) {
    if (!dedupeReady(rule)) fail('请选择或输入去重对象');
    input = { ...input, def: { ...input.def, dedupe: dedupeText(rule) } };
  }
  if (isComposite(input.def) && !input.def.source.countOf) {
    const source = input.def.source;
    const formula = normalizeFormula(source.formula ?? '');
    const candidates = compositionCandidates(lc.indicators, c.user, input.id, input.channel);
    const a = analyzeFormula(formula, formulaInputResolver(lc.indicators, candidates, source, inherited?.def.source));
    if (a.empty) fail('请填写计算公式');
    const e = a.issues.find((x) => x.level === 'error');
    if (e) fail(`计算公式有误：${e.text}`);
    // 组成指标以本次解析结果为准
    const pinned = Object.fromEntries(a.refs.filter(r => r.version != null).map(r => [r.name, r.version!]));
    input = { ...input, def: { ...input.def, source: { ...source, formula, formulaResult:a.result,
      formulaRefs: Object.fromEntries(a.refs.map(r => [r.name,r.id])), formulaRefVersions:pinned,
      formulaCommonDefs: commonOperandDefs(a.refs,inherited?.def.source,input.channel) }, unitLabel:a.unit } };
  }
  if (input.id) {
    const reachesSelf = (id: string, path: Set<string>): boolean => {
      if (id === input.id || path.has(id)) return true;
      const dep = lc.indicators.find(i => i.id === id);
      if (!dep) return false;
      const next = new Set(path).add(id);
      return [...Object.values(dep.def.source.formulaRefs ?? {}), ...(dep.def.source.entryGates ?? []).map(g => g.indicatorId), ...Object.values(dep.paramRefs ?? {})].some(part => reachesSelf(part,next));
    };
    if ([...Object.values(input.def.source.formulaRefs ?? {}), ...(input.def.source.entryGates ?? []).map(g => g.indicatorId), ...Object.values(input.paramRefs ?? {})].some(id => reachesSelf(id,new Set())))
      fail('指标之间形成循环引用，请调整组成指标');
  }
  if (input.def.filters.some(isDateFilter)) fail('业绩日期不进入指标口径，请在方案“对象与范围”的统计期间与业绩认定中设置');
  if (!levelChoices(lc, c.user).includes(input.level)) fail('当前岗位不能建立该归属层级的指标');
  const clash = lc.indicators.find((x) => x.id !== input.id && x.name === name && x.status !== 'disabled' && (x.level === 'hq' || topOrg(x.orgId) === topOrg(c.user.orgId)) && (x.level !== 'mine' || x.owner === c.user.id));
  if (clash) fail(`已有同名指标「${name}」（${LEVEL_TEXT[clash.level]}），请更换名称`);
  const def = structuredClone(input.def);
  for (const gate of def.source.entryGates ?? []) {
    if (gate.conversions?.length) {
      const effective = effectiveConversions(gate.conversions);
      if (effective.length) gate.conversions = effective; else delete gate.conversions;
    }
  }
  // 查重：新建，或修改后口径有变化时
  const before = input.id ? lc.indicators.find((x) => x.id === input.id) : undefined;
  if (!before || defKey(before.def) !== defKey(def) || !sameRefs(before.paramRefs, input.paramRefs)) {
    const dup = checkDuplicate(lc, c.user, { def, paramRefs: input.paramRefs, level: input.level, id: input.id });
    if (dup.base) fail('该口径未加任何限定，与基础指标本身相同，请直接引用基础指标');
    if (dup.block.length) fail(`已有口径相同的指标「${dup.block[0].name}」（${LEVEL_TEXT[dup.block[0].level]}），请直接使用该指标`);
    if (dup.revive.length) fail(`口径相同的指标「${dup.revive[0].name}」（${LEVEL_TEXT[dup.revive[0].level]}）已停用，请启用后使用`);
  }
  if (!input.id) {
    const id = `CI${++lc.seq}`;
    lc.indicators.unshift({
      id, code: `${PREFIX[input.level]}-${topOrg(c.user.orgId)}-${String(lc.seq).slice(-4)}`, name, desc: input.desc?.trim() || undefined, level: input.level, ...(input.channel ? { channel: input.channel } : {}),
      orgId: input.level === 'hq' ? 'HQ' : topOrg(c.user.orgId), owner: c.user.id, status: input.level === 'hq' ? 'draft' : 'active', version: 1, def,
      ...(input.paramRefs && Object.keys(input.paramRefs).length ? { paramRefs: input.paramRefs } : {}), history: [], createdAt: c.now, updatedAt: c.now, updatedBy: who(c),
      ...(input.level === 'hq' ? {} : { publishedAt: c.now }), ...(input.copiedFrom ? { copiedFrom: input.copiedFrom } : {}),
    });
    log(c, '新建自定义指标', name);
    return id;
  }
  const ci = ciOf(c, input.id);
  if (!canEdit(lc, ci, c.user)) fail('当前岗位不能修改该指标');
  if (input.level !== ci.level) fail('归属层级建立后不可修改，可复制为其他层级的指标');
  const changed = defKey(ci.def) !== defKey(def) || ci.name !== name || JSON.stringify(ci.paramRefs ?? {}) !== JSON.stringify(input.paramRefs ?? {});
  if (changed && ci.publishedAt) {
    ci.history.unshift({ version: ci.version, name: ci.name, def: ci.def, time: ci.updatedAt, by: ci.updatedBy, note: input.note?.trim() || undefined });
    ci.version += 1;
    // 总部下发指标修订后须重新复核；复核期间不可新增引用，已引用的方案不受影响
    if (ci.level === 'hq') ci.status = 'draft';
  }
  ci.name = name; ci.desc = input.desc?.trim() || undefined; ci.def = def;
  if ('channel' in input) { if (input.channel) ci.channel = input.channel; else delete ci.channel; }
  if (input.paramRefs && Object.keys(input.paramRefs).length) ci.paramRefs = input.paramRefs; else delete ci.paramRefs;
  ci.updatedAt = c.now; ci.updatedBy = who(c);
  log(c, changed && ci.publishedAt ? `修订自定义指标（v${ci.version}）` : '修改自定义指标', name);
  return ci.id;
}

/** 提交下发复核（总部下发指标） */
export function submitIndicator(c: Ctx, id: string, note?: string) {
  const ci = ciOf(c, id);
  if (ci.level !== 'hq' || ci.status !== 'draft') fail('只有草稿状态的总部下发指标可提交复核');
  if (!canEdit(c.w.lc, ci, c.user)) fail('当前岗位不能提交该指标');
  const reviewers = activeUsers(c.w.lc).filter(u => u.id !== c.user.id && u.orgId === 'HQ' && hasPerm(c.w.lc, u, 'ind.review'));
  if (!reviewers.length) fail('暂无可复核的总部人员，请先配置复核岗位');
  ci.status = 'reviewing'; ci.review = { by: c.user.id, time: c.now, note: note?.trim() || undefined };
  reviewers.forEach((u) => notify(c, u.id, `指标「${ci.name}」v${ci.version} 申请下发全辖，待复核`));
  log(c, '提交指标下发复核', ci.name);
}

/** 复核：通过后启用并下发全辖；退回则回到草稿 */
export function reviewIndicator(c: Ctx, id: string, pass: boolean, note?: string) {
  const ci = ciOf(c, id);
  if (!canReview(c.w.lc, ci, c.user)) fail(ci.review?.by === c.user.id ? '不能复核本人提交的指标' : '当前岗位不能复核该指标');
  const by = ci.review!.by;
  if (!pass && !note?.trim()) fail('退回时请填写原因');
  (ci.reviewHistory ??= []).push({ version: ci.version, submittedBy: by, submittedAt: ci.review!.time, submitNote: ci.review!.note, reviewedBy: who(c), reviewedAt: c.now, passed: pass, comment: note?.trim() || undefined });
  ci.status = pass ? 'active' : 'draft';
  if (pass) ci.publishedAt = c.now;
  delete ci.review;
  ci.updatedAt = c.now; ci.updatedBy = who(c);
  notify(c, by, pass ? `指标「${ci.name}」v${ci.version} 已复核通过，已下发全辖` : `指标「${ci.name}」复核退回：${note!.trim()}`);
  log(c, pass ? '指标下发复核通过' : '指标下发复核退回', ci.name);
}

/** 停用 / 启用：停用后不能被新方案引用，已引用的方案不受影响 */
export function toggleIndicator(c: Ctx, id: string, enable: boolean) {
  const ci = ciOf(c, id);
  if (!canEdit(c.w.lc, ci, c.user)) fail('当前岗位不能办理');
  if (enable ? ci.status !== 'disabled' : ci.status !== 'active') fail('指标当前状态不可办理');
  if (enable && hasRetiredBasis(ci.def, ci.paramRefs, c.w.lc.indicators)) fail('此指标依赖已停用的口径，请先修订为新版指标');
  ci.status = enable ? 'active' : 'disabled'; ci.updatedAt = c.now; ci.updatedBy = who(c);
  log(c, enable ? '启用自定义指标' : '停用自定义指标', ci.name);
}

/** 找出当前和历史版本的公式依赖。历史方案可以继续查看其锁定的版本。 */
export function formulaDependents(lib: CustomIndicator[], schemes: Scheme[], id: string) {
  const uses = (source: IndicatorDef['source']) => Object.values(source.formulaRefs ?? {}).includes(id) || source.entryGates?.some(g => g.indicatorId === id);
  return {
    indicators: lib.filter(x => uses(x.def.source) || x.history.some(v => uses(v.def.source))),
    schemes: schemes.filter(s => s.measures.some(m => uses(m.source))),
  };
}

export function removeIndicator(c: Ctx, id: string) {
  const ci = ciOf(c, id);
  if (!canEdit(c.w.lc, ci, c.user)) fail('当前岗位不能删除该指标');
  if (usageOf(c.w.schemes, id).length) fail('指标已被方案引用，不能删除；不再使用时请停用');
  const dependents = formulaDependents(c.w.lc.indicators, c.w.schemes, id);
  if (dependents.schemes.length || dependents.indicators.length) fail('指标已被其他公式引用或用作计入门槛，请保留版本，或停用该指标');
  if (c.w.lc.indicators.some(x => Object.values(x.paramRefs ?? {}).includes(id))) fail('指标已被其他指标的参数引用，不能删除');
  c.w.lc.indicators = c.w.lc.indicators.filter((x) => x.id !== id);
  log(c, '删除自定义指标', ci.name);
}

/* ------------------------------------------------------------------ */
/* 方案引用                                                             */
/* ------------------------------------------------------------------ */

const freshId = (s: Scheme, p: string) => { let i = s.measures.length + 1; let id = `${p}${i}`; while (schemeMeasureIdUsed(s, id)) id = `${p}${++i}`; return id; };
const isDefaultTake = (m: Measure) => (m.scopeId ?? 'self') === 'self' && !m.period && !m.ownProduct && !m.ownTime && !m.countFrom;
const baseAggregate = (value: string): Measure['aggregate'] => {
  const aggregate = value.toUpperCase();
  if (aggregate.includes('DISTINCT')) return 'countDistinct';
  if (aggregate.includes('COUNT')) return 'count';
  if (aggregate.includes('RATIO')) return 'ratio';
  if (aggregate.includes('MAX')) return 'max';
  if (aggregate.includes('AVG')) return 'avg';
  return 'sum';
};

export interface MeasureEditTarget { measureId: string; rewardId?: string }

/** 把口径写入方案指标（保留取值方式） */
function writeDef(s: Scheme, m: Measure, ci: CustomIndicator, lib: CustomIndicator[]) {
  const def = structuredClone(ci.def);
  if (isComposite(def) && !def.source.formulaRefVersions) {
    // 旧版本未记录组成指标版本。新建方案引用时，从本次选用的口径开始锁定。
    const analysis = analyzeFormula(def.source.formula ?? '', formulaResolver(lib, def.source.formulaRefs));
    if (analysis.ok) {
      def.source.formulaRefVersions = Object.fromEntries(analysis.refs.filter(r => r.version != null).map(r => [r.name, r.version!]));
      def.source.formulaResult = analysis.result;
    }
  }
  const params = { ...(def.source.params ?? {}) };
  // 参数引用的指标（如达标人力的判定指标）：一并引用到方案，参数指向方案内对应指标
  Object.entries(ci.paramRefs ?? {}).forEach(([k, refId]) => { const ref = lib.find((x) => x.id === refId); params[k] = ref ? referIndicator(s, ref, lib) : referBase(s, refId) || null; });
  m.source = Object.keys(params).length ? { ...def.source, params } : def.source;
  m.filters = [...def.filters, ...m.filters.filter((c) => c.fixed === 'scope' || c.fixed === 'time' || c.fixed === 'prod')];
  const schemeConv = (m.conversions ?? []).filter((c) => c.fixed === 'scheme');
  if (def.conversions?.length || schemeConv.length) m.conversions = [...(def.conversions ?? []), ...schemeConv]; else delete m.conversions;
  if (def.dedupe) m.dedupe = def.dedupe; else delete m.dedupe;
  if (def.dedupe && def.dedupeRule) m.dedupeRule = def.dedupeRule; else delete m.dedupeRule;
  m.aggregate = def.aggregate; m.unitLabel = def.unitLabel; m.dataStatus = def.dataStatus;
  m.ref = { id: ci.id, version: ci.version, name: ci.name };
}

/** 方案引用自定义指标：返回“默认取值”（本人 · 统计期间跟随使用位置）的方案指标 id；已引用同一版本时复用 */
export function referIndicator(s: Scheme, ci: CustomIndicator, lib: CustomIndicator[]): string {
  const hit = s.measures.find((m) => m.ref?.id === ci.id && m.ref.version === ci.version && isDefaultTake(m)) ?? s.measures.find((m) => !m.ref && isDefaultTake(m) && caliberKey(m) === baseKey(ci.def));
  const withStat = (id: string, created: boolean) => {
    if (!ci.def.stat) return id;
    const variant = ensureVariant(s, id, takeOfIndicatorStat(s, ci.def.stat));
    if (created && variant !== id) s.measures = s.measures.filter((m) => m.id !== id);
    return variant;
  };
  if (hit) { if (!hit.ref) hit.ref = { id: ci.id, version: ci.version, name: ci.name }; return withStat(hit.id, false); }
  if (isComposite(ci.def) && !refOfCustom(ci, lib)) fail('复合指标的计算公式或组成指标版本无效，请先在指标中心核对');
  const m: Measure = { id: freshId(s, 'm'), source: ci.def.source, filters: [], scopeId: 'self', aggregate: ci.def.aggregate, unitLabel: ci.def.unitLabel, dataStatus: ci.def.dataStatus };
  s.measures.push(m);
  writeDef(s, m, ci, lib);
  applyPolicy(s);
  return withStat(m.id, true);
}

/** 方案直接引用基础指标（不加任何限定） */
export function referBase(s: Scheme, indicatorId: string): string {
  const ind = indicators.find((i) => i.id === indicatorId);
  if (!ind) return '';
  const hit = s.measures.find((m) => !m.ref && m.source.indicatorId === indicatorId && isBareDef(defOfMeasure(m)) && isDefaultTake(m));
  if (hit) return hit.id;
  const m: Measure = { id: freshId(s, 'm'), source: { indicatorId, slices: {} }, filters: [], scopeId: 'self', aggregate: baseAggregate(ind.aggregate), unitLabel: ind.unit, dataStatus: ind.dataStatus };
  s.measures.push(m);
  applyPolicy(s);
  return m.id;
}

/** 单项入口只改该奖励项选中的取值。仍有其他用途或草稿引用时创建独立的取值。 */
function editRewardReference(s: Scheme, measureId: string, rewardId: string, write: (m: Measure) => void) {
  const base = s.measures.find((m) => m.id === measureId);
  const reward = s.rewards.find((r) => r.id === rewardId);
  if (!base || !reward || !measuredInReward(reward, measureId)) return false;

  const next = structuredClone(base);
  write(next);
  const shared = measureUses(s, base.id).some((use) => use.kind !== 'reward' || use.rewardId !== rewardId);
  const usesOldAsParameter = Object.values(next.source.params ?? {}).includes(base.id);
  if (shared || usesOldAsParameter || measureUsedInRewardDraft(s, base.id) || measureUsedInObjectScopeDraft(s, base.id)) {
    next.id = freshId(s, 'm');
    if (copyDatePending(s, copyDateKey.measure(base.id))) {
      s.copyReview!.push(copyDateKey.measure(next.id));
    }
    const keptTimeIds = new Set(base.filters.filter((condition) => condition.fixed === 'time').map((condition) => condition.id));
    let conditionIndex = 0;
    eachCondition([next.filters, next.conversions], (condition) => {
      const originalId = condition.id;
      condition.id = `${next.id}-c${++conditionIndex}`;
      if (condition.fixed === 'time' && keptTimeIds.has(originalId) && copyDatePending(s, copyDateKey.condition(originalId))) {
        s.copyReview!.push(copyDateKey.condition(condition.id));
      }
    });
    s.measures.push(next);
    replaceRewardMeasure(reward, base.id, next.id);
  } else {
    s.measures[s.measures.indexOf(base)] = next;
  }
  applyPolicy(s);
  return true;
}

/** 更新同一指标的当前版本，从奖励项打开时仅更新当前取值。 */
export function refreshRef(s: Scheme, ci: CustomIndicator, lib: CustomIndicator[], target?: Required<MeasureEditTarget>) {
  if (target) {
    if (!s.measures.some((m) => m.id === target.measureId && m.ref?.id === ci.id)) return false;
    return editRewardReference(s, target.measureId, target.rewardId, (m) => writeDef(s, m, ci, lib));
  }
  s.measures.filter((m) => m.ref?.id === ci.id).forEach((m) => writeDef(s, m, ci, lib));
  applyPolicy(s);
  return true;
}

/** 更换为自定义指标。未指定奖励项时，更换全方案同口径的各处引用。 */
export function replaceRef(s: Scheme, measureId: string, ci: CustomIndicator, lib: CustomIndicator[], rewardId?: string) {
  if (rewardId) return editRewardReference(s, measureId, rewardId, (m) => writeDef(s, m, ci, lib));
  const base = s.measures.find((m) => m.id === measureId);
  if (!base) return false;
  const k = caliberKey(base);
  s.measures.filter((m) => caliberKey(m) === k).forEach((m) => writeDef(s, m, ci, lib));
  applyPolicy(s);
  return true;
}

/** 更换为基础指标（不加限定） */
export function replaceWithBase(s: Scheme, measureId: string, indicatorId: string, rewardId?: string) {
  const base = s.measures.find((m) => m.id === measureId);
  const ind = indicators.find((i) => i.id === indicatorId);
  if (!base || !ind) return false;
  const writeBase = (m: Measure) => {
    m.source = { indicatorId, slices: {} };
    m.filters = m.filters.filter((c) => c.fixed === 'scope' || c.fixed === 'time' || c.fixed === 'prod');
    delete m.conversions; delete m.dedupe; delete m.dedupeRule; delete m.ref;
    m.aggregate = baseAggregate(ind.aggregate); m.unitLabel = ind.unit; m.dataStatus = ind.dataStatus;
  };
  if (rewardId) return editRewardReference(s, measureId, rewardId, writeBase);
  const k = caliberKey(base);
  s.measures.filter((m) => caliberKey(m) === k).forEach(writeBase);
  applyPolicy(s);
  return true;
}

/** 方案所引用指标的版本状态：有新版本、已停用、指标已删除 */
export function refState(lib: CustomIndicator[], m: Measure): { ci?: CustomIndicator; newer: boolean; disabled: boolean; missing: boolean } {
  if (!m.ref) return { newer: false, disabled: false, missing: false };
  const ci = lib.find((x) => x.id === m.ref!.id);
  return { ci, newer: !!ci && ci.status === 'active' && ci.version > m.ref.version, disabled: ci?.status === 'disabled', missing: !ci };
}

/** 指标在方案中显示的名称：引用自定义指标时取其名称，否则取基础指标口径名 */
export const refName = (m: Pick<Measure, 'ref' | 'source'>) => m.ref?.name ?? sourceBaseName(m.source);

/* ------------------------------------------------------------------ */
/* 初始数据：由已登记方案的指标口径归集为指标库                         */
/* ------------------------------------------------------------------ */

const hqOwner = 'u-hq-1';
const ownerOf = (org: string) => (org === 'HQ' ? hqOwner : org === 'ZJ' ? 'u-zj-1' : 'u-hb-1');

/** 常用口径的规范名称；hq = 由总部统一下发 */
const SEED_NAMES: Record<string, { name: string; hq?: boolean }> = {
  'FYC（有效保单）': { name: '个险有效FYC', hq: true },
  '单件期交保费（盛世荣耀庆典版终身寿险(分红型)，有效保单）': { name: '盛世荣耀庆典版单件期交保费' },
  '转正人力（首次入司）': { name: '首次入司转正人力' },
  'FYC·折后（首次入司，有效保单，不含拆单件，健康险主险按70%计入）': { name: '首次入司新人有效FYC（不含拆单件，健康险主险七折）' },
  '保单件数（首次入司，有效保单，不含拆单件）': { name: '首次入司新人有效件数（不含拆单件）' },
  '活动场次（首次入司，签约日（入司时间）≤2026-07-15）': { name: '7月15日前签约新人活动场次' },
  '活动场次（首次入司，2026-07-16、2026-08-10）': { name: '7月16日至8月10日签约新人活动场次' },
  '保单件数（有效保单，不含拆单件）': { name: '个险有效件数', hq: true },
  'FYC（有效保单，不含拆单件）': { name: '个险有效FYC（不含拆单件）', hq: true },
  'FYC（有效保单，不含拆单件，健康险主险按70%计入）': { name: '有效FYC（不含拆单件，健康险主险七折）' },
  '绩优人力（门槛3000，有效保单，不含拆单件）': { name: '绩优人力（有效FYC满3000元，不含拆单件）' },
  '达标人力（门槛50000）': { name: '期交保费5万元达标人力' },
  'FYC（有效保单，健康险主险按70%计入）': { name: '有效FYC（健康险主险七折）' },
  '绩优人力（门槛3000，有效保单）': { name: '绩优人力（有效FYC满3000元）' },
  '首年期交保费·分红险·3年交（盛世荣耀庆典版终身寿险(分红型)，有效保单）': { name: '盛世荣耀庆典版三年交期交保费' },
  '首年期交保费（有效保单）': { name: '有效首年期交保费', hq: true },
  '首年期交保费（有效保单）·回访': { name: '有效首年期交保费（回访成功）' },
  '单件期交保费（有效保单）·回访': { name: '有效单件期交保费（回访成功）' },
  '规模保费-新单期交（有效保单）': { name: '有效新单规模保费（原口径）' },
  '新增人力·绩优': { name: '新增绩优人力' },
  '转正人力·A101（试用/降级营销员）': { name: '试用营销员转正人力' },
  '参会率（A201（业务主任）、A202（高级业务主任））': { name: '主管参会率' },
  '结训人数（首次入司）': { name: '首次签约新人结训人数' },
  'FYC·折后（有效保单，不含拆单件，健康险主险按70%计入）': { name: '有效FYC·折后（健康险主险七折）' },
  'FYC·折前（有效保单，不含拆单件，健康险主险按70%计入）': { name: '有效FYC·折前（健康险主险七折）' },
};
const POLICY_BASIS = ['预收日', '承保日', '生效日'];
/** 业绩归属日期属于方案的时间安排：方案内多数指标采用的归属日期上收为方案的业绩认定时间；个别指标另有约定的保留在该指标口径中 */
function liftBasis(s: Scheme) {
  const own = (m: Measure) => m.filters.find((c) => !c.fixed && dimId(c) === 'D04-27' && c.op === 'eq');
  const all = s.measures.map((m) => own(m)?.value).filter((x): x is string => typeof x === 'string' && POLICY_BASIS.includes(x));
  const top = [...new Set(all)].sort((x, y) => all.filter((z) => z === y).length - all.filter((z) => z === x).length)[0];
  const v = s.policy?.basis ?? top ?? null;
  if (!v) return;
  if (!s.policy?.basis) s.policy = { ...(s.policy ?? {}), basis: v as NonNullable<Scheme['policy']>['basis'] };
  s.measures.forEach((m) => { m.filters = m.filters.filter((c) => !(own(m) === c && c.value === v)); });
}

/**
 * 归集规则：
 *  1. 指标筛选中的日期类条件属于时间，标记为本处取值的时间限定（不进入口径）；
 *  2. 口径相同（基础指标、切片、参数、筛选项、折算、去重一致）的归为同一自定义指标；未加限定的基础指标直接引用，不建自定义指标；
 *  3. 被两个及以上机构使用的口径登记为总部下发，其余登记为所属机构的本机构指标。
 */
export function seedLibrary(schemes: Scheme[], now: string): CustomIndicator[] {
  const lib: CustomIndicator[] = [];
  const byKey = new Map<string, { def: IndicatorDef; orgs: Set<string>; channels: Set<string>; uses: Measure[]; basisKey?: string }>();
  schemes.forEach((s) => {
    s.measures.forEach((m) => { m.filters = m.filters.map((c) => (!c.fixed && isDateFilter(c) ? { ...c, fixed: 'time' } : c)); });
    sinkMembers(s);
    liftProduct(s);
    liftBasis(s);
    liftDates(s);
    applyPolicy(s);
    // 与使用位置相同的单独期间无需保留
    redundantPeriods(s, (m, rids) => samePeriodAsUse(s, m, rids)).forEach((m) => { delete m.period; });
    liftPeriods(s);
  });
  // 参数引用其他指标（判定指标）：按被引用指标的口径归一
  const keyOf = (s: Scheme, m: Measure): string => {
    const d = defOfMeasure(m);
    const ind = indicators.find((i) => i.id === m.source.indicatorId);
    const params = { ...(d.source.params ?? {}) };
    (ind?.params ?? []).filter((p) => p.type === 'measure').forEach((p) => { const bm = s.measures.find((x) => x.id === params[p.key]); if (bm) params[p.key] = `ref:${keyOf(s, bm)}`; });
    return defKey({ ...d, source: { ...d.source, params } });
  };
  schemes.forEach((s) => s.measures.forEach((m) => {
    const d = defOfMeasure(m);
    if (!d.source.indicatorId || isBareDef(d)) return;
    const k = keyOf(s, m);
    const e = byKey.get(k) ?? { def: d, orgs: new Set<string>(), channels: new Set<string>(), uses: [] };
    e.orgs.add(topOrg(s.basic.orgId)); e.channels.add(s.basic.channel); e.uses.push(m);
    byKey.set(k, e);
  }));
  let n = 0;
  const names = new Set<string>();
  const idOfKey = new Map<string, string>();
  [...byKey.entries()].forEach(([k, e]) => {
    const visit = e.def.filters.some((c) => c.field.kind === 'dimension' && c.field.dimensionId === 'D04-11') ? '·回访' : '';
    const preset = SEED_NAMES[suggestName(e.def) + visit] ?? SEED_NAMES[suggestName(e.def)];
    const level: IndicatorLevel = e.orgs.size > 1 || preset?.hq ? 'hq' : 'org';
    const org = level === 'hq' ? 'HQ' : [...e.orgs][0];
    let name = preset?.name ?? suggestName(e.def); let i = 2;
    while (names.has(name)) name = `${suggestName(e.def)}（口径${i++}）`;
    names.add(name);
    const id = `CI${String(++n).padStart(3, '0')}`;
    idOfKey.set(k, id);
    const who_ = userOf(ownerOf(org));
    const channel = e.channels.size === 1 && ![...e.channels].includes('通用') ? [...e.channels][0] : undefined;
    lib.push({ id, code: `${PREFIX[level]}-${org}-${String(n).padStart(4, '0')}`, name, level, ...(channel ? { channel } : {}), orgId: org, owner: ownerOf(org), status: 'active', version: 1, def: e.def, history: [], createdAt: now, updatedAt: now, updatedBy: who_ ? `${who_.name}（${who_.dept}）` : orgName(org), publishedAt: now });
  });
  // 回写引用与参数引用
  schemes.forEach((s) => s.measures.forEach((m) => {
    const d = defOfMeasure(m);
    if (!d.source.indicatorId || isBareDef(d)) return;
    const ci = lib.find((x) => x.id === idOfKey.get(keyOf(s, m)));
    if (!ci) return;
    m.ref = { id: ci.id, version: 1, name: ci.name };
    const ind = indicators.find((i) => i.id === m.source.indicatorId);
    (ind?.params ?? []).filter((p) => p.type === 'measure').forEach((p) => {
      const bm = s.measures.find((x) => x.id === m.source.params?.[p.key]);
      const refId = bm && idOfKey.get(keyOf(s, bm));
      if (refId) ci.paramRefs = { ...(ci.paramRefs ?? {}), [p.key]: refId };
      else if (bm) ci.paramRefs = { ...(ci.paramRefs ?? {}), [p.key]: bm.source.indicatorId };
      if (bm) ci.def.source = { ...ci.def.source, params: { ...ci.def.source.params, [p.key]: null } };
    });
  }));
  return lib;
}

/** 指标自带的一条限定：cond 为等价的筛选条件（供“应用到全部指标”时写入方案），all 表示适用的指标全部自带 */
export interface Carried { key: string; cond: Condition; dim: string; name: string; rest: string; names: string[]; all: boolean }
/** 区间两端及开闭顺序有含义，枚举集合中的顺序不影响匹配。 */
export const condKey = (c: Condition) => JSON.stringify([
  dimId(c), c.op,
  Array.isArray(c.value) && c.op !== 'between' ? [...c.value].map(String).sort() : c.value ?? null,
  c.op === 'between' ? c.bounds ?? '[]' : null,
]);
/** 筛选条件拆成“字段名 + 其余”两段，供只读行按筛选行的排布显示 */
export function filterParts(c: Condition): [string, string] {
  const ex = EXCLUDE_ITEMS.find((x) => x.dimensionId === dimId(c) && x.op === c.op);
  if (ex) return ['剔除保单', `不计入 ${ex.label}`];
  if (isStatusCond(c)) return ['保单状态', `属于 ${Array.isArray(c.value) ? (c.value as string[]).join('、') : String(c.value ?? '')}`];
  const t = conditionText(c); const i = t.indexOf(' ');
  return i > 0 ? [t.slice(0, i), t.slice(i + 1).trim()] : [dimById(dimId(c))?.name ?? '', t];
}
/**
 * 方案所引用指标自带的限定（随引用关系实时得出，不写入方案配置）：
 *  - policy：对保单属性的限定（含保单状态、剔除保单），显示在“保单范围”筛选框内；
 *  - person：对人员、机构属性的限定，按指标选用的统计范围归集，显示在“人员筛选”对应范围的筛选框内。
 * 同一字段以指标为准。
 */
export function carriedLimits(s: Scheme): { policy: Carried[]; person: Record<string, Carried[]> } {
  type Acc = { cond: Condition; names: Set<string>; ids: Set<string> };
  const pol = new Map<string, Acc>(); const per = new Map<string, Map<string, Acc>>();
  const put = (map: Map<string, Acc>, c: Condition, m: Measure, name: string) => { const k = condKey(c); const x = map.get(k) ?? { cond: c, names: new Set<string>(), ids: new Set<string>() }; x.names.add(name); x.ids.add(m.id); map.set(k, x); };
  const perOf = (scopeId: string) => { if (!per.has(scopeId)) per.set(scopeId, new Map()); return per.get(scopeId)!; };
  s.measures.forEach((m) => {
    const ind = indicators.find((i) => i.id === m.source.indicatorId);
    const name = m.ref?.name ?? ind?.name ?? '';
    if (!ind || !name) return;
    const route = (c: Condition) => { const g = groupOf(c); if (g === '保单') put(pol, c, m, name); else if (g === '人员' || g === '组织') put(perOf(m.scopeId || 'self'), c, m, name); };
    ind.slices.filter((x) => x.role.startsWith('可选') && m.source.slices?.[x.dimension]).forEach((x) => {
      const d = dimOfCode(x.code); // 计价口径等指标自身的取值方式不是对保单或人员的限定，不列出
      if (d) route({ id: `sl-${d.id}`, field: { kind: 'dimension', dimensionId: d.id }, op: 'in', value: m.source.slices![x.dimension].split('、').filter(Boolean) });
    });
    m.filters.filter((c) => !c.fixed && dimId(c) && dimId(c) !== 'D04-27').forEach((c) => {
      const empty = c.op !== 'isTrue' && c.op !== 'isFalse' && (Array.isArray(c.value) ? !c.value.length : c.value == null || c.value === '');
      if (!empty) route(c);
    });
  });
  const out = (map: Map<string, Acc>, pool: Measure[]): Carried[] => [...map.entries()].map(([key, x]) => { const [name, rest] = filterParts(x.cond); return { key, cond: x.cond, dim: dimId(x.cond), name, rest, names: [...x.names], all: pool.length > 0 && pool.every((m) => x.ids.has(m.id)) }; });
  return {
    policy: out(pol, s.measures.filter((m) => productApplies(m.source.indicatorId))),
    person: Object.fromEntries([...per.entries()].map(([scopeId, map]) => [scopeId, out(map, s.measures.filter((m) => (m.scopeId || 'self') === scopeId))])),
  };
}
/** “来自”文字：最多列两个指标名 */
export const fromText = (names: string[]) => (names.length <= 2 ? names.join('、') : `${names.slice(0, 2).join('、')} 等 ${names.length} 个指标`);

/* ------------------------------------------------------------------ */
/* 常用指标（指标库 02）：按方案渠道与机构筛选、带入方案、在方案内调整     */
/* ------------------------------------------------------------------ */

/**
 * 系统渠道 → 指标库渠道分类（01 指标模型说明：个险、团险（含法人与职域）、银代（含财富）、收展（含续期））。
 * 银保即银代；财富并入银代；“通用”方案不分渠道（返回 null）。
 */
export const libChannelOf = (channel?: string | null): LibChannel | null => (channel === '个险' || channel === '团险' || channel === '收展' ? channel : channel === '银代' || channel === '财富' ? '银代' : null);
/** 机构所属的分公司名称；总公司返回 null */
const branchNameOf = (orgId: string) => { const top = topOrg(orgId); return top === 'HQ' ? null : orgName(top); };
/** 常用指标是否适用于某机构：全国通用；总公司专属的仅总公司；分公司自定口径的仅该分公司 */
export const commonFitsOrg = (c: CommonIndicator, orgId: string) => c.orgScope === '全国' || (c.orgScope === '总公司' ? topOrg(orgId) === 'HQ' : c.orgs.includes(branchNameOf(orgId) ?? ''));
export const commonFitsChannel = (c: CommonIndicator, channel?: string | null) => { const ch = libChannelOf(channel); return !ch || c.channels.includes(ch); };
/** 方案可选的常用指标：渠道范围匹配本方案渠道，且机构范围为全国或包含本方案制定机构所属分公司；其他机构专属的不列出 */
export const commonForScheme = (list: CommonIndicator[], scope: { orgId: string; channel?: string | null }) => list.filter((c) => commonFitsOrg(c, scope.orgId) && commonFitsChannel(c, scope.channel));
/** 指标中心可查看的常用指标：总公司人员看全部，机构人员看全国通用与本分公司的 */
export const commonVisibleTo = (list: CommonIndicator[], u: Pick<User, 'orgId'>) => (topOrg(u.orgId) === 'HQ' ? list : list.filter((c) => c.orgScope === '全国' || c.orgs.includes(branchNameOf(u.orgId) ?? '')));
/** 按编码、名称、别称关键词查找 */
export const commonMatches = (c: CommonIndicator, kw: string) => { const k = kw.trim().toLowerCase(); return !k || `${c.id} ${c.name} ${c.alias.join(' ')}`.toLowerCase().includes(k); };

/** 常用指标的默认门槛取值：参数键 → 默认值 */
export const commonDefaultParams = (c: CommonIndicator, channel?: string | null): Record<string, number | null> | undefined => {
  const ps = thresholdParams(c, libChannelOf(channel));
  return ps.length ? Object.fromEntries(ps.map((p) => [p.key, p.defaultValue ?? null])) : undefined;
};
/**
 * 常用指标带入方案或自定义指标时的口径：
 *  - 对象类型为本体：引用该本体，已绑定的过滤维度取值作为预设（可调），未绑的不限；
 *  - 组合·简单比率：按组合定义生成复合指标公式；
 *  - 组合·写法复杂：引用主本体，组合定义作为只读口径说明。
 * 有通用标准的阈值（06 档位、05 参数默认值）带为默认门槛。
 */
export function commonDef(c: CommonIndicator, channel?: string | null): IndicatorDef {
  const params = commonDefaultParams(c, channel);
  const common = { id: c.id, name: c.name };
  if (c.mode === 'count') {
    // 达标次数 / 达标人数：判定指标（base）由引用时选择；此处给出空的计数种子
    const seed = projectCommonSeeds[c.id]?.countSeed;
    const kind = seed?.kind ?? 'periods';
    const countOf: CountOf = kind === 'periods'
      ? { base: { kind: 'base', id: '', name: '', unit: '' }, op: '≥', value: null, kind: 'periods', unit: 'month', streak: 'consecutive' }
      : { base: { kind: 'base', id: '', name: '', unit: '' }, op: '≥', value: null, kind: 'objects', objectUnit: '人' };
    return { source: { indicatorId: '', slices: {}, countOf, common }, filters: [], aggregate: kind === 'periods' ? 'times' : 'countDistinct', unitLabel: c.unit, dataStatus: c.dataStatus };
  }
  if (c.mode === 'complex') {
    const draft = blankComposite();
    draft.source.common = common;
    if (params) draft.source.params = params;
    return draft;
  }
  if (c.formula) {
    return { source: { indicatorId: COMPOSITE_ID, slices: {}, formula: normalizeFormula(c.formula.text), formulaRefs: { ...c.formula.refs }, formulaResult: c.unit === '是/否' ? 'bool' : 'num', common, ...(params ? { params } : {}) },
      filters: [], aggregate: baseAggregate(c.aggregate), unitLabel: c.unit, dataStatus: c.dataStatus };
  }
  return { source: { indicatorId: c.objects[0], slices: { ...c.preset }, common, ...(params ? { params } : {}) }, filters: [], aggregate: baseAggregate(c.aggregate), unitLabel: c.unit, dataStatus: c.dataStatus };
}
/** 与常用指标本身相同（预设维度、默认门槛均未调整，也未加筛选、折算、去重、统计方式） */
export function sameAsCommon(d: IndicatorDef): boolean {
  const c = commonById(d.source.common?.id);
  if (!c || d.source.countOf || d.source.entryGates?.length || d.filters.length || d.conversions?.length || d.dedupe || d.stat) return false;
  const base = commonDef(c);
  const same = (a: Record<string, unknown> = {}, b: Record<string, unknown> = {}) => { const ks = [...new Set([...Object.keys(a), ...Object.keys(b)])]; return ks.every((k) => (a[k] ?? '') === (b[k] ?? '')); };
  const defaults = Object.fromEntries(allThresholdParams(c).map((p) => [p.key, p.defaultValue ?? null]));
  return d.source.indicatorId === base.source.indicatorId && same(d.source.slices, base.source.slices) && normalizeFormula(d.source.formula ?? '') === normalizeFormula(base.source.formula ?? '')
    && Object.entries(d.source.params ?? {}).every(([k, v]) => (v ?? null) === (defaults[k] ?? null));
}

const writeCommon = (s: Scheme, m: Measure, c: CommonIndicator) => {
  const def = commonDef(c, s.basic.channel);
  m.source = def.source;
  m.filters = m.filters.filter((x) => x.fixed === 'scope' || x.fixed === 'time' || x.fixed === 'prod');
  delete m.conversions; delete m.dedupe; delete m.dedupeRule; delete m.ref;
  m.aggregate = def.aggregate; m.unitLabel = def.unitLabel; m.dataStatus = def.dataStatus;
};
/** 方案引用常用指标：返回“默认取值”的方案指标 id；已按原样引用同一常用指标时复用 */
export function referCommon(s: Scheme, commonId: string): string {
  const c = commonById(commonId);
  if (!c || c.mode === 'complex') return '';
  const key = caliberKey({ source: commonDef(c, s.basic.channel).source, filters: [] });
  const hit = s.measures.find((m) => !m.ref && m.source.common?.id === c.id && isDefaultTake(m) && caliberKey(m) === key);
  if (hit) return hit.id;
  const m: Measure = { id: freshId(s, 'm'), source: { indicatorId: '', slices: {} }, filters: [], scopeId: 'self', aggregate: 'sum', unitLabel: c.unit, dataStatus: c.dataStatus };
  writeCommon(s, m, c);
  s.measures.push(m);
  applyPolicy(s);
  return m.id;
}
/** 更换为常用指标。未指定奖励项时，更换全方案同口径的各处引用。 */
export function replaceWithCommon(s: Scheme, measureId: string, commonId: string, rewardId?: string) {
  const base = s.measures.find((m) => m.id === measureId);
  const c = commonById(commonId);
  if (!base || !c || c.mode === 'complex') return false;
  if (rewardId) return editRewardReference(s, measureId, rewardId, (m) => writeCommon(s, m, c));
  const k = caliberKey(base);
  s.measures.filter((m) => caliberKey(m) === k).forEach((m) => writeCommon(s, m, c));
  applyPolicy(s);
  return true;
}
/** 在方案内调整取自常用指标的预设维度取值与门槛（不另建自定义指标）。从奖励项打开时只调整该奖励项的取值。 */
export function adjustCommon(s: Scheme, measureId: string, patch: { slices?: Record<string, string>; params?: Record<string, number | null> }, rewardId?: string) {
  const base = s.measures.find((m) => m.id === measureId);
  if (!base || base.ref || !base.source.common) return false;
  const write = (m: Measure) => {
    const slices = Object.fromEntries(Object.entries({ ...m.source.slices, ...(patch.slices ?? {}) }).filter(([, v]) => !!v));
    m.source = { ...m.source, slices, ...(patch.params ? { params: { ...(m.source.params ?? {}), ...patch.params } } : {}) };
  };
  if (rewardId) return editRewardReference(s, measureId, rewardId, write);
  const k = caliberKey(base);
  s.measures.filter((m) => !m.ref && caliberKey(m) === k).forEach(write);
  applyPolicy(s);
  return true;
}
