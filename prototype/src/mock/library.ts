import { hebeiBranches } from './hebeiBranches';
/**
 * 标准库（只读）
 *  - 基础指标、过滤维度、常用指标、参数与阈值档位：《新华人寿·方案管理指标库_v2》，见 mock/libraryV2.ts
 *  - 上一版基础指标（IDX-xx，已停用）、机构清单：上一版指标库（standard-library.json）
 *  - 筛选项：保单筛选（D04）、人员筛选（D05）。与指标维度含义相同的项，名称与取值同指标库枚举值；指标库未收录的属性沿用标准维度库；
 *    非属性项（应引用指标、属于折算或时间）已移出，标 retired，仅供已有配置回显
 *  由 tools/build_library_from_xlsx.py 生成 standard-library.json，前端不手工维护。
 *  项目补充项（NEW-xx）：标准维度库与指标库均未收录、现有方案已使用的属性，清单提请咨询端补入。
 *
 * 数据可得性：已接入 / 未接入 / 需导入数据 / 无数据源（文案见 utils/labels.ts DATA_STATUS）。
 */
import lib from './standard-library.json';
import { indicatorDataStatus } from './indicatorStatus';
import { allThresholdParams, commonById, commonIndicators, legacyMap, ontologyIndicators, v2Categories, v2Dimensions, type LibDimension } from './libraryV2';
export * from './libraryV2';
import type { Dimension, Indicator, IndicatorParam, Operator, OrgNode, SchemeBasic } from '@/types/scheme';

type RawDim = (typeof lib.dimensions)[number];

/**
 * 指标参数：定义中含“门槛/阈值”的指标，引用时须填写参数。
 */
const indicatorParams: Record<string, IndicatorParam[]> = {
  'IDX-12': [{ key: 'threshold', label: '合格标准（FYC ≥）', type: 'number', unit: '元', defaultValue: 3500 }],
  'IDX-13': [{ key: 'threshold', label: '绩优标准（FYC ≥）', type: 'number', unit: '元', defaultValue: 3000 }],
  'IDX-17': [{ key: 'threshold', label: '出勤天数门槛（≥）', type: 'number', unit: '天' }],
  'IDX-22': [{ key: 'threshold', label: '继续率阈值（低于）', type: 'number', unit: '%' }],
  'IDX-25': [{ key: 'threshold', label: '组内达标人数门槛（≥）', type: 'number', unit: '人' }],
  'IDX-65': [{ key: 'basis', label: '判定指标', type: 'measure' }, { key: 'threshold', label: '达标阈值（≥）', type: 'number' }],
};

/** 过滤维度（指标库 v2：04 维度库 + 07 枚举值）：编码、名称、是否多选、取值 */
export type IndicatorDimension = LibDimension;
export const indicatorDimensions: IndicatorDimension[] = v2Dimensions;
/** 指标分类（指标库 v2 的 11 个分类） */
export const indicatorCategories: string[] = v2Categories;
/** 上一版指标维度（8 类 14 项，含 R-04b、X-01）：仅供已停用的基础指标回显 */
export const legacyIndicatorDimensions: IndicatorDimension[] = lib.indicatorDimensions;
const dimByCode = new Map(legacyIndicatorDimensions.map((d) => [d.code, d]));
type RawSlice = { code: string; dimension: string; role: string; fixed?: string };
const hydrate = (s: RawSlice): Indicator['slices'][number] => {
  const d = dimByCode.get(s.code);
  return { code: s.code, dimension: s.dimension, role: s.role, multi: !!d?.multi, values: s.fixed ? [s.fixed] : d?.values ?? [] };
};

/**
 * 预算科目默认值：按子类带出，可修改。
 * 值与 finance-subject-options.json 的“代码 名称”一致。
 */
export const defaultBudgetSubject: Record<string, string> = {
  'BD-01': '11500010 激励推动费', 'BD-02': '11500010 激励推动费', 'BD-03': '11500010 激励推动费',
  'ZD-01': '12600010 新增组织发展', 'ZD-02': '12600010 新增组织发展', 'ZD-03': '12600030 内部晋升组织发展', 'ZD-04': '12600020 外部引进组织发展',
  'JG-01': '11500012 基础管理支持', 'JG-02': '11500012 基础管理支持', 'JG-03': '12300050 外勤专业训练费', 'JG-04': '12800013 基础管理活动费',
  'KH-01': '11500011 客户经营支持', 'KH-02': '12800011 客户经营活动费',
};

/** 跨分类调整只更新系统推荐的科目，手动选择和历史科目均可单独维护。 */
export function setSchemeCategory(basic: SchemeBasic, category: SchemeBasic['category'], subCategory: string) {
  if (!basic.budgetSubject || (basic.budgetSubjectFollowsCategory && basic.budgetSubject === defaultBudgetSubject[basic.subCategory])) {
    basic.budgetSubject = defaultBudgetSubject[subCategory] ?? null;
    basic.budgetSubjectFollowsCategory = true;
  }
  basic.category = category;
  basic.subCategory = subCategory;
}

/** 上一版基础指标（IDX-xx）：全部停用，保留供已有方案、自定义指标回显与计算 */
const retiredIndicators: Indicator[] = lib.indicators.map((i) => ({
    id: i.id, name: i.name, category: i.category, domains: i.domains, kind: i.kind, unit: i.unit, aggregate: i.aggregate, aggregateLabel: i.aggregateLabel,
    definition: i.definition, formula: i.formula, alias: i.alias, note: i.note ?? undefined, perf: i.perf,
    slices: (i.slices as RawSlice[]).map(hydrate), params: indicatorParams[i.id], dataStatus: indicatorDataStatus(i.id),
    retired: true, successor: legacyMap[i.id],
}));
/** 基础指标：现行为指标库的 70 个基础本体（B-xx）；其后为已停用的上一版基础指标 */
export const indicators: Indicator[] = [...ontologyIndicators, ...retiredIndicators];
/** 可供选择的基础指标（不含已停用） */
export const activeIndicators = indicators.filter((i) => !i.retired);
/** 同一本体、无额外筛选或门槛的常用指标可为搜索提供业务别名。 */
export function baseSearchAliases(indicator: Indicator) {
  const aliases = commonIndicators.filter(c => c.mode === 'ontology' && c.objects.length === 1 && c.objects[0] === indicator.id
    && !Object.keys(c.preset).length && !c.notes.length && !c.params.length && !c.tiers.length && (!c.threshold || c.threshold === '无'))
    .flatMap(c => [c.name, ...c.alias]);
  return [indicator.alias, ...new Set(aliases)].filter(Boolean).join(' ');
}
/**
 * 指标参数：取自常用指标的，为其默认门槛（06 阈值档位、05 参数）中已写入的各项；其余为基础指标自带的参数（仅上一版指标有）。
 */
export const paramsOfSource = (src: { indicatorId: string; common?: { id: string }; params?: Record<string, unknown> }) => {
  const c = commonById(src.common?.id);
  if (c) return allThresholdParams(c).filter((p) => !!src.params && p.key in src.params);
  return indicators.find((i) => i.id === src.indicatorId)?.params;
};

/** 业绩类指标（保费、件数、FYC）：适用业绩认定时间与险种折算 */
export const isPerf = (indicatorId: string) => !!indicators.find((i) => i.id === indicatorId)?.perf;
/** 多选维度的取值以“、”连接保存 */
export const sliceValues = (v?: string) => (v ? v.split('、').filter(Boolean) : []);

const unitOf = (d: RawDim) => (d.name.includes('（天）') ? '天' : d.name.includes('（年）') ? '年' : d.name.includes('（月）') ? '月' : d.name.includes('年龄') ? '周岁' : d.name.includes('率') ? '%' : d.name.includes('FYC') || d.name.includes('保费') ? '元' : undefined);

export const proposedDimensions: Dimension[] = [
  { id: 'NEW-07', name: '预收日期', pool: '建议新增', group: '保单', origin: '项目补充', valueType: 'dateRange', operators: ['gte', 'lte', 'between', 'eq'], dataStatus: 'pending', note: '按保单保费预收的业务日期筛选，源系统字段待确认。' },
  { id: 'NEW-01', name: '新人标识（未产生13个月继续率）', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'bool', operators: ['isTrue', 'isFalse'], dataStatus: 'pending', note: '用于按“新人 / 非新人”分设出勤、门槛标准的方案；司龄字段不能等价表达。' },
  { id: 'NEW-02', name: '合作银行 / 网点', pool: '建议新增', group: '组织', origin: '项目补充', valueType: 'multiEnum', operators: ['in', 'notIn'], dataStatus: 'pending', options: [{ value: '工商银行', label: '工商银行' }, { value: '建设银行', label: '建设银行' }, { value: '农业银行', label: '农业银行' }, { value: '中国银行', label: '中国银行' }, { value: '邮储银行', label: '邮储银行' }], note: '用于银代渠道按合作银行、网点区分标准的方案。' },
  { id: 'NEW-03', name: '低继续率人员标识（按考核期）', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'bool', operators: ['isTrue', 'isFalse'], dataStatus: 'import', note: '用于“上一考核期低继续率人员不享受本期方案”一类规定；认定结果由继续率考核产生，按考核期导入。' },
  { id: 'NEW-04', name: '客户签收日期', pool: '建议新增', group: '保单', origin: '项目补充', valueType: 'date', operators: ['lte', 'gte', 'between'], dataStatus: 'pending', note: '用于“次月5日前客户签收”一类业绩认定截止要求。' },
  { id: 'NEW-06', name: '单场到场人数', pool: '建议新增', group: '活动', origin: '项目补充', valueType: 'number', operators: ['gte', 'gt', 'lte', 'lt', 'between'], unit: '人', dataStatus: 'import', note: '活动记录的属性：每场活动的到场客户数。用作分档依据时，每场活动分别落档。' },
  { id: 'NEW-08', name: '上岗日期', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'dateRange', operators: ['gte', 'lte', 'between', 'eq'], dataStatus: 'pending', note: '个人考核期的起点之一（如“上岗后第1至第3个考核月”），亦可作人员筛选。依据：ZJ-042、ZJ-043。' },
  { id: 'NEW-09', name: '定级日期', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'dateRange', operators: ['gte', 'lte', 'between', 'eq'], dataStatus: 'pending', note: '主管定级日期，个人考核期的起点之一。依据：HQ-117、HQ-210。' },
  { id: 'NEW-10', name: '结训日期', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'dateRange', operators: ['gte', 'lte', 'between', 'eq'], dataStatus: 'pending', note: '新人培训结业日期，个人考核期的起点之一。依据：HB-015。' },
  { id: 'NEW-11', name: '所在营业部类型', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'enum', operators: ['eq', 'ne'], dataStatus: 'pending', options: [{ value: '直辖部', label: '直辖部' }, { value: '非直辖部', label: '非直辖部' }], note: '营业区统计“不含直辖部”时在人员筛选中使用。依据：NM-006、HEB-003。' },
  { id: 'NEW-12', name: '营业组无主管', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'bool', operators: ['isTrue', 'isFalse'], dataStatus: 'pending', note: '人员所在营业组当前无主管（原文称“无头组”）。依据：HB-083。' },
  { id: 'NEW-13', name: '新人责任津贴资格', pool: '建议新增', group: '人员', origin: '项目补充', valueType: 'bool', operators: ['isTrue', 'isFalse'], dataStatus: 'import', note: '新人当期是否具备责任津贴资格，由基本法考核结果导入。' },
  { id: 'NEW-05', name: '拆单件标识', pool: '建议新增', group: '保单', origin: '项目补充', valueType: 'bool', operators: ['isTrue', 'isFalse'], dataStatus: 'pending', note: '用于“拆单件不计入方案”一类风险保单剔除要求。' },
];

export const dimensions: Dimension[] = [
  ...lib.dimensions.map((d) => ({
    id: d.id, name: d.name, pool: d.pool as 'D04' | 'D05', group: d.group as Dimension['group'],
    objectTypes: (d as { objectCodes?: string }).objectCodes?.match(/0[123]/g)
      ?.map((code): 'person' | 'org' => code === '03' ? 'org' : 'person'),
    valueType: d.valueType as Dimension['valueType'], options: d.options, operators: d.operators as Operator[],
    dataStatus: d.dataStatus as Dimension['dataStatus'], note: d.note, landing: d.landing, sourceField: d.sourceField, unit: unitOf(d),
    stdName: (d as { stdName?: string }).stdName, enumSource: (d as { enumSource?: string }).enumSource, origin: (d as { origin?: string }).origin,
    retired: (d as { retired?: Dimension['retired'] }).retired,
  })),
  ...proposedDimensions,
];

/** 可供选择的筛选项（不含已移出的非属性项） */
export const activeDimensions = dimensions.filter((d) => !d.retired);

export const orgTree: OrgNode[] = [
  { id: 'HQ', name: '总公司', level: '总公司' },
  {
    id: 'HB', name: '湖北分公司', level: '分公司',
    children: ['武汉', '襄阳', '孝感', '宜昌', '荆州', '十堰', '潜江', '黄石', '黄冈', '恩施', '咸宁', '随州', '荆门'].map((n, i) => ({ id: `HB-${String(i + 1).padStart(2, '0')}`, name: `${n}中支`, level: '中支' as const })),
  },
  { id: 'ZJ', name: '浙江分公司', level: '分公司', children: [
    { id: 'ZJ-LS', name: '丽水中支', level: '中支' },
    ...([['HZ', '杭州'], ['WZ', '温州'], ['HUZ', '湖州'], ['JH', '金华'], ['JX', '嘉兴'], ['TZ', '台州'], ['SX', '绍兴'], ['QZ', '衢州']] as const)
      .map(([code, city]) => ({ id: `ZJ-${code}`, name: `${city}中支`, level: '中支' as const })),
  ] },
  { id: 'NM', name: '内蒙古分公司', level: '分公司', children: [{ id: 'NM-HH', name: '呼和浩特中支', level: '中支' }] },
  // 其余分公司取自指标库枚举值 ORG-01 机构（35 家分公司口径），顺序与指标库一致
  ...lib.orgs
    .filter((n) => n.endsWith('分公司') && !['湖北分公司', '浙江分公司', '内蒙古分公司'].includes(n))
    .map((n) => ({ id: `BR-${String(lib.orgs.indexOf(n)).padStart(2, '0')}`, name: n, level: '分公司' as const,
      ...(n === '河北分公司' ? { children: hebeiBranches.map(b => ({ id: b.id, name: b.city + '中支', level: '中支' as const })) } : {}) })),
];

export const flatOrgs = (() => {
  const out: OrgNode[] = [];
  const walk = (ns: OrgNode[]) => ns.forEach((n) => { out.push(n); if (n.children) walk(n.children); });
  walk(orgTree);
  return out;
})();

const orgParents = new Map<string, string>();
function indexParents(nodes: OrgNode[], parent: string) {
  for (const node of nodes) {
    if (node.id !== 'HQ') orgParents.set(node.id, parent);
    if (node.children) indexParents(node.children, node.id);
  }
}
indexParents(orgTree, 'HQ');
export const parentOrgId = (id: string) => id === 'HQ' ? null : orgParents.get(id) ?? 'HQ';
export function provinceOrgId(id: string): string {
  const parent = parentOrgId(id);
  return parent && parent !== 'HQ' ? provinceOrgId(parent) : id;
}
export function issuingLevel(id: string): SchemeBasic['initiatorLevel'] {
  const level = flatOrgs.find(o => o.id === id)?.level;
  return level === '总公司' || level === '中支' || level === '支公司' ? level : '分公司';
}
export const orgName = (id: string) => flatOrgs.find((o) => o.id === id)?.name ?? id;

/** 大类 / 子类（D01-03/04，固定 13 项） */
export const categories = [
  { value: 'BD', label: '业务推动', children: [{ value: 'BD-01', label: '产品推动类' }, { value: 'BD-02', label: '队伍推动类' }, { value: 'BD-03', label: '目标推动类' }] },
  { value: 'ZD', label: '组织发展', children: [{ value: 'ZD-01', label: '增员招募类' }, { value: 'ZD-02', label: '新人综合发展类' }, { value: 'ZD-03', label: '主管及团队发展类' }, { value: 'ZD-04', label: '外部引进类' }] },
  { value: 'JG', label: '基础管理', children: [{ value: 'JG-01', label: '提升活动量及客户服务' }, { value: 'JG-02', label: '日常基础行为管理支持' }, { value: 'JG-03', label: '学习与能力提升' }, { value: 'JG-04', label: '团队活动支持' }] },
  { value: 'KH', label: '客户经营支持', children: [{ value: 'KH-01', label: '客户拜访' }, { value: 'KH-02', label: '客户活动' }] },
];

export const ruleCategories = categories.filter((c) => c.value === 'BD' || c.value === 'ZD');

export const subCategoryLabel = (code: string) => {
  for (const c of categories) {
    const s = c.children.find((x) => x.value === code);
    if (s) return `${c.label} / ${s.label}`;
  }
  return code;
};
