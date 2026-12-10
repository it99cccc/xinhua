/**
 * 逐期计算设置（公共组件，奖励项区块 1 的扩展；D07-10 分期享受、D05-23 连续达标期数）
 *
 * 选择“逐期计算”后，奖励项规则在每一期分别执行，各期独立判断、独立计奖。
 *  - 期间切分：方案期间内按自然月/季度；或自个人事件起第 1～N 个考核月（首期可按锚点日分段）
 *  - 本期达成标准：定义“达成”，供逐期指标（达成序号、连续达成期数、累计达成次数、首期是否达成）使用
 *  - 停止享受条件：满足后本期及以后各期不再计奖
 * 逐期指标可在资格条件、条件分档、档位前置条件、系数条件中引用（字段选择器“逐期指标”分组）。
 */
import { Flex, InputNumber, Segmented, Select, Space, Typography } from 'antd';
import type { ConditionGroup, PeriodicSpec } from '@/types/scheme';
import { dimensions } from '@/mock/library';
import { anchorOptions } from '@/utils/labels';
import type { MCtx } from '@/utils/describe';
import { ConditionBuilder, newId } from './ConditionBuilder';
import PeriodSegments from './PeriodSegments';

const emptyGroup = (label: string): ConditionGroup => ({ id: newId('g'), logic: 'and', items: [], label });

export function PeriodicEditor({ value, onChange, onModeChange, savedMode, ctx, readonly }: {
  value: PeriodicSpec;
  onChange: (v: PeriodicSpec) => void;
  onModeChange: (mode: PeriodicSpec['periods']['mode']) => void;
  savedMode?: PeriodicSpec['periods']['mode'];
  ctx: MCtx;
  readonly?: boolean;
}) {
  const p = value.periods;
  const scope = { measures: ctx.measures, periodic: true, groups: ['人员', '组织'] as ('人员' | '组织')[] };
  return (
    <div className="source-box" style={{ marginTop: 10 }}>
      <div className="field-label">期间切分</div>
      <Flex gap={10} wrap align="center">
        <Segmented disabled={readonly} value={p.mode} onChange={onModeChange}
          options={[{ value: 'calendar', label: '方案期间内按自然周期' }, { value: 'relative', label: '自个人事件起第 1～N 期' }]} />
        {p.mode === 'calendar' && <Select aria-label="自然周期" style={{ width: 110 }} value={p.unit} onChange={(u) => onChange({ ...value, periods: { mode: 'calendar', unit: u } })} options={[{ value: 'month', label: '按月' }, { value: 'quarter', label: '按季度' }]} />}
        {p.mode === 'relative' && (
          <Space wrap>
            <span>以</span>
            <Select style={{ width: 170 }} value={p.anchorDimensionId} onChange={(v) => onChange({ ...value, periods: { ...p, anchorDimensionId: v } })}
              options={anchorOptions(dimensions.filter((d) => d.group === '人员' && d.valueType === 'dateRange'))} />
            <span>起，第 1 至</span>
            <InputNumber aria-label="考核期数" min={1} max={24} precision={0} style={{ width: 90 }} placeholder="期数"
              status={p.count ? undefined : 'error'} value={p.count || null} onChange={(v) => onChange({ ...value, periods: { ...p, count: v ?? 0 } })} />
            <span>个考核月</span>
          </Space>
        )}
      </Flex>
      {!readonly && savedMode && <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {savedMode === 'calendar' ? '切回自然周期可恢复原设置' : '切回个人考核期可恢复期数和首期分段'}
      </Typography.Text>}
      {p.mode === 'relative' && (
        <div style={{ marginTop: 8 }}>
          <Typography.Text type="secondary">首期分段（选填）</Typography.Text>
          <PeriodSegments segments={p.firstSegments ?? []} readonly={readonly} optional
            onChange={(firstSegments) => onChange({ ...value, periods: { ...p, firstSegments } })} />
        </div>
      )}

      <div className="field-label" style={{ marginTop: 14 }}>本期达成标准</div>
      <ConditionBuilder value={value.achievement ?? emptyGroup('本期达成')} scope={scope} onChange={(g) => onChange({ ...value, achievement: g })} emptyText="未设置（引用达成序号、连续达成、累计达成、首期达成时必填）" />

      <div className="field-label" style={{ marginTop: 14 }}>停止享受条件</div>
      <ConditionBuilder value={value.stopWhen ?? emptyGroup('停止享受')} scope={scope} onChange={(g) => onChange({ ...value, stopWhen: g })} emptyText="不设置" />

      <div className="mode-eg" style={{ marginTop: 10 }}>逐期指标（本期序号、本期达成序号、截至本期连续达成期数、截至上期累计达成次数、首期是否达成）可在字段选择器的“逐期指标”分组中选用。例如“第 2–3 个考核月、以首月达成为前提、第二次达成”可设置为：本期序号介于 2–3 且 首期已达成 且 本期达成序号 = 2。</div>
    </div>
  );
}
