/**
 * 九维视图：由方案配置派生，供客户逐码核对。
 *   - 编码列使用标准子码；标准库尚未入库的字段编码列显示“待入库”并标〔待入库字段〕。
 *   - 取值使用标准原名（utils/labels.ts 的 std / code，经 stdText 或 itemOf 取得），与编辑器的页面标签共用一张枚举表。
 *   - 每一行注明配置位置（页面 · 区块），便于跳转修改。
 */
import { planChannelLabel } from './channelRouting';
import type { Condition, ConditionGroup, FieldRef, Measure, RewardItem, Scheme } from '@/types/scheme';
import { isGroup } from '@/types/scheme';
import { categories, dimensions, orgName, subCategoryLabel } from '@/mock/library';
import {
  CHANNELS, CLAWBACK_ACTIONS, CLAWBACK_TRIGGERS, CONDITIONAL_PICK, CROSS_SCHEME_POLICY, CROSS_SCHEME_RELATIONS,
  DATA_STATUS, EVIDENCE_OPTIONS, FILING_STATUS, ORG_BASIS, ORG_LEVELS, OUTPUT_TYPES, OVERFLOW_OPTIONS, PAY_CHANNELS,
  REWARD_RELATIONS, rewardRelationText, SETTLE_METHODS, TAX_MODES, TIER_METHODS, UNDERTAKE, OBJECT_CODES,
  deriveFrequency, deriveRewardForms, effectivePayChannels, itemOf, labelOf, orgLevelStd, rewardPeriodBasisText, stdText,
} from './labels';
import {
  SCHEME_STATUS_TEXT, TODO, budgetText, conditionText, controlText, controlsInOrder, flagsText, fmtMoney, groupText, measureName, measureText, measureUsage,
  carryoverLines, firstComeLines, grainOf, measureStatRows, organizationPayoutText, periodText, periodicText, rewardMeasureIds, schemeCtx, schemeTargetLines, standardText,
} from './describe';
import { measureUses } from './measureUsage';
import { formulaText } from './formula';
import { milestoneTime, objectCode, scopeName } from './fixedRules';

export interface DimRow { code: string; name: string; value: string; from: string }
export interface DimBlock { dim: string; name: string; rows: DimRow[] }

/** 标准维度之外的扩展项、待入库项在编码列的显示文字（不显示内部编号） */
const PROPOSED = '扩展项';
const PENDING_CODE = '补充项';
const showCode = (id: string) => (id.startsWith('NEW-') ? PENDING_CODE : id);
/** 九维视图行名使用标准原名 */
const dimName = (id: string) => { const d = dimensions.find((x) => x.id === id); return d?.stdName ?? d?.name ?? id; };

/** 条件树中的全部条件（含嵌套条件组） */
function collectConditions(value: unknown, out: Condition[] = []): Condition[] {
  if (!value || typeof value !== 'object') return out;
  if (Array.isArray(value)) { value.forEach((x) => collectConditions(x, out)); return out; }
  const o = value as Record<string, unknown>;
  if (o.field && typeof o.op === 'string' && o.id) out.push(o as unknown as Condition);
  Object.values(o).forEach((x) => collectConditions(x, out));
  return out;
}
const dimOf = (ref?: FieldRef) => (ref?.kind === 'dimension' ? ref.dimensionId : undefined);
const isProposedDim = (id: string) => id.startsWith('NEW-') || dimensions.find((d) => d.id === id)?.pool === '建议新增';
/** 条件组引用的维度编码（D05-xx，待入库字段显示“待入库”），用作编码列 */
const dimCodes = (v: unknown, prefix: string) => {
  const ids = [...new Set(collectConditions(v).map((c) => dimOf(c.field)).filter((x): x is string => !!x && (x.startsWith(prefix) || isProposedDim(x))))];
  return ids.length ? [...new Set(ids.map(showCode))].join(' / ') : prefix;
};
/** 计算对象粒度（D02）：由对象派生——机构取机构层级，人员取代理人或主管 */
function grainStd(s: Scheme): { code: string; value: string } {
  const p = s.participants;
  if (p.objectType === 'org') {
    const x = ORG_LEVELS.find((i) => i.value === p.orgLevel);
    const ext = x?.kind === 'extended' ? `（${x.note ?? '扩展层级'}）` : x?.dataGap ? `（${x.note}）` : '';
    return { code: x?.code ?? 'D02', value: p.orgLevel ? `${orgLevelStd(p.orgLevel)}${ext}` : TODO };
  }
  return objectCode(s) === '02' ? { code: 'D02-02', value: '团队长/主管' } : { code: 'D02-09', value: 'L6 代理人' };
}

/** 业绩归集（统计范围）：对象 → 归集关系〔被统计对象条件〕 */
const scopeStd = (s: Scheme, sc: Scheme['participants']['scopes'][number]) => {
  const name = scopeName(sc, s.participants.objectType);
  const details = [
    sc.memberListName?.trim() && `名单：${sc.memberListName.trim()}`,
    sc.members?.length && `被统计对象：${sc.members.map((c) => conditionText(c, schemeCtx(s))).join('、')}`,
  ].filter(Boolean);
  return details.length ? `${name}（${details.join('，')}）` : name;
};

/** D06-01～03 资格方式 */
function qualifyMode(r: RewardItem, s: Scheme): string {
  if (r.standard.mode === 'rank') return 'D06-03 排名（前 N 名／前 N%）';
  if (r.standard.mode === 'list') return 'D06-02 入围（按批准名单）';
  return r.eligibility.length || r.settlementMonthEligibility?.items.length || s.participants.eligibility.items.length ? 'D06-02 入围（达门槛）' : 'D06-01 全员计奖';
}

/** 奖励标准中出现的奖励值类型 */
const outputsOf = (r: RewardItem) => {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.type === 'string' && OUTPUT_TYPES.some((t) => t.value === o.type) && ('value' in o || 'name' in o || 'times' in o || 'target' in o || o.type === 'none')) out.push(o.type);
    Object.values(o).forEach(walk);
  };
  walk([r.standard, r.extraParts]);
  return [...new Set(out)];
};

/** D06-04～13 计算形态（由奖励标准方式与奖励值派生） */
function calcForm(r: RewardItem, s: Scheme): string {
  const st = r.standard.mode === 'formula' && r.standard.baseStandard ? r.standard.baseStandard : r.standard;
  const outs = outputsOf(r);
  const forms = new Set<string>();
  if (st.mode === 'tier') forms.add(st.method === 'progressive' ? 'D06-05 阶梯累进' : outs.includes('rate') ? 'D06-04 比例佣金' : 'D06-06 达标奖励');
  if (st.mode === 'fixed') forms.add(outs.includes('rate') ? 'D06-04 比例佣金' : 'D06-06 达标奖励');
  if (st.mode === 'conditional') forms.add('D06-06 达标奖励');
  if (st.mode === 'rank') forms.add('D06-07 排名奖励');
  if (st.mode === 'list') forms.add('D06-08 固定奖励');
  if (st.mode === 'pool') forms.add('D06-12 奖金池分配');
  if (r.standard.mode === 'formula') forms.add('D06-26 计算公式');
  if (outs.includes('honor')) forms.add('D06-09 荣誉体系');
  if (outs.includes('lottery')) forms.add('D06-13 随机/抽奖发放');
  if (effectivePayChannels(s).includes('预算划拨')) forms.add('D06-10 预算下拨');
  if (r.controls.some((c) => c.type === 'deduct')) forms.add('D06-11 扣减');
  return [...forms].join('；');
}

/** D07 计算方法子码 */
function calcMethodCodes(r: RewardItem, s: Scheme): string {
  const codes = new Set<string>();
  const st = r.standard.mode === 'formula' && r.standard.baseStandard ? r.standard.baseStandard : r.standard;
  if (st.mode === 'tier') { const t = itemOf(TIER_METHODS, st.method); if (t?.code) codes.add(t.code); }
  if (st.mode === 'conditional') { const p = itemOf(CONDITIONAL_PICK, st.pick); if (p?.code) codes.add(p.code); }
  outputsOf(r).forEach((o) => { const c = itemOf(OUTPUT_TYPES, o)?.code; if (c?.startsWith('D07')) codes.add(c); });
  if (grainOf(r, s.measures) === 'policy') codes.add('D07-13');
  if (st.mode === 'pool') codes.add('D07-17');
  return [...codes].sort().join(' / ') || 'D07';
}

/** 指标编码列：基础指标编码 / 待入库 */
function measureCode(m: Measure): string {
  return m.source.indicatorId || TODO;
}

export function deriveNineDim(s: Scheme): DimBlock[] {
  const b = s.basic;
  const st = s.settlement;
  const ctx = schemeCtx(s);
  /** D03 指标行的统计范围与统计期间：按用途分句（只用于方案目标的为方案范围、方案期间），与引用指标汇总页一致 */
  const statText = (m: Measure) => {
    const rows = measureStatRows(m, s, measureUses(s, m.id));
    return rows.map((x) => `${x.use && rows.length > 1 ? `用于${x.use}：` : ''}统计范围：${x.scope}，统计期间：${x.period}`).join('；');
  };
  const cat = categories.find((c) => c.value === b.category)?.label ?? b.category;
  const rewardName = (id: string) => s.rewards.find((r) => r.id === id)?.name ?? '已删除的奖励项';
  const R = (r: RewardItem, block: string) => `奖励项「${r.name}」· ${block}`;
  const objectType = itemOf(OBJECT_CODES, objectCode(s));
  const capActive = !b.budgetUnlimited && b.budgetAmount != null && b.budgetAmount > 0;

  /* ---------- 指标：计奖所用 + 只用于方案目标 ---------- */
  const referenced = s.measures.filter((m) => measureUsage(s, m.id).length);
  const dataLabel = (m: Measure) => labelOf(DATA_STATUS, m.dataStatus);

  /* ---------- D04 字段：附加筛选、分档依据、条件 ---------- */
  const d04Rows: DimRow[] = [];
  const pushD04 = (id: string, name: string, value: string, from: string) => {
    if (!id.startsWith('D04') && !(isProposedDim(id) && from.includes('附加筛选'))) return;
    d04Rows.push({ code: showCode(id), name, value, from });
  };
  referenced.forEach((m) => m.filters.forEach((c) => {
    const id = dimOf(c.field);
    if (id) pushD04(id, `${dimName(id)}（${measureName(m, s.measures)}）`, conditionText(c, ctx), '指标口径 · 筛选项');
  }));
  const conditionSources: { v: unknown; from: string; r?: RewardItem }[] = [
    { v: s.participants.eligibility, from: '对象与范围 · 参与条件' },
    ...s.rewards.flatMap((r) => [
      { v: r.eligibility, from: R(r, '本项条件'), r },
      { v: r.settlementMonthEligibility, from: R(r, '兑现月条件'), r },
      { v: [r.standard, r.extraParts], from: R(r, '奖励标准（档位条件）'), r },
      { v: r.controls, from: R(r, '限制与调整'), r },
      { v: [r.periodic, r.installments], from: R(r, '逐期计算与分期兑现'), r },
    ]),
  ];
  conditionSources.forEach(({ v, from, r }) => collectConditions(v).forEach((c) => {
    const id = dimOf(c.field);
    if (id?.startsWith('D04')) pushD04(id, dimName(id), conditionText(c, r ? schemeCtx(s, r) : ctx), from);
  }));
  s.rewards.forEach((r) => {
    const st0 = r.standard.mode === 'formula' && r.standard.baseStandard ? r.standard.baseStandard : r.standard;
    const keys = st0.mode === 'tier' ? st0.keys : st0.mode === 'rank' ? [st0.sortBy] : [];
    keys.forEach((k) => { const id = dimOf(k); if (id?.startsWith('D04')) pushD04(id, dimName(id), '用作分档依据', R(r, '奖励标准（分档依据）')); });
  });

  /* ---------- 限制与调整 → D08 / D09 / D07 ---------- */
  const controlRows = (pick: (code: string) => boolean): DimRow[] => s.rewards.flatMap((r) => controlsInOrder(r.controls).map((c) => {
    const text = controlText(c, schemeCtx(s, r));
    const code = c.type === 'coefficient' ? 'D08-08'
      : c.type === 'deduct' ? 'D09-07'
        : c.type === 'times' ? 'D09-10'
          : c.type === 'admissionRef' ? PROPOSED
          : c.type === 'quota' ? (c.order === 'firstCome' ? 'D09-09' : 'D06-40/41')
            : c.type === 'cap' ? 'D09-02（参数 D08-05）'
              : c.type === 'floor' ? 'D09-02（参数 D08-06）'
                : 'D07';
    const name = { coefficient: '折算/调节系数', deduct: '事前扣罚', times: '频次时效', quota: '名额', admissionRef: '引用入围名单', cap: '封顶保底 · 封顶', floor: '封顶保底 · 保底', round: '计算方法备注（取整）' }[c.type];
    return { code, name: `${name} · ${r.name}`, value: text, from: R(r, '限制与调整') };
  }).filter((x) => pick(x.code)));

  const crossRows: DimRow[] = !st.crossSchemePolicy
    ? [{ code: 'D09-17', name: '跨方案（本年度）（与同期其他方案的关系）', value: TODO, from: '兑现与控制 · 与同期其他方案的关系' }]
    : st.crossSchemePolicy === 'allBoth'
      ? [{ code: 'D06-29', name: '互斥引用（与同期其他方案）', value: `0（${itemOf(CROSS_SCHEME_POLICY, 'allBoth')?.label}）`, from: '兑现与控制 · 与同期其他方案的关系' }]
      : st.crossScheme.map((c) => {
        const it = itemOf(CROSS_SCHEME_RELATIONS, c.relation);
        return c.relation === 'both'
          ? { code: 'D06-29', name: `互斥引用（与「${c.schemeName || TODO}」）`, value: '0（可重复享受）', from: '兑现与控制 · 与同期其他方案的关系' }
          : { code: it?.code ?? 'D09-17', name: `${it?.std ?? '跨方案（本年度）'} · 与「${c.schemeName || TODO}」`, value: `${it?.label ?? c.relation}${it?.pending ? `（${it.note}）` : ''}${c.note ? `；${c.note}` : ''}${c.schemeId ? '' : c.schemeName?.trim() ? '；外部方案' : '；未选择具体方案'}`, from: '兑现与控制 · 与同期其他方案的关系' };
      });

  const parent = b.parentDoc;
  const filing = b.filing;

  return [
    {
      dim: 'D01', name: '方案基础属性', rows: [
        { code: 'D01-01', name: '方案编码', value: s.code && !s.code.startsWith('（') ? s.code : '提交立项时生成', from: '系统生成' },
        { code: 'D01-02', name: '方案名称', value: b.name || TODO, from: '基本信息 · 方案概况' },
        { code: 'D01-03/04', name: '大类 / 子类', value: b.subCategory ? subCategoryLabel(b.subCategory) : `${cat} / ${TODO}`, from: '基本信息 · 方案概况' },
        { code: 'D01-05', name: '主渠道', value: b.channelRouting ? planChannelLabel(b) : itemOf(CHANNELS, b.channel)?.std ?? b.channel, from: '基本信息 · 方案概况' },
        { code: 'D01-06', name: '发起机构层级（制定机构）', value: `${b.initiatorLevel}（${orgName(b.orgId)}）`, from: '基本信息 · 方案概况' },
        { code: itemOf(UNDERTAKE, b.undertake)?.code ?? 'D01-07', name: '承接关系', value: itemOf(UNDERTAKE, b.undertake)?.std ?? TODO, from: '基本信息 · 承接关系、上级发文与报备' },
        { code: 'D01-08/09', name: '方案周期（方案期间）', value: `${b.periodStart ?? TODO} 至 ${b.periodEnd ?? TODO}`, from: '基本信息 · 方案概况' },
        {
          code: PROPOSED, name: '指定期间与截止时间',
          value: b.milestones.length ? b.milestones.map((m) => `${m.name || TODO}：${milestoneTime(m)}`).join('；') : '未设置',
          from: '奖励项 · 统计期间与业绩认定',
        },
        { code: 'D01-10', name: '预算科目／费用类型', value: b.budgetSubject ?? TODO, from: '基本信息 · 方案概况' },
        { code: 'D01-11', name: '预算总额（预算金额）', value: b.budgetUnlimited ? `不设上限（0）；原因：${b.budgetUnlimitedReason || TODO}` : b.budgetAmount == null ? TODO : `${fmtMoney(b.budgetAmount)}元`, from: '基本信息 · 方案概况' },
        {
          code: PROPOSED, name: '出资拆分',
          value: b.budgetSplit?.length ? b.budgetSplit.map((x) => `${x.source} ${x.amount == null ? TODO : fmtMoney(x.amount) + '元'}`).join('、') : '未设置',
          from: '基本信息 · 承接关系、上级发文与报备',
        },
        { code: 'D01-12', name: '方案状态', value: SCHEME_STATUS_TEXT[s.status], from: '系统流转' },
        { code: 'D01-13', name: '组织归属口径', value: itemOf(ORG_BASIS, b.orgBasis)?.std ?? TODO, from: '基本信息 · 承接关系、上级发文与报备' },
        { code: 'D01-14', name: '方案备注', value: b.note?.trim() || '无', from: '基本信息 · 方案概况（方案备注）' },
        {
          code: 'D01-15', name: '上级发文信息',
          value: parent?.title ? [parent.title, `文号 ${parent.docNo || TODO}`, parent.issueDate ? `发文日期 ${parent.issueDate}` : '', parent.attachmentNo ? `附件序号 ${parent.attachmentNo}` : ''].filter(Boolean).join('；') : b.undertake === '02' ? TODO : '不适用',
          from: '基本信息 · 承接关系、上级发文与报备',
        },
        {
          code: 'D01-16', name: '本地转化政策与报备状态',
          value: [filing?.status ? stdText(itemOf(FILING_STATUS, filing.status)).replace('D01-16 ', '') : TODO, filing?.status === '已报备' ? `报备日期 ${filing.date ?? TODO}` : '', parent?.localPolicyNo ? `本地转化政策编号 ${parent.localPolicyNo}` : ''].filter(Boolean).join('；'),
          from: '基本信息 · 承接关系、上级发文与报备',
        },
        {
          code: 'D01-17', name: '业务目标（方案目标）',
          value: schemeTargetLines(s).join('；'),
          from: '基本信息 · 方案目标',
        },
      ],
    },
    {
      dim: 'D02', name: '激励对象', rows: [
        { code: objectType?.code ?? 'D02', name: '对象码', value: objectType?.std ?? TODO, from: '对象与范围 · 对象类型与机构范围' },
        (() => { const u = grainStd(s); return { code: u.code, name: '计算对象粒度', value: u.value, from: '对象与范围 · 对象' }; })(),
        ...s.participants.scopes.map((sc) => ({ code: 'D02', name: `业绩归集（统计范围）· ${scopeName(sc, s.participants.objectType)}`, value: scopeStd(s, sc), from: '对象与范围 · 统计范围' })),
        ...s.rewards.flatMap((reward) => {
          const value = organizationPayoutText(reward, s);
          return value ? [{ code: 'D02', name: `领取机构归集 · ${reward.name}`, value, from: '兑现与控制 · 领取与分配' }] : [];
        }),
        ...(s.settlement.redistribution ? [{ code: 'D02', name: '机构二次分配', value: s.settlement.redistribution, from: '兑现与控制 · 领取与分配' }] : []),
        ...(s.settlement.proxyNote ? [{ code: 'D02', name: '代领人', value: s.settlement.proxyNote, from: '兑现与控制 · 领取与分配' }] : []),
      ],
    },
    {
      dim: 'D03', name: '计算基数', rows: [
        ...referenced.map((m) => ({
          code: measureCode(m), name: measureName(m, s.measures),
          value: `${measureText(m, ctx, s, { stat: false }).replace(`${measureName(m, s.measures)} = `, '')}；${statText(m)}；数据可得性：${dataLabel(m)}`,
          from: `引用指标汇总（${measureUsage(s, m.id).join('、')}）`,
        })),
        ...s.rewards.filter((r) => !r.periodic).map((r) => ({ code: 'D03-06', name: `取数区间（统计期间）· ${r.name}`, value: periodText(r.period, s), from: R(r, '统计期间与计算周期') })),
      ],
    },
    { dim: 'D04', name: '保单筛选', rows: [
      ...d04Rows,
      ...s.rewards.map((r) => ({ code: 'D04-27', name: `期间基准类型 · ${r.name}`, value: rewardPeriodBasisText(s.measures, rewardMeasureIds(r)), from: '奖励项 · 业绩认定（派生汇总）' })),
    ] },
    {
      dim: 'D05', name: '激励对象筛选', rows: [
        { code: 'D05-28', name: '机构代码（适用机构）', value: s.participants.orgScope.length ? s.participants.orgScope.map(orgName).join('、') : `${orgName(b.orgId)}全辖`, from: '对象与范围 · 对象类型与机构范围' },
        {
          code: 'D05', name: '名单来源',
          value: s.participants.population.mode === 'list' ? `报送名单「${s.participants.population.listName || TODO}」；数据可得性：${labelOf(DATA_STATUS, s.participants.population.dataStatus)}` : '按参与条件筛选',
          from: '对象与范围 · 对象类型与机构范围',
        },
        { code: dimCodes(s.participants.eligibility, 'D05'), name: '方案参与条件', value: s.participants.eligibility.items.length ? groupText(s.participants.eligibility, ctx) : '不限', from: '对象与范围 · 参与条件' },
        ...s.rewards.flatMap((r) => r.eligibility.map((g) => ({ code: dimCodes(g, 'D05'), name: `本项条件 · ${r.name}${g.label ? ` · ${g.label}` : ''}`, value: groupText(g, schemeCtx(s, r)), from: R(r, '本项条件') }))),
        ...s.rewards.flatMap((r) => r.settlementMonthEligibility ? [{ code: dimCodes(r.settlementMonthEligibility, 'D05'), name: `兑现月条件 · ${r.name}`, value: groupText(r.settlementMonthEligibility, schemeCtx(s, r)), from: R(r, '本项条件') }] : []),
      ],
    },
    {
      dim: 'D06', name: '计奖方式', rows: [
        ...s.rewards.map((r) => ({ code: 'D06-01～03', name: `资格方式 · ${r.name}`, value: qualifyMode(r, s), from: R(r, '本项条件 / 奖励标准') })),
        ...s.rewards.map((r) => ({ code: 'D06-04～13', name: `计算形态 · ${r.name}`, value: calcForm(r, s), from: R(r, '奖励标准') })),
        { code: itemOf(SETTLE_METHODS, st.method)?.code ?? 'D06-14～17', name: '兑现方式', value: itemOf(SETTLE_METHODS, st.method)?.std ?? TODO, from: '兑现与控制 · 兑现安排' },
        {
          code: 'D06-18～22', name: '奖励形态（奖励形式，派生）',
          value: deriveRewardForms(s).map((f) => `${stdText(f.item)}：${f.rewards.join('、')}`).join('；') || TODO,
          from: '奖励项 · 奖励标准（各档奖励值）',
        },
        { code: 'D06-10/18', name: '兑现通道', value: effectivePayChannels(s).map(c => stdText(itemOf(PAY_CHANNELS, c))).join('；') || '非现金奖励，无资金通道', from: '兑现与控制 · 兑现安排' },
        { code: 'FP31（派生）', name: '兑现频次', value: deriveFrequency(s).map((x) => `${x.reward}：${x.text}`).join('；') || TODO, from: '奖励项 · 计算周期与分期兑现' },
        { code: PROPOSED, name: '兑现窗口', value: `${st.window && (st.window.start || st.window.end) ? `${st.window.start ?? '…'} 至 ${st.window.end ?? '…'}` : '未设置'}（参见 D03-06 说明）`, from: '兑现与控制 · 兑现安排' },
        {
          code: 'D06-31', name: '兑现凭证',
          value: `${st.evidence.length ? st.evidence.map((e) => { const it = itemOf(EVIDENCE_OPTIONS, e); return it?.proposed ? `${e}〔扩展项〕` : e; }).join('、') : '无'}${st.evidenceNote ? `；细节要求：${st.evidenceNote}` : ''}`,
          from: '兑现与控制 · 兑现安排',
        },
        ...s.rewards.map((r) => ({ code: 'D06-32', name: `口径开关组（兑现结果计入）· ${r.name}`, value: flagsText(r), from: R(r, '分期兑现与计入设置') })),
        {
          code: 'D06-42', name: '计税方式与奖励归属',
          value: `${itemOf(TAX_MODES, st.tax)?.std ?? st.tax}${st.taxConfirmed ? '' : '（默认值）'}${s.rewards.filter((r) => r.tax && r.tax !== st.tax).map((r) => `；${r.name}：${r.tax}`).join('')}`,
          from: '兑现与控制 · 兑现安排',
        },
      ],
    },
    {
      dim: 'D07', name: '计算方法', rows: [
        ...s.rewards.map((r) => {
          const rc = schemeCtx(s, r);
          const rounds = r.controls.filter((c) => c.type === 'round').map((c) => controlText(c, rc));
          const body = r.standard.mode === 'formula' && r.standard.tree
            ? `${formulaText(r.standard.tree, rc)}${r.standard.baseStandard ? '。基础标准：' + standardText(r.standard.baseStandard, rc).join(' ') : ''}`
            : standardText(r.standard, rc).join(' ').replace(/\s+/g, ' ');
          return { code: calcMethodCodes(r, s), name: r.name, value: `${body}${rounds.length ? `；备注：${rounds.join('；')}` : ''}`, from: R(r, '奖励标准') };
        }),
        ...s.rewards.filter((r) => r.periodic).map((r) => ({ code: 'D07-10', name: `分期享受（逐期计算）· ${r.name}`, value: periodicText(r, schemeCtx(s, r)).join('；'), from: R(r, '统计期间与计算周期') })),
        ...s.rewards.filter((r) => r.installments?.length).map((r) => ({
          code: PROPOSED, name: `分期兑现 · ${r.name}`, from: R(r, '分期兑现与计入设置'),
          value: r.installmentBalance
            ? `${r.installments!.map((x) => x.label).join('、')}，预兑现核定依据：${r.installmentBalance.advanceBasis}，${r.installmentBalance.difference === 'deduct' ? '终核扣除实际已兑现额' : '终核冲抵待确认'}`
            : r.installments!.map((x) => `${x.label} ${x.pct}%`).join('、') + (r.installmentRemainder === 'last' ? '；分币尾差调整末期金额' : ''),
        })),
      ],
    },
    {
      dim: 'D08', name: '参数规则', rows: [
        ...s.rewards.flatMap((r) => (r.standard.mode === 'tier' || r.standard.mode === 'conditional' || r.standard.mode === 'rank'
          ? [{ code: 'D08-03', name: `档位表 · ${r.name}`, value: `${r.standard.rows.length} 档`, from: R(r, '奖励标准') }] : [])),
        ...controlRows((c) => c.startsWith('D08')),
      ],
    },
    {
      dim: 'D09', name: '约束与例外', rows: [
        ...controlRows((c) => c === PROPOSED || c.startsWith('D09') || c.startsWith('D06-40')),
        ...s.rewards.flatMap((r) => collectGroups(r.eligibility).filter((g) => g.label?.startsWith('豁免')).map((g) => ({ code: 'D09-03', name: `例外豁免 · ${r.name}`, value: `${g.label}：${groupText(g, schemeCtx(s, r))}`, from: R(r, '本项条件') }))),
        {
          code: capActive ? (itemOf(OVERFLOW_OPTIONS, st.schemeCap.overflow)?.code ?? 'D09-02') : 'D09-02', name: '封顶保底（方案总额控制）',
          value: b.budgetUnlimited ? '不设上限' : !capActive ? `预算金额${budgetText(b)}，未启用`
            : [`${st.schemeCap.carryover ? '本方案预算金额' : '按预算金额'} ${fmtMoney(b.budgetAmount)}元；超出时：${st.schemeCap.overflow ? itemOf(OVERFLOW_OPTIONS, st.schemeCap.overflow)?.std : TODO}`,
              ...(st.schemeCap.overflow === 'priority' ? [`优先兑付：${st.schemeCap.priorityRewardIds?.map(rewardName).join('、') || TODO}`] : []),
              ...firstComeLines(st.schemeCap)].join('；'),
          from: '兑现与控制 · 方案总额控制',
        },
        ...(st.schemeCap.carryover ? [{ code: PROPOSED, name: '前序方案结余回补',
          value: carryoverLines(st.schemeCap).join('。'), from: '兑现与控制 · 方案总额控制' }] : []),
        ...st.relations.map((x) => {
          const it = itemOf(REWARD_RELATIONS, x.relation);
          return x.relation === 'both'
            ? { code: 'D06-29', name: `互斥引用 · ${rewardName(x.a)} / ${rewardName(x.b)}`, value: '0（可重复享受）', from: '兑现与控制 · 奖励项之间的关系' }
            : { code: it?.code ?? 'D09-15', name: `${it?.std} · ${rewardName(x.a)} / ${rewardName(x.b)}`, value: rewardRelationText(x, rewardName), from: '兑现与控制 · 奖励项之间的关系' };
        }),
        ...crossRows,
        ...st.clawbacks.map((c) => {
          const t = itemOf(CLAWBACK_TRIGGERS, c.trigger);
          const a = itemOf(CLAWBACK_ACTIONS, c.action);
          return { code: `D09-05 / ${t?.code ?? 'D09'}`, name: `退出终止 · ${t?.std ?? c.trigger}（${c.trigger}）`, value: `${a?.std ?? c.action}${c.note ? `；${c.note}` : ''}`, from: '兑现与控制 · 退出、追回与补还' };
        }),
        ...(st.removedPresets ?? []).map((x) => ({ code: 'D09-05', name: `已删除的预置处理 · ${x.trigger}`, value: `删除原因：${x.reason || TODO}`, from: '兑现与控制 · 退出、追回与补还' })),
        { code: 'D09-06', name: '争议处理（解释与修订）', value: st.interpretation?.trim() || '未填写', from: '兑现与控制 · 兑现安排' },
      ],
    },
  ];
}

/** 条件组（含嵌套） */
function collectGroups(groups: ConditionGroup[], out: ConditionGroup[] = []): ConditionGroup[] {
  groups.forEach((g) => { out.push(g); collectGroups(g.items.filter(isGroup), out); });
  return out;
}

