import { Button, Input, InputNumber, Select, Space, Table, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { PeriodSegment } from '@/types/scheme';
import { monthEndText } from '@/utils/describe';
import { periodSegmentProblem } from '@/utils/periodSegments';

export default function PeriodSegments({ segments, onChange, readonly, optional }: {
  segments: PeriodSegment[];
  onChange: (segments: PeriodSegment[]) => void;
  readonly?: boolean;
  optional?: boolean;
}) {
  const update = (index: number, patch: Partial<PeriodSegment>) =>
    onChange(segments.map((segment, position) => position === index ? { ...segment, ...patch } : segment));
  const problem = periodSegmentProblem(segments);

  return <>
    <Table size="small" pagination={false} rowKey="index" scroll={{ x: 470 }}
      dataSource={segments.map((segment, index) => ({ ...segment, index }))}
      locale={{ emptyText: optional ? '不分段' : '尚未设置分段' }} columns={[
        { title: '分段名称', width: 165, render: (_v, segment, i) => <Input size="small" aria-label={`第 ${i + 1} 段名称`}
          disabled={readonly} value={segment.label} onChange={(event) => update(i, { label: event.target.value })} /> },
        { title: '起算日期（每月）', width: 170, render: (_v, segment, i) => <Space size={4}>
          <InputNumber size="small" style={{ width: 58 }} aria-label={`第 ${i + 1} 段起日`} min={1} max={31} precision={0}
            disabled={readonly} value={segment.anchorDayFrom} onChange={(value) => update(i, { anchorDayFrom: value })} />
          <span>至</span>
          <InputNumber size="small" style={{ width: 58 }} aria-label={`第 ${i + 1} 段止日`} min={1} max={31} precision={0}
            disabled={readonly} value={segment.anchorDayTo} onChange={(value) => update(i, { anchorDayTo: value })} />
        </Space> },
        { title: '统计至', width: 130, render: (_v, segment, i) => <Select size="small" style={{ width: 110 }}
          aria-label={`第 ${i + 1} 段统计至`} placeholder="选择月末" disabled={readonly} value={segment.endOffsetMonths ?? undefined}
          onChange={(value: number) => update(i, { endOffsetMonths: value })}
          options={Array.from(new Set([0, 1, 2, 3, ...(segment.endOffsetMonths != null && segment.endOffsetMonths > 3 ? [segment.endOffsetMonths] : [])]))
            .map((value) => ({ value, label: monthEndText(value) }))} /> },
        ...(readonly ? [] : [{ title: '', width: 40, render: (_v: unknown, _row: unknown, i: number) =>
          <Button size="small" type="text" aria-label={`删除第 ${i + 1} 段`} icon={<DeleteOutlined />}
            onClick={() => onChange(segments.filter((_, index) => index !== i))} /> }]),
      ]} />
    {problem && <Typography.Text type="danger" style={{ display: 'block', marginTop: 6 }}>{problem}</Typography.Text>}
    {!readonly && !segments.length && <Button size="small" type="dashed" style={{ marginTop: 6, marginRight: 8 }}
      onClick={() => onChange([
        { label: '1–15日起算', anchorDayFrom: 1, anchorDayTo: 15, endOffsetMonths: 0 },
        { label: '16日及以后起算', anchorDayFrom: 16, anchorDayTo: 31, endOffsetMonths: 1 },
      ])}>按15日分界（1–15日当月，16日起次月）</Button>}
    {!readonly && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 6 }}
      onClick={() => onChange([...segments, {
        label: `分段${segments.length + 1}`,
        anchorDayFrom: null,
        anchorDayTo: null,
        endOffsetMonths: null,
      }])}>添加分段</Button>}
  </>;
}
