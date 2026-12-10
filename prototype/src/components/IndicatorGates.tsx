import { useState } from 'react';
import { Button, Flex, InputNumber, Select, Typography } from 'antd';
import { CloseOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { activeIndicators } from '@/mock/library';
import type { IndicatorGate } from '@/types/scheme';
import { analyzeGates, gateBasis, gateOperators, gatePresets, gateProblem } from '@/utils/indicatorGates';
import { IndicatorConversions } from './IndicatorConversions';
import { FormulaTrial } from './FormulaEditor';

import { gateReference, libChannelOf, type CatalogIndicator } from '@/utils/indicatorLib';
import { BuilderIndicatorPicker } from './BuilderIndicatorPicker';

export function IndicatorGates({ basisId, gates, onChange, channel, catalog }: {
  basisId: string; gates: IndicatorGate[]; onChange: (gates: IndicatorGate[]) => void; channel?: string; catalog: CatalogIndicator[];
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const patch = (index: number, update: Partial<IndicatorGate>) => onChange(gates.map((g, i) => i === index ? { ...g, ...update } : g));
  const source = activeIndicators.find(i => i.id === basisId);
  const object = source?.category === '人力类' && source.unit === '人' ? '人员' : source?.parts?.object || '统计对象';
  return <div style={{ marginTop: 12 }}>
    {picking !== null && <BuilderIndicatorPicker catalog={catalog} purpose="gate" onClose={() => setPicking(null)}
      onPick={row => {
        const boolean = row.result === 'bool';
        const gate: IndicatorGate = { indicatorId: row.id, reference: gateReference(row, channel),
          op: boolean ? '=' : '≥', value: boolean ? 1 : null };
        onChange(picking === gates.length ? [...gates, gate] : gates.map((g, i) => i === picking ? gate : g));
        setPicking(null);
      }} />}
    <Flex align="center" gap={8} wrap>
      <Typography.Text type="secondary">计入门槛</Typography.Text>
      <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setPicking(gates.length)}>添加门槛</Button>
      {gates.length > 1 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>多个门槛须同时满足（且）；“或”的关系请在奖励项达标条件中设置</Typography.Text>}
    </Flex>
    {!gates.length && source?.category === '人力类' && <Typography.Text type="secondary" style={{ fontSize: 12 }}>按业绩计人数时，可添加门槛，选择 FYC 等判定指标后设置折算。</Typography.Text>}
    {gates.length > 0 && <>
      <Typography.Paragraph type="secondary" style={{ margin: '6px 0', fontSize: 12 }}>
        按引用期间对{object}逐一判断，全部满足才计入。
      </Typography.Paragraph>
      {gates.map((g, i) => {
        const basis = gateBasis(g);
        const presets = gatePresets(basisId, g.indicatorId, libChannelOf(channel) ?? undefined);
        return <div key={i}><Flex gap={6} wrap align="center" style={{ marginBottom: 6 }}>
          <Button aria-label="选择门槛判定指标" icon={<SearchOutlined />} onClick={() => setPicking(i)}>{basis?.name ?? '选取指标'}{g.reference?.version ? ' · v' + g.reference.version : ''}</Button>
          {basis?.boolean ? <Select aria-label="门槛结果" value={g.value} onChange={value => patch(i, { value })}
            options={[{ value: 1, label: '达标' }, { value: 0, label: '未达标' }]} /> : <>
            <Select aria-label="门槛比较方式" style={{ width: 64 }} value={g.op} options={gateOperators.map(op => ({ value: op, label: op }))} onChange={op => patch(i, { op })} />
            <InputNumber aria-label="门槛数值" placeholder="填写数值" style={{ width: 138 }} suffix={basis?.unit} value={g.value} onChange={value => patch(i, { value })} />
          </>}
          {presets.length > 0 && <Select aria-label="带入标准门槛值" size="small" placeholder="带入标准值" value={null} style={{ width: 122 }}
            popupMatchSelectWidth={false} showSearch optionFilterProp="label"
            options={presets.map(t => ({ value: t.id, label: t.anchor + ' · ' + t.op + ' ' + t.min + t.unit + '（' + t.channelScope + '）' }))}
            onChange={id => {
              const preset = presets.find(t => t.id === id);
              const op = gateOperators.find(o => o === preset?.op);
              if (preset && op) patch(i, { value: preset.min, op });
            }} />}
          <Button type="text" size="small" aria-label="移除计入门槛" icon={<CloseOutlined />} onClick={() => onChange(gates.filter((_, k) => k !== i))} />
        </Flex>
          {basis?.perf && <details className="indicator-conversion" key={basis.id} open={g.conversions?.length ? true : undefined}>
            <summary>{basis.name} 折算（选填）</summary>
            <IndicatorConversions value={g.conversions ?? []} onChange={rules => patch(i, { conversions: rules.length ? rules : undefined })} />
          </details>}
        </div>;
      })}
      {!gateProblem(gates) && <details><summary>试算一个对象是否计入</summary>{gates.some(g => g.conversions?.length) && <Typography.Text type="secondary">分别填写各档折算前的业绩，每张保单只归入第一条匹配的规则。</Typography.Text>}<FormulaTrial analysis={analyzeGates(gates)} /></details>}
    </>}
  </div>;
}
