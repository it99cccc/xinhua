import { Button, Flex, InputNumber, Select, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { IndicatorConversion } from '@/types/scheme';
import { dimensions } from '@/mock/library';
import { PRODUCT_DIM_IDS } from '@/utils/fixedRules';
import { CONV_COMMON, convText, conversionProblem, isRestConv, pctOf } from '@/utils/caliberRules';
import { ConditionList, newId } from './ConditionBuilder';

export function IndicatorConversions({ value, onChange }: {
  value: IndicatorConversion[]; onChange: (rules: IndicatorConversion[]) => void;
}) {
  const convRules = value.filter(rule => !isRestConv(rule));
  const convRest = value.find(isRestConv);
  const putConv = (rules: IndicatorConversion[], rest?: IndicatorConversion) => onChange(rest ? [...rules, rest] : rules);
  const editConv = (index: number, patch: Partial<IndicatorConversion>) => {
    const updated = { ...convRules[index], ...patch };
    updated.label = convText(updated.condition, updated.factor);
    putConv(convRules.map((rule, i) => i === index ? updated : rule), convRest);
  };
  const addConv = (id: string) => {
    const dim = dimensions.find(d => d.id === id);
    if (!dim) return;
    const op = dim.operators.includes('in') ? 'in' : dim.operators[0];
    putConv([...convRules, { condition: [{ id: newId('c'), field: { kind: 'dimension', dimensionId: id }, op, value: op === 'in' ? [] : undefined }], factor: 1, label: '' }], convRest);
  };
  return (
    <div className="builder-block">
      {convRules.length > 1 && <Typography.Text type="secondary">一张保单命中多条时，按第一条计入。</Typography.Text>}
      {convRules.map((c, i) => (
        <Flex key={i} gap={8} align="flex-start" className="conv-rule">
          <div style={{ flex: 1, minWidth: 0 }}>
            <ConditionList value={c.condition} onChange={(v) => (v.length ? editConv(i, { condition: v }) : putConv(convRules.filter((_, k) => k !== i), convRest))} emptyText="" addText="且满足"
              scope={{ dimensionIds: [...new Set([...PRODUCT_DIM_IDS, ...c.condition.flatMap(row => row.field.kind === 'dimension' ? [row.field.dimensionId] : [])])] }} />
          </div>
          <Flex gap={6} align="center" style={{ flex: 'none', paddingTop: 2 }}>
            <span>按</span>
            <InputNumber aria-label="计入比例" size="small" style={{ width: 96 }} min={0} max={1000} suffix="%" value={pctOf(c.factor)} onChange={(v) => editConv(i, { factor: (v ?? 100) / 100 })} />
            <span>计入</span>
            <Button size="small" type="text" aria-label="删除折算" icon={<DeleteOutlined />} onClick={() => putConv(convRules.filter((_, k) => k !== i), convRest)} />
          </Flex>
        </Flex>
      ))}
      {(convRules.length > 0 || convRest) && (
        <Flex gap={6} align="center" className="conv-rest">
          <span>其余保单按</span>
          <InputNumber aria-label="其余保单计入比例" size="small" style={{ width: 96 }} min={0} max={1000} suffix="%" value={pctOf(convRest?.factor ?? 1)}
            onChange={(v) => putConv(convRules, v == null || v === 100 ? undefined : { condition: [], factor: v / 100, label: convText([], v / 100) })} />
          <span>计入</span>
        </Flex>
      )}
      <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: convRules.length ? 8 : 0 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{convRules.length ? '继续添加：' : '添加折算：'}</Typography.Text>
        {CONV_COMMON.map((id) => <Button key={id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addConv(id)}>按{dimensions.find((d) => d.id === id)?.name}</Button>)}
        <Select aria-label="按其他保单属性折算" size="small" showSearch optionFilterProp="label" style={{ width: 170 }} popupMatchSelectWidth={false} placeholder="按其他保单属性…" value={null}
          options={PRODUCT_DIM_IDS.filter((id) => !CONV_COMMON.includes(id)).map((id) => ({ value: id, label: dimensions.find((d) => d.id === id)?.name ?? id }))}
          onChange={(id: string | null) => { if (id) addConv(id); }} />
      </Flex>
      {conversionProblem(value) && <Typography.Text type="danger" role="alert">{conversionProblem(value)}</Typography.Text>}
    </div>
  );
}
