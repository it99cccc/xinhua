import type { BaseStandard, Condition, ConditionGroup, FieldRef, Measure, RewardItem, Scheme } from '@/types/scheme';
import type { World } from '@/utils/engine';
import { attachScheme, createMaster } from '@/utils/engine';
import { blankScheme } from '@/utils/blank';
import { addMilestone, ensureScopes, periodFromEntry, setPolicy } from '@/utils/fixedRules';
import { blankComposite, defKey, referIndicator, usableBy } from '@/utils/indicatorLib';
import { USERS } from './users';

const author = USERS.find((user) => user.id === 'u-hb-1')!;
const file = '附件1：湖北分公司营销渠道2026年6月业务企划案（OA）.docx';
const fiveYearAwardId = 'S-REVIEW-HB-JUNE-72';
const institutionAwardId = 'S-REVIEW-HB-JUNE-GROUPS';
const oldGroupDedupe = '按中支内直辖营业组标识去重，组内按鑫人力人员标识去重，含达标主管，以基本法核定清单为准。';
const discountDivisor = () => ({ kind: 'number', value: 120, unit: '比例' } as const);
const measureRef = (measureId: string): FieldRef => ({ kind: 'measure', measureId });
const dimensionRef = (dimensionId: string): FieldRef => ({ kind: 'dimension', dimensionId });
const single = (value: number) => ({ kind: 'single', value } as const);
const condition = (id: string, field: FieldRef, op: Condition['op'], value: Condition['value']): Condition => ({ id, field, op, value });
const group = (id: string, logic: ConditionGroup['logic'], items: ConditionGroup['items']): ConditionGroup => ({ id, logic, items });

function baseDraft(id: string, name: string, start: string, budget: number, section: string) {
  const draft = blankScheme(id, author, 'HB', '个险');
  draft.basic = { ...draft.basic, name, periodStart: start, periodEnd: '2026-06-30', budgetAmount: budget };
  draft.source = { title: `湖北分公司营销渠道2026年6月业务企划案 · ${section}`, attachments: [{ name: file }] };
  return draft;
}

function metric(id: string, indicatorId: string, unitLabel: string, aggregate: Measure['aggregate'], options: Partial<Measure> = {}): Measure {
  return { id, source: { indicatorId, slices: {} }, unitLabel, aggregate, filters: [], scopeId: 'self', dataStatus: 'mapped', ...options };
}

function reward(id: string, name: string, standard: RewardItem['standard'], options: Partial<RewardItem> = {}): RewardItem {
  return {
    id, name, standard, period: { mode: 'scheme' }, eligibility: [], controls: [],
    flags: { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false },
    ...options,
  };
}

function observation(draft: Scheme, name: string, end: string) {
  const milestoneId = addMilestone(draft, { kind: 'range', name, start: '2026-06-01', end });
  const entry = { id: `period-${milestoneId}`, spec: { mode: 'milestone' as const, milestoneId } };
  (draft.statPeriods ??= []).push(entry);
  return periodFromEntry(entry);
}

function fiveYearAward() {
  const draft = baseDraft(fiveYearAwardId, '2026年6月业务企划·五年大单奖（72%收费率）', '2026-06-02', 440_000, '三、五年大单奖及方案说明');
  draft.basic.subCategory = 'BD-01';
  draft.basic.note = '5—9年期三款指定产品逐单择高。两月累计按6月和7月统计，统计范围以业务部门批复为准。两奖是同一规则的两个分支。双未达标时，原保费对折算后的等价门槛判档，按原档比例计得金额后再除以1.2。';
  draft.participants.eligibility.items = [condition('active', dimensionRef('D05-08'), 'eq', '在职')];
  draft.measures = [
    metric('FYP', 'IDX-01', '元', 'sum', { basis: 'inherit', filters: [
      { ...condition('term', dimensionRef('D04-05'), 'between', [5, 9]), bounds: '[]' },
      condition('product', dimensionRef('D04-03'), 'in', [
        '盛世荣耀臻享版终身寿险(分红型)', '臻佑世家终身寿险(分红型)', '盛世恒盈年金保险(分红型)',
      ]),
    ] }),
    metric('CURRENT', 'IDX-35', '%', 'ratio', { period: observation(draft, '6月当月收费', '2026-06-30') }),
    metric('CUMULATIVE', 'IDX-35', '%', 'ratio', { period: observation(draft, '连续两月累计收费', '2026-07-31') }),
  ];
  const signNode = addMilestone(draft, { kind: 'deadline', name: '客户签收回执截止', end: '2026-07-05' });
  const receiptNode = addMilestone(draft, { kind: 'deadline', name: '回单及审核截止', end: '2026-07-19' });
  setPolicy(draft, { basis: '承保日', signNode, receiptNode, visitOk: true, excludeCooling: true });

  draft.basic.targets.push({ id: 'target-fyp', label: '五年期保费目标', measureId: 'FYP', value: single(5_000_000), unit: '元' });
  const rates = [[100_000, .02], [200_000, .03], [300_000, .05], [500_000, .07], [1_000_000, .08]];
  const tiers = (minimumMultiplier: number): BaseStandard => ({
    mode: 'tier', method: 'highest', keys: [measureRef('FYP')],
    rows: rates.map(([threshold, rate], index) => ({
      id: `tier-${index + 1}`,
      ranges: [{
        min: Math.round(threshold * minimumMultiplier),
        max: index + 1 < rates.length ? Math.round(rates[index + 1][0] * minimumMultiplier) : null,
        bounds: '[)',
      }],
      output: { type: 'rate', base: measureRef('FYP'), value: single(rate) },
    })),
  });
  draft.rewards = [
    reward('normal', '收费率达标 · 正常判档', tiers(1), {
      calculationGrain: 'policy',
      eligibility: [group('either-rate', 'or', [
        condition('current-pass', measureRef('CURRENT'), 'gte', 72),
        condition('cumulative-pass', measureRef('CUMULATIVE'), 'gte', 72),
      ])],
    }),
    reward('discount', '两项收费率均未达标 · 折算判档', {
      mode: 'formula', expression: '', baseStandard: tiers(1.2),
      tree: { kind: 'binary', op: 'divide', left: { kind: 'base' }, right: discountDivisor() },
      note: '分档依据为原始保费，门槛为原档位×1.2。按原比例计算的奖励金额再除以1.2，与先折算保费再按原比例计奖等价。',
    }, {
      calculationGrain: 'policy',
      eligibility: [group('both-below', 'and', [
        condition('current-fail', measureRef('CURRENT'), 'lt', 72),
        condition('cumulative-fail', measureRef('CUMULATIVE'), 'lt', 72),
      ])],
    }),
  ];
  draft.settlement.relations = [{ a: 'normal', b: 'discount', relation: 'exclusive' }];
  draft.settlement.crossSchemePolicy = 'allBoth';
  draft.pending.push(
    { id: 'rate-data', path: 'measures.CURRENT', kind: 'data', text: '确认二、三、四次总保费（含自有业务）的应收/实收字段、按人归属、两月累计的窗口及未出数处理。待最终收费率可核对后判定折算分支。' },
    { id: 'eligibility-source', path: 'participants.eligibility', kind: 'source', text: '发文方案说明另列低继续率名单及新人/非新人出勤门槛，其中出勤条款写“5月业务方案”。待确认是否适用本6月方案及相应核定名单。' },
    { id: 'policy-source', path: 'basic.milestones', kind: 'data', text: '补核7月19日出犹豫期、电子投保确认书录入及审核的字段与时间要求。' },
    { id: 'pay-source', path: 'settlement', kind: 'source', text: '原节未单列兑现渠道、频次和财务科目，按业务确认回填。44万元为发文预计费用。' },
  );
  return draft;
}

function groupProcessing(min: number): NonNullable<RewardItem['recordProcessing']> {
  return {
    measureId: 'GROUPS', sourceName: '当月承保 FYC 明细及直辖组人员归属', listName: '基本法三优组核定清单',
    steps: [{
      id: 'group-member-min', kind: 'countGroup', groupKey: 'directGroupId',
      distinctKey: 'personId', leaderPolicy: 'include', min, qualifyingMeasure: { kind: 'measure', measureId: 'XIN' },
    }],
  };
}

const groupDataNote = '需核对当月承保 FYC 口径、直辖营业组编号、组员及主管归属，并提供逐组核定清单。';

function institutionAward() {
  const draft = baseDraft(institutionAwardId, '2026年6月业务企划·机构费用政策（鑫人力及三优组）', '2026-06-01', 429_600, '一、机构费用政策-常规');
  draft.basic.subCategory = 'BD-02';
  draft.basic.note = '按中心支公司统计6月承保。鑫人力为FYC≥3,000元。自然月内直辖组有至少3名鑫人力，含达标主管，计1个三优组。两项奖励可相加。本机构费用政策豁免72%收费率、低继续率、参会率和品质指标。趸交主险可计入FYC。';
  draft.participants.objectType = 'org';
  draft.participants.orgLevel = '中支';
  draft.measures = [
    metric('XIN', 'IDX-13', '人', 'countDistinct', {
      source: { indicatorId: 'IDX-13', slices: {}, params: { threshold: 3000 } },
      dataStatus: 'import',
    }),
    metric('GROUPS', 'IDX-23', '个', 'countDistinct', { dataStatus: 'import' }),
  ];
  setPolicy(draft, { basis: '承保日' });
  draft.basic.targets = [
    { id: 'target-xin', label: '鑫人力目标', measureId: 'XIN', value: single(1400), unit: '人' },
    { id: 'target-groups', label: '三优组目标', measureId: 'GROUPS', value: single(300), unit: '个' },
  ];
  draft.rewards = [
    reward('xin', '鑫人力 · 200元/人', { mode: 'fixed', output: { type: 'unitPrice', qty: measureRef('XIN'), value: single(200) } }),
    reward('groups', '三优组 · 500元/组', { mode: 'fixed', output: { type: 'unitPrice', qty: measureRef('GROUPS'), value: single(500) } }, {
      recordProcessing: groupProcessing(3),
    }),
  ];
  draft.settlement.relations = [{ a: 'xin', b: 'groups', relation: 'both' }];
  draft.settlement.crossSchemePolicy = 'allBoth';
  draft.pending.push(
    { id: 'group-data', path: 'measures.GROUPS', kind: 'data', text: groupDataNote },
    { id: 'pay-source', path: 'settlement', kind: 'source', text: '发文明确按中支给予费用支持，具体支付通道、兑现频次和财务科目待确认。42.96万元为发文预计费用。' },
  );
  return draft;
}

export function addHubeiJuneReviewDrafts(world: World, now: string) {
  const context = { w: world, user: author, now };
  for (const draft of [fiveYearAward(), institutionAward()]) {
    if (world.schemes.some(({ id }) => id === draft.id)) continue;
    draft.updatedAt = now;
    ensureScopes(draft);
    const { name, orgId, channel, periodStart, periodEnd } = draft.basic;
    const masterId = `M-${draft.id.slice(2)}`;
    if (!world.lc.masters.some(({ id }) => id === masterId)) {
      createMaster(context, { id: masterId, name, orgId, channel, periodStart: periodStart!, periodEnd: periodEnd!, goal: '验证湖北6月业务企划案的配置方式' });
    }
    world.schemes.push(draft);
    attachScheme(context, draft.id, masterId);
  }
}

/** 仅修复已缓存的原试配公式中的无单位除数，保留用户对草稿的编辑。 */
export function repairHubeiJuneDiscountDraft(world: World) {
  const draft = world.schemes.find(({ id, status }) => id === fiveYearAwardId && status === 'draft');
  const standard = draft?.rewards.find(({ id }) => id === 'discount')?.standard;
  if (standard?.mode !== 'formula') return;
  const tree = standard.tree;
  if (tree?.kind === 'binary' && tree.op === 'divide' && tree.left.kind === 'base'
      && tree.right.kind === 'number' && tree.right.value === 1.2 && tree.right.unit === '') {
    tree.right = discountDivisor();
  }
}

/** 仅补齐旧三优组样例的原配置，保留已自行调整的口径。 */
export function upgradeHubeiJuneGroupDraft(world: World) {
  const draft = world.schemes.find(({ id, status }) => id === institutionAwardId && status === 'draft');
  if (!draft) return;
  const groups = draft.measures.find(({ id }) => id === 'GROUPS');
  const xin = draft.measures.find(({ id }) => id === 'XIN');
  const award = draft.rewards.find(({ id }) => id === 'groups');
  const output = award?.standard.mode === 'fixed' ? award.standard.output : undefined;
  if (!groups || groups.ref || groups.dedupe !== oldGroupDedupe || groups.source.indicatorId !== 'IDX-25'
      || groups.source.params?.threshold !== 3 || Object.keys(groups.source.params).length !== 1
      || Object.keys(groups.source.slices).length || groups.filters.length || groups.scopeId !== 'self'
      || groups.period || groups.conversions?.length || groups.aggregate !== 'countDistinct'
      || xin?.source.indicatorId !== 'IDX-13' || xin.unitLabel !== '人'
      || !award || award.recordProcessing || output?.type !== 'unitPrice' || output.qty.kind !== 'measure'
      || output.qty.measureId !== groups.id) return;
  groups.source = { indicatorId: 'IDX-23', slices: {} };
  delete groups.dedupe;
  award.recordProcessing = groupProcessing(3);
  const note = draft.pending.find(({ id }) => id === 'group-data');
  if (note?.text === '由个险渠道提供中支级鑫人力名单及按基本法核定的三优组清单。标准指标可配置组内人数门槛，仍需确认直辖组标识、主管归属及FYC数据口径。') {
    note.text = groupDataNote;
  }
}

/** 本次应业务要求重新试配，仅恢复指定草稿两项奖励及其对象、期间和指标。 */
export function restoreJuneInstitutionRules(world: World) {
  const draft = world.schemes.find((s) => s.id === institutionAwardId && s.status === 'draft');
  if (!draft) return;
  const source = institutionAward();
  draft.basic.periodStart = source.basic.periodStart;
  draft.basic.periodEnd = source.basic.periodEnd;
  draft.participants.objectType = source.participants.objectType;
  draft.participants.orgLevel = source.participants.orgLevel;
  for (const measure of source.measures) {
    const index = draft.measures.findIndex((m) => m.id === measure.id);
    if (index < 0) draft.measures.push(measure);
    else draft.measures[index] = measure;
  }
  for (const award of source.rewards) {
    const index = draft.rewards.findIndex((r) => r.id === award.id);
    if (index < 0) draft.rewards.push(award);
    else draft.rewards[index] = award;
    if (draft.rewardStandardDrafts) delete draft.rewardStandardDrafts[award.id];
  }
  draft.settlement.relations = draft.settlement.relations.filter(({ a, b }) =>
    !([a, b].includes('xin') && [a, b].includes('groups'))).concat(source.settlement.relations);
  ensureScopes(draft);
}

// 从“由多个指标组合计算”编辑器保存的演示口径。各浏览器独立保存指标编号，按口径复用。
export function addJuneCompositeGroupDraft(world: World, now: string) {
  const id = 'S-HB-JUNE-COMPOSITE-GROUPS';
  if (world.schemes.some((s) => s.id === id)) return;
  const def = blankComposite();
  def.source.formula = '组数(人数([FYC] ≥ 3000) ≥ 3)';
  def.source.formulaRefs = { FYC: 'IDX-05' };
  def.unitLabel = '个';
  const lib = world.lc.indicators;
  let ci = lib.find((x) => x.level !== 'mine' && usableBy(x, author) && (!x.channel || x.channel === '个险') && defKey(x.def) === defKey(def));
  if (!ci) {
    const seq = ++world.lc.seq;
    const name = '三优组数（湖北直辖组）';
    ci = { id: 'CI' + seq, code: 'JG-HB-' + String(seq).slice(-4), name: lib.some((x) => x.name === name) ? name + '·六月' + seq : name,
      desc: '按中支统计直辖营业组。逐人汇总月度承保 FYC，主管与组员适用同一达标条件。',
      def, level: 'org', orgId: 'HB', owner: author.id, status: 'active', version: 1,
      updatedBy: author.name, createdAt: now, updatedAt: now, publishedAt: now, history: [] };
    lib.unshift(ci);
  }
  const name = '2026年6月业务企划·机构费用政策（三优组）';
  const draft = blankScheme(id, author, 'HB', '个险');
  Object.assign(draft.basic, { name, periodStart: '2026-06-01', periodEnd: '2026-06-30', subCategory: 'BD-02',
    note: '本方案仅含原政策中的三优组奖励。每名人员按当月承保 FYC 汇总，在所属直辖营业组内计数，达标主管计入。' });
  draft.source = { title: '湖北分公司营销渠道2026年6月业务企划案 · 机构费用政策', attachments: [{ name: file }] };
  draft.participants.objectType = 'org';
  draft.participants.orgLevel = '中支';
  setPolicy(draft, { basis: '承保日' });
  const mid = referIndicator(draft, ci, lib);
  draft.basic.targets = [{ id: 'target-groups', label: '三优组目标', measureId: mid, value: single(300), unit: '个' }];
  draft.rewards = [reward('groups', '三优组 · 500元/组', { mode: 'fixed', output: { type: 'unitPrice', qty: measureRef(mid), value: single(500) } })];
  draft.settlement.crossSchemePolicy = 'allBoth';
  draft.pending.push({ id: 'group-data', path: 'measures.' + mid, kind: 'data', text: groupDataNote });
  draft.updatedAt = now;
  const c = { w: world, user: author, now };
  const masterId = 'M-HB-JUNE-COMPOSITE-GROUPS';
  if (!world.lc.masters.some((m) => m.id === masterId)) {
    createMaster(c, { id: masterId, name, orgId: 'HB', channel: '个险', periodStart: '2026-06-01', periodEnd: '2026-06-30', goal: '三优组目标300组' });
  }
  world.schemes.push(draft);
  attachScheme(c, id, masterId);
}
