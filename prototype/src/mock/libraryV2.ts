/**
 * 指标库 v2（只读）：《新华人寿·方案管理指标库_v2》
 *  - 常用指标（02，198 条）：方案里反复出现的指标，由基础本体加过滤维度、阈值得到；独立的只读层
 *  - 基础本体（03，70 条）：即“基础指标”页展示的内容，可用于构建自定义指标
 *  - 过滤维度（04，11 个指标分类 + 全类别，55 个维度码）及取值（07）
 *  - 参数（05，60 个）、阈值档位（06，64 档）
 * 由 tools/build_library_v2.py 生成 standard-library-v2.json，前端不手工维护。
 * 上一版基础指标（IDX-xx）保留在 standard-library.json 中并置为停用，见 mock/library.ts。
 */
import v2 from './standard-library-v2.json';
import type { DataStatus, Indicator, IndicatorParam } from '@/types/scheme';

export type LibChannel = '个险' | '团险' | '银代' | '收展';
/** 过滤维度（04 维度库 + 07 枚举值） */
export interface LibDimension {
  code: string; name: string; multi: boolean; values: string[]; source: string;
  /** 适用渠道、默认值、值域类型（枚举 / 数值 / 代码集 / 外部表）、所属指标分类 */
  channelScope?: string; defaultValue?: string; valueType?: string; categories?: string[];
  /** 与方案已有设置重叠的口径维度：不作为本体的可选过滤维度，值为由方案的哪项设置承接 */
  overlap?: string;
}
/** 常用指标（02） */
export interface CommonIndicator {
  id: string; name: string; category: string;
  /** 机构范围：全国 / 总公司 / 分公司清单（orgs） */
  orgScope: string; orgs: string[];
  /** 渠道范围：全渠道或四类渠道的组合 */
  channelScope: string; channels: LibChannel[];
  alias: string[]; definition: string;
  /** 对象编码（基础本体）；对象类型：本体 / 组合 */
  objects: string[]; objectType: '本体' | '组合';
  /** 带入方案的方式：ontology 引用本体；ratio 简单比率，接复合指标；complex 写法复杂的组合，保留业务定义、配置公式后引用；
   *  formula 已配好公式的判定 / 比率；count 以判定指标按门槛计数（达标次数 / 达标人数，项目常用指标） */
  mode: 'ontology' | 'ratio' | 'formula' | 'complex' | 'count';
  aggregateLabel: string; aggregate: string;
  /** 已绑定的过滤维度及取值（原样） */
  bound: { code: string; name: string; value: string; isDefault: boolean }[];
  /** 可带入方案的预设维度取值：维度名称 → 取值（多个取值以“、”连接） */
  preset: Record<string, string>;
  /** 不作为预设带入的绑定取值与组成说明（只读） */
  notes: { code: string; name: string; value: string; why: string }[];
  /** 组合定义 */
  combo: string | null;
  formula?: { text: string; refs: Record<string, string> };
  /** 阈值（方案判定门槛）、参数编码（05）、阈值档位编码（06） */
  threshold: string; params: string[]; tiers: string[];
  unit: string; period: string; dataStatus: DataStatus;
}
/** 参数（05） */
export interface LibParam { id: string; name: string; channelScope: string; channels: LibChannel[]; kind: string; unit: string; note: string; type: string; defaultText: string; defaultValue: number | null }
/** 阈值档位（06） */
export interface LibTier { id: string; param: string; anchor: string; seq: number; op: string; min: number | null; max: number | null; label: string; unit: string; indicators: string[]; note: string; level: string; channelScope: string; channels: LibChannel[]; combine: string }

export const v2Source: string = v2.source;
export const v2Categories: string[] = v2.categories;
export const v2CategoryDims = v2.categoryDims as Record<string, string[]>;
export const v2Dimensions: LibDimension[] = v2.dimensions.map((d) => ({
  code: d.code, name: d.name, multi: d.multi, values: d.values, source: '07 枚举值', channelScope: d.channelScope, defaultValue: d.defaultValue, valueType: d.valueType, categories: d.categories,
  ...((d as { overlap?: string }).overlap ? { overlap: (d as { overlap?: string }).overlap } : {}),
}));
export const commonIndicators = v2.common as unknown as CommonIndicator[];
export const libParams = v2.params as unknown as LibParam[];
export const libTiers = v2.tiers as unknown as LibTier[];
/** 上一版基础指标与新库的对应：to 为空 = 新库无对应 */
export const legacyMap = v2.legacy as Record<string, { to: string | null; toName: string | null; note?: string }>;

/* ------------------------------------------------------------------ */
/* 项目常用指标：达标次数 / 达标人数（以判定指标按门槛计数）、新人首月转正（判定）  */
/*  与 v2 标准库分开维护，不计入 198 条；在指标选择、常用指标页与标准库一并列出。    */
/*  countSeed / formula 的具体口径由 utils/indicatorLib.commonDef 读取生成。        */
/* ------------------------------------------------------------------ */
const proj = (p: Partial<CommonIndicator> & Pick<CommonIndicator, 'id' | 'name' | 'category' | 'mode' | 'aggregateLabel' | 'aggregate' | 'unit' | 'objects'>): CommonIndicator => ({
  orgScope: '全国', orgs: [], channelScope: '全渠道', channels: [], alias: [], definition: '', objectType: '组合',
  bound: [], preset: {}, notes: [], combo: null, threshold: '', params: [], tiers: [], period: '方案期间', dataStatus: 'mapped', ...p,
});
/** 项目常用指标附带的口径种子：countSeed = 达标计数模板；formulaText/formulaRefs = 判定公式 */
export interface ProjectCommonSeed { countSeed?: { kind: 'periods' | 'objects' }; formulaText?: string; formulaRefs?: Record<string, string> }
export const projectCommonSeeds: Record<string, ProjectCommonSeed> = {
  'B-PRJ-01': { countSeed: { kind: 'periods' } },
  'B-PRJ-02': { countSeed: { kind: 'objects' } },
  'B-PRJ-03': { formulaText: '[FYC] ≥ 3500 且 [保单件数] ≥ 2', formulaRefs: { FYC: 'B-CM-01', 保单件数: 'B-CS-01' } },
};
export const projectCommons: CommonIndicator[] = [
  proj({ id: 'B-PRJ-01', name: '达标次数', category: '人力类', mode: 'count', aggregateLabel: '达标次数', aggregate: 'COUNT', unit: '次',
    objects: ['B-CM-01'], definition: '按判定指标与门槛逐期判断是否达标，统计达标的期数（按月 / 按季，连续 / 累计）。' }),
  proj({ id: 'B-PRJ-02', name: '达标人数', category: '人力类', mode: 'count', aggregateLabel: '达标人数', aggregate: 'COUNT DISTINCT', unit: '人',
    objects: ['B-CM-01'], definition: '按判定指标与门槛逐人判断是否达标，统计达标的人数（或营业组、机构等计数单位）。' }),
  proj({ id: 'B-PRJ-03', name: '新人首月转正', category: '人力类', mode: 'formula', aggregateLabel: '是否达标', aggregate: 'MAX', unit: '是/否',
    objects: ['B-CM-01'], definition: '个人考核期首个考核月内 FYC≥3,500 元且保单件数≥2 件为转正（默认值，可调）。',
    formula: { text: projectCommonSeeds['B-PRJ-03'].formulaText!, refs: projectCommonSeeds['B-PRJ-03'].formulaRefs! } }),
];

const byId = new Map([...commonIndicators, ...projectCommons].map((c) => [c.id, c]));
/** 标准库常用指标（198）＋项目常用指标：指标选择、常用指标页一并列出；标准库计数、回归仍只用 commonIndicators */
export const allCommonIndicators: CommonIndicator[] = [...commonIndicators, ...projectCommons];
export const commonById = (id?: string) => (id ? byId.get(id) : undefined);
const dimOf = new Map(v2Dimensions.map((d) => [d.code, d]));
/** 常用指标里以多个取值绑定的维度（如 A-19 的缴费年期），在本体上按可多选处理 */
const multiByPreset = new Set(commonIndicators.flatMap((c) => c.bound.filter((b) => !b.isDefault && b.value.includes('、')).map((b) => b.code)));

/** 基础本体：以基础指标的结构提供（slices = 所属分类的过滤维度 + 全类别中的渠道、业务来源 + 常用指标实际绑定的维度） */
export const ontologyIndicators: Indicator[] = v2.ontologies.map((o) => ({
  id: o.id, name: o.name, category: o.category, domains: [o.category], unit: o.unit, aggregate: o.aggregate, aggregateLabel: o.aggregateLabel,
  definition: o.definition, parts: o.parts ?? undefined, usedBy: o.usedBy, perf: o.perf, dataStatus: o.dataStatus as DataStatus,
  slices: o.dims.map((code) => { const d = dimOf.get(code)!; return { code, dimension: d.name, role: '可选', multi: d.multi || multiByPreset.has(code), values: d.values }; }),
}));

/* ------------------------------------------------------------------ */
/* 阈值：06 档位与 05 参数 → 指标参数                                   */
/* ------------------------------------------------------------------ */

const shortAnchor = (s: string) => s.replace(/(门槛|阈值|底线)$/, '');
/**
 * 常用指标的默认门槛：
 *  - 参数在 06 有针对本指标的档位：每档一项（单一档一项；按渠道的只取本渠道的档；按阶段、择高的各档分别列出），默认值取档位下限；
 *  - 参数在 06 没有档位：取 05 的默认值，“方案给定”的留空，由方案填写。
 * channel 为指标库的渠道分类（个险 / 团险 / 银代 / 收展）；不传则不按渠道筛选。
 */
export function thresholdParams(c: CommonIndicator, channel?: LibChannel | null): IndicatorParam[] {
  return c.params.flatMap((code): IndicatorParam[] => {
    const p = libParams.find((x) => x.id === code);
    let tiers = libTiers.filter((t) => t.param === code && t.indicators.includes(c.id) && t.min != null);
    if (!tiers.length) return p ? [{ key: code, label: p.name, type: 'number', unit: p.unit, defaultValue: p.defaultValue }] : [];
    if (channel && tiers[0].combine === '按渠道' && tiers.some((t) => t.channels.includes(channel))) tiers = tiers.filter((t) => t.channels.includes(channel));
    const sameLabel = new Set(tiers.map((t) => t.label)).size < tiers.length;
    return tiers.map((t) => {
      const tag = tiers.length === 1 ? '' : `·${sameLabel ? t.note : t.label}`;
      return { key: tiers.length === 1 ? code : t.id, label: `${t.anchor}${tag}（${shortAnchor(t.anchor)}${tag} ${t.op}）`, type: 'number', unit: t.unit, defaultValue: t.min };
    });
  });
}
/** 常用指标的全部门槛项（不分渠道），用于按已保存的参数键回显 */
export const allThresholdParams = (c: CommonIndicator): IndicatorParam[] => {
  const seen = new Set<string>();
  return [null, '个险', '团险', '银代', '收展'].flatMap((ch) => thresholdParams(c, ch as LibChannel | null)).filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)));
};
