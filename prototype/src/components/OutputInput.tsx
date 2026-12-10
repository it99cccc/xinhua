/**
 * 奖励值输入（公共组件）：每一档、每一名次段的奖励值
 * 先选择奖励值类型，再填写对应参数；比例与单价须指定计算基数指标。
 */
import { Button, Input, InputNumber, Select, Space } from 'antd';
import type { FieldRef, Measure, Output } from '@/types/scheme';
import { ParamInput } from './common';
import { FieldPicker, useLocked } from './ConditionBuilder';
import { OUTPUT_TYPES, toOptions } from '@/utils/labels';

/** 奖励值类型（统一标准与档位表共用 utils/labels.ts OUTPUT_TYPES；系数只用于调节系数表，不在此列出） */
export const outputTypeOptions = toOptions(OUTPUT_TYPES.filter((x) => x.value !== 'coefficient'));

const P0 = { kind: 'single' as const, value: null };

export function defaultOutput(type: Output['type']): Output {
  const unset: FieldRef = { kind: 'measure', measureId: '' };
  switch (type) {
    case 'amount': return { type, value: P0 };
    case 'rate': return { type, value: P0, base: unset };
    case 'unitPrice': return { type, value: P0, qty: unset };
    case 'topUp': return { type, target: P0, actual: unset };
    case 'goods': return { type, name: '', qty: 1, unitValue: null };
    case 'quota': return { type, name: '', qty: 1, cashAlt: null };
    case 'honor': return { type, name: '' };
    case 'lottery': return { type, times: 1 };
    case 'coefficient': return { type, value: 1 };
    default: return { type: 'none' };
  }
}

export function OutputInput({ value, onChange, measures, compact, hideType, rateInput }: { rateInput?: React.ReactNode; value: Output; onChange: (o: Output) => void; measures: Measure[]; compact?: boolean; hideType?: boolean }) {
  const locked = useLocked();
  const mScope = { measures, groups: [] as never[] };
  const amountScope = { ...mScope, requiredMeasureUnit: '元' };
  const quantityRef = value.type === 'unitPrice' ? value.qty : undefined;
  const quantity = quantityRef?.kind === 'measure' ? measures.find((m) => m.id === quantityRef.measureId) : undefined;
  return (
    <Space size={6} wrap>
      {!hideType && <Select aria-label="奖励值类型" style={{ width: compact ? 128 : 150 }} value={value.type} options={outputTypeOptions} onChange={(t: Output['type']) => onChange(defaultOutput(t))} />}
      {value.type === 'amount' && <ParamInput value={value.value} unit="元" onChange={(v) => onChange({ ...value, value: v })} />}
      {value.type === 'rate' && (
        <>
          <FieldPicker label="比例计算基数" width={170} value={value.base} scope={amountScope} onChange={(f) => onChange({ ...value, base: f })} />
          <span>×</span>
          {rateInput ?? <ParamInput value={value.value} percent width={110} onChange={(v) => onChange({ ...value, value: v })} />}
        </>
      )}
      {value.type === 'unitPrice' && (
        <>
          <FieldPicker label="计价数量指标" width={170} value={value.qty} scope={{ ...mScope, confirmMeasureUnitChange: true }} onChange={(f) => onChange({ ...value, qty: f })} />
          <span>×</span>
          <ParamInput value={value.value} unit={quantity?.unitLabel ? `元/${quantity.unitLabel}` : '单价'} width={120} onChange={(v) => onChange({ ...value, value: v })} />
          {value.maxQuantity === undefined
            ? !locked && <Button type="link" size="small" onClick={() => onChange({ ...value, maxQuantity: null })}>设置计价数量上限</Button>
            : <Space wrap size={4}>
                <label>每个奖励对象最多计入</label>
                <InputNumber aria-label="计价数量上限" min={0} value={value.maxQuantity} suffix={quantity?.unitLabel} style={{ width: 114 }}
                  onChange={(maxQuantity) => onChange({ ...value, maxQuantity })} />
                {!locked && <Button type="link" size="small" onClick={() => onChange({ ...value, maxQuantity: undefined })}>取消上限</Button>}
              </Space>}
        </>
      )}
      {value.type === 'topUp' && (
        <>
          <ParamInput value={value.target} unit="元" width={120} onChange={(v) => onChange({ ...value, target: v })} />
          <span style={{ color: '#888' }}>减去</span>
          <FieldPicker label="已达金额指标" width={170} value={value.actual} scope={amountScope} onChange={(f) => onChange({ ...value, actual: f })} />
          <span style={{ color: '#888' }}>（不为负）</span>
        </>
      )}
      {value.type === 'goods' && (
        <>
          <Input style={{ width: 120 }} placeholder="实物名称" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
          <InputNumber style={{ width: 90 }} min={1} value={value.qty} suffix="份" onChange={(v) => onChange({ ...value, qty: v ?? 1 })} />
          <InputNumber style={{ width: 130 }} value={value.unitValue} placeholder="折算单价" suffix="元/份" onChange={(v) => onChange({ ...value, unitValue: v })} />
        </>
      )}
      {value.type === 'quota' && (
        <>
          <Input style={{ width: 130 }} placeholder="如：旅游名额、研学名额" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
          <InputNumber style={{ width: 90 }} min={1} value={value.qty} suffix="个" onChange={(v) => onChange({ ...value, qty: v ?? 1 })} />
          <InputNumber style={{ width: 140 }} value={value.cashAlt} placeholder="折现金额" suffix="元" onChange={(v) => onChange({ ...value, cashAlt: v })} />
        </>
      )}
      {value.type === 'honor' && <Input style={{ width: 200 }} placeholder="荣誉名称" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />}
      {value.type === 'lottery' && <InputNumber style={{ width: 100 }} min={1} value={value.times} suffix="次" onChange={(v) => onChange({ ...value, times: v ?? 1 })} />}
    </Space>
  );
}
