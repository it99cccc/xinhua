/**
 * 自定义指标（公共组件）
 *  - LevelTag / StatusTag：归属层级、状态标签
 *  - DefView：口径全文（基础指标、参数、保单筛选、人员筛选、归属日期、折算、去重）
 *  - IndicatorBuilder：构建 / 修订自定义指标（指标中心与方案录入共用同一个界面）
 *  - IndicatorPickModal：方案录入时从指标库选择指标（总部下发 / 本机构 / 我的 / 基础指标），没有合适的可进入新建
 *
 * 构建方式只有两种：指标组合（基础指标加筛选、参数与门槛）与公式计算（已有指标按公式组合），建立后不可互换。
 * 指标组合自上而下：① 来源指标 ② 筛选条件 ③ 参数与阈值（含计入门槛） ④ 名称与适用范围 ⑤ 口径全文与查重。
 * 折算、去重不在指标口径内设置；旧口径里带的折算、去重只读显示为“原设置”，可删除、不可新增、不随方案迁移。
 * 保单状态、剔除保单与产品、险种同属保单筛选（components/PolicyRules.tsx，与方案“保单范围”共用）。
 * 筛选只有一种写法（筛选项 + 取值，常用项一键添加），与“对象与范围”页的人员筛选相同；
 * 保单筛选只在业绩类指标出现，人员筛选只在人力、人数、组织类指标出现（统计谁的业绩由方案的统计范围决定）。
 * 日期类字段不进入指标口径（置灰）：统计期间、签收与回单截止等时间一律在方案中设置。
 */
import { useMemo, useState } from 'react';
import { Alert, App, Button, ConfigProvider, Drawer, Flex, Form, Input, InputNumber, Radio, Segmented, Select, Space, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { Condition, CustomIndicator, IndicatorDef, IndicatorLevel, MeasureUse, Scheme } from '@/types/scheme';
import { measureUses } from '@/utils/measureUsage';
import { activeIndicators, allCommonIndicators, commonById, dimensions, indicators, sliceValues, type CommonIndicator } from '@/mock/library';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import {
  hasRetiredBasis, DATE_DIMENSIONS, LEVEL_TEXT, PERSON_DIM_IDS, STATUS_TEXT, blankDef, checkDuplicate, fitsUse, isDuplicate,
  defOfMeasure, levelChoices, refName, refState, saveIndicator, suggestName, usableBy, usageOf, isComposite, blankComposite, indicatorCatalog, type CatalogIndicator, commonOperandDefs, formulaInputResolver,
  commonDef, commonForScheme,
} from '@/utils/indicatorLib';
import { COUNT_OBJECT_UNITS, countDefProblem, withCount } from '@/utils/achieveCount';
import type { CountOf } from '@/types/scheme';
import { analyzeFormula, normalizeFormula } from '@/utils/compositeFormula';
import { gateProblem } from '@/utils/indicatorGates';
import { BuilderIndicatorPicker } from './BuilderIndicatorPicker';
import { FormulaEditor, FormulaTrial } from './FormulaEditor';
import { caliberList, policyApplies, PRODUCT_DIM_IDS } from '@/utils/fixedRules';
import type { IndicatorStat } from '@/types/scheme';
import { CHANNELS, channelDisplayName, toOptions } from '@/utils/labels';
import { ConditionList, newId } from './ConditionBuilder';
import { conversionProblem, effectiveConversions, dedupeReady, dedupeText } from '@/utils/caliberRules';
import { usePolicyRules } from './PolicyRules';
import { SourceEditor, aggregateOf, sliceDim, sliceKind as sliceKindOf } from './MeasureEditor';
import { paramsOfSource } from '@/mock/library';
import { DataStatusTag } from './common';

import { DefView, LevelTag } from './IndicatorDefinition';
import { IndicatorSelectionDialog } from './IndicatorSelectionDialog';
export { DefView, LevelTag, StatusTag } from './IndicatorDefinition';

/**
 * 方案所引用指标的口径全文（检查与提交页、立项与变更审批单使用）：
 * 审批人在此核对“什么算数”，不需要进入指标中心；机构自建指标随方案一并审核。
 */
export function RefIndicatorList({ scheme }: { scheme: Scheme }) {
  const { lc } = useLC();
  const list = caliberList(scheme).filter((c) => c.members.some((m) => measureUses(scheme, m.id).length));
  if (!list.length) return <Typography.Text type="secondary">本方案未引用指标。</Typography.Text>;
  return (
    <div className="ref-list">
      {list.map((c) => {
        const m = c.rep; const st = refState(lc.indicators, m);
        const uses = [...new Set(c.members.flatMap((x) => measureUses(scheme, x.id).map((u) => u.label)))];
        return (
          <div key={c.key} className="ref-item">
            <Flex gap={8} align="center" wrap>
              <b>{refName(m)}</b>
              {m.ref ? <>{st.ci && <LevelTag level={st.ci.level} />}<Tag variant="filled" style={{ marginInlineEnd: 0 }}>v{m.ref.version}</Tag></> : <Tag variant="filled" style={{ marginInlineEnd: 0 }}>{m.source.common ? `常用指标 ${m.source.common.id}` : '基础指标'}</Tag>}
              {st.newer && <Tag color="gold" style={{ marginInlineEnd: 0 }}>指标中心已更新至 v{st.ci!.version}</Tag>}
              {st.disabled && <Tag color="red" style={{ marginInlineEnd: 0 }}>指标已停用</Tag>}
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>用于：{uses.join('、')}</Typography.Text>
            </Flex>
            <DefView def={defOfMeasure(m)} paramRefs={st.ci?.paramRefs} compact />
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 构建                                                                 */
/* ------------------------------------------------------------------ */

const BASIS_DIM = 'D04-27';
const dimId = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
const PERSON_SET = new Set(PERSON_DIM_IDS);

/**
 * 构建界面里，指标维度（常用筛选）与其他筛选项用同一种写法：一行“筛选项 + 取值”。
 * 进入界面时把已选的指标维度展开为筛选行（expandDef）；保存、查重、口径预览前再归回指标维度（foldDef）。
 * 存储结构与口径比较不变。
 */
const optionalSlices = (indicatorId: string, kind: 'policy' | 'person') => (indicators.find((i) => i.id === indicatorId)?.slices ?? []).filter((x) => x.role.startsWith('可选') && sliceKindOf(x.code) === kind && sliceDim(x.code));
export const expandDef = (d: IndicatorDef): IndicatorDef => {
  const ind = indicators.find((i) => i.id === d.source.indicatorId);
  const slices = { ...d.source.slices }; const add: Condition[] = [];
  (ind?.slices ?? []).forEach((x) => {
    const dim = sliceDim(x.code); const v = slices[x.dimension];
    if (!dim || !v || sliceKindOf(x.code) === 'own' || !x.role.startsWith('可选')) return;
    add.push({ id: `sl-${dim.id}`, field: { kind: 'dimension', dimensionId: dim.id }, op: 'in', value: sliceValues(v) });
    delete slices[x.dimension];
  });
  return add.length ? { ...d, source: { ...d.source, slices }, filters: [...add, ...d.filters] } : d;
};
export const foldDef = (d: IndicatorDef): IndicatorDef => {
  const ind = indicators.find((i) => i.id === d.source.indicatorId);
  const slices = { ...d.source.slices }; const rest: Condition[] = [];
  d.filters.forEach((c) => {
    const x = (ind?.slices ?? []).find((y) => y.role.startsWith('可选') && sliceKindOf(y.code) !== 'own' && sliceDim(y.code)?.id === dimId(c));
    const vals = Array.isArray(c.value) ? (c.value as string[]) : typeof c.value === 'string' && c.value ? [c.value] : [];
    // 只归回由指标维度展开、或本次以常用项添加的行；原本就以筛选项保存的保持原样，避免未改口径却产生新版本
    if (x && c.id.startsWith('sl-') && (c.op === 'in' || c.op === 'eq') && vals.length && !slices[x.dimension]) slices[x.dimension] = vals.join('、'); else rest.push(c);
  });
  return { ...d, source: { ...d.source, slices }, filters: rest };
};

const baseBuilderDef = (id: string): IndicatorDef => {
  const i = indicators.find(item => item.id === id)!;
  const params = i.params && Object.fromEntries(i.params.map(p => [p.key, p.defaultValue ?? null]));
  return { ...blankDef(), source: { indicatorId: id, slices: {}, ...(params ? { params } : {}) },
    unitLabel: i.unit, aggregate: aggregateOf(i.aggregate), dataStatus: i.dataStatus };
};

/* ---- 达标统计 ---- */
const OPS = ['≥', '>', '=', '<', '≤'].map((value) => ({ value, label: value }));
function CountBuilder({ countOf, catalog, picking, setPicking, onPickBase, onChange, fixedKind }: {
  countOf: CountOf; catalog: CatalogIndicator[]; picking: boolean; setPicking: (v: boolean) => void; /** 来自达标次数 / 达标人数常用指标：统计什么已定 */ fixedKind?: boolean;
  onPickBase: (row: CatalogIndicator) => void; onChange: (c: CountOf) => void;
}) {
  const set = (patch: Partial<CountOf>) => onChange({ ...countOf, ...patch });
  return <>
    {picking && <BuilderIndicatorPicker catalog={catalog} purpose="count" onClose={() => setPicking(false)} onPick={onPickBase} />}
    <Form.Item label="① 判定指标" required tooltip="以哪个指标的取值判断是否达标；该指标的筛选条件、计入门槛随之带入。">
      <Flex wrap gap={8} align="center">
        {countOf.base.id && <strong>{countOf.base.name}{countOf.base.version ? ' · v' + countOf.base.version : ''}</strong>}
        <Button icon={<SearchOutlined />} onClick={() => setPicking(true)}>{countOf.base.id ? '更换指标' : '选取判定指标'}</Button>
      </Flex>
    </Form.Item>
    <Form.Item label="② 达标门槛" required>
      <Flex gap={8} align="center" wrap>
        <span>{countOf.base.name || '判定指标'}</span>
        <Select aria-label="达标比较方式" style={{ width: 70 }} value={countOf.op} options={OPS} onChange={(op) => set({ op: op as CountOf['op'] })} />
        <InputNumber aria-label="达标门槛" style={{ width: 170 }} value={countOf.value} suffix={countOf.base.unit === '是/否' ? undefined : countOf.base.unit || undefined}
          status={countOf.value == null ? 'error' : undefined} onChange={(value) => set({ value: value ?? null })} />
        <span>为达标</span>
      </Flex>
    </Form.Item>
    <Form.Item label={fixedKind ? (countOf.kind === 'periods' ? '③ 达标次数的统计方式' : '③ 达标人数的计数单位') : '③ 统计什么'} required>
      <div className="builder-block">
        {!fixedKind && <Radio.Group aria-label="统计什么" value={countOf.kind} onChange={(e) => set({ kind: e.target.value })}
          options={[{ value: 'periods', label: '达标次数（单位：次）' }, { value: 'objects', label: '达标人数 / 达标个数（单位：人 / 个）' }]} />}
        {countOf.kind === 'periods' ? <Flex gap={8} align="center" wrap style={{ marginTop: fixedKind ? 0 : 10 }}>
          <span>每期</span>
          <Segmented aria-label="每期长度" size="small" value={countOf.unit ?? 'month'} options={[{ value: 'month', label: '按月' }, { value: 'quarter', label: '按季' }]}
            onChange={(v) => set({ unit: v as 'month' | 'quarter' })} />
          <Segmented aria-label="连续或累计" size="small" value={countOf.streak ?? 'consecutive'} options={[{ value: 'consecutive', label: '连续达标' }, { value: 'cumulative', label: '累计达标' }]}
            onChange={(v) => set({ streak: v as 'consecutive' | 'cumulative' })} />
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>起算月份在方案引用处设置，可早于方案期间；奖励项逐期计算时截至当期。</Typography.Text>
        </Flex> : <Flex gap={8} align="center" wrap style={{ marginTop: fixedKind ? 0 : 10 }}>
          <span>按</span>
          <Select aria-label="计数单位" style={{ width: 120 }} value={countOf.objectUnit ?? '人'} options={COUNT_OBJECT_UNITS.map((u) => ({ value: u, label: u }))}
            onChange={(objectUnit) => set({ objectUnit })} />
          <span>计数</span>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>统计谁（如下辖团队、增员关系）在方案引用处选择。</Typography.Text>
        </Flex>}
      </div>
    </Form.Item>
  </>;
}

export interface BuilderSeed { def?: IndicatorDef; name?: string; paramRefs?: Record<string, string>; level?: IndicatorLevel; channel?: string; /** 以已有指标为基础调整：须调整口径后才能保存 */ copiedFrom?: CustomIndicator['copiedFrom'] }

export function IndicatorBuilder(props: {
  open: boolean; edit?: CustomIndicator; seed?: BuilderSeed; onClose: () => void; onSaved: (id: string) => void;
  /** 口径与已有指标重复时，可改为直接使用已有指标（方案录入中使用） */
  onUseExisting?: (ci: CustomIndicator) => void;
  /** 口径重复时查看已有指标（指标中心中使用） */
  onOpenExisting?: (ci: CustomIndicator) => void;
  /** 新建时默认的适用渠道（方案录入中取方案主渠道） */
  defaultChannel?: string;
  schemeOrgId?: string;
}) {
  const { lc, user } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const { message } = App.useApp();
  const { edit, seed } = props;
  const levels = levelChoices(lc, user);
  const [def, setDef] = useState<IndicatorDef>(() => expandDef(structuredClone(edit?.def ?? seed?.def ?? blankDef())));
  const [paramRefs, setParamRefs] = useState<Record<string, string>>(() => ({ ...(edit?.paramRefs ?? seed?.paramRefs ?? {}) }));
  const [typedName, setName] = useState(edit?.name ?? seed?.name ?? '');
  /** 名称默认随口径自动生成；手工改过后不再跟随 */
  const [nameTouched, setNameTouched] = useState(!!(edit?.name ?? seed?.name));
  const [showDesc, setShowDesc] = useState(!!edit?.desc);
  const [desc, setDesc] = useState(edit?.desc ?? '');
  const [level, setLevel] = useState<IndicatorLevel>(edit?.level ?? seed?.level ?? 'mine');
  const [channel, setChannel] = useState<string | undefined>(edit ? edit.channel : seed?.channel ?? (props.defaultChannel && props.defaultChannel !== '通用' ? props.defaultChannel : undefined));
  const [note, setNote] = useState('');
  const [basedOn, setBasedOn] = useState<CustomIndicator['copiedFrom']>(seed?.copiedFrom);
  const [picking, setPicking] = useState(false);
  const catalog = useMemo(() => indicatorCatalog(lc.indicators, user, edit?.id, channel, props.schemeOrgId), [lc.indicators, user, edit?.id, channel, props.schemeOrgId]);
  const parent = basedOn && lc.indicators.find(item => item.id === basedOn.id);
  const originalSource = edit?.def.source ?? (parent?.version === basedOn?.version ? parent?.def : parent?.history.find(v => v.version === basedOn?.version)?.def)?.source;
  const ind = indicators.find((i) => i.id === def.source.indicatorId);
  /** 复合指标：由已有指标按公式组合；与“基础指标加筛选”是两种构建方式，建立后不可互换 */
  /** 达标统计：以已有指标按门槛判断达标后计数（达标次数 / 达标人数），计量单位为 次 / 人 / 个 */
  const counting = !!def.source.countOf;
  const composite = isComposite(def) && !counting;
  const countOf = def.source.countOf;
  const [countPicking, setCountPicking] = useState(false);
  const candidates = useMemo(() => catalog.filter(r => !r.unavailable), [catalog]);
  const formula = def.source.formula ?? '';
  const analysis = useMemo(() => analyzeFormula(composite ? formula : '', formulaInputResolver(lc.indicators, candidates, def.source, originalSource)), [composite, formula, lc.indicators, candidates, def.source, originalSource]);
  const setFilters = (f: Condition[]) => setDef({ ...def, filters: f });
  const basis = def.filters.find((c) => dimId(c) === BASIS_DIM)?.value as string | undefined;
  const policyRows = def.filters.filter((c) => !PERSON_SET.has(dimId(c)) && dimId(c) !== BASIS_DIM);
  const cond = (dimensionId: string, op: Condition['op'], value?: unknown): Condition => ({ id: newId('c'), field: { kind: 'dimension', dimensionId }, op, value });
  const usedDims = new Set(def.filters.map(dimId));
  /** 基础指标定义已限定的属性不再提供 */
  const builtIn = (ind?.slices ?? []).filter((x) => x.role.startsWith('定义内含'));
  const builtInDims = Object.fromEntries(builtIn.flatMap((x) => (sliceDim(x.code) ? [[sliceDim(x.code)!.id, '基础指标定义已限定']] : [])));
  const addRow = (id: string, value?: unknown) => { const d = dimensions.find((x) => x.id === id); if (!d) return; const c = cond(id, d.operators.includes('in') ? 'in' : d.operators[0], value); setFilters([...def.filters, ind && [...optionalSlices(ind.id, 'policy'), ...optionalSlices(ind.id, 'person')].some((y) => sliceDim(y.code)?.id === id) ? { ...c, id: `sl-${id}` } : c]); };
  const personCommon = ind ? optionalSlices(ind.id, 'person').map((x) => sliceDim(x.code)!) : [];
  const dimCommon = [...(ind ? optionalSlices(ind.id, 'policy').map((x) => sliceDim(x.code)!) : []), ...personCommon];
  const showPolicy = !!ind && (optionalSlices(ind.id, 'policy').length > 0 || policyApplies(ind.id) || policyRows.length > 0);
  /** 保单状态、剔除保单两项常用条件以专用行呈现，其余为“字段 + 取值”行 */
  const rules = usePolicyRules(def.filters.filter((c) => dimId(c) !== BASIS_DIM), (v) => setFilters([...def.filters.filter((c) => dimId(c) === BASIS_DIM), ...v]), { enabled: showPolicy });
  const dimRows = rules.rest;
  /** 可限定的其他属性：保单属性（业绩类）与人员、机构属性（各类指标均可，含入司时间等人员日期）；业绩日期、认定规则类除外 */
  const dimPool = !ind ? [] : [...(showPolicy ? PRODUCT_DIM_IDS : []), ...PERSON_DIM_IDS.filter((id) => id !== 'D05-27' && !DATE_DIMENSIONS[id])];
  const poolGroups = (['保单', '人员', '组织'] as const).map((g) => ({ label: g === '保单' ? '保单属性' : g === '人员' ? '人员属性' : '机构属性', options: dimPool.filter((id) => !usedDims.has(id) && !builtInDims[id] && !dimCommon.some((d) => d.id === id) && dimensions.find((d) => d.id === id)?.group === g).map((id) => ({ value: id, label: dimensions.find((d) => d.id === id)?.name ?? id })) })).filter((g) => g.options.length);
  const conv = def.conversions ?? [];
  /** 折算、去重已移至方案“条件限制 · 保单约束”设置；指标里旧口径带的折算、去重只读显示为“原设置”，可删除不可新增 */
  const legacyConv = conv;
  const legacyDedupe = def.dedupeRule && dedupeReady(def.dedupeRule) ? dedupeText(def.dedupeRule) : def.dedupe || '';

  const chooseSource = (row: CatalogIndicator) => {
    const ci = row.kind === 'custom' ? lc.indicators.find(i => i.id === row.id) : undefined;
    const next = ci ? structuredClone(ci.def) : row.kind === 'common' ? commonDef(commonById(row.id)!, channel) : baseBuilderDef(row.id);
    setDef(expandDef(next));
    setBasedOn(ci ? { id: ci.id, name: ci.name, version: ci.version } : undefined);
    setParamRefs({ ...ci?.paramRefs });
    setPicking(false);
  };

  const refOptions = useMemo(() => [
    ...lc.indicators.filter((x) => x.id !== edit?.id && usableBy(x, user)).map((x) => ({ value: x.id, label: `${x.name}（${LEVEL_TEXT[x.level]}）` })),
    ...activeIndicators.filter((i) => i.perf && !i.params?.length).map((i) => ({ value: i.id, label: `${i.name}（基础指标）` })),
  ], [lc.indicators, user, edit?.id]);
  /** 统计范围与统计方式：全部为默认（本人、方案期间、合计）时不记录 */
  const stat: IndicatorStat = def.stat ?? { relation: 'self' };
  const needRefs = (ind?.params ?? []).filter((p) => p.type === 'measure');
  const cleanDef: IndicatorDef = counting ? foldDef(def) : composite ? { ...def, source: { ...def.source, formulaResult:analysis.result, formulaRefVersions:Object.fromEntries(analysis.refs.filter(r => r.version != null).map(r => [r.name,r.version!])), formula: normalizeFormula(formula), formulaRefs: Object.fromEntries(analysis.refs.map((r) => [r.name, r.id])), formulaCommonDefs: commonOperandDefs(analysis.refs,originalSource,channel) }, unitLabel: analysis.unit } : { ...foldDef({ ...def, filters: def.filters.filter((c) => !(c.op === 'in' && (!Array.isArray(c.value) || !c.value.length))) }), conversions: effectiveConversions(conv) };
  if (!cleanDef.conversions?.length) delete cleanDef.conversions;
  const dup = checkDuplicate(lc, user, { def: cleanDef, paramRefs, level, id: edit?.id });
  const blocked = isDuplicate(dup);
  const baseInd = indicators.find((i) => i.id === def.source.indicatorId);
  const used = edit ? usageOf(schemes, edit.id).length : 0;
  const auto = def.source.indicatorId && !composite ? suggestName(cleanDef) : '';
  const countProblem = countOf ? countDefProblem(countOf) : undefined;
  const name = nameTouched ? typedName : auto.slice(0, 40);
  const usesOld = hasRetiredBasis(cleanDef, paramRefs, lc.indicators);
  const ready = counting ? !countProblem && !!name.trim() && !blocked && !usesOld : !conversionProblem(conv) && !usesOld && !gateProblem(def.source.entryGates) && !!def.source.indicatorId && !!name.trim() && needRefs.every((p) => paramRefs[p.key]) && !blocked && (!composite || analysis.ok) && !(stat.mode?.kind === 'count' && stat.mode.value == null);

  const save = () => {
    const id = act((c) => saveIndicator(c, { id: edit?.id, name, desc, level, channel, def: cleanDef, paramRefs, note, copiedFrom: basedOn }));
    if (!id) return;
    message.success(edit ? '指标已保存' : level === 'hq' ? '已保存为草稿，提交复核通过后下发全辖' : '指标已保存并启用');
    props.onSaved(id);
  };

  const nameBlock = (label: string) => (
          <Form.Item label={label} required>
            <Flex gap={8} align="center">
              <Input aria-label="指标名称" style={{ flex: 1 }} maxLength={40} showCount value={name} placeholder={composite ? '指标名称，如：三优组、人均产能' : '指标名称，按口径自动生成，可修改'} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} />
              {nameTouched && auto && auto.slice(0, 40) !== name && <Button onClick={() => { setNameTouched(false); }}>恢复自动名称</Button>}
            </Flex>
            <Flex gap={16} wrap align="center" style={{ marginTop: 10 }}>
              <Radio.Group disabled={!!edit} value={level} onChange={(e) => setLevel(e.target.value)}
                options={levels.map((l) => ({ value: l, label: l === 'mine' ? '我的（仅本人可见）' : l === 'org' ? '本机构（本机构及下级可引用）' : '总部下发（复核后全辖可引用）' }))} />
              <Space size={6}>
                <Typography.Text type="secondary">适用渠道</Typography.Text>
                <Tooltip title="选择指标时只列出本渠道与不分渠道的指标；渠道不参与口径查重">
                  <Select aria-label="适用渠道" style={{ width: 130 }} allowClear placeholder="不分渠道" value={channel} onChange={(v) => setChannel(v || undefined)}
                    options={toOptions(CHANNELS)} />
                </Tooltip>
              </Space>
              {!showDesc && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => setShowDesc(true)}>添加补充说明</Button>}
            </Flex>
            {showDesc && <Input.TextArea style={{ marginTop: 10 }} rows={2} maxLength={200} showCount value={desc} placeholder="补充说明（选填），如适用的方案类型、制定依据" onChange={(e) => setDesc(e.target.value)} />}
            {usesOld && <Alert showIcon type="warning" title="此口径引用了已停用指标。请选择新版基础指标或更换公式中的旧指标。" />}
      {edit?.publishedAt && <Input style={{ marginTop: 10 }} maxLength={100} value={note} placeholder="修订说明（选填），记入版本记录" onChange={(e) => setNote(e.target.value)} />}
          </Form.Item>
  );
  const dupAlerts = () => {
            const line = (x: CustomIndicator, tail?: string) => (
              <div key={x.id}>
                <b>{x.name}</b>（{LEVEL_TEXT[x.level]}，v{x.version}{x.status !== 'active' ? `，${STATUS_TEXT[x.status].text}` : ''}）{tail}
                {props.onUseExisting && x.status === 'active' && <Button size="small" type="link" onClick={() => props.onUseExisting!(x)}>引用</Button>}
                {props.onOpenExisting && <Button size="small" type="link" onClick={() => props.onOpenExisting!(x)}>查看该指标</Button>}
              </div>
            );
            if (dup.base && def.source.common) return <Alert type="error" showIcon style={{ marginTop: 12 }} title="尚未调整，与常用指标本身相同" description={`「${def.source.common.name}」可在方案中直接引用，不需要建立自定义指标。请调整筛选条件取值、参数阈值，或添加筛选条件、计入门槛后再保存。`} />;
            if (dup.base) return <Alert type="error" showIcon style={{ marginTop: 12 }} title="尚未加任何限定，与基础指标本身相同" description={`「${baseInd?.name ?? ''}」可在方案中直接引用，不需要建立自定义指标。请设置计入门槛、筛选条件或参数阈值后再保存。`} />;
            if (dup.block.length) return <Alert type="error" showIcon style={{ marginTop: 12 }} title="已有口径相同的指标，请直接使用，不需要重复建立"
              description={<>{dup.block.map((x) => line(x))}<Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{seed?.copiedFrom ? '本指标由已有指标复制而来，调整口径后方可保存。' : '如确需不同口径，请调整口径（来源指标、筛选条件、参数阈值或计算公式）；仅名称不同不能另建指标。'}</Typography.Text></>} />;
            if (dup.revive.length) return <Alert type="error" showIcon style={{ marginTop: 12 }} title="口径相同的指标已停用，请启用后使用" description={<>{dup.revive.map((x) => line(x))}</>} />;
            if (dup.widen.length) return <Alert type="info" showIcon style={{ marginTop: 12 }} title={`已有口径相同但可用范围较小的指标，本次将建立为“${LEVEL_TEXT[level]}”指标`}
              description={<>{dup.widen.map((x) => line(x))}<Typography.Text type="secondary" style={{ fontSize: 12.5 }}>保存后建议停用原指标，避免同一口径并存。</Typography.Text></>} />;
            return <Typography.Text type="success" style={{ display: 'block', marginTop: 10, fontSize: 12.5 }}>已查重：可用范围内没有口径相同的指标。</Typography.Text>;
  };

  return (
    <Drawer className="indicator-builder" title={edit ? `修改指标 · ${edit.name}` : seed?.def ? '调整指标' : '新建指标'} open={props.open} onClose={props.onClose} size="min(820px, 100vw)" zIndex={1200} destroyOnHidden
      extra={<Space><Button onClick={props.onClose}>取消</Button><Tooltip title={blocked ? '口径与已有指标相同，请直接使用已有指标，或调整口径后保存' : undefined}><Button type="primary" disabled={!ready} onClick={save}>保存</Button></Tooltip></Space>}>
      {edit?.publishedAt && <Alert type="warning" showIcon style={{ marginBottom: 16 }} title={`保存后生成新版本 v${edit.version + 1}`}
        description={`${used ? `已有 ${used} 个方案引用本指标，继续按引用时的版本执行，不受本次修改影响。` : '修改名称或口径即生成新版本。'}${edit.level === 'hq' ? '总部下发指标修订后须重新复核，复核期间暂停新增引用。' : ''}`} />}
      <Form layout="vertical">
        {!edit && !counting && <Form.Item label="构建方式" style={{ marginBottom: 16 }}>
          <Segmented aria-label="构建方式" value={composite ? 'composite' : 'derive'} onChange={v => {
            setDef(v === 'composite' ? blankComposite() : blankDef()); setParamRefs({}); setBasedOn(undefined); setNameTouched(false);
          }} options={[{ value: 'derive', label: '指标组合' }, { value: 'composite', label: '公式计算' }]} />
        </Form.Item>}
        {picking && <BuilderIndicatorPicker catalog={catalog} purpose="source" onClose={() => setPicking(false)} onPick={chooseSource} />}
        {counting && countOf && <CountBuilder countOf={countOf} picking={countPicking} setPicking={setCountPicking}
          catalog={candidates.filter((r) => !(r.kind === 'custom' && lc.indicators.find((i) => i.id === r.id)?.def.source.countOf))}
          onPickBase={(row) => {
            const ci = row.kind === 'custom' ? lc.indicators.find(i => i.id === row.id) : undefined;
            const base = ci ? structuredClone(ci.def) : row.kind === 'common' ? commonDef(commonById(row.id)!, channel) : baseBuilderDef(row.id);
            setDef(withCount(base, { ...countOf, base: { kind: row.kind, id: row.id, name: ci?.name ?? row.displayName, unit: base.unitLabel, ...(ci ? { version: ci.version } : {}) } }));
            setParamRefs({ ...ci?.paramRefs });
            setCountPicking(false);
          }}
          onChange={(next) => setDef(withCount(def, next))} fixedKind={!!def.source.common} />}
        {counting && <>
          {nameBlock('④ 名称与适用范围')}
          <div className="builder-preview">
            <div className="builder-title">⑤ 口径全文（系统生成，请核对）<Space size={6} style={{ marginLeft: 8 }}><Tag variant="filled">{def.source.common?.name ?? '达标统计'}</Tag><Tag variant="filled">{def.unitLabel}</Tag></Space></div>
            <ConfigProvider componentDisabled={false}><DefView def={cleanDef} paramRefs={paramRefs} compact /></ConfigProvider>
          </div>
          {countOf?.base.id && countOf.value != null && dupAlerts()}
        </>}
        {composite && <>
          {(basedOn || def.source.common) && <Typography.Paragraph type="secondary">来源指标　{basedOn?.name ?? def.source.common?.name}{basedOn && ' · v' + basedOn.version}</Typography.Paragraph>}
          {commonById(def.source.common?.id)?.mode === 'complex' && <Typography.Paragraph><strong>原指标定义　</strong>{commonById(def.source.common?.id)?.combo}</Typography.Paragraph>}
          <Form.Item label="① 计算公式" required tooltip="指标写在方括号内，输入“[”即可联想选择；也可用下方按钮插入指标、符号与函数。统计谁、统计哪段时间不写在公式里，在方案引用处选择。">
            <FormulaEditor value={formula} onChange={(v) => setDef({ ...def, source: { ...def.source, formula: v } })} catalog={catalog} analysis={analysis} />
          </Form.Item>
          {Object.entries(def.source.formulaRefVersions ?? {}).some(([alias,v]) => {
            const ci = lc.indicators.find(i => i.id === def.source.formulaRefs?.[alias]);
            return ci && usableBy(ci,user) && ci.version !== v;
          }) && <Button size="small" onClick={() => setDef(prev => {
            const versions = { ...prev.source.formulaRefVersions };
            for (const alias of Object.keys(versions)) {
              const ci = lc.indicators.find(i => i.id === prev.source.formulaRefs?.[alias]);
              if (ci && usableBy(ci,user)) versions[alias] = ci.version;
            }
            return { ...prev, source:{ ...prev.source, formulaRefVersions:versions } };
          })}>引用组成指标的最新版本</Button>}
          <Form.Item label="② 代入试算（选填）">
            <div className="builder-block"><FormulaTrial analysis={analysis} /></div>
          </Form.Item>
          {nameBlock('③ 名称与适用范围')}
          <div className="builder-preview">
            <div className="builder-title">口径全文（系统生成，请核对）<Space size={6} style={{ marginLeft: 8 }}><Tag variant="filled">复合指标</Tag>{analysis.ok && <Tag variant="filled">{analysis.result === 'bool' ? '是否达标' : analysis.unit || '数值'}</Tag>}</Space></div>
            <ConfigProvider componentDisabled={false}><DefView def={cleanDef} compact /></ConfigProvider>
          </div>
          {analysis.ok && dupAlerts()}
        </>}
        {!composite && !counting && <>
          <Form.Item label="① 来源指标" required>
            <Flex wrap gap={8} align="center">
              {(basedOn || ind) && <strong>{basedOn?.name ?? def.source.common?.name ?? ind?.name}{basedOn && ' · v' + basedOn.version}</strong>}
              <Button icon={<SearchOutlined />} onClick={() => setPicking(true)}>{ind ? '更换指标' : '选取指标'}</Button>
            </Flex>
          </Form.Item>

          {builtIn.length > 0 && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: -8 }}>基础指标定义已限定：{builtIn.map((x) => `${x.dimension}为${x.values.join('、')}`).join('；')}。</Typography.Paragraph>}

          {ind && (dimCommon.length > 0 || dimRows.length > 0 || dimPool.length > 0 || ind.slices.some((x) => sliceKindOf(x.code) === 'own')) &&
            <Form.Item label="② 筛选条件（选填）" tooltip="在此限定的内容，方案引用后以指标为准，并自动显示在方案的“对象与范围”页；未限定的按方案的保单范围执行。">
              <div className="builder-block" id="builder-dims">
                <SourceEditor part="slices" channel={channel} catalog={catalog} value={def.source} onChange={source => setDef({ ...def, source })} />
                <ConditionList value={dimRows} onChange={rules.setRest} emptyText="" hideAdd
                  scope={{ dimensionIds: [...new Set([...dimCommon.map((d) => d.id), ...dimPool, ...dimRows.map(dimId)])], disabledDimensions: { ...DATE_DIMENSIONS, ...builtInDims } }} />
                {rules.rows}
                {basis && (
                  <Flex gap={8} align="center" style={{ marginTop: 6 }}>
                    <Tag variant="filled">业绩归属日期：{basis}</Tag>
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>归属日期由方案的业绩认定统一设置，建议移除</Typography.Text>
                    <Button size="small" type="link" style={{ padding: 0 }} onClick={() => setFilters(def.filters.filter((c) => dimId(c) !== BASIS_DIM))}>移除</Button>
                  </Flex>
                )}
                <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: dimRows.length || rules.rows ? 8 : 0 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{dimRows.length || rules.rows ? '继续添加：' : '添加：'}</Typography.Text>
                  {rules.chips}
                  {dimCommon.filter((d) => !usedDims.has(d.id) && !builtInDims[d.id]).map((d) => <Button key={d.id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addRow(d.id)}>{d.name}</Button>)}
                  <Select aria-label="其他维度" size="small" showSearch optionFilterProp="label" style={{ width: 150 }} popupMatchSelectWidth={false} placeholder="添加其他维度…" value={null}
                    options={poolGroups}
                    onChange={(id: string | null) => { if (id) addRow(id); }} />
                </Flex>
              </div>
            </Form.Item>}

          {ind && (!!paramsOfSource(def.source)?.length || !ind.retired || commonById(def.source.common?.id)?.mode === 'complex') &&
            <Form.Item label="③ 参数与阈值（选填）" tooltip="指标参数的阈值默认取指标库默认值，可按本方案改写；计入门槛为须同时满足的前置条件（且）。">
              <div className="builder-block">
                <SourceEditor part="params" channel={channel} catalog={catalog} value={def.source} onChange={source => setDef({ ...def, source })}
                  refs={{ options: refOptions, value: paramRefs, onChange: setParamRefs }} />
              </div>
            </Form.Item>}

          {(legacyConv.length > 0 || legacyDedupe) && <Form.Item label="原设置（折算 / 去重）">
            <div className="builder-block">
              <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginBottom: 6 }}>折算、去重已改在方案的“条件限制 · 保单约束”中设置。以下为本指标旧口径带入的设置，保留执行、可删除，不可新增。</Typography.Text>
              {legacyConv.map((c, i) => <Flex key={c.label + i} gap={8} align="center" wrap style={{ marginBottom: 4 }}>
                <Tag variant="filled">折算</Tag><span>{c.condition.length ? c.label : `其余按 ${Math.round(c.factor * 100)}% 计入`}</span>
                <Button size="small" type="text" aria-label="删除折算" icon={<DeleteOutlined />} onClick={() => setDef({ ...def, conversions: conv.filter((x) => x !== c) })} />
              </Flex>)}
              {legacyDedupe && <Flex gap={8} align="center" wrap>
                <Tag variant="filled">去重</Tag><span>{legacyDedupe}</span>
                <Button size="small" type="text" aria-label="删除去重" icon={<DeleteOutlined />} onClick={() => setDef({ ...def, dedupe: undefined, dedupeRule: undefined })} />
              </Flex>}
            </div>
          </Form.Item>}

          {nameBlock('④ 名称与适用范围')}

          <div className="builder-preview">
            <div className="builder-title">⑤ 口径全文（系统生成，请核对）<Space size={6} style={{ marginLeft: 8 }}><Tag variant="filled">{def.unitLabel}</Tag><DataStatusTag status={def.dataStatus} /></Space></div>
            <ConfigProvider componentDisabled={false}><DefView def={cleanDef} paramRefs={paramRefs} compact /></ConfigProvider>
          </div>
          {def.source.indicatorId && dupAlerts()}
        </>}
      </Form>
    </Drawer>
  );
}

/* ------------------------------------------------------------------ */
/* 方案录入：选择指标                                                   */
/* ------------------------------------------------------------------ */

export type Picked = { kind: 'custom'; ci: CustomIndicator } | { kind: 'base'; indicatorId: string } | { kind: 'common'; id: string };
const USE_TEXT: Record<MeasureUse['kind'], string> = { target: '方案目标', eligibility: '参与条件', reward: '奖励项' };
/** 常用指标是否适用于使用位置：方案目标只引用可汇总的指标 */
const commonFitsUse = (c: CommonIndicator, use?: MeasureUse['kind']) => use !== 'target' || (c.mode !== 'ratio' && c.mode !== 'formula' && c.unit !== '是/否' && !/比率|平均/.test(c.aggregateLabel) && fitsUse(c.objects[0], 'target'));

export function IndicatorPickModal(props: { open: boolean; initialSearch?: string; use?: MeasureUse['kind']; requiredUnit?: string; title?: string; /** 方案渠道：只列本渠道与不分渠道的指标 */ channel?: string; /** 方案制定机构：常用指标只列全国通用与本机构所属分公司的 */ orgId?: string; onClose: () => void; onPick: (p: Picked) => void; onCreate: (seed?: BuilderSeed) => void }) {
  const { lc, user, can } = useLC();
  const otherChannel = (x: CustomIndicator) => !!props.channel && props.channel !== '通用' && !!x.channel && x.channel !== props.channel;
  const hasUnit = (unit: string) => !props.requiredUnit || unit === props.requiredUnit;
  const custom = lc.indicators.filter(x => usableBy(x, user) && fitsUse(x.def.source.indicatorId, props.use) && !otherChannel(x) && hasUnit(x.def.unitLabel));
  const base = activeIndicators.filter(i => fitsUse(i.id, props.use) && hasUnit(i.unit));
  const common = commonForScheme(allCommonIndicators, { orgId: props.orgId ?? user.orgId, channel: props.channel }).filter(c => commonFitsUse(c, props.use) && hasUnit(c.unit));
  const canBuild = can('ind.build');
  const actions = (picked: Picked, seed: () => BuilderSeed, missing?: string) => <Space size={4}>
    <Tooltip title={missing ?? '按现有口径引用到方案'}>
      <Button size="small" type="primary" disabled={!!missing} onClick={() => props.onPick(picked)}>引用</Button>
    </Tooltip>
    {canBuild && <Tooltip title="调整口径后保存为新指标">
      <Button size="small" onClick={() => props.onCreate(seed())}>调整</Button>
    </Tooltip>}
  </Space>;
  const scopeHint = [props.channel && `已按本方案渠道（${channelDisplayName(props.channel)}）与制定机构列出`,
    props.use === 'target' && '方案目标只列可汇总的业绩、人力、客户类指标', props.requiredUnit === '元' && '仅显示金额指标（元）'].filter(Boolean).join('；');

  return <IndicatorSelectionDialog open={props.open} onClose={props.onClose} initialSearch={props.initialSearch}
    title={props.title ?? `选择指标${props.use ? ` · 用于${USE_TEXT[props.use]}` : ''}`}
    common={common} custom={custom} base={base} scopeHint={scopeHint} wideActions={canBuild}
    footerAction={<Space><Typography.Text type="secondary">没有合适的指标？</Typography.Text>{canBuild
      ? <Button type="primary" ghost icon={<PlusOutlined />} onClick={() => props.onCreate()}>新建指标</Button>
      : <Typography.Text type="secondary">请联系本机构具备指标构建权限的人员建立。</Typography.Text>}</Space>}
    commonAction={c => actions({ kind: 'common', id: c.id }, () => ({ def: commonDef(c, props.channel) }),
      c.mode === 'count' ? '设置判定指标后可引用' : c.mode === 'complex' ? '补全计算公式后可引用' : undefined)}
    customAction={ci => actions({ kind: 'custom', ci }, () => ({
      def: ci.def, paramRefs: ci.paramRefs, name: `${ci.name.slice(0, 36)}（调整）`, channel: ci.channel,
      copiedFrom: { id: ci.id, name: ci.name, version: ci.version },
    }))}
    baseAction={i => actions({ kind: 'base', indicatorId: i.id }, () => ({ def: baseBuilderDef(i.id) }),
      i.params?.length ? '设置指标参数后可引用' : undefined)} />;
}
