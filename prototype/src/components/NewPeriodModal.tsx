/**
 * 就地新增统计期间
 * 奖励项、指标取值等用到统计期间的位置直接新增，不必回到“对象与范围”页；
 * 新增的期间登记在“对象与范围 · 统计期间”，其他奖励项、指标可直接选用，后续统一在那里修改。
 */
import { useEffect, useState } from 'react';
import { Button, DatePicker, Form, Input, Modal, Segmented, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import type { PeriodSpec, Scheme } from '@/types/scheme';
import { followRange, type NewStatPeriod } from '@/utils/fixedRules';
import { ONE_PAGE } from '@/utils/onePage';
import { multiPeriodOverlap } from '@/utils/periodSegments';
import { PeriodEditor } from './PeriodEditor';

/** 新增期间只提供“指定起止日期”“个人考核期”；逐月、逐季、逐阶段请用奖励项“逐期计算”（规范 4.1） */
type Kind = 'range' | 'relative' | 'multi';
const blank = (kind: Exclude<Kind, 'range'>): PeriodSpec => (kind === 'relative'
  ? { mode: 'relative', anchorDimensionId: 'D05-03', rule: '第1个考核月', offset: { from: 1, to: 1, unit: 'month' }, segments: [] }
  : { mode: 'multi', periods: [{ id: 'p1', label: '第1期', start: null, end: null }, { id: 'p2', label: '第2期', start: null, end: null }] });

export function NewPeriodModal({ open, scheme, onCancel, onOk }: {
  open: boolean; scheme: Scheme; onCancel: () => void; onOk: (input: NewStatPeriod) => void;
}) {
  const [kind, setKind] = useState<Kind>('range');
  const [name, setName] = useState('');
  const [range, setRange] = useState<[string | null, string | null]>([null, null]);
  const [spec, setSpec] = useState<PeriodSpec>(blank('relative'));
  const [follow, setFollow] = useState<'lastYear' | 'ytd'>();
  const quick = (kind: 'lastYear' | 'ytd') => { setFollow(kind); setName(kind === 'lastYear' ? '上年同期' : '年度累计'); setRange(followRange(scheme, kind)); };
  const hasPeriod = !!scheme.basic.periodStart && !!scheme.basic.periodEnd;
  useEffect(() => { if (open) { setKind('range'); setName(''); setRange([null, null]); setSpec(blank('relative')); setFollow(undefined); } }, [open]);
  const ready = kind === 'range' ? !!name.trim() && !!range[0] && !!range[1]
    : spec.mode === 'relative' ? !!spec.rule.trim()
    : spec.mode === 'multi' ? spec.periods.length > 0 && spec.periods.every((p) => p.label.trim() && p.start && p.end) && !multiPeriodOverlap(spec) : false;
  return (
    <Modal title="新增统计期间" open={open} width={640} okText="添加并选用" cancelText="取消" okButtonProps={{ disabled: !ready }} destroyOnHidden
      onCancel={onCancel}
      onOk={() => onOk(kind === 'range' ? { kind: 'range', name, start: range[0], end: range[1], follow } : { kind: 'spec', spec })}>
      <Segmented<Kind> aria-label="期间类型" value={kind} style={{ marginBottom: 14 }}
        options={[{ value: 'range', label: '指定起止日期' }, { value: 'relative', label: '个人考核期' }]}
        onChange={(v) => { setKind(v); if (v !== 'range') setSpec(blank(v)); }} />
      {kind === 'range' ? (
        <Form layout="vertical">
          <Space wrap size={8} style={{ marginBottom: 12 }}>
            <Typography.Text type="secondary">常用</Typography.Text>
            <Button size="small" type={follow === 'lastYear' ? 'primary' : 'default'} disabled={!hasPeriod} onClick={() => quick('lastYear')}>上年同期</Button>
            <Button size="small" type={follow === 'ytd' ? 'primary' : 'default'} disabled={!hasPeriod} onClick={() => quick('ytd')}>年度累计</Button>
            {follow && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>随方案期间自动变化</Typography.Text>}
            {!hasPeriod && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>填写方案期间后可用</Typography.Text>}
          </Space>
          <Form.Item label="期间名称" required style={{ marginBottom: 12 }}>
            <Input aria-label="期间名称" autoFocus maxLength={30} value={name} placeholder="如：预热期、上年同期、考核期" onChange={(e) => setName(e.target.value)} />
          </Form.Item>
          <Form.Item label="起止日期" required style={{ marginBottom: 12 }}>
            <DatePicker.RangePicker aria-label="期间起止" style={{ width: '100%' }}
              value={[range[0] ? dayjs(range[0]) : null, range[1] ? dayjs(range[1]) : null]}
              onChange={(r) => { setFollow(undefined); setRange([r?.[0]?.format('YYYY-MM-DD') ?? null, r?.[1]?.format('YYYY-MM-DD') ?? null]); }} />
          </Form.Item>
        </Form>
      ) : <PeriodEditor registry hideMode value={spec} scheme={scheme} onChange={setSpec} />}
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '12px 0 0' }}>
        {kind === 'relative' ? '按每个被统计人员本人的日期起算；统计对象为团队时，每个成员各按自己的日期计算。' : '当月、截至某日、上月、方案期后观察期等，均填写具体起止日期；可早于或晚于方案期间。逐月、逐季分别计奖请在奖励项中选择“逐期计算”。'}
        {ONE_PAGE ? '添加后本方案的其他指标可直接选用。' : '添加后登记在“对象与范围 · 统计期间”，其他奖励项、指标可直接选用。'}
      </Typography.Paragraph>
    </Modal>
  );
}
