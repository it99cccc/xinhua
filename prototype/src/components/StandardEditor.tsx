/**
 * 奖励标准编辑（公共组件，奖励项区块 3）
 *
 * 区块顶部平铺奖励标准方式（页面标签见 utils/labels.ts STANDARD_MODES）：
 *   统一标准 / 区间分档 / 条件分档 / 名次排名 / 批准名单 / 奖金池，末尾“其他方式”下拉中为“组合计算”。
 * 已填写的其他方式保留在方案草稿中，切回时可恢复。
 * 每行奖励值统一使用 OutputInput（奖励值类型见 OUTPUT_TYPES）。
 */
import { useState } from 'react';
import { Alert, App, Button, Checkbox, Flex, Grid, Input, InputNumber, Modal, Popconfirm, Radio, Segmented, Select, Space, Switch, Table, Tooltip, Typography } from 'antd';
import { PlusOutlined, DeleteOutlined, ArrowUpOutlined, FilterOutlined } from '@ant-design/icons';
import type { BaseStandard, ConditionGroup, FieldRef, Range, RewardStandardDrafts, Standard, TierRow } from '@/types/scheme';
import { dimensions } from '@/mock/library';
import { fieldLabel, fieldUnit, groupText, outputText, rangeLabel, type MCtx } from '@/utils/describe';
import { groupConditionProblems } from '@/utils/checks';
import { ConditionBuilder, FieldPicker, newId, rewardConditionScope, useLocked } from './ConditionBuilder';
import { CONDITIONAL_PICK, OUTPUT_TYPES, POOL_CAP_ORDER, POOL_REMAINDER, STANDARD_MODES, TIER_METHODS, TIE_BREAKS, labelOf, rewardStandardControl, toOptions } from '@/utils/labels';
import { OutputInput, defaultOutput, outputTypeOptions } from './OutputInput';
import { ParamInput } from './common';
import FormulaWorkbench from './FormulaWorkbench';
import TierRateMatrix from './TierRateMatrix';
import { amountBasis, editTierOutput, updateTierBasis } from '@/utils/tierRates';
import { refreshSavedWorld } from '@/store/boot';

type PoolStandard = Extract<Standard, { mode: 'pool' }>;

function PoolEditor({ value, onChange, ctx }: { value: PoolStandard; onChange: (value: PoolStandard) => void; ctx: MCtx }) {
  const { modal } = App.useApp();
  const locked = useLocked();
  const { amountCap, maxSharePct } = value;
  const setAmountCap = (patch: Partial<NonNullable<PoolStandard['amountCap']>>) => {
    if (amountCap) onChange({ ...value, amountCap: { ...amountCap, ...patch } });
  };
  return (
    <Flex vertical gap={12}>
      <Flex gap={16} wrap>
        <Space><Typography.Text type="secondary">池总额</Typography.Text><ParamInput value={value.poolAmount} unit="元" onChange={(v) => onChange({ ...value, poolAmount: v })} /></Space>
        <Space><Typography.Text type="secondary">分配依据</Typography.Text><FieldPicker label="分配依据" value={value.shareBy} scope={{ measures: ctx.measures, groups: [] }} onChange={(f) => onChange({ ...value, shareBy: f })} /></Space>
      </Flex>
      <Flex gap={12} wrap align="center">
        <Space wrap><Typography.Text type="secondary">单个对象占比上限</Typography.Text>
          <InputNumber id="pool-share-percent" aria-label="单个对象占比上限" placeholder="不限" value={maxSharePct} suffix="%"
            onChange={(v) => onChange({ ...value, maxSharePct: v ?? undefined })} />
        </Space>
        {maxSharePct != null && <Select id="pool-share-remainder" aria-label="占比封顶后余额" style={{ width: 264, maxWidth: '100%' }}
          placeholder="占比封顶后余额如何处理" value={value.shareCapRemainder} options={POOL_REMAINDER}
          onChange={(shareCapRemainder) => onChange({ ...value, shareCapRemainder })} />}
      </Flex>
      {amountCap ? <>
        <Flex gap={12} wrap align="center">
          <Typography.Text type="secondary">指标金额上限</Typography.Text>
          <FieldPicker label="上限金额指标" value={amountCap.base} scope={{ measures: ctx.measures, requiredMeasureUnit: '元', groups: [] }}
            onChange={(base) => setAmountCap({ base })} />
          <span>×</span>
          <InputNumber id="pool-amount-percent" aria-label="指标金额上限比例" placeholder="填写比例" value={amountCap.percent} suffix="%"
            onChange={(percent) => setAmountCap({ percent })} />
        </Flex>
        <Flex gap={12} wrap align="center">
          <Typography.Text type="secondary">金额封顶后余额</Typography.Text>
          <Select id="pool-amount-remainder" aria-label="指标金额封顶后余额" style={{ width: 264, maxWidth: '100%' }} placeholder="选择处理方式"
            options={POOL_REMAINDER} value={amountCap.remainder} onChange={(remainder) => setAmountCap({ remainder })} />
          {!locked && <Button type="text" danger onClick={() => modal.confirm({ title: '移除指标金额上限？', content: '确认后将清除该上限和两项上限的处理顺序。',
            okText: '移除', cancelText: '取消', onOk: () => onChange({ ...value, amountCap: undefined, capOrder: undefined }) })}>移除指标金额上限</Button>}
        </Flex>
        {maxSharePct != null && <Flex gap={12} wrap align="center">
          <Typography.Text type="secondary">两项上限处理顺序</Typography.Text>
          <Select id="pool-cap-order" aria-label="两项上限处理顺序" options={POOL_CAP_ORDER} style={{ width: 264, maxWidth: '100%' }}
            placeholder="选择处理顺序" value={value.capOrder} onChange={(capOrder) => onChange({ ...value, capOrder })} />
        </Flex>}
      </> : !locked && <div><Button type="dashed" icon={<PlusOutlined />} onClick={() => onChange({ ...value, amountCap: { base: { kind: 'measure', measureId: '' }, percent: null } })}>按指标金额封顶</Button></div>}
    </Flex>
  );
}

/** 各奖励标准方式的说明与示例（名称统一取 STANDARD_MODES） */
const modeHelp: Record<Standard['mode'], { desc: string; example: string }> = {
  fixed: { desc: '满足条件后，按同一金额、比例、单价或差额补足标准计算', example: '如：上岗奖 300 元；每位合格新人奖 500 元' },
  tier: { desc: '同一指标落在不同区间，奖励随档位变化', example: '如：保费达 5 万奖 1,000 元，达 10 万按 4% 计奖' },
  conditional: { desc: '每档的条件可以不同，每一档各自计算奖励', example: '如：招到 1 人且团队达标补 1,500 元，招到 2 人且业绩达标补 5,000 元' },
  rank: { desc: '根据名次段确定奖励', example: '如：件数前 50 名 5,000 元；分赛道排名' },
  list: { desc: '名单与等级由外部评选或审批确定，按名单兑现', example: '如：评选结果；一事一议引进' },
  pool: { desc: '固定总额按指标占比分配给达标对象', example: '各家分公司按净增保费占比分配' },
  formula: { desc: '将指标、数值与原奖励标准组合计算，其他方式无法表达时使用', example: '如：两段业绩分别折算后相加；原标准加 300 元后不超过 2,200 元' },
};
const modeLabel = (mode: Standard['mode']) => labelOf(STANDARD_MODES, mode);

const blankStandard = (mode: Standard['mode']): Standard => {
  const first: FieldRef = { kind: 'measure', measureId: '' };
  switch (mode) {
    case 'fixed': return { mode, output: defaultOutput('amount') };
    case 'tier': return { mode, keys: [first], method: 'highest', rows: [{ id: newId('t'), ranges: [{ min: null, max: null, bounds: '[)' }], output: defaultOutput('amount') }] };
    case 'conditional': return { mode, pick: 'highest', rows: [{ id: newId('c'), label: '第1档', condition: { id: newId('g'), logic: 'and', items: [] }, output: defaultOutput('amount') }] };
    case 'rank': return { mode, sortBy: first, order: 'desc', tieBreak: '', rows: [{ id: newId('k'), from: 1, to: null, output: defaultOutput('amount') }] };
    case 'list': return { mode, importName: '', outputByLevel: [{ level: '', output: defaultOutput('amount') }] };
    case 'pool': return { mode, poolAmount: { kind: 'single', value: null }, shareBy: first };
    case 'formula': return { mode, expression: '' };
  }
};

/** 区间输入 */
function RangeInput({ value, onChange, keyRef, ctx, id, label }: {
  value: Range; onChange: (r: Range) => void; keyRef: FieldRef; ctx: MCtx; id: string; label: string;
}) {
  const dim = keyRef.kind === 'dimension' ? dimensions.find((d) => d.id === keyRef.dimensionId) : undefined;
  if (dim && (dim.valueType === 'enum' || dim.valueType === 'multiEnum')) {
    return <Select id={`${id}-min`} aria-label={`${label}取值`} mode={dim.options ? 'multiple' : 'tags'} size="small" style={{ minWidth: 150 }} value={value.values ?? []} options={dim.options ?? undefined} placeholder="取值" onChange={(v) => onChange({ ...value, values: v })} />;
  }
  return <NumericRangeInput value={value} onChange={onChange} unit={fieldUnit(keyRef, ctx)} id={id} label={label} />;
}

export function NumericRangeInput({ value, onChange, unit, id, label }: {
  value: Range; onChange: (range: Range) => void; unit?: string; id: string; label: string;
}) {
  return (
    <Space.Compact size="small">
      <Select id={`${id}-lower-edge`} aria-label={`${label}下限比较方式`} size="small" style={{ width: 54 }} value={value.bounds[0]} onChange={(b) => onChange({ ...value, bounds: `${b}${value.bounds[1]}` as Range['bounds'] })} options={[{ value: '[', label: '≥' }, { value: '(', label: '>' }]} />
      <InputNumber id={`${id}-min`} aria-label={`${label}下限`} size="small" style={{ width: 96 }} value={value.min} placeholder="不限" onChange={(v) => onChange({ ...value, min: v })} />
      <Select id={`${id}-upper-edge`} aria-label={`${label}上限比较方式`} size="small" style={{ width: 54 }} value={value.bounds[1]} onChange={(b) => onChange({ ...value, bounds: `${value.bounds[0]}${b}` as Range['bounds'] })} options={[{ value: ')', label: '<' }, { value: ']', label: '≤' }]} />
      <InputNumber id={`${id}-max`} aria-label={`${label}上限`} size="small" style={{ width: 96 }} value={value.max} placeholder="不限" onChange={(v) => onChange({ ...value, max: v })} suffix={unit && unit !== '是/否' ? unit : undefined} />
    </Space.Compact>
  );
}

/** 条件弹窗（档位前置条件、条件档） */
export function ConditionModal({ open, title, value, onClose, onSave, ctx, unavailable = false }: {
  open: boolean; title: string; value?: ConditionGroup; onClose: () => void;
  onSave: (g: ConditionGroup | undefined) => void; ctx: MCtx; unavailable?: boolean;
}) {
  const { message } = App.useApp();
  const locked = useLocked();
  const savedKey = JSON.stringify(value ?? null);
  const empty = (): ConditionGroup => ({ id: newId('g'), logic: 'and', items: [] });
  const [g, setG] = useState(() => value ?? empty());
  const [editingKey, setEditingKey] = useState(savedKey);
  const [wasOpen, setWasOpen] = useState(open);
  const loadSaved = () => {
    setG(value ?? empty());
    setEditingKey(savedKey);
  };
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) loadSaved();
  }
  const changed = savedKey !== editingKey;
  const save = () => {
    if (changed || locked || unavailable) return;
    if (ctx.scheme) {
      const latest = refreshSavedWorld().schemes.find(({ id }) => id === ctx.scheme?.id);
      if (latest !== ctx.scheme && JSON.stringify(latest) !== JSON.stringify(ctx.scheme)) {
        message.info('已同步方案的最新修改，请核对后再保存。');
        return;
      }
    }
    onSave(g.items.length ? g : undefined);
  };
  return (
    <Modal title={title} open={open} onCancel={onClose} width={860} onOk={save} okText="确定"
      okButtonProps={{ disabled: changed || locked || unavailable }}>
      {unavailable
        ? <Alert type="warning" showIcon title="此处已无法保存条件" description="规则所在的档位已删除，或已切换计算方式。当前填写仍可查看。" style={{ marginBottom: 12 }} />
        : changed && <Alert type="warning" showIcon title="此条件已有更新" style={{ marginBottom: 12 }}
          description={<>
            <div>下方保留本窗口的填写。请先核对已保存条件，再载入继续编辑。</div>
            <div style={{ overflowWrap: 'anywhere' }}>已保存条件　{value?.items.length ? groupText(value, ctx) : '无'}</div>
          </>}
          action={!locked && <Popconfirm title="载入已保存条件？" description="本窗口尚未保存的填写将被替换。" okText="载入" cancelText="取消" onConfirm={loadSaved}>
            <Button size="small">载入已保存条件</Button>
          </Popconfirm>} />}
      <ConditionBuilder value={g} onChange={setG} scope={rewardConditionScope(ctx)} showLabel />
    </Modal>
  );
}

function TierEditor({ s, onChange, ctx }: { s: Extract<Standard, { mode: 'tier' }>; onChange: (s: Extract<Standard, { mode: 'tier' }>) => void; ctx: MCtx }) {
  const [editPreId, setEditPreId] = useState<string | null>(null);
  const editPre = s.rows.find((row) => row.id === editPreId);
  const [replaceBasis, setReplaceBasis] = useState<{ index: number; next: FieldRef; keep: boolean } | null>(null);
  const [funding, setFunding] = useState<{ rowId: string; parts: NonNullable<TierRow['fundingSplit']> } | null>(null);
  const [showFunding, setShowFunding] = useState(s.rows.some((r) => r.fundingSplit?.length));
  const [showStepUp, setShowStepUp] = useState(s.rows.some((r) => r.stepUp));
  const canStepUp = s.method === 'highest' && s.rows.some((r) => r.output.type === 'amount');
  const stepUpOn = canStepUp && (showStepUp || s.rows.some((r) => r.stepUp));
  const keyUnit = fieldUnit(s.keys[0], ctx);
  const [openLimits, setOpenLimits] = useState(false);
  const [rateMatrix, setRateMatrix] = useState(false);
  const firstBasis = amountBasis(s.keys[0], ctx.measures);
  const hasLimits = s.rows.some((r) => r.recordLimit != null);
  const allowLimits = s.method === 'highest' && !!ctx.grain;
  const recordUnit = ctx.grain === 'unit' ? '个' : ctx.grain === 'subOrg' ? '家' : ctx.grain === 'event' ? '场' : ctx.grain === 'policy' ? '张' : '条';
  const limitTitle = ctx.grain === 'subOrg' ? '本档总机构数上限' : ctx.grain === 'event' ? '本档总场次上限' : '本档总记录数上限';
  const locked = useLocked();
  const setRow = (id: string, patch: Partial<TierRow>) => onChange({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const keyScope = { measures: ctx.measures, groups: ['保单', '人员', '组织', '活动'] as ('保单' | '人员' | '组织' | '活动')[] };

  const changeKey = (index: number, next: FieldRef, keep: boolean) => onChange({
    ...s,
    keys: s.keys.map((key, position) => position === index ? next : key),
    rows: s.rows.map(row => {
      const changed = index === 0 ? updateTierBasis(row, amountBasis(next, ctx.measures)) : row;
      return keep ? changed : { ...changed, ranges: row.ranges.map((range, position) => position === index ? { bounds: '[)' } : range) };
    }),
  });
  const requestKey = (index: number, next: FieldRef) => {
    const previous = s.keys[index];
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    const usesRanges = s.rows.some((row) => {
      const range = row.ranges[index];
      return range && (range.min != null || range.max != null || range.values?.length);
    });
    if (!usesRanges) { changeKey(index, next, true); return; }
    const previousUnit = fieldUnit(previous, ctx);
    const keep = !!previousUnit && previousUnit === fieldUnit(next, ctx)
      && s.rows.every((row) => !row.ranges[index]?.values?.length);
    setReplaceBasis({ index, next, keep });
  };

  const columns = [
    { title: '档', width: 44, render: (_: unknown, _r: TierRow, i: number) => <b>{i + 1}</b> },
    ...s.keys.map((k, ki) => ({
      title: <span>{fieldLabel(k, ctx)}</span>, width: 330,
      render: (_: unknown, r: TierRow, i: number) => <RangeInput value={r.ranges[ki] ?? { bounds: '[)' }} keyRef={k} ctx={ctx}
        id={rewardStandardControl.tier(r.id, ki)} label={`第 ${i + 1} 档${s.keys.length > 1 ? `第 ${ki + 1} 个分档依据` : ''}`}
        onChange={(nr) => setRow(r.id, { ranges: s.keys.map((_k, j) => (j === ki ? nr : r.ranges[j] ?? { bounds: '[)' })) })} />,
    })),
    {
      title: <Tooltip title="本档附加条件，如“已满足参与条件”“新人”；未设置时仅按区间判断。">本档前置条件</Tooltip>, width: 180,
      render: (_: unknown, r: TierRow) => (
        <Button size="small" type={r.precondition ? 'default' : 'dashed'} icon={<FilterOutlined />} danger={groupConditionProblems(r.precondition, ctx).length > 0} disabled={locked} onClick={() => setEditPreId(r.id)} style={{ maxWidth: 170 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.precondition ? r.precondition.label || groupText(r.precondition, ctx) : '无'}</span>
        </Button>
      ),
    },
    { title: '奖励值', render: (_: unknown, row: TierRow) => <OutputInput compact value={row.output} measures={ctx.measures}
      onChange={output => setRow(row.id, editTierOutput(row, output, firstBasis))} /> },
    ...(hasLimits || (allowLimits && openLimits) ? [{
      title: limitTitle,
      width: 132,
      render: (_: unknown, r: TierRow, i: number) => <InputNumber
        aria-label={`第 ${i + 1} 档${limitTitle}`} min={1} precision={0} size="small"
        disabled={locked} value={r.recordLimit} placeholder="不限" suffix={recordUnit}
        onChange={(value: number | null) => setRow(r.id, { recordLimit: value ?? undefined })}
      />,
    }] : []),
    ...(stepUpOn ? [{
      title: <Tooltip title="本档金额 = 本档奖励金额 + 取整（(分档值 − 本档下限) ÷ 每满数）× 加奖金额；达到下一档时按下一档计算。仅奖励值为定额时适用。">档内递增</Tooltip>, width: 300,
      render: (_: unknown, r: TierRow, i: number) => {
        if (r.output.type !== 'amount') return <Typography.Text type="secondary">—</Typography.Text>;
        const setStep = (patch: Partial<NonNullable<TierRow['stepUp']>>) => {
          const next = { size: r.stepUp?.size ?? null, add: r.stepUp?.add ?? null, ...patch };
          setRow(r.id, { stepUp: next.size == null && next.add == null ? undefined : next });
        };
        const below = s.rows.slice(i + 1).filter((x) => x.output.type === 'amount');
        return <Space size={4} wrap>
          <span>每满</span>
          <InputNumber aria-label={`第 ${i + 1} 档档内递增每满`} size="small" style={{ width: 104 }} min={0} value={r.stepUp?.size} placeholder="不设" suffix={keyUnit || undefined}
            onChange={(v) => setStep({ size: v })} />
          <span>加</span>
          <InputNumber aria-label={`第 ${i + 1} 档档内递增加奖金额`} size="small" style={{ width: 104 }} value={r.stepUp?.add} placeholder="金额" suffix="元"
            onChange={(v) => setStep({ add: v })} />
          {r.stepUp && !locked && below.length > 0 && <Button size="small" type="link" style={{ padding: 0 }}
            onClick={() => onChange({ ...s, rows: s.rows.map((x, k) => k > i && x.output.type === 'amount' ? { ...x, stepUp: { ...r.stepUp! } } : x) })}>应用到以下各档</Button>}
        </Space>;
      },
    }] : []),
    ...(showFunding ? [{
      title: <Tooltip title="同一档位由总公司、分公司分别承担的部分（用于预算与费效分摊）">出资拆分</Tooltip>, width: 160,
      render: (_: unknown, r: TierRow) => (
        <Space orientation="vertical" size={1}>
          {r.fundingSplit?.map((part, index) => <Tooltip key={index} title={`${part.source} ${outputText(part.part, ctx)}`}><Typography.Text style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{part.source} {part.part.type === 'rate' && part.part.value.kind === 'single' && part.part.value.value != null ? `${+(part.part.value.value * 100).toFixed(4)}%` : outputText(part.part, ctx)}</Typography.Text></Tooltip>)}
          {!locked && <Button size="small" type="link" onClick={() => setFunding({ rowId: r.id, parts: structuredClone(r.fundingSplit ?? []) })}>
            {r.fundingSplit?.length ? '编辑出资' : '设置出资'}
          </Button>}
        </Space>
      ),
    }] : []),
    ...(locked ? [] : [{
      title: '', width: 70, render: (_: unknown, r: TierRow, i: number) => (
        <Space size={0}>
          <Button size="small" type="text" aria-label="上移" icon={<ArrowUpOutlined />} disabled={i === 0} onClick={() => { const rows = [...s.rows]; [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; onChange({ ...s, rows }); }} />
          <Button size="small" type="text" aria-label="删除档位" icon={<DeleteOutlined />} onClick={() => onChange({ ...s, rows: s.rows.filter((x) => x.id !== r.id) })} />
        </Space>
      ),
    }]),
  ];

  return (
    <div>
      <Flex gap={16} wrap align="center" style={{ marginBottom: 10 }}>
        <Space wrap className="tier-basis-fields">
          <Typography.Text type="secondary">分档依据</Typography.Text>
          {s.keys.map((k, i) => (
            <Space.Compact key={i}>
              <FieldPicker label={i ? '第二分档依据' : '分档依据'} width={210} value={k} scope={keyScope}
                onChange={(f) => requestKey(i, f)} onTakeChange={(f) => changeKey(i, f, true)} />
              {i > 0 && !locked && <Button aria-label="移除第二分档依据" icon={<DeleteOutlined />} onClick={() => onChange({ ...s, keys: s.keys.slice(0, 1), rows: s.rows.map((r) => ({ ...r, ranges: r.ranges.slice(0, 1) })) })} />}
            </Space.Compact>
          ))}
          {s.keys.length < 2 && !locked && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => onChange({ ...s, keys: [...s.keys, { kind: 'measure', measureId: '' }], rows: s.rows.map((r) => ({ ...r, ranges: [...r.ranges, { bounds: '[)' }] })) })}>添加第二分档依据</Button>}
        </Space>
        <Space wrap className="tier-method-fields">
          <Typography.Text type="secondary">累计方式</Typography.Text>
          <Segmented aria-label="累计方式" value={s.method} onChange={(v) => onChange({ ...s, method: v as typeof s.method })}
            options={TIER_METHODS.map((x) => ({ value: x.value, label: <Tooltip title={x.tip}>{x.label}</Tooltip> }))} />
          {s.method === 'everyStep' && <InputNumber addonBefore="每满" style={{ width: 170 }} value={s.step?.size} onChange={(v) => onChange({ ...s, step: { size: v ?? 0 } })} suffix={fieldUnit(s.keys[0], ctx)} />}
        </Space>
        {!locked && s.rows.some(row => row.output.type === 'rate') &&
          <Button size="small" onClick={() => setRateMatrix(true)}>按机构设置各档比例</Button>}
        {allowLimits && !locked && !hasLimits && <Button type="link" size="small" onClick={() => setOpenLimits(!openLimits)}>
          {openLimits ? '收起档位上限' : '设置各档数量上限'}
        </Button>}
        {canStepUp && (!locked || stepUpOn) && <Tooltip title="定额档位可设“每满 N 加 M”：在本档金额基础上，分档值每超过本档下限 N，增加 M。">
          <Space><Switch size="small" aria-label="档内递增" checked={stepUpOn} disabled={locked}
            onChange={(on) => { setShowStepUp(on); if (!on && s.rows.some((r) => r.stepUp)) onChange({ ...s, rows: s.rows.map(({ stepUp: _drop, ...r }) => r) }); }} />
          <Typography.Text type="secondary">档内递增</Typography.Text></Space>
        </Tooltip>}
        {(!locked || showFunding) && <Space><Switch size="small" checked={showFunding} onChange={setShowFunding} /><Typography.Text type="secondary">出资拆分</Typography.Text></Space>}
      </Flex>
      <Table size="small" rowKey="id" pagination={false} dataSource={s.rows} columns={columns as never} scroll={{ x: 'max-content' }} />
      {rateMatrix && <TierRateMatrix rows={s.rows} scheme={ctx.scheme} readonly={locked}
        ranges={Object.fromEntries(s.rows.map(row => [row.id, row.ranges.map((range,i) => s.keys[i] ? rangeLabel(range,s.keys[i],ctx) : '').filter(Boolean).join(' / ')]))} onClose={() => setRateMatrix(false)} onSave={rows => onChange({ ...s, rows })} />}
      {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 8 }} onClick={() => onChange({ ...s, rows: [...s.rows, updateTierBasis({ id: newId('t'), ranges: s.keys.map((_k, ki) => {
        // 有上一档数值上限时，沿用边界值并互补开闭，避免默认重叠。
        const prev = s.rows[s.rows.length - 1]?.ranges[ki];
        const min = prev && !prev.values ? prev.max ?? null : null;
        return { min, max: null, bounds: min !== null && prev?.bounds[1] === ']' ? '()' : '[)' };
      }), output: defaultOutput(s.rows[s.rows.length - 1]?.output.type ?? 'amount') }, firstBasis)] })}>添加档位</Button>}
      <ConditionModal open={editPreId !== null} title={editPre ? `第 ${s.rows.indexOf(editPre) + 1} 档前置条件` : '档位前置条件'}
        value={editPre?.precondition} ctx={ctx} unavailable={!editPre}
        onClose={() => setEditPreId(null)} onSave={(g) => { if (editPre) setRow(editPre.id, { precondition: g }); setEditPreId(null); }} />
      <Modal open={!!replaceBasis} title="调整分档依据" onCancel={() => setReplaceBasis(null)}
        okText={replaceBasis?.keep ? '保留区间并更换' : '更换并清空本列'}
        onOk={() => { if (replaceBasis) changeKey(replaceBasis.index, replaceBasis.next, replaceBasis.keep); setReplaceBasis(null); }}>
        {replaceBasis?.keep
          ? '前后单位一致。可保留原区间，请按新口径核对各档门槛。'
          : '两种口径的取值无法直接沿用。更换时会清空这一列的区间，其他列和各档奖励保留。'}
      </Modal>
      <Modal open={!!funding} title={`出资拆分：第 ${s.rows.findIndex((r) => r.id === funding?.rowId) + 1} 档`} width={680} okText="保留出资拆分" onCancel={() => setFunding(null)}
        okButtonProps={{ disabled: funding?.parts.some((entry) => !entry.source.trim()) }}
        onOk={() => {
          if (funding) setRow(funding.rowId, { fundingSplit: funding.parts.length ? funding.parts : undefined });
          setFunding(null);
        }}>
        <Typography.Paragraph type="secondary">按档位登记承担金额或比例。拆分用于确认资金来源，本档奖励金额仍以奖励值列为准。</Typography.Paragraph>
        {funding?.parts.map((entry, index) => <Space key={index} wrap style={{ marginBottom: 8 }}>
          <Input aria-label={`第${index + 1}个出资方`} placeholder="如总公司、分公司" style={{ width: 155 }} value={entry.source}
            onChange={(event) => setFunding({ ...funding, parts: funding.parts.map((part, i) => i === index ? { ...part, source: event.target.value } : part) })} />
          <Select<'amount' | 'rate'> aria-label={`第${index + 1}方承担方式`} style={{ width: 124 }}
            value={entry.part.type === 'amount' || entry.part.type === 'rate' ? entry.part.type : undefined}
            options={[{ value: 'amount', label: '承担金额' }, { value: 'rate', label: '基数乘比例' }]}
            onChange={(type: 'amount' | 'rate') => setFunding({ ...funding, parts: funding.parts.map((part, i) => i === index ? { ...part, part: defaultOutput(type) } : part) })} />
          <OutputInput compact hideType value={entry.part} measures={ctx.measures}
            onChange={(part) => setFunding({ ...funding, parts: funding.parts.map((previous, i) => i === index ? { ...previous, part } : previous) })} />
          <Button type="text" aria-label={`移除第${index + 1}个出资方`} icon={<DeleteOutlined />}
            onClick={() => setFunding({ ...funding, parts: funding.parts.filter((_, i) => i !== index) })} />
        </Space>)}
        {funding && <Button size="small" type="dashed" onClick={() => setFunding({ ...funding, parts: [...funding.parts, { source: '', part: defaultOutput('amount') }] })}>添加出资方</Button>}
      </Modal>
    </div>
  );
}

function ConditionalEditor({ s, onChange, ctx }: { s: Extract<Standard, { mode: 'conditional' }>; onChange: (s: Extract<Standard, { mode: 'conditional' }>) => void; ctx: MCtx }) {
  const [edit, setEdit] = useState<string | null>(null);
  const row = s.rows.find((r) => r.id === edit);
  const locked = useLocked();
  return (
    <div>
      <Space style={{ marginBottom: 10 }}>
        <Typography.Text type="secondary">同时满足多档时</Typography.Text>
        <Segmented aria-label="叠加规则" value={s.pick} onChange={(v) => onChange({ ...s, pick: v as 'highest' | 'all' })} options={toOptions(CONDITIONAL_PICK)} />
      </Space>
      <Table size="small" rowKey="id" pagination={false} dataSource={s.rows} columns={[
        { title: '档', width: 44, render: (_v, _r, i) => <b>{i + 1}</b> },
        { title: '档位名称', width: 200, render: (_v, r) => <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 3 }} value={r.label} onChange={(e) => onChange({ ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, label: e.target.value } : x)) })} /> },
        { title: '条件', render: (_v, r) => <Button size="small" type={r.condition.items.length ? 'default' : 'dashed'} danger={groupConditionProblems(r.condition, ctx, true).length > 0} icon={<FilterOutlined />} onClick={() => setEdit(r.id)} className="tier-cond-btn">{r.condition.items.length ? groupText(r.condition, ctx) : '设置条件'}</Button> },
        { title: '奖励值', width: 300, render: (_v, r) => <OutputInput compact value={r.output} measures={ctx.measures} onChange={(o) => onChange({ ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, output: o } : x)) })} /> },
        ...(locked ? [] : [{ title: '', width: 40, render: (_v: unknown, r: (typeof s.rows)[number]) => <Button size="small" type="text" aria-label="删除档位" icon={<DeleteOutlined />} onClick={() => onChange({ ...s, rows: s.rows.filter((x) => x.id !== r.id) })} /> }]),
      ]} />
      {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 8 }} onClick={() => onChange({ ...s, rows: [...s.rows, { id: newId('c'), label: `第${s.rows.length + 1}档`, condition: { id: newId('g'), logic: 'and', items: [] }, output: defaultOutput('amount') }] })}>添加档位</Button>}
      <ConditionModal open={edit !== null} title={row ? `条件：${row.label}` : '档位条件'} value={row?.condition} ctx={ctx} unavailable={!row} onClose={() => setEdit(null)}
        onSave={(g) => { onChange({ ...s, rows: s.rows.map((x) => (x.id === edit ? { ...x, condition: g ?? { id: newId('g'), logic: 'and', items: [] } } : x)) }); setEdit(null); }} />
    </div>
  );
}

function RankEditor({ s, onChange, ctx }: { s: Extract<Standard, { mode: 'rank' }>; onChange: (s: Extract<Standard, { mode: 'rank' }>) => void; ctx: MCtx }) {
  const locked = useLocked();
  const verified = s.verifiedRank ?? { listName: '', orderRule: '' };
  const reportUnit = verified.reportUnit ?? { enabled: false, identifier: '' };
  const tracks = verified.tracks ?? { enabled: false, field: '', names: [] };
  return (
    <div>
      <Flex gap={8} align="center" wrap style={{ marginBottom: 10 }}>
        <Typography.Text type="secondary">名次来源</Typography.Text>
        <Segmented<"metric" | "verifiedList"> aria-label="名次来源" value={s.rankSource ?? 'metric'} options={[
          { value: 'metric', label: '按指标排名' },
          { value: 'verifiedList', label: '按核定名次清单' },
        ]} onChange={(rankSource) => onChange({ ...s, rankSource })} />
      </Flex>
      {s.rankSource === 'verifiedList' ? (
        <Flex vertical gap={8} style={{ marginBottom: 12 }}>
          <Input aria-label="名次清单名称" placeholder="名次清单名称" value={verified.listName} maxLength={100}
            onChange={(e) => onChange({ ...s, verifiedRank: { ...verified, listName: e.target.value } })} />
          <Input.TextArea aria-label="排序口径" placeholder="排序口径，按发文记录" value={verified.orderRule} maxLength={300} autoSize={{ minRows: 2 }}
            onChange={(e) => onChange({ ...s, verifiedRank: { ...verified, orderRule: e.target.value } })} />
          <Checkbox checked={reportUnit.enabled}
            onChange={(event) => onChange({ ...s, verifiedRank: { ...verified, reportUnit: { ...reportUnit, enabled: event.target.checked } } })}>
            按报送对象计奖
          </Checkbox>
          {reportUnit.enabled && <label>清单中的计奖对象标识
            <Input value={reportUnit.identifier} placeholder="如战队编号" onChange={(event) =>
              onChange({ ...s, verifiedRank: { ...verified, reportUnit: { ...reportUnit, identifier: event.target.value } } })} />
          </label>}
          <Checkbox checked={tracks.enabled}
            onChange={(event) => onChange({ ...s, verifiedRank: { ...verified, tracks: { ...tracks, enabled: event.target.checked } } })}>
            各赛道分别套用名次档位
          </Checkbox>
          {tracks.enabled && <Flex gap={10} wrap>
            <label style={{ flex: '1 1 220px' }}>清单中的赛道字段
              <Input value={tracks.field} onChange={(event) =>
                onChange({ ...s, verifiedRank: { ...verified, tracks: { ...tracks, field: event.target.value } } })} />
            </label>
            <div style={{ flex: '1 1 220px' }}>
              <Typography.Text>适用赛道（选填）</Typography.Text>
              <Select aria-label="适用赛道" mode="tags" style={{ width: '100%' }} value={tracks.names} placeholder="输入赛道名称后回车"
                onChange={(names: string[]) => onChange({ ...s, verifiedRank: { ...verified, tracks: {
                  ...tracks, names: [...new Set(names.map((name) => name.trim()).filter(Boolean))],
                } } })} />
            </div>
          </Flex>}
          <Typography.Text type="secondary">兑现前须提供核定名次，系统不会根据排序说明生成名次。</Typography.Text>
        </Flex>
      ) : <Flex gap={12} wrap style={{ marginBottom: 10 }}>
        <Space><Typography.Text type="secondary">排名依据</Typography.Text><FieldPicker label="排名依据" value={s.sortBy} scope={{ measures: ctx.measures, groups: [] }} onChange={(f) => onChange({ ...s, sortBy: f })} /></Space>
        <Segmented value={s.order} onChange={(v) => onChange({ ...s, order: v as 'desc' | 'asc' })} options={[{ value: 'desc', label: '从高到低' }, { value: 'asc', label: '从低到高' }]} />
        <Space><Typography.Text type="secondary">分赛道</Typography.Text><Select allowClear style={{ width: 180 }} placeholder="不分赛道" value={s.groupBy} onChange={(v) => onChange({ ...s, groupBy: v })} options={dimensions.filter((d) => d.group === '组织' || d.id === 'D05-04').map((d) => ({ value: d.id, label: d.name }))} /></Space>
        <Space><Typography.Text type="secondary">并列处理</Typography.Text><Select aria-label="并列处理" style={{ width: 260 }} placeholder="选择并列名次的处理方式" value={s.tieBreak || undefined} popupMatchSelectWidth={false}
          options={[...TIE_BREAKS.map((x) => ({ value: x as string, label: x as string })), ...(s.tieBreak && !(TIE_BREAKS as readonly string[]).includes(s.tieBreak) ? [{ value: s.tieBreak, label: `${s.tieBreak}（原填写）` }] : [])]}
          onChange={(v) => onChange({ ...s, tieBreak: v })} /></Space>
      </Flex>}
      <Table size="small" rowKey="id" pagination={false} dataSource={s.rows} columns={[
        { title: '名次段', width: 280, render: (_v, r, i) => (
          <Space size={4}>
            第<InputNumber id={`${rewardStandardControl.rank(r.id)}-from`} aria-label={`第 ${i + 1} 行起始名次`} size="small" min={1} style={{ width: 70 }} value={r.from} onChange={(v) => onChange({ ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, from: v ?? 1 } : x)) })} />
            至<InputNumber id={`${rewardStandardControl.rank(r.id)}-to`} aria-label={`第 ${i + 1} 行截止名次`} size="small" style={{ width: 70 }} value={r.to} placeholder="以后" onChange={(v) => onChange({ ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, to: v } : x)) })} />
            <Radio.Group aria-label={`第 ${i + 1} 行名次单位`} size="small" value={!!r.byPercent} onChange={(e) => onChange({ ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, byPercent: e.target.value } : x)) })} optionType="button" options={[{ value: false, label: '名' }, { value: true, label: '%' }]} />
          </Space>
        ) },
        { title: '奖励值', render: (_v, r) => <OutputInput compact value={r.output} measures={ctx.measures} onChange={(o) => onChange({ ...s, rows: s.rows.map((x) => (x.id === r.id ? { ...x, output: o } : x)) })} /> },
        ...(locked ? [] : [{ title: '', width: 40, render: (_v: unknown, r: (typeof s.rows)[number]) => <Button size="small" type="text" aria-label="删除名次段" icon={<DeleteOutlined />} onClick={() => onChange({ ...s, rows: s.rows.filter((x) => x.id !== r.id) })} /> }]),
      ]} />
      {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 8 }} onClick={() => onChange({ ...s, rows: [...s.rows, { id: newId('k'), from: (s.rows[s.rows.length - 1]?.to ?? 0) + 1, to: null, output: defaultOutput('amount') }] })}>添加名次段</Button>}
    </div>
  );
}


function BaseFields({ value, onChange, ctx, rateInput }: {
  rateInput?: React.ReactNode;
  value: BaseStandard; onChange: (s: BaseStandard) => void; ctx: MCtx;
}) {
  const locked = useLocked();
  const commonTypes = toOptions(OUTPUT_TYPES.filter((x) => x.value === 'amount' || x.value === 'rate' || x.value === 'unitPrice'));
  const isCommon = value.mode === 'fixed' && commonTypes.some((type) => type.value === value.output.type);
  return (
    <div style={{ marginTop: 14 }}>
      {value.mode === 'fixed' && <>
        <Space wrap size={10} style={{ marginBottom: 10 }}>
          <Typography.Text type="secondary">奖励值类型</Typography.Text>
          <Radio.Group aria-label="奖励值类型" value={isCommon ? value.output.type : undefined}
            options={commonTypes} optionType="button" onChange={(e) => onChange({ ...value, output: defaultOutput(e.target.value) })} />
          <Select aria-label="其他奖励值类型" placeholder="其他奖励值类型" style={{ width: 150 }}
            value={isCommon ? undefined : value.output.type}
            options={outputTypeOptions.filter((type) => !commonTypes.some((item) => item.value === type.value))}
            onChange={(type) => onChange({ ...value, output: defaultOutput(type as typeof value.output.type) })} />
        </Space>
        <div><OutputInput hideType rateInput={rateInput} value={value.output} measures={ctx.measures} onChange={(o) => onChange({ ...value, output: o })} /></div>
      </>}
        {value.mode === 'tier' && <TierEditor s={value} onChange={onChange} ctx={ctx} />}
        {value.mode === 'conditional' && <ConditionalEditor s={value} onChange={onChange} ctx={ctx} />}
        {value.mode === 'rank' && <RankEditor s={value} onChange={onChange} ctx={ctx} />}
        {value.mode === 'list' && (
          <div>
            <Flex align="center" gap={8} wrap style={{ marginBottom: 8 }}>
              <Typography.Text type="secondary">批准名单名称</Typography.Text>
              <Input aria-label="批准名单名称" style={{ width: 'min(300px, 100%)' }} placeholder="填写批准名单名称" value={value.importName}
                onChange={(e) => onChange({ ...value, importName: e.target.value })} />
            </Flex>
            <Table size="small" rowKey="level" pagination={false} dataSource={value.outputByLevel} columns={[
              { title: '等级', width: 160, render: (_v, r, i) => <Input size="small" value={r.level} onChange={(e) => onChange({ ...value, outputByLevel: value.outputByLevel.map((x, k) => (k === i ? { ...x, level: e.target.value } : x)) })} /> },
              { title: '奖励值', render: (_v, r, i) => <OutputInput compact value={r.output} measures={ctx.measures} onChange={(o) => onChange({ ...value, outputByLevel: value.outputByLevel.map((x, k) => (k === i ? { ...x, output: o } : x)) })} /> },
              ...(locked ? [] : [{ title: '', width: 40, render: (_v: unknown, _r: unknown, i: number) => <Button size="small" type="text" aria-label="删除等级" icon={<DeleteOutlined />} onClick={() => onChange({ ...value, outputByLevel: value.outputByLevel.filter((_x, k) => k !== i) })} /> }]),
            ]} />
            {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 8 }} onClick={() => onChange({ ...value, outputByLevel: [...value.outputByLevel, { level: `等级${value.outputByLevel.length + 1}`, output: defaultOutput('amount') }] })}>添加等级</Button>}
          </div>
        )}
        {value.mode === 'pool' && <PoolEditor value={value} onChange={onChange} ctx={ctx} />}

    </div>
  );
}

/** 是否已有档位或数值（忽略内部 id）：与同方式的空白标准不同即视为已填写 */
const strip = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v));
const hasContent = (s: Standard) => strip(s) !== strip(blankStandard(s.mode));

export function StandardEditor({ value, drafts, onChange, onSwitch, ctx, readonly, rateInput }: {
  rateInput?: React.ReactNode;
  value: Standard; drafts?: RewardStandardDrafts; onChange: (s: Standard) => void;
  onSwitch: (s: Standard, keepCurrent: boolean) => void; ctx: MCtx; readonly?: boolean;
}) {
  const [pending, setPending] = useState<Standard['mode'] | null>(null);
  const narrow = Grid.useBreakpoint().sm === false && __ONE_PAGE__;
  const base = value.mode === 'formula' ? value.baseStandard : undefined;
  const remembered = (mode: Standard['mode']) => drafts?.[mode] ?? (base?.mode === mode ? base : undefined);
  const request = (mode: Standard['mode']) => {
    if (readonly || mode === value.mode) return;
    if (hasContent(value) || remembered(mode)) setPending(mode);
    else onSwitch(blankStandard(mode), false);
  };
  const modeOptions = toOptions(STANDARD_MODES).map(option => (
    ctx.reward?.rateSource && value.mode === 'fixed' && value.output.type === 'rate' && option.value === 'fixed'
      ? { ...option, label: '关联比例' }
      : option
  ));
  const help = modeHelp[value.mode];
  // 更换为组合计算时，可保留当前设置作为“原奖励标准”参与组合
  const restore = pending ? remembered(pending) : undefined;
  const canKeepAsBase = pending === 'formula' && value.mode !== 'formula' && !restore;
  const restoringSeparateStandard = pending && base?.mode === pending && drafts?.[pending];
  const restoreText = restoringSeparateStandard ? `将恢复上次单独填写的${modeLabel(restoringSeparateStandard.mode)}。`
    : restore?.mode === 'formula' && restore.baseStandard ? '将恢复已保存的公式及其引用的原奖励标准。'
    : restore ? '将恢复该方式保存的设置。' : '将打开该方式的编辑表单。';

  return (
    <div>
      <Flex wrap align="center" gap={8} role="group" aria-label="奖励标准方式">
        {narrow ? <Select aria-label="奖励标准方式" disabled={readonly} value={value.mode} options={modeOptions}
          style={{ width: 'min(100%, 210px)' }} onChange={request} /> : <>
          <Segmented<Standard['mode'] | ''> disabled={readonly} value={value.mode === 'formula' ? '' : value.mode}
            options={modeOptions.filter(option => option.value !== 'formula')} onChange={(mode) => { if (mode) request(mode); }} />
          <Select aria-label="其他方式" disabled={readonly} placeholder="其他方式" style={{ width: 130 }} value={value.mode === 'formula' ? 'formula' : undefined}
            options={modeOptions.filter(option => option.value === 'formula')} onChange={request} />
        </>}
      </Flex>
      {!readonly && !rateInput && <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '6px 0 0' }}>{help.desc}</Typography.Paragraph>}
      {value.mode === 'formula'
        ? <div style={{ marginTop: 12 }}><FormulaWorkbench value={value} ctx={ctx} onChange={onChange} readonly={readonly}
            renderBase={(b, update) => <BaseFields value={b} onChange={update} ctx={ctx} />} /></div>
        : <BaseFields value={value} onChange={onChange} ctx={ctx} rateInput={rateInput} />}
      <Modal open={pending !== null} title="更换奖励标准方式" onCancel={() => setPending(null)}
        footer={[
          <Button key="cancel" onClick={() => setPending(null)}>取消</Button>,
          ...(canKeepAsBase ? [<Button key="keep" onClick={() => {
            onSwitch({ mode: 'formula', expression: '', tree: { kind: 'base' }, baseStandard: structuredClone(value as BaseStandard) }, true);
            setPending(null);
          }}>保留当前设置作为原奖励标准</Button>] : []),
          <Button key="ok" type="primary" onClick={() => {
            if (pending) onSwitch(restore ?? blankStandard(pending), hasContent(value));
            setPending(null);
          }}>{restore ? '切换并恢复' : canKeepAsBase ? '使用空白组合' : '切换方式'}</Button>,
        ]}>
        {pending && <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
          {modeLabel(value.mode)} → {modeLabel(pending)}
        </Typography.Paragraph>}
        {pending && <Typography.Paragraph>
          {restoreText}{hasContent(value) ? '当前填写会保留在草稿中，切回时可恢复。' : ''}
        </Typography.Paragraph>}
      </Modal>
    </div>
  );
}
