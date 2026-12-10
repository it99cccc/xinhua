/**
 * 基础指标选择与指标来源编辑（公共组件，指标中心构建自定义指标时使用）
 *  - SourceEditor：基础指标 + 指标自身的口径选项 + 指标参数
 *  - SliceFields：指标维度的选择控件，按“保单筛选 / 人员筛选 / 口径选项”分别放置
 * 约束：
 *   1. 基础指标只能来自标准库。
 *   2. 指标维度按指标类别带出（03 指标维度），取值来自指标库枚举值，默认不限。
 *   3. 指标维度即该类指标常用的筛选项，与筛选项同名同值；已选取值的属性在“添加筛选项”中不再提供，避免两处录入。
 */
import { useState } from 'react';
import { Button, Flex, InputNumber, Select, Space, Tag, Typography } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import type { Measure, MeasureSource } from '@/types/scheme';
import { commonById, dimensions, indicators, libParams, paramsOfSource, sliceValues } from '@/mock/library';
import type { CatalogIndicator } from '@/utils/indicatorLib';
import { IndicatorGates } from './IndicatorGates';
import { sourceBaseName } from '@/utils/describe';

/* ------------------------------------------------------------------ */
/* 指标维度 ＝ 该类指标常用的筛选项                                     */
/* ------------------------------------------------------------------ */

/**
 * 指标维度与筛选项是同一套字典：维度编码（P-02、O-04…）对应筛选项的 enumSource，名称与取值一致。
 * 指标维度是该类指标默认带出的常用筛选项，在“保单筛选 / 人员筛选”中直接选择；
 * 已在常用项中选了取值的属性，“添加筛选项”中不再重复提供。
 */
const dimsOfCode = (code?: string) => dimensions.filter((d) => !d.retired && !!code && d.enumSource === code && !/推荐人|销售机构/.test(d.name));
/** 指标维度对应的筛选项（同一套字典）；不对应筛选项的返回 undefined */
export const sliceDim = (code?: string) => dimsOfCode(code)[0];
/** 指标维度所属的筛选：保单筛选 / 人员筛选；不对应筛选项的（如继续率口径、计价口径）为指标自身的口径选项 */
export const sliceKind = (code?: string): 'policy' | 'person' | 'own' => {
  const d = dimsOfCode(code)[0];
  return !d ? 'own' : d.group === '保单' ? 'policy' : 'person';
};
/** 缴费年期选了档位后，按年数筛选的同义项也不再提供 */
const ALSO: Record<string, string[]> = { 'P-05': ['D04-05'] };

/** 已在常用筛选中选了取值的筛选项：{ 筛选项 id: 说明 } */
export const sliceLimitedDimensions = (src: MeasureSource): Record<string, string> => {
  const ind = indicators.find((i) => i.id === src.indicatorId);
  const out: Record<string, string> = {};
  (ind?.slices ?? []).filter((x) => src.slices[x.dimension]).forEach((x) => [...dimsOfCode(x.code).map((d) => d.id), ...(ALSO[x.code ?? ''] ?? [])].forEach((id) => { out[id] = '已在常用筛选中选择'; }));
  return out;
};

/** 一组指标维度的选择控件（标签 + 下拉） */
export function SliceFields({ value, onChange, kind }: { value: MeasureSource; onChange: (s: MeasureSource) => void; kind: 'policy' | 'person' | 'own' }) {
  const ind = indicators.find((i) => i.id === value.indicatorId);
  const [added, setAdded] = useState<string[]>([]);
  const list = (ind?.slices ?? []).filter((x) => sliceKind(x.code) === kind);
  const setSlice = (dimension: string, v: string | string[] | undefined) => {
    const n = { ...value.slices };
    const text = Array.isArray(v) ? v.join('、') : v ?? '';
    if (!text || text === '不限') delete n[dimension]; else n[dimension] = text;
    onChange({ ...value, slices: n });
  };
  if (!list.length) return null;
  // 口径选项较多时只显示已取值的维度，其余按需添加
  const optional = list.filter((x) => x.role.startsWith('可选'));
  const condensed = kind === 'own' && optional.length > 4;
  const shown = (x: (typeof list)[number]) => !condensed || !!value.slices[x.dimension] || added.includes(x.dimension);
  return (
    <Flex gap={8} wrap>
      {list.filter((x) => x.role.startsWith('定义内含')).map((x) => (
        <Tag key={x.dimension} variant="filled" style={{ padding: '4px 8px', marginInlineEnd: 0 }}>{x.dimension}：{x.values.join('/')}（定义内含）</Tag>
      ))}
      {optional.filter(shown).map((x) => (
        <Space.Compact key={x.dimension}>
          <span className="slice-label">{x.dimension}</span>
          {x.multi ? (
            <Select aria-label={x.dimension} mode="multiple" style={{ minWidth: 150 }} placeholder="不限" maxTagCount={2} popupMatchSelectWidth={false}
              value={sliceValues(value.slices[x.dimension])} onChange={(v: string[]) => setSlice(x.dimension, v)} options={x.values.map((v) => ({ value: v, label: v }))} />
          ) : (
            <Select aria-label={x.dimension} style={{ width: x.values.length > 30 ? 230 : 150 }} showSearch={x.values.length > 8} optionFilterProp="label" popupMatchSelectWidth={false}
              value={value.slices[x.dimension] ?? '不限'} onChange={(v) => setSlice(x.dimension, v)}
              options={[{ value: '不限', label: '不限' }, ...x.values.map((v) => ({ value: v, label: v }))]} />
          )}
          {condensed && <Button aria-label={`移除${x.dimension}`} title="移除该过滤维度" icon={<CloseOutlined />} onClick={() => { setSlice(x.dimension, undefined); setAdded(added.filter((d) => d !== x.dimension)); }} />}
        </Space.Compact>
      ))}
      {condensed && optional.some((x) => !shown(x)) && (
        <Select aria-label="添加过滤维度" style={{ width: 160 }} showSearch optionFilterProp="label" popupMatchSelectWidth={false} placeholder="添加过滤维度…" value={null}
          options={optional.filter((x) => !shown(x)).map((x) => ({ value: x.dimension, label: x.dimension }))} onChange={(v: string | null) => { if (v) setAdded([...added, v]); }} />
      )}
    </Flex>
  );
}

/** 指标来源编辑：指标 + 指标维度 + 指标参数
 *  part 省略时渲染全部；'slices' 只渲染指标自身过滤维度；'params' 只渲染口径说明 + 参数 + 计入门槛 */
export function SourceEditor({ value, onChange, measures = [], selfId, refs, channel, catalog, part }: {
  value: MeasureSource; onChange: (s: MeasureSource) => void; measures?: Measure[]; selfId?: string; channel?: string; catalog: CatalogIndicator[];
  /** 指标中心构建时：指标参数引用其他指标（判定指标）从指标库选择 */
  refs?: { options: { value: string; label: string }[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void };
  part?: 'slices' | 'params';
}) {
  const ind = indicators.find((i) => i.id === value.indicatorId);
  const params = paramsOfSource(value);
  const common = commonById(value.common?.id);
  const showSlices = part !== 'params';
  const showParams = part !== 'slices';

  return (
    <div className="source-box">
      {ind && (
        <>
          {showSlices && ind.slices.some((x) => sliceKind(x.code) === 'own') && (
            <Flex gap={8} align="flex-start" style={{ marginTop: 10 }}>
              <Typography.Text type="secondary" style={{ width: 64, paddingTop: 4, flex: 'none' }}>{ind.retired ? '口径选项' : '过滤维度'}</Typography.Text>
              <div style={{ flex: 1 }}><SliceFields value={value} onChange={onChange} kind="own" /></div>
            </Flex>
          )}
          {showParams && common?.mode === 'complex' && common.combo && (
            <Flex gap={8} align="flex-start" style={{ marginTop: 10 }}>
              <Typography.Text type="secondary" style={{ width: 64, flex: 'none' }}>口径说明</Typography.Text>
              <Typography.Text style={{ flex: 1, fontSize: 12.5 }}>{common.combo}<Typography.Text type="secondary" style={{ fontSize: 12.5 }}>（取自常用指标 {common.id} {common.name} 的组合定义，请核对计算公式）</Typography.Text></Typography.Text>
            </Flex>
          )}
          {showParams && !!params?.length && (
            <Flex gap={8} align="flex-start" style={{ marginTop: 10 }}>
              <Typography.Text type="secondary" style={{ width: 64, paddingTop: 4, flex: 'none' }}>{common ? '预设参数' : '指标参数'}</Typography.Text>
              <Flex gap={12} wrap style={{ flex: 1 }}>
                {params.map((p) => (
                  <Space.Compact key={p.key}>
                    <span className="slice-label">{common && libParams.some(param => param.id === p.key && param.type === '取值' && /计入比例|折算/.test(param.name)) ? '折算 · ' : ''}{p.label}</span>
                    {p.type === 'measure' && refs ? (
                      <Select style={{ width: 320 }} showSearch optionFilterProp="label" placeholder="选择指标" value={refs.value[p.key] ?? undefined}
                        onChange={(v) => refs.onChange({ ...refs.value, [p.key]: v })} options={refs.options} />
                    ) : p.type === 'measure' ? (
                      <Select style={{ width: 280 }} placeholder="选择本方案已引用的指标" value={(value.params?.[p.key] as string) ?? undefined}
                        onChange={(v) => onChange({ ...value, params: { ...value.params, [p.key]: v } })}
                        options={measures.filter((m) => m.id !== selfId).map((m) => ({ value: m.id, label: sourceBaseName(m.source) }))} />
                    ) : (
                      <InputNumber style={{ width: 140 }} value={(value.params?.[p.key] as number) ?? null} placeholder={p.defaultValue != null ? String(p.defaultValue) : '请输入'} suffix={p.unit}
                        onChange={(v) => onChange({ ...value, params: { ...value.params, [p.key]: v } })} />
                    )}
                  </Space.Compact>
                ))}
              </Flex>
            </Flex>
          )}
          {showParams && !ind.retired && <IndicatorGates catalog={catalog} basisId={ind.id} channel={channel} gates={value.entryGates ?? []} onChange={gates => {
            const next = { ...value };
            if (gates.length) next.entryGates = gates; else delete next.entryGates;
            onChange(next);
          }} />}
        </>
      )}
    </div>
  );
}

export const aggregateOf = (agg?: string): Measure['aggregate'] => {
  const a = (agg ?? '').toUpperCase();
  if (a.includes('DISTINCT')) return 'countDistinct';
  if (a.includes('COUNT')) return 'count';
  if (a.includes('RATIO') || a.includes('比')) return 'ratio';
  if (a.includes('MAX')) return 'max';
  if (a.includes('AVG')) return 'avg';
  return 'sum';
};
