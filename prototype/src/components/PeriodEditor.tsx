/**
 * 期间编辑（公共组件）
 * 统计期间在“对象与范围 · 统计期间”中登记（registry）：指定起止日期 / 相对个人事件（如自签约日起首个考核月，可分段）/ 多个期间；奖励项、指标处只选用
 * 已有的“指定日期”仍可显示和修改，并可一键登记为可选用的期间
 */
import { Button, DatePicker, Flex, Input, InputNumber, Select, Space, Tag, Typography } from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodSpec, Scheme } from '@/types/scheme';
import { dimensions } from '@/mock/library';
import { anchorOptions } from '@/utils/labels';
import { newId, useLocked } from './ConditionBuilder';
import { useStore } from '@/store';
import { addMilestone, milestoneKind, milestoneLabel } from '@/utils/fixedRules';
import { confirmCopyDate, copyDateKey, copyDatePending } from '@/utils/checks';
import { multiPeriodOverlap, calendarWindows } from '@/utils/periodSegments';

import PeriodSegments from './PeriodSegments';

/** 个人考核期的文字：第N至第M个考核月（考核季） */
const relRule = (o: { from: number; to: number; unit: string }) => `第${o.from}${o.to !== o.from ? `至第${o.to}` : ''}个考核${o.unit === 'quarter' ? '季' : '月'}`;
const d = (s?: string | null) => (s ? dayjs(s) : null);

export function PeriodEditor({ value, onChange, scheme, registry, lockMode, hideMode }: {
  value: PeriodSpec; onChange: (p: PeriodSpec) => void; scheme: Scheme;
  /** 在“对象与范围 · 统计期间”中登记：不提供“方案期间”，指定期间直接填写名称与起止 */
  registry?: boolean; lockMode?: boolean;
  /** 期间类型由外部决定时不显示类型选择 */
  hideMode?: boolean;
}) {
  const locked = useLocked();
  const { updateScheme } = useStore();
  const nodes = scheme.basic.milestones.filter((m) => milestoneKind(m) === 'range' || (value.mode === 'milestone' && m.id === value.milestoneId));
  const modes = [
    ...(registry ? [] : [{ value: 'scheme', label: '方案期间' }]),
    { value: 'milestone', label: registry ? '指定起止日期' : '指定期间' },
    ...(value.mode === 'fixed' ? [{ value: 'fixed', label: '指定日期（未命名）' }] : []),
    { value: 'relative', label: '相对个人事件' },
    { value: 'multi', label: '多个期间' },
  ];
  const node = value.mode === 'milestone' ? scheme.basic.milestones.find((m) => m.id === value.milestoneId) : undefined;
  const nodePending = !!node && copyDatePending(scheme, copyDateKey.milestone(node.id));
  const overlap = multiPeriodOverlap(value);
  /** 就地登记：新建一个区间并选中 */
  const addNode = () => {
    let id = '';
    updateScheme(scheme.id, (x) => { id = addMilestone(x, { name: '', kind: 'range', start: null, end: null }); });
    if (id) onChange({ mode: 'milestone', milestoneId: id });
  };
  const editNode = (fn: (t: Scheme['basic']['milestones'][number]) => void) => { if (node) updateScheme(scheme.id, (x) => { const t = x.basic.milestones.find((y) => y.id === node.id); if (t) fn(t); }); };
  const saveAsNode = () => {
    if (value.mode !== 'fixed') return;
    let id = '';
    updateScheme(scheme.id, (x) => { id = addMilestone(x, { name: `统计期间 ${value.start ?? ''}`.trim(), kind: 'range', start: value.start, end: value.end }); });
    if (id) onChange({ mode: 'milestone', milestoneId: id });
  };
  const switchMode = (m: PeriodSpec['mode']) => {
    if (m === 'scheme') onChange({ mode: 'scheme' });
    if (m === 'milestone') { if (registry) addNode(); else onChange({ mode: 'milestone', milestoneId: nodes[0]?.id ?? '' }); }
    if (m === 'fixed') onChange({ mode: 'fixed', start: scheme.basic.periodStart, end: scheme.basic.periodEnd });
    if (m === 'relative') onChange({ mode: 'relative', anchorDimensionId: 'D05-03', rule: '第1个考核月', offset: { from: 1, to: 1, unit: 'month' }, segments: [] });
    if (m === 'multi') onChange({ mode: 'multi', periods: [{ id: newId('p'), label: '第1期', start: null, end: null }] });
  };
  return (
    <div className={registry ? 'period-editor registry' : 'period-editor'}>
      {!hideMode && <Select aria-label="期间类型" style={{ width: registry ? 150 : 180, flex: 'none' }} value={value.mode} options={modes} disabled={locked || lockMode} onChange={switchMode} />}
      <div className={`period-body${value.mode === 'relative' || value.mode === 'multi' ? ' full' : ''}`}>
        {value.mode === 'scheme' && (scheme.basic.periodStart && scheme.basic.periodEnd ? <Typography.Text type="secondary">{scheme.basic.periodStart} 至 {scheme.basic.periodEnd}</Typography.Text> : <Typography.Text type="warning">方案期间尚未填写（在“基本信息”中填写后自动带入）</Typography.Text>)}
        {value.mode === 'milestone' && (
          <div>
            {!registry && <Space wrap size={8}>
              {nodes.length > 0 && <Select aria-label="选择已登记期间" style={{ width: 300 }} value={value.milestoneId || undefined} placeholder="选择已登记的期间" onChange={(id) => onChange({ mode: 'milestone', milestoneId: id })}
                options={nodes.map((m) => ({ value: m.id, label: milestoneLabel(m) }))} />}
              {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={addNode}>登记新期间</Button>}
            </Space>}
            {node && (
              <Flex vertical gap={8} style={{ marginTop: registry ? 0 : 8 }}>
                <Space wrap size={8} style={{ display: 'flex' }}>
                  <Input aria-label="期间名称" style={{ width: registry ? 250 : 180 }} value={node.name} placeholder="期间名称，如：新人班期间" onChange={(e) => editNode((t) => { t.name = e.target.value; })} />
                  <DatePicker.RangePicker aria-label="期间起止" allowEmpty={[true, true]} value={[d(node.start), d(node.end)]} onChange={(r) => editNode((t) => { t.start = r?.[0]?.format('YYYY-MM-DD') ?? null; t.end = r?.[1]?.format('YYYY-MM-DD') ?? null; })} />
                  {nodePending && <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>已按新方案期间预填，待核对</Tag>}
                  {nodePending && !locked && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => updateScheme(scheme.id, (x) => confirmCopyDate(x, copyDateKey.milestone(node.id)))}>确认</Button>}
                </Space>
              </Flex>
            )}
            {!locked && !registry && <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '6px 0 0' }}>{node ? '在此登记一次，其他奖励项、指标可直接选用；修改后各引用处同步。' : '需要单独取数时，可登记考核期或历史统计期间。'}</Typography.Paragraph>}
          </div>
        )}
        {value.mode === 'fixed' && (
          <Space wrap>
            <DatePicker.RangePicker value={[d(value.start), d(value.end)]} onChange={(r) => onChange({ mode: 'fixed', start: r?.[0]?.format('YYYY-MM-DD') ?? null, end: r?.[1]?.format('YYYY-MM-DD') ?? null })} />
            {!locked && <Button size="small" onClick={saveAsNode}>{registry ? '命名' : '登记为可选用的期间'}</Button>}
          </Space>
        )}
        {value.mode === 'relative' && (
          <div>
            <Space wrap>
              <span>以</span>
              <Select style={{ width: 170 }} value={value.anchorDimensionId} onChange={(v) => onChange({ ...value, anchorDimensionId: v })}
                options={anchorOptions(dimensions.filter((x) => x.group === '人员' && (x.valueType === 'date' || x.valueType === 'dateRange')))} />
              <span>为起点，第</span>
              {value.offset ? <>
                <InputNumber aria-label="起始考核期序号" min={1} max={36} precision={0} style={{ width: 70 }} value={value.offset.from}
                  onChange={(v) => { const o = { ...value.offset!, from: v ?? 1, to: Math.max(v ?? 1, value.offset!.to) }; onChange({ ...value, offset: o, rule: relRule(o) }); }} />
                <span>至第</span>
                <InputNumber aria-label="截止考核期序号" min={value.offset.from} max={36} precision={0} style={{ width: 70 }} value={value.offset.to}
                  onChange={(v) => { const o = { ...value.offset!, to: Math.max(v ?? value.offset!.from, value.offset!.from) }; onChange({ ...value, offset: o, rule: relRule(o) }); }} />
                <span>个</span>
                <Select aria-label="考核期单位" style={{ width: 96 }} value={value.offset.unit === 'quarter' ? 'quarter' : 'month'}
                  options={[{ value: 'month', label: '考核月' }, { value: 'quarter', label: '考核季' }]}
                  onChange={(unit: 'month' | 'quarter') => { const o = { ...value.offset!, unit }; onChange({ ...value, offset: o, rule: relRule(o) }); }} />
              </> : <>
                <Input style={{ width: 160 }} value={value.rule} onChange={(e) => onChange({ ...value, rule: e.target.value })} placeholder="如：首个考核月" />
                {!locked && <Button size="small" type="link" onClick={() => { const o = { from: 1, to: 1, unit: 'month' as const }; onChange({ ...value, offset: o, rule: relRule(o) }); }}>改为按序号设置</Button>}
              </>}
            </Space>
            <div style={{ marginTop: 8 }}>
              <PeriodSegments segments={value.segments ?? []} readonly={locked} optional={!!value.offset}
                onChange={(segments) => onChange({ ...value, segments })} />
            </div>
          </div>
        )}
        {value.mode === 'multi' && (
          <div>
            {!locked && !value.periods.some(p => p.start || p.end || p.label && !/^第\d+期$/.test(p.label)) && scheme.basic.periodStart && scheme.basic.periodEnd && <Space style={{ marginBottom: 8 }}>
              {(['month', 'quarter'] as const).map(unit => <Button key={unit} size="small" onClick={() =>
                onChange({ ...value, periods: calendarWindows(scheme.basic.periodStart, scheme.basic.periodEnd, unit) })}>
                {unit === 'month' ? '按月生成' : '按季生成'}
              </Button>)}
            </Space>}
            {value.periods.map((p, i) => (
              <Flex key={p.id} gap={8} wrap style={{ marginBottom: 6 }}>
                <Input aria-label={`第 ${i + 1} 段期间名称`} style={{ width: 120 }} value={p.label} onChange={(e) => onChange({ ...value, periods: value.periods.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} />
                <DatePicker.RangePicker value={[d(p.start), d(p.end)]} onChange={(r) => onChange({ ...value, periods: value.periods.map((x, k) => (k === i ? { ...x, start: r?.[0]?.format('YYYY-MM-DD') ?? null, end: r?.[1]?.format('YYYY-MM-DD') ?? null } : x)) })} />
                {!locked && <Button type="text" aria-label="删除期间" icon={<DeleteOutlined />} onClick={() => onChange({ ...value, periods: value.periods.filter((_, k) => k !== i) })} />}
              </Flex>
            ))}
            {overlap && <Typography.Paragraph type="warning" style={{ marginBottom: 6 }} role="status">{overlap}</Typography.Paragraph>}
            {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => onChange({ ...value, periods: [...value.periods, { id: newId('p'), label: `第${value.periods.length + 1}期`, start: null, end: null }] })}>添加期间</Button>}
          </div>
        )}
      </div>
    </div>
  );
}
