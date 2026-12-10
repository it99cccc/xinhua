import { blankGroupStep, groupTarget, inheritedGroupRule } from '@/utils/groupInclusion';
import { useId } from 'react';
import { App, AutoComplete, Button, Card, Checkbox, Dropdown, Flex, Input, InputNumber, Select, Typography } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { Measure, RecordProcessingSpec, RecordStep, RewardItem, Scheme } from '@/types/scheme';
import { measureName, recordProcessingLines, rewardMeasurePeriodText, scopeLabelFor } from '@/utils/describe';
import { DISTINCT_FIELDS, GROUP_FIELDS, isDirectGroupKey, isPersonKey, RECORD_STEP_LABELS, usesResultList } from '@/utils/recordProcessing';
import { DEDUPE_KEYS, DEDUPE_SCOPES } from '@/utils/caliberRules';
import { paramsOfSource } from '@/mock/library';
import { useMeasureHub } from './MeasureHub';
import { newId } from './ConditionBuilder';

const libraryChoice = '__record_qualification_library__';

const blankStep = {
  dedupe: (): RecordStep => ({ id: newId('record'), kind: 'dedupe', key: '', orderBy: '', tieBreak: '' }),
  countGroup: (): RecordStep => ({ id: newId('record'), kind: 'countGroup', groupKey: '', distinctKey: 'personId', min: null }),
  exclude: (): RecordStep => ({ id: newId('record'), kind: 'exclude', key: '', listName: '' }),
};

function FieldChoice({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (key: string) => void;
}) {
  const id = useId();
  const known = options.find((option) => option.value === value || option.label === value);
  const choices = value && !known ? [...options, { value, label: value + '（原登记）' }] : options;
  return <div style={{ flex: '1 1 170px' }}>
    <label htmlFor={id}>{label}</label>
    <Select id={id} style={{ width: '100%' }} placeholder="请选择" value={known?.value ?? (value || undefined)}
      options={choices} onChange={onChange} />
  </div>;
}

type NumericParamChange = (id: string, key: string, value: number | null) => void;

export function MeasureThresholds({ measure, onChange }: {measure: Measure; onChange: NumericParamChange}) {
  const numeric = paramsOfSource(measure.source)?.filter(param => param.type === 'number');
  if (measure.ref || !numeric?.length) return null;
  return <details className="record-params" key={measure.id}
          open={numeric.some((param) => measure.source.params?.[param.key] == null) || undefined}>
          <summary>调整指标参数</summary>
          {numeric.map((param) => {
          const value = measure.source.params?.[param.key];
          return <label key={param.key} style={{ flex: '1 1 190px' }}>{param.label}（本方案共用）
            <InputNumber aria-label={param.label} style={{ width: '100%' }} suffix={param.unit}
              value={typeof value === 'number' ? value : null}
              onChange={(next) => onChange(measure.id, param.key, next)} />
          </label>;
        })}
        </details>;
}

function StepFields({ step, peopleMeasures, rewardId, outputId, onParamChange, onChange }: {
  step: RecordStep;
  peopleMeasures: Measure[];
  rewardId: string;
  outputId?: string;
  onParamChange: NumericParamChange;
  onChange: (next: RecordStep) => void;
}) {
  const prefix = useId();
  const hub = useMeasureHub();
  const { message } = App.useApp();
  const textField = (label: string, value: string, set: (text: string) => void) =>
    <label style={{ display: 'block', flex: '1 1 200px' }}>{label}
      <Input value={value} onChange={(event) => set(event.target.value)} />
    </label>;
  if (step.kind === 'dedupe') return <>
    <label style={{ display: 'block', flex: '1 1 200px' }}>按谁去重
      <AutoComplete style={{ width: '100%' }} value={step.key} placeholder="选择或输入，如：同一客户" options={DEDUPE_KEYS.map((value) => ({ value }))} onChange={(key: string) => onChange({ ...step, key })} />
    </label>
    <div style={{ flex: '1 1 200px' }}>
      <label htmlFor={prefix + '-scope'}>去重范围</label>
      <Select id={prefix + '-scope'} style={{ width: '100%' }} value={step.scope} onChange={(scope) => onChange({ ...step, scope })}
        options={DEDUPE_SCOPES} />
    </div>
    {textField('升序排序字段', step.orderBy, (orderBy) => onChange({ ...step, orderBy }))}
    <div style={{ flex: '1 1 200px' }}>
      <label htmlFor={prefix + '-keep'}>保留原记录及归属</label>
      <Select id={prefix + '-keep'} style={{ width: '100%' }} value={step.keep} onChange={(keep) => onChange({ ...step, keep })}
        options={[{ value: 'first', label: '首条记录' }, { value: 'last', label: '末条记录' }]} />
    </div>
    {textField('同序处理（选填）', step.tieBreak, (tieBreak) => onChange({ ...step, tieBreak }))}
  </>;
  if (step.kind === 'countGroup') {
    const personId = step.qualifyingMeasure?.measureId;
    const person = peopleMeasures.find((m) => m.id === personId);
    const pickPerson = (measureId?: string) => {
      if (measureId && measureId === outputId) { message.warning('组内人员口径与输出指标须分别选择。'); return; }
      onChange({ ...step, qualifyingMeasure: measureId ? { kind: 'measure', measureId } : undefined,
        ...(measureId ? { distinctKey: 'personId' } : {}) });
    };
    return <>
      <Flex gap={12} wrap align="end" style={{ width: '100%' }}>
        <div style={{ flex: '1 1 240px' }}>
          <label htmlFor={prefix + '-qualifying-measure'}>哪些人计入</label>
          <Select id={prefix + '-qualifying-measure'} aria-label="组内人员口径" allowClear style={{ width: '100%' }}
            placeholder="全部来源明细" value={personId} status={personId && !person ? 'error' : undefined}
            options={[...peopleMeasures.map((m) => ({ value: m.id, label: measureName(m, hub?.scheme.measures ?? peopleMeasures) })),
              ...(hub ? [{ value: libraryChoice, label: '从指标库选择人员判定指标…' }] : [])]}
            onChange={(value) => {
              if (value === libraryChoice) hub?.openNew(pickPerson, { kind: 'reward', rewardId, requiredUnit: '人' });
              else pickPerson(value);
            }} />
        </div>
        {person && <MeasureThresholds measure={person} onChange={onParamChange} />}
        {hub && person?.ref && <Button onClick={() => hub.openEdit(person.id, { rewardId })}>查看人力口径</Button>}
      </Flex>
      <FieldChoice label="按什么分组" value={step.groupKey} options={GROUP_FIELDS}
        onChange={(groupKey) => onChange({ ...step, groupKey, leaderPolicy: isDirectGroupKey(groupKey) ? step.leaderPolicy : undefined })} />
      {isDirectGroupKey(step.groupKey) && isPersonKey(step.distinctKey) &&
        <div style={{ flex: '1 1 185px' }}><label htmlFor={prefix + '-leader'}>主管如何计数</label>
          <Select id={prefix + '-leader'} style={{ width: '100%' }} allowClear placeholder="未指定" value={step.leaderPolicy}
            options={[{ value: 'include', label: '按与组员相同的条件计入' }, { value: 'exclude', label: '排除主管' }]}
            onChange={(leaderPolicy) => onChange({ ...step, leaderPolicy })} />
        </div>}
      <label style={{ flex: '1 1 150px' }}>{isPersonKey(step.distinctKey) ? '每组至少人数' : '每组至少数量'}
        <InputNumber style={{ width: '100%' }} min={1} precision={0} value={step.min}
          onChange={(min) => onChange({ ...step, min })} />
      </label>
      <div className="record-count-detail">
        {personId && isPersonKey(step.distinctKey)
          ? <Typography.Text type="secondary">同一人员在组内只计一次</Typography.Text>
          : <details key={step.id} open={!step.distinctKey || undefined}>
              <summary>{isPersonKey(step.distinctKey) ? '同一人员在组内只计一次 · 调整' : '组内计数依据 · ' + (DISTINCT_FIELDS.find((field) => field.value === step.distinctKey)?.label || step.distinctKey || '待选')}</summary>
              <FieldChoice label="组内按什么去重" value={step.distinctKey} options={personId ? DISTINCT_FIELDS.filter((f) => isPersonKey(f.value)) : DISTINCT_FIELDS}
        onChange={(distinctKey) => onChange({ ...step, distinctKey, leaderPolicy: isPersonKey(distinctKey) ? step.leaderPolicy : undefined })} />
            </details>}
        {isPersonKey(step.distinctKey) && step.groupKey && step.min != null && step.min > 0 &&
          <div className="record-preview">
            每个{(GROUP_FIELDS.find((field) => field.value === step.groupKey)?.label ?? step.groupKey).replace(/编号$/, '')}内，
            {person ? '符合“' + measureName(person, hub?.scheme.measures ?? peopleMeasures) + '”的人员' : personId ? '符合所选条件的人员（指标待核对）' : '来源明细中的人员'}
            达到 {step.min} 人，该组计入 1 次。
          </div>}
      </div>
    </>;
  }
  return <>
    {textField('匹配标识', step.key, (key) => onChange({ ...step, key }))}
    {textField('排除清单名称', step.listName, (listName) => onChange({ ...step, listName }))}
  </>;
}

export function RecordProcessing({ reward, scheme, used, readonly, onParamChange, onChange }: {
  reward: RewardItem;
  scheme: Scheme;
  used: Measure[];
  readonly: boolean;
  onParamChange: NumericParamChange;
  onChange: (value: RecordProcessingSpec | undefined) => void;
}) {
  const { modal } = App.useApp();
  const metricId = useId();
  const current = reward.recordProcessing;
  if (!current) return !readonly && used.length > 0 ? <Button type="dashed" style={{ marginTop: 12 }} icon={<PlusOutlined />}
    onClick={() => onChange({ measureId: used.length === 1 ? used[0].id : undefined, sourceName: '', listName: '', steps: [] })}>
    添加统计明细处理
  </Button> : null;

  if (readonly) return <div className="ref-list" style={{ marginTop: 12 }}>
    <Typography.Text strong>统计明细处理</Typography.Text>
    {recordProcessingLines(reward, scheme).map((line, index) => <div key={index}>{line}</div>)}
  </div>;

  const selected = used.find((measure) => measure.id === current.measureId);
  const peopleMeasures = scheme.measures.filter((measure) => measure.unitLabel === '人' && measure.id !== current.measureId);
  const change = (patch: Partial<RecordProcessingSpec>) => onChange({ ...current, ...patch });
  const support = (
    <details className="record-support">
      <summary>数据与核对{usesResultList(current) && !current.listName.trim() ? ' · 待填核定清单' : ''}</summary>
      <Flex vertical gap={8}>
        <label>原始明细来源（选填）<Input value={current.sourceName} onChange={(event) => change({ sourceName: event.target.value })} /></label>
        <Checkbox checked={usesResultList(current)} onChange={(event) => change({ useResultList: event.target.checked })}>使用人工清单核定结果</Checkbox>
        {usesResultList(current) && <label>核定结果清单<Input value={current.listName} onChange={(event) => change({ listName: event.target.value })} /></label>}
      </Flex>
    </details>
  );
  if (selected && (inheritedGroupRule(reward, selected) || blankGroupStep(reward,selected))) return <details className="record-support">
    <summary>明细处理与核对</summary>
    <Dropdown trigger={['click']} menu={{
      items: (['dedupe','exclude'] as const).map(key => ({key, label: RECORD_STEP_LABELS[key]})),
      onClick: ({key}) => change({steps:[blankStep[key as 'dedupe'|'exclude'](), ...(blankGroupStep(reward,selected) ? [] : current.steps)]}),
    }}><Button size="small" icon={<PlusOutlined />}>添加明细预处理</Button></Dropdown>
    {support}
  </details>;
  const move = (index: number, target: number) => {
    const steps = [...current.steps];
    [steps[index], steps[target]] = [steps[target], steps[index]];
    change({ steps });
  };

  return <Flex vertical gap={10} style={{ marginTop: 12 }}>
    <Flex justify="space-between" align="center" gap={8} wrap>
      <Typography.Text strong>统计明细处理</Typography.Text>
      <Button type="text" size="small" danger onClick={() => modal.confirm({
        title: '移除统计明细处理？', content: '此奖励项的明细处理步骤和清单名称将一并移除。',
        okText: '移除', cancelText: '保留', okButtonProps: { danger: true },
        focusable: { autoFocusButton: 'cancel' },
        onOk: () => onChange(undefined),
      })}>移除统计明细处理</Button>
    </Flex>
    {used.length === 1 && selected
      ? <Typography.Text>统计指标　{measureName(selected, scheme.measures)}</Typography.Text>
      : <div style={{ flex: '1 1 260px' }}>
        <label htmlFor={metricId}>统计明细使用的指标</label>
        <Select id={metricId} style={{ width: '100%' }} value={selected?.id} onChange={(measureId) => change({ measureId })}
          status={current.measureId && !selected ? 'error' : undefined}
          placeholder="选择本奖励项引用的指标"
          options={used.map((measure) => ({
            value: measure.id,
            label: [measureName(measure, scheme.measures), scopeLabelFor(measure, scheme, reward.id), rewardMeasurePeriodText(measure, reward, scheme)].join(' · '),
          }))} />
        {!used.length && <Typography.Text type="secondary">请先在本奖励项引用指标。</Typography.Text>}
      </div>}
    {current.steps.map((step, index) => <Card key={step.id} size="small"
      title={`${index + 1}. ${RECORD_STEP_LABELS[step.kind]}`}
      extra={<Flex gap={4}>
        {current.steps.length > 1 && <>
        <Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={index === 0}
          aria-label={`上移第 ${index + 1} 步`} onClick={() => move(index, index - 1)} />
        <Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={index === current.steps.length - 1}
          aria-label={`下移第 ${index + 1} 步`} onClick={() => move(index, index + 1)} />
        </>}
        <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`移除第 ${index + 1} 步`}
          onClick={() => modal.confirm({
            title: `移除第 ${index + 1} 步「${RECORD_STEP_LABELS[step.kind]}」？`,
            okText: '移除', cancelText: '保留', okButtonProps: { danger: true },
            focusable: { autoFocusButton: 'cancel' },
            onOk: () => change({ steps: current.steps.filter((item) => item.id !== step.id) }),
          })} />
      </Flex>}>
      <Flex gap={12} wrap>
        <StepFields step={step} peopleMeasures={peopleMeasures} rewardId={reward.id} outputId={current.measureId} onParamChange={onParamChange}
          onChange={(next) => change({ steps: current.steps.map((item) => item.id === next.id ? next : item) })} />
      </Flex>
    </Card>)}
    <Flex gap={12} wrap align="center">
      <Dropdown trigger={['click']} menu={{
        items: Object.entries(RECORD_STEP_LABELS).filter(([key]) => key !== 'countGroup' || !selected || !groupTarget(selected)).map(([key, label]) => ({ key, label })),
        onClick: ({ key }) => change({ steps: [...current.steps, blankStep[key as RecordStep['kind']]()] }),
      }}>
        <Button size="small" icon={<PlusOutlined />}>添加处理步骤</Button>
      </Dropdown>
    </Flex>
    {support}
  </Flex>;
}
