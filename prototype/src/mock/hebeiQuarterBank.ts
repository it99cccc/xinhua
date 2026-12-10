import { hebeiPolicy, setQuarterSharedBudget } from './hebeiPolicyReview';
import type { CustomIndicator, ParamValue, RewardItem, Scheme, Standard } from '@/types/scheme';
import { attachScheme, createMaster, type World } from '@/utils/engine';
import { blankScheme } from '@/utils/blank';
import { blankComposite, defKey, referIndicator } from '@/utils/indicatorLib';
import { emptyRules } from '@/utils/masterRules';
import { setObjectConditions, setPolicy, setProductConversions, setProductScope, setRewardObjectType } from '@/utils/fixedRules';
import { defaultBudgetSubject } from './library';
import { HEBEI_ORG, USERS } from './users';
import { hebeiBranches } from './hebeiBranches';

const masterId = 'M-HEBEI-BANK-Q1-2026';
const title = '河北分公司银行渠道部2026年一季度业务竞赛方案';
const filename = '附件1：' + title + '.docx';
const start = '2026-01-01', end = '2026-03-31';
const author = USERS.find(u => u.id === 'u-hebei-handler')!;
const field = (measureId: string) => ({ kind: 'measure' as const, measureId });
const interval = (min: number | null, max: number | null) => ({ min, max, bounds: '[)' as const });
const perOrg = (read: (branch: typeof hebeiBranches[number]) => number): ParamValue => ({
  kind: 'byOrg', rows: hebeiBranches.map(branch => ({ orgId: branch.id, value: read(branch) })),
});

function award(name: string, standard: Standard): RewardItem {
  return { id: 'award', name, standard, period: { mode: 'scheme' }, eligibility: [], controls: [],
    flags: { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false } };
}

function outletDefinition(w: World, now: string) {
  const def = blankComposite();
  def.source.formula = '网点数([首年期交保费] ≥ 1000000)';
  def.source.formulaRefs = { '首年期交保费': 'IDX-01' };
  def.unitLabel = '个';
  def.dataStatus = 'import';
  const matching = w.lc.indicators.find(x => x.orgId === HEBEI_ORG && x.channel === '银代' &&
    x.level === 'org' && x.status === 'active' && defKey(x.def) === defKey(def));
  if (matching) return matching;
  const id = ++w.lc.seq;
  const ci: CustomIndicator = { id: 'CI' + id, code: 'JG-HE-' + id, name: '百万期交网点数', desc: '逐个银行网点汇总期间有效期交保费，达到100万元的网点计一次。',
    level: 'org', channel: '银代', orgId: HEBEI_ORG, owner: author.id, status: 'active', version: 1, def, history: [],
    createdAt: now, updatedAt: now, updatedBy: author.name };
  w.lc.indicators.unshift(ci);
  return ci;
}

function outlets(s: Scheme, w: World, now: string, manager: boolean) {
  s.participants.population = { mode: 'list', dataStatus: 'import', listName: manager
    ? '营业部经理及总监直辖部负责人核定名单' : '达标网点对应业务人员资格名单（渠道总监、渠道部经理、渠道经理）' };
  s.participants.scopes.push(manager ? { id: 'bank-outlets', relation: 'ownTeam', level: '营业部' } : { id: 'bank-outlets', relation: 'outlet' });
  const mid = referIndicator(s, outletDefinition(w, now), w.lc.indicators);
  const count = s.measures.find(m => m.id === mid)!;
  count.scopeId = 'bank-outlets';
  const r = award(manager ? '每新增一个百万网点奖500元' : '每个百万网点奖1000元',
    { mode: 'fixed', output: { type: 'unitPrice', value: { kind: 'single', value: manager ? 500 : 1000 }, qty: field(mid) } });
  r.recordProcessing = { measureId: mid, sourceName: manager ? '营业部及经理、所辖网点（含总监直辖部）与网点期交保费明细' : '银行网点期交保费明细与负责业务人员对应表',
    detailsOnly: !manager, useResultList: true, listName: manager ? '本季度营业部新增百万网点核定清单' : '本季度百万网点及奖励人员核定清单',
    steps: manager ? [{ id: 'existing', kind: 'exclude', key: '网点编号', listName: '按核定的新增比较基准登记的原有百万网点' }] : [] };
  s.rewards = [r];
  setProductConversions(s, [{ id: 'three', condition: [{ id: 'years', field: {kind:'dimension', dimensionId:'D04-05'}, op: 'eq', value: 3 }],
    factor: 1, label: '3年交按100%计入' }]);
  if (!manager) {
    s.settlement.crossSchemePolicy = 'specified';
    s.settlement.crossScheme = [{ schemeName: '月度期交大单件数奖励', relation: 'both', note: '原文明确兼得' }];
  }
  s.pending.push({id:'outlets',kind:'data',path:'participants.population',text:manager
    ? '指标问题：请核定“新增”的比较时点及存量百万网点清单，并提供经理与营业部、所辖网点的归属。'
    : '指标问题：请提供网点唯一标识、网点与人员归属；同一网点有多名维护人员时的奖励分配待确认。'});
}

function organization(s: Scheme) {
  setRewardObjectType(s, 'org');
  s.participants.orgLevel = '中支';
  s.participants.orgScope = hebeiBranches.map(b => b.id);
  const id = 'single-premium';
  s.measures = [{ id, source: { indicatorId: 'IDX-03', slices: {} }, filters: [
    { id: 'once', field: { kind: 'dimension', dimensionId: 'D04-30' }, op: 'in', value: ['趸交'] }],
    dataStatus: 'import', scopeId: 'self', aggregate: 'sum', unitLabel: '元', basis: 'inherit' }];
  s.basic.targets = [{ id: 'org-target', label: '本机构一季度趸交目标', measureId: id,
    value: perOrg(b => b.targetWan * 10000), unit: '元' }];
  const thresholds = [0, 10000000, 20000000];
  const rates = [0.006, 0.008, 0.01];
  const r = award('机构达标后按各平台分段累进计奖', {
    mode: 'tier', method: 'progressive', keys: [field(id)],
    rows: thresholds.map((min, i) => ({ id: 'segment-' + i, ranges: [interval(min, thresholds[i + 1] ?? null)],
      output: { type: 'rate', base: field(id), value: {
        kind:'byOrg', defaultValue:rates[i], rows:hebeiBranches.map(b => b.rate > rates[i]
          ? { orgId:b.id, value:b.rate } : { orgId:b.id, value:null, mode:'default' as const }),
      } } })),
  });
  r.eligibility = [{ id:'org-target-gate', logic:'and', items:[
    { id:'required-target', field:field(id), op:'gte', targetId:'org-target' },
  ] }];
  s.rewards = [r];
  s.basic.budgetAmount = 1000000;
  s.pending.push({id:'once-product',kind:'definition',path:'measures.'+id,text:'指标问题：趸交特指期交产品一次交清。按核定产品清单导入达标业绩；仅有普通新单趸交汇总不能直接用于兑现。'});
}

export function addHebeiQuarterBank(w: World, now: string) {
  if (w.lc.masters.some(m => m.id === masterId)) return;
  const ctx = { w, user: author, now };
  createMaster(ctx, {id:masterId, name:title, orgId:HEBEI_ORG, channel:'银代', periodStart:start, periodEnd:end,
    goal:'一季度期交保费目标2亿元、预算30万元（0.15%）；趸交保费目标1亿元、预算100万元（1%）。由分公司承担。',
    targets:[{label:'期交保费',value:200000000,unit:'元'},{label:'期交产品一次交清保费',value:100000000,unit:'元'}],
    attachments:[{name:filename,kind:'方案原文',by:author.name,at:now}]});
  const master = w.lc.masters.find(m => m.id === masterId)!;
  const rules = emptyRules(master);
  master.rules = rules;
  rules.version = 1; rules.updatedAt = now; rules.updatedBy = author.name;
  const shared = rules.carrier;
  setObjectConditions(shared,[{id:'retention',field:{kind:'dimension',dimensionId:'NEW-03'},op:'isFalse'}],[]);
  setPolicy(shared, hebeiPolicy());
  setQuarterSharedBudget(master);
  setProductScope(shared, [
    {id:'product',field:{kind:'dimension',dimensionId:'D04-02'},op:'notIn',value:['鑫满盈']},
    {id:'mutual',field:{kind:'dimension',dimensionId:'D04-15'},op:'isTrue'},
    {id:'cooling',field:{kind:'dimension',dimensionId:'D04-12'},op:'isTrue'},
  ]);
  shared.settlement.evidenceNote='分公司信息技术部提供的有效承保数据，经机构核对；有异议时以分公司信息技术部数据为准。';
  shared.settlement.clawbacks=[{id:'active',trigger:'离职/解约',action:'未兑现部分不予兑现',note:'人员兑现时须在职。'}];
  shared.settlement.interpretation='河北分公司银行业务部负责最终解释。';
  for (const [suffix,name] of [['OUTLET','百万网点奖励'],['MANAGER','营业部百万网点奖励'],['ORG','机构趸交奖励']]) {
    const s = blankScheme('S-HEBEI-BANK-Q1-'+suffix,author,HEBEI_ORG,'银代');
    Object.assign(s.basic,{ name, subCategory:'BD-03', budgetSubject:defaultBudgetSubject['BD-03'],periodStart:start,periodEnd:end,
      note:'渠道可销产品，直销及鑫满盈产品不参与。1月1日至3日承保或生效均计入，同一保单只计一次。新上线产品兑现时核定。分公司承担费用，涉税以分公司财务规定为准。'
        + (suffix === 'ORG' ? ' 趸交仅含期交产品一次交清。先达本机构目标，然后按所属平台起算，超出更高平台的部分逐档升率。' : ' 两项期交奖励共用30万元预算。') });
    s.source = {title,attachments:[{name:filename}]}; s.updatedAt=now;
    s.participants.orgScope = [HEBEI_ORG];
    if (suffix === 'ORG') organization(s); else outlets(s,w,now,suffix === 'MANAGER');
    s.pending.push({id:'quality',kind:'data',path:'basic.note',text:'请提供逐日承保与生效日期、保单唯一编号、直销和新产品清单。自保依总部发文；违规拆单额外获利者、低继续率及未满足参训要求的新人以核定人员清单为准。' +
      (suffix === 'ORG' ? ' 是否将个人兑现条款中所列20个工作日要求延伸至机构奖励，请业务确认。' : ' 犹豫期届满日与公司工作日历待接入。')});
    w.schemes.push(s);
    attachScheme(ctx,s.id,masterId);
  }
  completeQuarterEvidence(w);
}

/** 保留经办人已经编辑的目标、清单和奖励，只补齐本次试配的核定依据。 */
export function completeQuarterEvidence(w: World) {
  for (const s of w.schemes.filter(s => s.status === 'draft' && s.id.startsWith('S-HEBEI-BANK-Q1-'))) {
    const r = s.rewards.find(r => r.id === 'award');
    if (!r) continue;
    if (s.id.endsWith('-ORG')) {
      if (!r.recordProcessing && s.measures.some(m => m.id === 'single-premium'))
        r.recordProcessing = { measureId: 'single-premium', detailsOnly: true, steps: [], useResultList: true,
          sourceName: '机构有效承保明细与期交产品一次交清产品清单匹配，按中支汇总',
          listName: '分公司信息技术部核定的一季度各中支期交产品一次交清保费' };
      continue;
    }
    if (!s.basic.qualitativeTarget && !s.basic.targets.length) s.basic.qualitativeTarget = {
      objective: s.id.endsWith('-MANAGER') ? '提升营业部经理团队管理能力，推动所辖百万期交网点新增' : '推动银行网点季度期交保费达到100万元，承接全省期交目标',
      evidence: '分公司信息技术部数据及机构核定网点清单' };
    if (r.recordProcessing?.useResultList && !r.recordProcessing.steps.length) r.recordProcessing.detailsOnly = true;
  }
}
