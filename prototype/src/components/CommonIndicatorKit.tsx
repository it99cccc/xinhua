/**
 * 常用指标（指标库 02 常用指标库，只读）公共组件
 *  - CommonDetail：常用指标详情——定义、所用基础本体、过滤维度及取值、组合定义、阈值与档位、参数、单位、机构范围、渠道范围
 *  - CommonPickTable：方案录入选指标时的常用指标列表（已按本方案渠道与机构筛选）
 *  - CommonAdjust：方案内调整取自常用指标的预设维度取值与默认门槛
 */
import { CloseOutlined } from '@ant-design/icons';
import { useState, type ReactNode } from 'react';
import { Button, Descriptions, Flex, InputNumber, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { commonById, indicators, libParams, libTiers, paramsOfSource, sliceValues, type CommonIndicator } from '@/mock/library';
import type { Measure } from '@/types/scheme';
import { DataStatusTag } from './common';

const fmt = (n: number | null) => (n == null ? '' : n.toLocaleString('zh-CN'));
/** 档位区间：≥ 5,000；[90, 100) */
export const tierRange = (t: { op: string; min: number | null; max: number | null; label: string }) => (t.min == null ? t.label : t.max != null ? `${t.op} ${fmt(t.min)} 且 < ${fmt(t.max)}` : `${t.op} ${fmt(t.min)}`);
export const ModeTag = ({ c }: { c: CommonIndicator }) => (c.objectType === '本体' ? <Tag variant="filled" style={{ marginInlineEnd: 0 }}>本体</Tag>
  : <Tooltip title={c.formula ? '由多个基础本体按组合定义计算，带入方案时生成计算公式' : '已收录业务定义，引用前需配置计算公式'}><Tag color="purple" variant="filled" style={{ marginInlineEnd: 0 }}>{c.mode === 'complex' ? '待配公式' : '组合'}</Tag></Tooltip>);
export const scopeText = (c: CommonIndicator) => `${c.orgScope} · ${c.channelScope.replace(/＋/g, '、')}`;
/** 一行摘要：预设维度与默认门槛 */
export function presetSummary(c: CommonIndicator): string {
  const dims = Object.entries(c.preset).map(([k, v]) => `${k}＝${v}`);
  const tiers = libTiers.filter((t) => c.tiers.includes(t.id));
  const gate = tiers.length ? tiers.slice(0, 2).map((t) => `${t.anchor} ${tierRange(t)}${t.unit}`).join('；') + (tiers.length > 2 ? ` 等 ${tiers.length} 档` : '') : /^(无|方案设定)/.test(c.threshold) ? '' : c.threshold;
  return [dims.length ? `预设维度：${dims.join('；')}` : '', gate ? `默认门槛：${gate}` : ''].filter(Boolean).join('　');
}

export function CommonDetail({ c, onOpenBase, compact }: { c: CommonIndicator; onOpenBase?: (id: string) => void; compact?: boolean }) {
  const tiers = libTiers.filter((t) => c.tiers.includes(t.id));
  const params = libParams.filter((p) => c.params.includes(p.id));
  const bases = c.objects.map((id) => indicators.find((i) => i.id === id)).filter((x): x is NonNullable<typeof x> => !!x);
  return (
    <div>
      <Descriptions size="small" column={2} bordered styles={{ label: { width: 96, whiteSpace: 'nowrap' } }} items={[
        ...(compact ? [] : [{ label: '指标编码', children: c.id }, { label: '指标分类', children: c.category }]),
        { label: '指标定义', span: 2, children: c.definition },
        { label: '基础本体', span: 2, children: <Space size={[6, 4]} wrap><ModeTag c={c} />{bases.map((b) => (onOpenBase ? <a key={b.id} onClick={() => onOpenBase(b.id)}>{b.id} {b.name}</a> : <span key={b.id}>{b.id} {b.name}</span>))}</Space> },
        ...(c.combo ? [{ label: '组合定义', span: 2, children: c.combo }] : []),
        { label: '过滤维度', span: 2, children: c.bound.length ? <Space size={[6, 4]} wrap>{c.bound.map((b) => <Tag key={b.code} variant="filled" color={b.isDefault ? undefined : 'blue'} style={{ marginInlineEnd: 0, whiteSpace: 'normal' }}>{b.name}（{b.code}）：{b.value}</Tag>)}</Space> : '未绑定，按维度默认值取数' },
        { label: '阈值', span: 2, children: c.threshold || '无' },
        { label: '取数聚合', children: c.aggregateLabel },
        { label: '计量单位', children: c.unit },
        { label: '机构范围', children: c.orgScope },
        { label: '渠道范围', children: c.channelScope.replace(/＋/g, '、') },
        ...(compact ? [] : [{ label: '别称关键词', span: 2, children: c.alias.join('、') || '—' }, { label: '适用期间', children: c.period }, { label: '数据状态', children: <DataStatusTag status={c.dataStatus} /> }]),
      ]} />
      {tiers.length > 0 && <>
        <div className="sub-title">阈值档位（{tiers.length}）</div>
        <Table size="small" rowKey="id" pagination={false} dataSource={tiers} columns={[
          { title: '档位编码', dataIndex: 'id', width: 92 },
          { title: '判定依据', dataIndex: 'anchor', width: 190 },
          { title: '门槛', width: 170, render: (_v, t) => `${tierRange(t)}${t.min == null ? '' : ` ${t.unit}`}` },
          { title: '档位', dataIndex: 'label', width: 80 },
          { title: '组合方式', dataIndex: 'combine', width: 80 },
          { title: '适用渠道', dataIndex: 'channelScope', width: 100, render: (v: string) => v.replace(/＋/g, '、') },
          { title: '适用说明', dataIndex: 'note' },
        ]} />
      </>}
      {params.length > 0 && <>
        <div className="sub-title">参数（{params.length}）</div>
        <Table size="small" rowKey="id" pagination={false} dataSource={params} columns={[
          { title: '参数编码', dataIndex: 'id', width: 84 },
          { title: '参数名称', dataIndex: 'name', width: 200 },
          { title: '类型', dataIndex: 'type', width: 60 },
          { title: '默认值', width: 150, render: (_v, p) => `${p.defaultText}${p.defaultValue != null && p.unit ? ` ${p.unit}` : ''}` },
          { title: '口径说明', dataIndex: 'note' },
        ]} />
      </>}
    </div>
  );
}

export function CommonPickTable({ list, pageSize, actionWidth, renderAction }: {
  list: CommonIndicator[]; pageSize: number; actionWidth: number; renderAction: (c: CommonIndicator) => ReactNode;
}) {
  return (
    <Table size="small" rowKey="id" dataSource={list} pagination={{ pageSize, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的常用指标' }}
      expandable={{ expandedRowRender: (c) => <CommonDetail c={c} compact />, rowExpandable: () => true }}
      columns={[
        { title: '常用指标', width: 300, render: (_v, c) => <div><Typography.Text strong>{c.name}</Typography.Text><div><Space size={4} wrap><ModeTag c={c} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.id} · {c.category} · {c.unit}{c.orgScope !== '全国' ? ` · ${c.orgScope}` : ''}</Typography.Text></Space></div></div> },
        { title: '定义与预设', render: (_v, c) => { const s = presetSummary(c); return <div>
          <Typography.Paragraph style={{ fontSize: 12.5, margin: 0 }} ellipsis={{ rows: 2, tooltip: c.definition }}>{c.definition}</Typography.Paragraph>
          {s && <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: 0 }} ellipsis={{ rows: 1, tooltip: s }}>{s}</Typography.Paragraph>}
        </div>; } },
        { title: '', width: actionWidth, render: (_v, c) => renderAction(c) },
      ]} />
  );
}

/**
 * 方案内调整：取自常用指标的预设维度取值、默认门槛可按本方案需要修改，其余过滤维度按需添加。
 * 只改本方案的取值，不影响指标库；组合指标按公式或口径说明执行，这里只调门槛。
 */
export function CommonAdjust({ measure, onChange }: { measure: Measure; onChange: (patch: { slices?: Record<string, string>; params?: Record<string, number | null> }) => void }) {
  const c = commonById(measure.source.common?.id);
  const ind = indicators.find((i) => i.id === measure.source.indicatorId);
  const [added, setAdded] = useState<string[]>([]);
  if (!c || measure.ref) return null;
  const params = (paramsOfSource(measure.source) ?? []).filter((p) => p.type === 'number');
  const slices = (ind?.slices ?? []).filter((x) => x.role.startsWith('可选'));
  const shown = slices.filter((x) => measure.source.slices[x.dimension] || c.preset[x.dimension] || added.includes(x.dimension));
  const rest = slices.filter((x) => !shown.includes(x));
  if (!params.length && !slices.length) return null;
  return (
    <div className="builder-block" style={{ marginTop: 12 }}>
      <Typography.Text strong>本方案取值</Typography.Text>
      <Typography.Text type="secondary" style={{ fontSize: 12.5, marginLeft: 8 }}>预设维度与默认门槛取自指标库，可按本方案需要调整</Typography.Text>
      {slices.length > 0 && <Flex gap={8} wrap align="center" style={{ marginTop: 8 }}>
        {shown.map((x) => { const v = measure.source.slices[x.dimension]; const preset = c.preset[x.dimension]; return (
          <Space.Compact key={x.dimension}>
            <span className="slice-label">{x.dimension}</span>
            {x.multi ? <Select aria-label={x.dimension} mode="multiple" style={{ minWidth: 160 }} maxTagCount={2} popupMatchSelectWidth={false} placeholder="不限" value={sliceValues(v)}
              options={x.values.map((o) => ({ value: o, label: o }))} onChange={(next: string[]) => onChange({ slices: { [x.dimension]: next.join('、') } })} />
              : <Select aria-label={x.dimension} style={{ width: 170 }} showSearch={x.values.length > 8} optionFilterProp="label" popupMatchSelectWidth={false} value={v ?? '不限'}
                options={[{ value: '不限', label: '不限' }, ...x.values.map((o) => ({ value: o, label: o }))]} onChange={(next: string) => onChange({ slices: { [x.dimension]: next === '不限' ? '' : next } })} />}
            {preset && preset !== v && <Tooltip title={`指标库预设：${preset}`}><Button onClick={() => onChange({ slices: { [x.dimension]: preset } })}>恢复预设</Button></Tooltip>}
            {!preset && <Button aria-label={`移除${x.dimension}`} title="移除该过滤维度" icon={<CloseOutlined />} onClick={() => { if (v) onChange({ slices: { [x.dimension]: '' } }); setAdded(added.filter((d) => d !== x.dimension)); }} />}
          </Space.Compact>
        ); })}
        {rest.length > 0 && <Select aria-label="添加过滤维度" style={{ width: 160 }} showSearch optionFilterProp="label" popupMatchSelectWidth={false} placeholder="添加过滤维度…" value={null}
          options={rest.map((x) => ({ value: x.dimension, label: x.dimension }))} onChange={(v: string | null) => { if (v) setAdded([...added, v]); }} />}
      </Flex>}
      {params.length > 0 && <Flex gap={12} wrap style={{ marginTop: 8 }}>
        {params.map((p) => { const v = measure.source.params?.[p.key]; return (
          <Space.Compact key={p.key}>
            <span className="slice-label">{p.label}</span>
            <InputNumber aria-label={p.label} style={{ width: 150 }} suffix={p.unit} value={typeof v === 'number' ? v : null} placeholder={p.defaultValue != null ? String(p.defaultValue) : '请填写'}
              status={v == null ? 'error' : undefined} onChange={(next) => onChange({ params: { [p.key]: next } })} />
          </Space.Compact>
        ); })}
      </Flex>}
    </div>
  );
}
