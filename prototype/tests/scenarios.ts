import './governance-regression';
import './account-directory';
import './finance-review';
import './policy-payments';
import './composite-regression';
import './tier-rate-matrix';
import './feedback-regression';
import './execution-regression';
import { groupedQuotaProblem, quotaDimensions, quotaOrderBasis, trialGroupQuota, type Quota } from '@/utils/groupQuota';
import { analyzeGates, gatePresets } from '@/utils/indicatorGates';
import { blankComposite, blankDef, defKey, defLines, saveIndicator, referIndicator } from '@/utils/indicatorLib';
import { referBase } from '@/utils/indicatorLib';
import { groupFormula, groupProblems, inheritedGroupRule, setGroupRule } from '@/utils/groupInclusion';
import { syncMasterRules } from '@/utils/masterRules';
import { saveGroupIndicator } from '@/utils/saveGroupIndicator';
import type { GroupInclusion } from '@/types/scheme';
import { indicators, setSchemeCategory } from '@/mock/library';
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { test } from 'node:test';
import { schemes } from '@/mock/schemes';
import { hb2607Schemes } from '@/mock/hb2607';
import { buildSeed, TODAY } from '@/mock/lifecycle';
import { analyzeFormula, evalFormula } from '@/utils/compositeFormula';
import { addHebeiQuarterBank } from '@/mock/hebeiQuarterBank';
import { addHebeiBankDrafts } from '@/mock/hebeiBankDrafts';
import { addHistoricalReviewDrafts } from '@/mock/historicalReviewDrafts';
import { addConsultingReviewDrafts } from '@/mock/consultingReviewDrafts';
import { addHubeiJuneReviewDrafts } from '@/mock/hubeiJuneReviewDrafts';
import { USERS } from '@/mock/users';
import { boot, commit, DATA_KEY, hasUnsavedScheme, persistFailed, refreshSavedWorld, reload, retrySave, SCHEMA_VERSION, subscribe } from '@/store/boot';
import { conditionText, firstComeLines, grainOf, rewardMeasureIds, rewardNarrative, ruleSlots, schemeCtx, schemeTargetLines, scopeLabelFor, scopeOverridesFor, standardText } from '@/utils/describe';
import { deriveRewardForms, ISSUE_FOCUS } from '@/utils/labels';
import { replaceRewardControls, switchCoefficientMode } from '@/utils/coefficientMode';
import { copiedListKey, dataAvailability, forgetCopiedScopeLists } from '@/utils/dataReadiness';
import { downloadSchemeReview, reviewMeasureRows, schemeReviewCode, schemeReviewDocument, settlementReviewLines } from '@/utils/schemeReview';
import { currentSubmitNote, warningCheckKey } from '@/utils/submissionNote';
import { configurationIssues, initiationSchemeVersion, initiationTiming, initiationTimingScope, returnedConfiguration, submissionReviewKey } from '@/utils/submissionChecks';
import { act, genSettle, submitDraft, attachScheme, busyDocs, isBusy, resubmit, submitInitiation, withdraw } from '@/utils/engine';
import { enterConfig, handledDoc, hasPerm, onDocChain, seeDoc, seeSchemeDetail } from '@/utils/guard';
import { pendingInitiationItems } from '@/utils/lc';
import { cappedTierTotal, checkScheme, confirmCopiedList, confirmCopyDate, copyDateKey, copyRewardItem, eachCondition, makeDateShifter, measureCopyDateConditions, policyCopyDateKeys, prefillCopiedDates, scopeCopyDateKeys, scopeCopyDatesNeedSync, shiftMonths } from '@/utils/checks';
import { formulaProblems, formulaText, parseFormulaTree } from '@/utils/formula';
import { collectTrialFields, refKey, runTrial, trialEligibilityInputs, trialInstallments, trialStepGroups } from '@/utils/trial';
import { installmentPlanProblems } from '@/utils/installments';
import { addMilestone, addScope, applyDates, applyObjectScopeChanges, attendanceSplit, ensureVariant, periodFromEntry, periodUsers, registeredPeriod, removeStatPeriod, scopeMemberUseChanges, setPopulationMode, setRewardObjectType, setScopeMembers, setStatPeriod, switchRewardPeriodMode, timeLimits } from '@/utils/fixedRules';
import { condKey, refreshRef, replaceWithBase } from '@/utils/indicatorLib';
import { calculationMeasures, measureReferences, measureUsedInObjectScopeDraft, measureUsedInRewardDraft, measureUses, scopeMeasureReferences } from '@/utils/measureUsage';
import { changeConditionOperator, conditionValueProblem } from '@/utils/conditions';
import { confirmCopyScope, copyScopeReview, isCopySource, newMasterScope } from '@/utils/copyScope';
import { addRewardRelation, combineRewardSelection, omittedTrialRewards, rewardComparisonScope, rewardPairRelation, rewardPairScopeProblems, rewardPairUnitProblem, rewardSelectedPairs } from '@/utils/rewardRelations';
import { isGroup, type Condition } from '@/types/scheme';

const scheme = (id: string) => {
  const match = schemes.find(x => x.id === id);
  assert.ok(match, id);
  return structuredClone(match);
};

test('复制后按指标的实际用途核对日期，分期和兑现月可分别沿用各自期间', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const source = world.schemes.find(({ id }) => id === 'S-LUO-10-DRAGON')!;
  const s = structuredClone(source);
  const reward = s.rewards[0];
  const measure = s.measures.find(({ id }) => id === 'CONT')!;
  const date: Condition = { id: 'fixture-date', field: { kind: 'dimension', dimensionId: 'D04-08' }, op: 'eq', value: '2027-01-15' };
  measure.filters.push(date);
  s.basic.periodStart = '2025-10-01';
  s.basic.periodEnd = '2027-12-31';
  prefillCopiedDates(s, makeDateShifter({ start: '2024-10-01', end: '2026-12-31' }, { start: s.basic.periodStart, end: s.basic.periodEnd }));
  assert.equal(date.value, '2028-01-15');
  const hints = () => checkScheme(s).filter(({ text }) => text.includes('与统计期间不重叠'));
  assert.deepEqual(hints(), []);
  reward.settlementMonthEligibility = structuredClone(reward.installments![1].condition!);
  assert.deepEqual(hints(), []);
  measure.period = { mode: 'fixed', start: '2028-02-01', end: '2028-02-29' };
  const fixed = hints()[0];
  assert.ok(fixed);
  assert.match(fixed.text, /二批兑现条件.*二批追回条件/);
  assert.doesNotMatch(fixed.text, /兑现月条件/);
  measure.period = undefined;
  reward.eligibility.push(structuredClone(reward.installments![1].condition!));
  const ordinary = hints()[0];
  assert.ok(ordinary);
  assert.match(ordinary.text, /奖励项.*按个案核定费用分批划拨/);
  assert.doesNotMatch(ordinary.text, /二批兑现条件|二批追回条件|兑现月条件/);
  assert.deepEqual(ordinary.rewardIds, [reward.id]);
});

test('多个统计窗口保留空档，同日重叠可定位且共用指标只提醒受影响的奖励项', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const stars = world.schemes.find(({ id }) => id === 'S-LUO-11-STARS')!;
  const [first, second] = stars.rewards;
  const measure = stars.measures.find((item) => item.id === 'PREM')!;
  const example: Extract<typeof first.period, { mode: 'multi' }> = { mode: 'multi', registryId: 'windows-test', periods: [
    { id: 'first-window', label: '窗口甲', start: '2026-06-01', end: '2026-06-08' },
    { id: 'second-window', label: '窗口乙', start: '2026-06-16', end: '2026-06-22' },
  ] };
  (stars.statPeriods ??= []).push({ id: 'windows-test', spec: example });
  first.period = example;
  const date: Condition = { id: 'date-check', field: { kind: 'dimension', dimensionId: 'D04-08' },
    op: 'between', value: ['2026-06-09', '2026-06-15'], bounds: '[]' };
  measure.filters.push(date);
  const dateWarning = () => checkScheme(stars).find((issue) => issue.path === 'measures.PREM' && issue.text.includes('与统计期间不重叠'));
  assert.ok(dateWarning()?.rewardIds?.includes(first.id));
  assert.ok(!dateWarning()?.rewardIds?.includes(second.id));
  date.value = ['2026-06-08', '2026-06-09'];
  assert.ok(!dateWarning()?.rewardIds?.includes(first.id));
  date.bounds = '(]';
  assert.ok(dateWarning()?.rewardIds?.includes(first.id));
  date.value = ['2026-06-15', '2026-06-16'];
  assert.ok(!dateWarning()?.rewardIds?.includes(first.id));
  measure.period = example;
  example.periods[1].start = '2026-06-08';
  const overlap = checkScheme(stars).filter(({ text }) => text.includes('统计期间重叠'));
  assert.equal(overlap.length, 1);
  assert.equal(overlap[0].focus, 'stat-period-windows-test');
  assert.match(overlap[0].text, /窗口甲.*窗口乙/);
  assert.equal(overlap[0].level, 'warn');
  example.periods[1].start = '2026-06-16';
  assert.ok(!checkScheme(stars).some(({ text }) => text.includes('统计期间重叠')));
  assert.match(schemeReviewDocument(stars, [], { readonly: true }), /窗口甲：2026-06-01 至 2026-06-08.*窗口乙：2026-06-16 至 2026-06-22/s);
});

test('旧通知登记按普通统计期间核对和复制', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const renewal = world.schemes.find(({ id }) => id === 'S-LUO-12-RENEW')!;
  const phase = renewal.rewards.find(({ id }) => id === 'pk-0')!;
  const otherPhase = renewal.rewards.find(({ id }) => id === 'pk-1')!;
  const month = renewal.rewards.find(({ id }) => id === 'pk-4')!;
  assert.equal(phase.period.mode, 'milestone');
  const id = phase.period.milestoneId;
  const stage = renewal.basic.milestones.find((item) => item.id === id)!;
  const phaseIssues = () => checkScheme(renewal).filter((issue) => issue.code === 'calculation-period' && issue.rewardIds?.includes(phase.id));
  const otherIssues = () => checkScheme(renewal).filter((issue) => issue.code === 'calculation-period' && issue.rewardIds?.includes(otherPhase.id));
  stage.announcement = { enabled: true, source: '分公司续期数据发布' };
  assert.deepEqual(phaseIssues().map(({ level }) => level), ['error']);
  assert.match(phaseIssues()[0].focus ?? '', /^stat-period-/);
  assert.equal(phaseIssues()[0].rewardIds?.includes(month.id), false);
  assert.doesNotMatch(schemeReviewDocument(renewal, [], { readonly: true }), /日期待发布|发布依据/);
  const narrative = () => rewardNarrative(phase, renewal).flatMap(({ lines }) => lines).join('\n');
  assert.match(narrative(), /本月第1阶段（… 至 …）/);
  assert.match(rewardNarrative(month, renewal).flatMap(({ lines }) => lines).join('\n'), /方案期间（2026-06-01 至 2026-06-30）/);
  stage.start = '2026-06-04';
  assert.ok(phaseIssues().some(({ level, text }) => level === 'error' && text.includes('未填写起止日期')));
  stage.end = '2026-06-07';
  assert.deepEqual(phaseIssues(), []);
  assert.equal(otherIssues().length, 1);
  assert.match(narrative(), /2026-06-04 至 2026-06-07/);
  const copy = structuredClone(renewal);
  copy.basic.periodStart = '2026-07-01';
  copy.basic.periodEnd = '2026-07-31';
  prefillCopiedDates(copy, makeDateShifter({ start: '2026-06-01', end: '2026-06-30' }, { start: '2026-07-01', end: '2026-07-31' }));
  const copiedStage = copy.basic.milestones.find((item) => item.id === stage.id)!;
  assert.equal(copiedStage.start, '2026-07-04');
  assert.equal(copiedStage.end, '2026-07-07');
  assert.equal(copiedStage.announcement?.source, stage.announcement?.source);
  assert.equal(stage.start, '2026-06-04');
  assert.ok(copy.copyReview?.includes(copyDateKey.milestone(stage.id)));

  const stars = world.schemes.find(({ id }) => id === 'S-LUO-11-STARS')!;
  assert.match(schemeReviewDocument(stars, [], { readonly: true }), /2026-06-01 至 2026-06-08.*2026-06-09 至 2026-06-15/s);
  const strong = world.schemes.find(({ id }) => id === 'S-LUO-14-STRONG')!;
  assert.match(schemeReviewDocument(strong, [], { readonly: true }), /2026-01-01 至 2026-06-30/);
});

test('报送对象按各赛道的核定名次计奖，并保留原领取和供数的复核边界', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const renewal = world.schemes.find(({ id }) => id === 'S-LUO-12-RENEW')!;
  const reward = renewal.rewards[0];
  const standard = reward.standard;
  assert.equal(standard.mode, 'rank');
  assert.ok(standard.verifiedRank);
  const name = standard.verifiedRank.listName;
  const amount = structuredClone(standard.rows);
  const required = () => checkScheme(renewal).filter((issue) => issue.rewardId === reward.id && issue.level === 'error');
  standard.verifiedRank.reportUnit = { enabled: true, identifier: '' };
  standard.verifiedRank.tracks = { enabled: true, field: '', names: ['收展序列', '督管序列'] };
  assert.ok(required().some(({ text }) => text.includes('计奖对象标识')));
  assert.ok(required().some(({ text }) => text.includes('赛道字段')));
  standard.verifiedRank.reportUnit.identifier = '战队编号';
  standard.verifiedRank.tracks.field = '赛道';
  assert.ok(!required().some(({ text }) => text.includes('计奖对象标识') || text.includes('赛道字段')));
  assert.deepEqual(standard.rows, amount);
  const lines = rewardNarrative(reward, renewal).flatMap(({ lines }) => lines).join('\n');
  assert.match(lines, /计奖对象：名次清单中的报送对象（战队编号）/);
  assert.match(lines, /适用赛道：收展序列、督管序列/);
  assert.doesNotMatch(lines, /奖励发给对象本人/);
  assert.match(schemeReviewDocument(renewal, [], { readonly: true }), /清单中的「赛道」分别套用名次档位/);
  assert.equal(runTrial(reward, {}, schemeCtx(renewal, reward), { assumeEligible: true }).final, null);
  const input = () => dataAvailability(renewal).inputs.find((item) => item.rewardId === reward.id && item.name === name)!;
  assert.match(input().location, /对象标识：战队编号.*赛道字段：赛道/);
  const key = copiedListKey(input());
  (renewal.copyReview ??= []).push(key);
  assert.ok(confirmCopiedList(renewal, key, input().copySignature!));
  standard.verifiedRank.tracks.field = '战队序列';
  assert.equal(input().copiedRecheck, true);
  reward.calculationGrain = 'policy';
  assert.ok(required().some(({ code }) => code === 'calculation-unit'));
  reward.calculationGrain = 'object';
  reward.organizationPayout = { enabled: true };
  assert.ok(required().some(({ text }) => text.includes('取消按人员所属机构汇总')));
  reward.organizationPayout.enabled = false;
  standard.rankSource = 'metric';
  assert.equal(dataAvailability(renewal).inputs.some((item) => item.rewardId === reward.id && item.name === name), false);
  standard.rankSource = 'verifiedList';
  assert.equal(standard.verifiedRank.tracks.field, '战队序列');

  const top = world.schemes.find(({ id }) => id === 'S-LUO-05-TOP50')!;
  const topLines = rewardNarrative(top.rewards[0], top).flatMap(({ lines }) => lines).join('\n');
  assert.doesNotMatch(topLines, /报送对象|赛道字段/);
  assert.match(topLines, /按人员计奖.*所在分公司/);
});

test('同一领取安排可引用多个奖励项，代领按清单核对且不改变原计奖配置', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const renewal = world.schemes.find(({ id }) => id === 'S-LUO-12-RENEW')!;
  const original = structuredClone({ rewards: renewal.rewards, participants: renewal.participants, measures: renewal.measures });
  const findings = () => checkScheme(renewal).filter(({ path }) => path?.startsWith('settlement.recipientArrangements'));
  assert.ok(checkScheme(renewal).some(({ path }) => path === 'settlement.proxyNote'));
  const arrangement = {
    id: 'team-recipients', rewardIds: ['pk-0', 'pk-1'], primary: '小组主管或指定人员',
    fallback: { when: '兑现月份主管离职', recipient: '' }, listName: '胜组及领取人员核定清单',
  };
  renewal.settlement.recipientArrangements = [arrangement];
  assert.ok(findings().some(({ level, focus }) => level === 'error' && focus === 'recipient-arrangement-team-recipients'));
  arrangement.fallback.recipient = '同组其他在职人员';
  assert.deepEqual(findings().map(({ level }) => level), ['warn']);
  assert.deepEqual({ rewards: renewal.rewards, participants: renewal.participants, measures: renewal.measures }, original);
  const narrative = (index: number) => rewardNarrative(renewal.rewards[index], renewal).flatMap(({ lines }) => lines).join('\n');
  assert.match(narrative(0), /同组其他在职人员/);
  assert.doesNotMatch(narrative(2), /同组其他在职人员/);
  assert.match(schemeReviewDocument(renewal, [], { readonly: true }), /兑现月份主管离职.*同组其他在职人员.*胜组及领取人员核定清单/s);
  const input = () => dataAvailability(renewal).inputs.find(({ key }) => key === arrangement.id)!;
  assert.equal(input().section, 'settlement');
  copyRewardItem(renewal, 'pk-0', 'pk-copy');
  const key = copiedListKey(input());
  assert.ok(arrangement.rewardIds.includes('pk-copy'));
  assert.equal(input().copiedPending, true);
  assert.ok(confirmCopiedList(renewal, key, input().copySignature!));
  arrangement.fallback.recipient = '小组另行核定的在职人员';
  assert.equal(input().copiedRecheck, true);

  renewal.settlement.recipientArrangements.push({ ...arrangement, id: 'overlap', rewardIds: ['pk-1'] });
  assert.ok(findings().some(({ level, text }) => level === 'error' && text.includes('已有另一项领取安排')));
  arrangement.rewardIds.push('deleted-reward');
  assert.ok(findings().some(({ level, text }) => level === 'error' && text.includes('已删除的奖励项')));

  for (const id of ['S-LUO-05-TOP50', 'S-LUO-14-STRONG']) {
    const peer = world.schemes.find((item) => item.id === id)!;
    assert.equal(settlementReviewLines(peer).some((line) => line.startsWith('正常领取人')), false);
  }
});

test('兼容旧统计归属数据，供数和复核仅显示实际使用的名单', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  const draft = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-03')!;
  const scope = draft.participants.scopes.find(({ id }) => id === 'pilot')!;
  scope.attribution = { at: '原核定时点', listName: '原历史归属清单' };
  prefillCopiedDates(draft, 0);
  const rows = () => dataAvailability(draft).inputs.filter(({ scopeId }) => scopeId === scope.id);
  assert.equal(rows().length, 1);
  const [report] = rows();
  const key = copiedListKey(report);
  assert.equal(report.kind, '下辖机构报送名单');
  assert.ok(report.copiedPending);
  assert.ok(report.scopeDetails?.some(({ label }) => label === '逐机构计奖'));
  assert.ok(report.scopeDetails?.some(({ label }) => label === '指标取数'));
  const [scopeSignature, uses] = JSON.parse(report.copySignature!) as [string, string[]];
  const legacyScope = JSON.stringify([...JSON.parse(scopeSignature), scope.attribution]);
  draft.copiedListConfirmations = { [key]: JSON.stringify([legacyScope, uses]) };
  assert.equal(rows()[0].copiedPending, false);
  delete draft.copiedListConfirmations[key];
  assert.ok(confirmCopiedList(draft, key, rows()[0].copySignature!));
  scope.attribution.at = '';
  assert.equal(rows()[0].copiedPending, false);
  assert.ok(!checkScheme(draft).some(({ path }) => path?.endsWith('.attribution')));
  assert.doesNotMatch(schemeReviewDocument(draft, checkScheme(draft), { readonly: true }), /原历史归属清单|原核定时点/);
  assert.equal(scope.attribution.listName, '原历史归属清单');
  draft.basic.orgId = 'ZJ';
  assert.equal(rows()[0].copiedRecheck, true);
});

test('复制报送名单确认覆盖已核对的用途，新增逐机构计奖时重新核对', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  addConsultingReviewDrafts(world, '2026-11-27');
  const structure = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-03')!;
  structure.participants.scopes.find(({ id }) => id === 'pilot')!.attribution = {
    at: '试点资格核定时', listName: '试点归属核定清单',
  };
  const [reward] = structure.rewards;
  reward.calculationGrain = 'object';
  prefillCopiedDates(structure, 0);
  const scopedRows = () => dataAvailability(structure).inputs.filter(({ scopeId }) => scopeId === 'pilot');
  const confirm = () => scopedRows().forEach((row) => assert.ok(confirmCopiedList(structure, copiedListKey(row), row.copySignature!)));
  const [original] = scopedRows();
  assert.equal(scopedRows().length, 1);
  confirm();

  reward.calculationGrain = 'subOrg';
  assert.ok(scopedRows().every(({ copiedRecheck }) => copiedRecheck));
  assert.ok(scopedRows().every(({ scopeDetails }) => scopeDetails?.some(({ label }) => label === '逐机构计奖')));
  assert.equal(confirmCopiedList(structure, copiedListKey(original), original.copySignature!), false);
  confirm();
  reward.name += '（调整名称）';
  assert.ok(scopedRows().every(({ copiedPending }) => !copiedPending));
  reward.calculationGrain = 'object';
  assert.ok(scopedRows().every(({ copiedPending }) => !copiedPending));


});

test('沿用共用设置时保留名单的待核对记录，实际引用后才参与检查', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  const draft = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-03')!;
  const scope = draft.participants.scopes.find(({ id }) => id === 'pilot')!;
  const [reward] = draft.rewards;
  scope.attribution = { at: '试点资格核定时', listName: '试点归属核定清单' };
  draft.participants.population = { mode: 'rule', savedList: { mode: 'list', listName: '原参与机构名单', dataStatus: 'import' } };
  draft.rewards = [];
  draft.basic.targets = [];
  prefillCopiedDates(draft, 0);
  const copiedIssues = () => checkScheme(draft).filter(({ path }) => path?.startsWith('copiedList.'));
  assert.equal(dataAvailability(draft).inputs.length, 0);
  assert.equal(copiedIssues().length, 0);
  assert.equal(draft.copyReview?.filter((key) => key.startsWith('copiedList.')).length, 2);

  draft.rewards = [reward];
  const lists = () => dataAvailability(draft).inputs.filter(({ scopeId }) => scopeId === scope.id);
  assert.equal(lists().length, 1);
  assert.ok(lists().every(({ copiedPending }) => copiedPending));
  assert.equal(copiedIssues().length, 1);
  setPopulationMode(draft, 'list');
  assert.equal(copiedIssues().length, 2);
  lists().forEach((row) => assert.ok(confirmCopiedList(draft, copiedListKey(row), row.copySignature!)));
  assert.equal(copiedIssues().length, 1);
  setPopulationMode(draft, 'rule');
  assert.equal(copiedIssues().length, 1);
  assert.ok(copiedIssues().every(({ text }) => text.includes('适用范围已变化')));

  draft.rewards = [];
  forgetCopiedScopeLists(draft, scope.id);
  assert.equal(Object.keys(draft.copiedListConfirmations ?? {}).length, 0);
  setPopulationMode(draft, 'list');
  assert.equal(copiedIssues().length, 1);
});

test('统计明细处理保留步骤顺序，并校验指标引用、核定清单和复制后的取数范围', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const events = world.schemes.find((item) => item.id === 'S-LUO-02-EVENTS')!;
  const visits = world.schemes.find((item) => item.id === 'S-LUO-02-VISITS')!;
  const value = world.schemes.find((item) => item.id === 'S-LUO-09-VAL')!;
  const eventReward = events.rewards[0];
  const visitReward = visits.rewards[0];
  const valueReward = value.rewards[0];
  eventReward.recordProcessing = {
    measureId: 'EVENTS', sourceName: '鑫智能客户活动日志', listName: '核定有效活动场次清单',
    steps: [
      { id: 'customer', kind: 'dedupe', key: '客户唯一标识（OneID）', scope: 'all', orderBy: '活动发生时间', keep: 'first', tieBreak: '' },
      { id: 'event', kind: 'countGroup', groupKey: '活动ID', distinctKey: '客户唯一标识（OneID）', min: 8 },
    ],
  };
  visitReward.recordProcessing = {
    measureId: 'CUSTOMERS', sourceName: '鑫智能面访明细表', listName: '核定有效面访客户清单',
    steps: [{ id: 'visit', kind: 'dedupe', key: '客户唯一标识（OneID）', scope: 'all', orderBy: '拜访记录提交时间', keep: 'first', tieBreak: '' }],
  };
  valueReward.recordProcessing = {
    measureId: 'VALUE', sourceName: '新业务考核价值保单明细', listName: '剔除后考核价值核定清单',
    steps: [{ id: 'paid', kind: 'exclude', key: '保单号', listName: '首月大单专项实际获费保单清单' }],
  };
  const findings = (item: typeof events) => checkScheme(item).filter(({ path }) => path?.endsWith('.recordProcessing'));
  for (const item of [events, visits, value]) {
    assert.deepEqual(findings(item).map(({ level, focus }) => [level, focus]), [['warn', 'reward-standard']]);
  }
  const eventDoc = schemeReviewDocument(events, [], { readonly: true });
  assert.match(eventDoc, /按客户唯一标识（OneID）去重.*按活动ID分组.*达到 8 个时/s);
  assert.match(schemeReviewDocument(visits, [], { readonly: true }), /拜访记录提交时间升序取首条并保留原记录归属/);
  assert.match(schemeReviewDocument(value, [], { readonly: true }), /按保单号匹配「首月大单专项实际获费保单清单」/);
  assert.deepEqual(dataAvailability(value).inputs.map(({ kind, name }) => [kind, name]), [
    ['核定结果清单', '剔除后考核价值核定清单'], ['排除清单', '首月大单专项实际获费保单清单'],
  ]);

  const originalWarning = warningCheckKey(findings(events));
  eventReward.recordProcessing.steps.reverse();
  assert.notEqual(warningCheckKey(findings(events)), originalWarning);
  assert.match(schemeReviewDocument(events, [], { readonly: true }), /按活动ID分组.*按客户唯一标识（OneID）去重/s);

  copyRewardItem(events, eventReward.id, 'record-copy');
  const copied = events.rewards.find((item) => item.id === 'record-copy')!;
  const copiedInput = () => dataAvailability(events).inputs.find((input) => input.rewardId === copied.id)!;
  const key = copiedListKey(copiedInput());
  assert.equal(copiedInput().copiedPending, true);
  assert.ok(confirmCopiedList(events, key, copiedInput().copySignature!));
  assert.equal(copiedInput().copiedPending, false);
  copied.recordProcessing!.steps.reverse();
  assert.equal(copiedInput().copiedRecheck, true);
  const group = copied.recordProcessing!.steps.find((step) => step.kind === 'countGroup')!;
  group.min = 0;
  assert.ok(findings(events).some(({ level, text: message }) => level === 'error' && message.includes('大于零的整数门槛')));
  copied.recordProcessing!.measureId = 'OTHER';
  assert.ok(findings(events).some(({ level, text: message }) => level === 'error' && message.includes('正在引用的指标')));
});

test('明细规则仅在人工核定时要求结果清单，排除名单独立校验', () => {
  const world = buildSeed();
  addHubeiJuneReviewDrafts(world, '2026-11-27 09:00');
  const draft = world.schemes.find((item) => item.id === 'S-REVIEW-HB-JUNE-GROUPS')!;
  const reward = draft.rewards.find((item) => item.id === 'groups')!;
  const rule = reward.recordProcessing!;
  const findings = () => checkScheme(draft).filter((item) => item.path?.endsWith('.recordProcessing'));
  const lists = () => dataAvailability(draft).inputs.filter((item) => item.rewardId === reward.id);
  assert.ok(lists().some((item) => item.name === rule.listName));
  rule.sourceName = '';
  rule.useResultList = false;
  assert.equal(findings().length, 0);
  assert.ok(!lists().some((item) => item.kind === '核定结果清单'));
  assert.ok(!schemeReviewDocument(draft, [], { readonly: true }).includes(rule.listName));
  rule.useResultList = true;
  assert.ok(lists().some((item) => item.name === rule.listName));
  rule.listName = '';
  assert.ok(findings().some((item) => item.level === 'error' && item.text.includes('请填写核定结果清单')));
  rule.useResultList = false;
  rule.steps.push({ id: 'exclude', kind: 'exclude', key: 'personId', listName: '' });
  assert.ok(findings().some((item) => item.level === 'error' && item.text.includes('排除清单名称')));
});

test('共享预算回补保留本方案预算，并在来源失效或重复引用时拦截配置', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const target = world.schemes.find(scheme => scheme.id === 'S-LUO-09-VAL')!;
  const first = world.schemes.find(scheme => scheme.id === 'S-LUO-09-JAN')!;
  const carryover = { sourceId: first.id, sourceName: first.basic.name, total: 18_000_000, amountBasis: '前序方案核定费用清单' };
  target.settlement.schemeCap.carryover = carryover;
  const findings = () => configurationIssues(target, undefined, undefined, world.schemes).filter(issue => issue.path === 'settlement.schemeCap');
  assert.ok(findings().every(issue => issue.level !== 'error'));
  assert.equal(target.basic.budgetAmount, 3_000_000);
  const firstWarning = warningCheckKey(findings());
  assert.ok(firstWarning);
  first.basic.budgetAmount = 14_000_000;
  assert.notEqual(warningCheckKey(findings()), firstWarning);
  const document = schemeReviewDocument(target, findings(), { readonly: false });
  assert.match(document, /前序方案 · .*首月大单专项/);
  assert.match(document, /共享预算总额 · 1,800万 元/);
  assert.match(document, /本方案预算金额 · 300万 元/);
  assert.match(document, /本方案可兑上限按共享预算总额减前序核定用费确定/);
  const third = structuredClone(target);
  third.id = 'S-EXTRA-CARRYOVER';
  world.schemes.push(third);
  assert.ok(findings().some(issue => issue.level === 'error' && issue.text.includes('已有其他引用')));
  world.schemes.pop();
  first.basic.periodEnd = '2026-01-23';
  assert.ok(findings().some(issue => issue.level === 'error' && issue.text.includes('预算归属不一致')));
  first.basic.periodEnd = '2025-01-23';
  carryover.total = 2_000_000;
  assert.ok(findings().some(issue => issue.level === 'error' && issue.controlFocus === 'shared-budget-total'));
  carryover.total = 18_000_000;
  first.settlement.schemeCap.carryover = { sourceId: target.id, sourceName: target.basic.name, total: 18_000_000, amountBasis: '核定清单' };
  assert.ok(findings().some(issue => issue.level === 'error' && issue.text.includes('另一项结余回补')));
  world.schemes = world.schemes.filter(scheme => scheme.id !== first.id);
  assert.ok(findings().some(issue => issue.level === 'error' && issue.controlFocus === 'budget-predecessor'));
});

test('奖金池可登记两类上限，限额取数和待确认的分配次序随草稿复核', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const s = world.schemes.find(({ id }) => id === 'S-LUO-13-SCHOOL')!;
  const reward = s.rewards[0];
  assert.equal(reward.standard.mode, 'pool');
  if (reward.standard.mode !== 'pool') return;
  const standard = reward.standard;
  standard.shareCapRemainder = 'redistribute';
  standard.amountCap = { base: { kind: 'measure', measureId: 'BASE' }, percent: 20, remainder: 'review' };
  standard.capOrder = 'review';
  const issues = () => checkScheme(s).filter(issue => issue.path === 'rewards.pool.standard');
  assert.ok(issues().some(issue => issue.level === 'warn' && issue.controlFocus === 'pool-cap-order'));
  assert.ok(issues().some(issue => issue.level === 'warn' && issue.controlFocus === 'pool-amount-remainder'));
  assert.ok(!issues().some(issue => issue.level === 'error'));
  assert.ok(rewardMeasureIds(reward).includes('BASE'));
  assert.ok(dataAvailability(s).inputs.some(input => input.kind === '奖金池分配清单' && input.rewardId === reward.id));
  const doc = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(doc, /奖金池的 40%.*按分配依据重新分给未达上限对象/);
  assert.match(doc, /指标金额上限.*× 20%/);
  assert.match(doc, /两项上限处理顺序：按核定分配清单确认/);
  standard.maxSharePct = 101;
  assert.ok(issues().some(issue => issue.level === 'error' && issue.controlFocus === 'pool-share-percent'));
  standard.maxSharePct = 40;
  standard.amountCap.base = { kind: 'measure', measureId: 'YOY' };
  assert.ok(issues().some(issue => issue.level === 'error' && issue.text.includes('请选择已引用的金额指标')));
  standard.amountCap.base = { kind: 'measure', measureId: 'NET' };
  standard.capOrder = 'together';
  standard.amountCap.remainder = 'hold';
  assert.ok(issues().some(issue => issue.level === 'error' && issue.text.includes('余额处理方式须一致')));
  standard.capOrder = 'shareFirst';
  assert.ok(issues().every(issue => issue.level === 'info'));
});

// 现行规则：兑现通道不再必选（“必须选择兑现通道”的检查已取消）；未选时非现金奖励显示无资金通道，含现金、折现或扣减的按奖励对象类型取默认通道
test('非现金奖励可留空资金通道；新增现金、折现或扣减后未选通道时按对象类型取默认通道，不作为必须处理项', () => {
  const s = scheme('S-HB-11');
  const baseline = s.rewards[0];
  s.settlement.method = 'manual';
  s.settlement.channels = [];
  s.rewards = [{ ...baseline, standard: { mode: 'list', importName: '荣誉核定名单', outputByLevel: [
    { level: '金奖', output: { type: 'honor', name: '金奖' } },
    { level: '服务权益', output: { type: 'quota', name: '服务权益', qty: 1 } },
  ] }, controls: [], extraParts: [] }];
  const r = s.rewards[0];
  const hasChannelIssue = () => checkScheme(s).some(issue => issue.level === 'error' && issue.path === 'settlement.channels');
  assert.equal(hasChannelIssue(), false);
  assert.ok(settlementReviewLines(s).includes('兑现通道 · 非现金奖励，无资金通道'));
  const defaultLine = `兑现通道 · ${s.participants.objectType === 'org' ? '预算划拨' : '佣金加款'}`;
  r.extraParts = [{ id: 'cash', label: '补贴', standard: { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: 100 } } } }];
  assert.equal(hasChannelIssue(), false);
  assert.ok(settlementReviewLines(s).includes(defaultLine));
  r.extraParts = [];
  assert.equal(hasChannelIssue(), false);
  assert.ok(settlementReviewLines(s).includes('兑现通道 · 非现金奖励，无资金通道'));
  r.standard = { mode: 'fixed', output: { type: 'quota', name: '可折现服务权益', qty: 1, cashAlt: 100 } };
  assert.equal(hasChannelIssue(), false);
  assert.ok(settlementReviewLines(s).includes(defaultLine));
  r.standard = { mode: 'fixed', output: { type: 'honor', name: '金奖' } };
  r.controls = [{ id: 'deduct', type: 'deduct', label: '扣减', when: { id: 'when', label: '扣减条件', logic: 'and', items: [] }, value: { kind: 'single', value: 100 } }];
  assert.equal(hasChannelIssue(), false);
  assert.ok(settlementReviewLines(s).includes(defaultLine));
  r.controls = [];
  s.settlement.method = 'reimburse';
  assert.ok(settlementReviewLines(s).includes('兑现通道 · 费用报销'));
  s.settlement.method = 'manual';
  s.settlement.channels = ['预算划拨'];
  assert.ok(settlementReviewLines(s).includes('兑现通道 · 预算划拨'));
});

test('人员方案手选预算划拨，生成的兑现单按留存通道审批', () => {
  const w = buildSeed();
  const scheme = w.schemes.find(s => s.id === 'S-HB-21')!;
  const ctx = (uid: string) => ({ w, user: USERS.find(u => u.id === uid)!, now: TODAY + ' 12:00' });
  assert.equal(scheme.participants.objectType, 'person');
  scheme.settlement.channels = ['预算划拨'];
  const id = genSettle(ctx('u-hb-1'), scheme.id, '2026年11月');
  const doc = w.lc.docs.find(d => d.id === id)!;
  assert.deepEqual(doc.payload.payChannels, ['预算划拨']);
  scheme.settlement.channels = ['佣金加款'];
  submitDraft(ctx('u-hb-1'), id);
  while (doc.status === 'approving') act(ctx(doc.steps.find(step => step.status === 'current')!.userId!), id, 'approve', '通过');
  assert.equal(doc.status, 'approved');
  assert.equal(doc.payload.pay, 'none');
  assert.deepEqual(doc.payload.payChannels, ['预算划拨']);
});

test('复制并新建同名主方案时，来源只用于渠道建议，归属按当前经办岗位', () => {
  const restricted = { orgId: 'HQ', channel: '个险' } as const;
  const branchSource = scheme('S-ZJ-12');
  assert.deepEqual(newMasterScope(restricted, '银代', branchSource.basic.channel), { orgId: 'HQ', channel: '个险' });
  const multiChannel = { orgId: 'ZJ-LS' };
  assert.deepEqual(newMasterScope(multiChannel, undefined, '银代'), { orgId: 'ZJ-LS', channel: '银代' });
  assert.deepEqual(newMasterScope(multiChannel, '个险', '银代'), { orgId: 'ZJ-LS', channel: '个险' });
  assert.deepEqual(newMasterScope(multiChannel, undefined, '通用'), { orgId: 'ZJ-LS', channel: '个险' });
});

test('检查页的复用入口与新建页只允许有效的规则配置型来源', () => {
  const source = scheme('S-ZJ-02');
  assert.equal(isCopySource(source, 'rule'), true);
  assert.equal(isCopySource(source, 'ledger'), false);
  assert.equal(isCopySource(source, undefined), false);
  assert.equal(isCopySource({ ...source, status: 'archived' }, 'rule'), false);
  assert.equal(isCopySource({ ...source, status: 'draft', version: 2 }, 'rule'), false);
  assert.equal(isCopySource({ ...source, basic: { ...source.basic, category: 'KH' } }, 'rule'), false);
});

test('普通草稿允许同机构查询岗位复核并保留编辑、跨机构和变更草稿边界', () => {
  const { lc } = buildSeed();
  const employee = (id: string) => USERS.find((user) => user.id === id)!;
  const draft = scheme('S-ZJ-02');
  const clerk = employee('u-zj-1');
  const reviewer = employee('u-zj-3');
  assert.equal(draft.status, 'draft');
  assert.equal(enterConfig(lc, clerk, draft), true);
  assert.equal(hasPerm(lc, clerk, 'plan.edit'), true);
  assert.equal(seeSchemeDetail(lc, reviewer, draft), true);
  assert.equal(enterConfig(lc, reviewer, draft), true);
  assert.equal(hasPerm(lc, reviewer, 'plan.edit'), false);
  assert.equal(enterConfig(lc, employee('u-zj-group-review'), draft), false);
  assert.equal(enterConfig(lc, employee('u-hq-3'), draft), false);
  assert.equal(enterConfig(lc, employee('u-admin'), draft), false);
  const change = { ...draft, version: 2, change: { fromId: draft.id, fromVersion: 1, reason: '隔离验证', createdAt: '2026-11-26' } };
  assert.equal(enterConfig(lc, reviewer, change), false);
  assert.equal(enterConfig(lc, clerk, change), true);
});

test('同一出勤率按参与和计奖各自期间输入，同窗或共用独立期间仍只输入一次', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-41')!;
  const r = s.rewards[0];
  s.participants.eligibility.items = [
    { id: 'test-att', field: { kind: 'measure', measureId: 'ATT' }, op: 'gte', value: 60 },
  ];
  const elig = s.participants.eligibility;
  const fields = () => collectTrialFields(r, elig, undefined, s);
  const attendanceFields = () => fields().filter((field) => refKey(field.ref) === 'm:ATT').map((field) => [field.key, field.use]);
  assert.deepEqual(attendanceFields(), [['eligibility:m:ATT', 'eligibility'], ['m:ATT', 'reward']]);
  const trial = (schemeAtt: number | undefined, rewardAtt: number) => {
    const inp = { 'eligibility:m:ATT': schemeAtt, 'm:ATT': rewardAtt, 'm:GUEST': 3, 'd:D05-05': 45 };
    return runTrial(r, inp, schemeCtx(s, r), { schemeEligibility: elig, schemeEligibilityInputs: trialEligibilityInputs(fields(), inp) }).final;
  };
  assert.equal(trial(undefined, 80), null);
  assert.equal(trial(59, 80), 0);
  assert.equal(trial(60, 79), 0);
  assert.equal(trial(60, 80), 2000);
  r.period = { mode: 'fixed', start: s.basic.periodStart, end: s.basic.periodEnd };
  assert.deepEqual(attendanceFields(), [['m:ATT', 'shared']]);
  r.period = { mode: 'scheme' };
  assert.deepEqual(attendanceFields(), [['m:ATT', 'shared']]);
  const periodic = buildSeed().schemes.find((item) => item.id === 'S-HB-42')!.rewards[0].periodic;
  assert.ok(periodic);
  r.periodic = periodic;
  assert.deepEqual(attendanceFields(), [['eligibility:m:ATT', 'eligibility'], ['m:ATT', 'reward']]);
  s.measures.find((m) => m.id === 'ATT')!.period = { mode: 'scheme' };
  assert.deepEqual(attendanceFields(), [['m:ATT', 'shared']]);
});

test('兑现月单独核对在职和指标，缺少当月输入时不借用参与或计奖数据', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-41')!;
  const r = s.rewards[0];
  const active: Condition = { id: 'month-active', field: { kind: 'dimension', dimensionId: 'D05-08' }, op: 'eq', value: '在职' };
  const attendance: Condition = { id: 'month-att', field: { kind: 'measure', measureId: 'ATT' }, op: 'gte', value: 60 };
  s.participants.eligibility.items = [active];
  r.settlementMonthEligibility = { id: 'month', logic: 'and', items: [{ ...active, id: 'at-settlement' }, attendance] };
  const schemeEligibility = s.participants.eligibility;
  const fields = collectTrialFields(r, schemeEligibility, undefined, s);
  assert.ok(fields.some((field) => field.key === 'settlementMonth:d:D05-08'));
  assert.ok(fields.some((field) => field.key === 'settlementMonth:m:ATT'));
  const base = { 'm:ATT': 80, 'm:GUEST': 3, 'd:D05-05': 45, 'd:D05-03': '2026-07-18', 'd:D05-09': '首次入司', 'd:D05-08': '在职' };
  const calculate = (status?: string, rate?: number) => {
    const inp = { ...base, 'settlementMonth:d:D05-08': status, 'settlementMonth:m:ATT': rate };
    return runTrial(r, inp, schemeCtx(s, r), { schemeEligibility, schemeEligibilityInputs: trialEligibilityInputs(fields, inp) }).final;
  };
  assert.equal(calculate(), null);
  assert.equal(calculate('在职'), null);
  assert.equal(calculate('离职', 60), 0);
  assert.equal(calculate('在职', 59), 0);
  assert.equal(calculate('在职', 60), 2000);
  assert.equal(runTrial(r, base, schemeCtx(s, r), { schemeEligibility, schemeEligibilityInputs: trialEligibilityInputs(fields, base), beforeSettlement: true }).final, 2000);
  assert.match(rewardNarrative(r, s).flatMap((part) => part.lines).join('\n'), /兑现月条件.*在职/);
  assert.ok(checkScheme(s).some((item) => item.level === 'info' && item.text.includes('批次所属月份')));
  r.settlementMonthEligibility.items = [];
  assert.ok(checkScheme(s).some((item) => item.level === 'error' && item.text.includes('兑现月条件')));
});

test('方案说明将不同统计期间绑定到对应档位、参与条件及兑现月条件', () => {
  const samples = buildSeed().schemes;
  const newcomer = samples.find(({ id }) => id === 'S-HB-46')!;
  const [newcomerReward] = newcomer.rewards;
  const tiers = rewardNarrative(newcomerReward, newcomer).find(({ title }) => title === '奖励标准')!.lines;
  assert.match(tiers[1], /直接增员.*2026-07-01 至 2026-07-31/);
  assert.match(tiers[2], /直接增员.*2026-07-16 至 2026-08-10/);
  assert.doesNotMatch(tiers[2], /2026-07-01 至 2026-07-31/);

  const bank = samples.find(({ id }) => id === 'S-ZJ-01')!;
  const [bankReward] = bank.rewards;
  const reference = { kind: 'measure', measureId: 'BRPREM' } as const;
  bank.participants.eligibility.items.push({ id: 'pre-bank', field: reference, op: 'gte', value: 1 });
  bankReward.period = { mode: 'fixed', start: '2026-01-08', end: '2026-01-21' };
  bankReward.settlementMonthEligibility = { id: 'settlement-bank', logic: 'and', items: [
    { id: 'at-settlement-bank', field: reference, op: 'gte', value: 1 },
  ] };
  const before = structuredClone(bank);
  const review = schemeReviewDocument(bank, checkScheme(bank), { readonly: false });
  assert.match(review, /方案参与条件[^<]*所辖网点 · 方案期间（2026-01-01 至 2026-01-31）/);
  assert.match(review, /享受前提[^<]*所辖网点 · 2026-01-08 至 2026-01-21/);
  assert.match(review, /兑现月条件：[^<]*所辖网点 · 兑现月/);
  assert.doesNotMatch(review, /兑现月条件：[^<]*2026-01-08 至 2026-01-21/);
  assert.deepEqual(bank, before);

  const payoutMeasure = ensureVariant(bank, 'BRPREM', { period: { mode: 'fixed', start: '2026-01-12', end: '2026-01-15' } });
  const [payoutCondition] = bankReward.settlementMonthEligibility.items;
  assert.ok(!isGroup(payoutCondition));
  payoutCondition.field = { kind: 'measure', measureId: payoutMeasure };
  const usageLines = rewardNarrative(bankReward, bank).find(({ title }) => title === '用到的指标')!.lines;
  const payoutLine = usageLines.find((line) => line.includes('兑现月条件取兑现月'));
  assert.ok(payoutLine);
  assert.doesNotMatch(payoutLine, /2026-01-12 至 2026-01-15/);
});

test('合并两项试算金额保留配置关系，对互斥与择高同额不自动指定保留项', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-43')!;
  assert.deepEqual(rewardPairRelation(s, s.rewards[1].id, s.rewards[0].id), { relation: 'both', recorded: true });
  const combine = (relation: typeof s.settlement.relations[number]['relation'], a: number, b: number) => {
    s.settlement.relations = [{ a: 'r1', b: 'r2', relation }];
    return combineRewardSelection([{ id: 'r1', amount: a }, { id: 'r2', amount: b }], rewardSelectedPairs(s, ['r1', 'r2']));
  };
  assert.equal(combine('both', 400, 500).amount, 900);
  assert.equal(combine('exclusive', 50, 100).amount, null);
  assert.equal(combine('exclusive', 0, 100).amount, 100);
  assert.deepEqual(combine('highest', 100, 100).groups[0].keptIds, ['r1', 'r2']);
  assert.equal(combine('highestEach', 100, 50).groups[0].keptIds[0], 'r1');
  assert.match(rewardPairUnitProblem('highest', 'policy', 'policy') ?? '', /汇总到同一奖励对象/);
  assert.match(rewardPairUnitProblem('highestEach', null, null) ?? '', /明细单位/);
  assert.match(rewardPairUnitProblem('both', 'event', null) ?? '', /计奖单位不同/);
  assert.equal(rewardPairUnitProblem('highestEach', 'policy', 'policy'), undefined);
  s.settlement.relations.push({ a: 'r1', b: 'r2', relation: 'exclusive' });
  assert.equal(rewardPairRelation(s, 'r1', 'r2').relation, undefined);
  s.settlement.relations = [];
  assert.deepEqual(rewardPairRelation(s, 'r1', 'r2'), { relation: 'both', recorded: false });
});

test('优先项按显式顺序选择，未达标项让位，互相兼得的奖励可同时保留', () => {
  const s = scheme('S-ZJ-02');
  const [a,b,c] = s.rewards.map(r => r.id);
  s.settlement.relations = [];
  assert.ok(addRewardRelation(s, { a:b, b:a, relation:'exclusive', priorityRewardId:a }));
  assert.ok(addRewardRelation(s, { a:b, b:c, relation:'exclusive', priorityRewardId:b }));
  assert.equal(addRewardRelation(s, { a:c, b:a, relation:'exclusive', priorityRewardId:c }),false);
  const run = (first:number) => combineRewardSelection([{id:a,amount:first},{id:b,amount:500},{id:c,amount:70}],rewardSelectedPairs(s,[c,b,a]));
  assert.equal(run(100).amount,170);
  assert.equal(run(0).amount,500);
  s.settlement.relations[0].priorityRewardId = undefined;
  assert.equal(run(100).amount,null);
  assert.ok(checkScheme(s).some(i => i.path === 'settlement.relations' && i.text.includes('优先发哪项')));
});

test('主方案的预收日期区间按原日期传递到子方案和业绩指标', () => {
  const w = buildSeed();
  const master = w.lc.masters.find(m => m.id === 'M-HB-2607A')!;
  const sub = w.schemes.find(s => s.id === 'S-HB-43')!;
  const carrier = master.rules!.carrier;
  const range = ['2026-06-01','2026-06-30'];
  carrier.policy = {basis:'承保日', dates:[{id:'prepaid',field:{kind:'dimension',dimensionId:'NEW-07'},op:'between',value:range}]};
  syncMasterRules(sub,master);
  assert.deepEqual(sub.policy?.dates?.[0].value,range);
  assert.ok(sub.measures.some(m => timeLimits(m).some(c => c.field.kind === 'dimension' && c.field.dimensionId === 'NEW-07' && c.op === 'between')));
});

test('合并试算识别计算周期、明细及领取范围，人工范围差异进入立项说明', () => {
  const s = buildSeed().schemes.find(({ id }) => id === 'S-HB-43')!;
  const [a, b] = s.rewards;
  const compare = () => rewardPairScopeProblems(rewardComparisonScope(s, a), rewardComparisonScope(s, b));
  const issues = () => checkScheme(s).filter((issue) => issue.path === 'settlement.relations' && issue.level !== 'info');
  assert.deepEqual(compare(), []);

  // 等效的命名起止期间与跟随方案期间可以比较。
  s.basic.milestones.push({ id: 'same-range', name: '与方案同窗', kind: 'range', start: s.basic.periodStart, end: s.basic.periodEnd });
  b.period = { mode: 'milestone', milestoneId: 'same-range' };
  assert.deepEqual(compare(), []);

  b.periodic = { periods: { mode: 'calendar', unit: 'month' } };
  assert.match(compare()[0], /计奖期间或周期不同/);
  s.settlement.relations = [{ a: a.id, b: b.id, relation: 'highest' }];
  assert.ok(issues().some(({ level, text }) => level === 'warn' && text.includes('提交时请说明')));
  const noteKey = warningCheckKey(issues());
  b.periodic = { periods: { mode: 'calendar', unit: 'quarter' } };
  assert.notEqual(warningCheckKey(issues()), noteKey);

  s.participants.scopes.push({ id: 'branch-payout', relation: 'ownOrg', level: '分公司' });
  b.organizationPayout = { enabled: true, scopeId: 'branch-payout', period: 'scheme' };
  assert.equal(compare().length, 2);
  assert.notEqual(warningCheckKey(issues()), noteKey);
  assert.ok(issues().some(({ level, text }) => level === 'warn' && text.includes('领取对象')));

  // 重复登记同一种关系也必须明确唯一配置。
  s.settlement.relations.push({ a: b.id, b: a.id, relation: 'highest' });
  assert.ok(issues().some(({ level, text }) => level === 'error' && text.includes('多条兑现关系')));

  s.settlement.relations = [{ a: a.id, b: b.id, relation: 'highestEach' }];
  a.calculationGrain = 'policy';
  b.calculationGrain = 'object';
  assert.ok(issues().some(({ level, text }) => level === 'error' && text.includes('同一明细单位')));

  s.settlement.relations[0].relation = 'both';
  assert.deepEqual(issues(), []);
});

test('多项试算只合并同组关系明确的奖项，交叉关系或重复设置不推定金额', () => {
  const s = scheme('S-ZJ-02');
  const [a, b, c, d] = s.rewards.map(({ id }) => id);
  const entries = [{ id: a, amount: 100 }, { id: b, amount: 200 }, { id: c, amount: 200 }, { id: d, amount: 30 }];
  const combine = () => combineRewardSelection(entries, rewardSelectedPairs(s, entries.map(({ id }) => id)));
  s.settlement.relations = [];
  assert.equal(combine().amount, 530);
  s.settlement.relations = [{ a, b, relation: 'highest' }, { a: b, b: c, relation: 'highest' }];
  assert.deepEqual(omittedTrialRewards(s, [a]).map(({ id }) => id), [b, c]);
  assert.equal(combine().groups[0].status, 'order');
  assert.equal(combine().amount, null);
  s.settlement.relations.push({ a, b: c, relation: 'highest' });
  assert.equal(combine().amount, 230);
  assert.deepEqual(combine().groups[0].keptIds, [b, c]);
  s.settlement.relations[2].relation = 'exclusive';
  assert.equal(combine().groups[0].status, 'order');
  entries[0].amount = 0;
  assert.equal(combine().amount, 230);
  s.settlement.relations[1].relation = 'exclusive';
  assert.equal(combine().groups[0].status, 'exclusive');
  assert.equal(combine().amount, null);
  s.settlement.relations.push({ a: b, b: a, relation: 'both' });
  assert.equal(combine().amount, null);
});

test('奖励项分别登记名额核定依据，入围与获奖名单可复核', () => {
  const s = buildSeed().schemes.find(({ id }) => id === 'S-HB-41')!;
  const [first] = s.rewards;
  first.controls = [{
    id: 'manager-admission', type: 'quota', total: 1700, order: 'firstCome',
    verification: { stage: 'admission', listName: '渠道经理核定入围名单', orderBasis: '人员上编顺序', tieBreak: '' },
  }];
  copyRewardItem(s, first.id, 'department-reward');
  const second = s.rewards[1];
  assert.equal(second.id, 'department-reward');
  second.name = '整编引进部奖励';
  second.controls = [{
    id: 'department-admission', type: 'quota', total: 120, order: 'firstCome',
    verification: { stage: 'admission', listName: '部经理核定入围名单', orderBasis: '部设立顺序或主管任命顺序', tieBreak: '以业务核定的先后顺序为准' },
  }];
  const [a] = first.controls;
  const [b] = second.controls;
  if (a.type !== 'quota' || b.type !== 'quota') throw new Error('缺少名额对照规则');
  const prep = () => dataAvailability(s).inputs.filter((input) => input.kind.startsWith('核定入围') || input.kind.startsWith('核定获奖'));
  assert.deepEqual(prep().map(({ name, rewardId }) => [name, rewardId]), [['渠道经理核定入围名单', first.id], ['部经理核定入围名单', second.id]]);
  assert.ok(checkScheme(s).some(({ level, rewardId, text }) => level === 'warn' && rewardId === first.id && text.includes('同序处理待确认')));
  assert.ok(!checkScheme(s).some(({ level, rewardId, text }) => level === 'warn' && rewardId === second.id && text.includes('同序处理待确认')));
  const doc = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(doc, /总名额 1700 个.*人员上编顺序/);
  assert.match(doc, /总名额 120 个.*部设立顺序或主管任命顺序/);
  const trial = runTrial(first, { 'm:ATT': 80, 'm:GUEST': 3, 'd:D05-05': 45 }, schemeCtx(s, first), { assumeEligible: true });
  assert.equal(trial.hasDeferredControls, true);
  assert.ok(trial.steps.some(({ label }) => label === '待核对名额名单'));

  b.total = 1.5;
  assert.ok(checkScheme(s).some(({ level, rewardId, text }) => level === 'error' && rewardId === second.id && text.includes('正整数')));
  b.total = null;
  b.byOrg = { kind: 'single', value: 0 };
  assert.ok(!checkScheme(s).some(({ level, rewardId, text }) => level === 'error' && rewardId === second.id && text.includes('名额上限尚未填写')));
  b.verification!.stage = 'award';
  assert.equal(prep().find(({ rewardId }) => rewardId === second.id)?.kind, '核定获奖名单');
  b.byOrg.value = null;
  b.verification!.orderBasis = '';
  assert.equal(quotaOrderBasis(b), '首次达标时间');
  assert.ok(!checkScheme(s).some(({ level, rewardId, text }) => level === 'error' && rewardId === second.id && text.includes('名额排序依据')));
  assert.ok(checkScheme(s).some(({ level, rewardId, text }) => level === 'error' && rewardId === second.id && text.includes('名额上限尚未填写')));
});

test('引用同一入围名单保留原名额口径，来源失效时须重新核对', () => {
  const s = buildSeed().schemes.find(({ id }) => id === 'S-HB-41')!;
  const [source] = s.rewards;
  source.controls = [{
    id: 'admission', type: 'quota', total: 1700, order: 'firstCome',
    verification: { stage: 'admission', listName: '渠道经理核定入围名单', orderBasis: '人员上编顺序', tieBreak: '' },
  }];
  copyRewardItem(s, source.id, 'department');
  const dependent = s.rewards[1];
  dependent.name = '部经理引进奖励';
  dependent.controls = [{
    id: 'reference', type: 'admissionRef', source: { rewardId: source.id, quotaId: 'admission' },
    matchBasis: '按渠道经理工号和人员上编时的部门归属关联',
  }];
  const admissionRows = () => dataAvailability(s).inputs.filter(({ kind }) => kind === '核定入围名单');
  assert.equal(admissionRows().length, 1);
  assert.match(admissionRows()[0].location, /同时用于部经理引进奖励/);
  assert.equal(admissionRows()[0].rewardId, source.id);
  const preview = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(preview, /引用入围名单.*渠道经理核定入围名单.*人员上编时的部门归属/);
  const trial = runTrial(dependent, { 'm:ATT': 80, 'm:GUEST': 3, 'd:D05-05': 45 }, schemeCtx(s, dependent), { assumeEligible: true });
  assert.equal(trial.hasDeferredControls, true);
  assert.match(trial.steps.find(({ label }) => label === '待核对名额名单')!.detail, /渠道经理核定入围名单/);
  copyRewardItem(s, dependent.id, 'department-copy');
  assert.equal(admissionRows().length, 1);
  assert.match(admissionRows()[0].location, /部经理引进奖励、部经理引进奖励（复制）/);
  const first = source.controls[0];
  if (first.type !== 'quota' || !first.verification) throw new Error('缺少来源名额');
  first.verification.stage = 'award';
  const errors = () => checkScheme(s).filter(({ level, text }) => level === 'error' && text.includes('请选择有效的来源入围名单'));
  assert.deepEqual(errors().map(({ rewardId }) => rewardId), ['department', 'department-copy']);
  first.verification.stage = 'admission';
  assert.equal(errors().length, 0);
  source.controls = [];
  assert.deepEqual(errors().map(({ rewardId }) => rewardId), ['department', 'department-copy']);
  assert.equal(admissionRows().length, 0);
});

test('复制方案时分别核对带入的名单，同一来源名单仍只需确认一次', () => {
  const source = buildSeed().schemes.find(({ id }) => id === 'S-HB-41')!;
  source.participants.population = { mode: 'list', listName: '来源参与名单', dataStatus: 'import' };
  const [a] = source.rewards;
  a.controls = [{
    id: 'source-quota', type: 'quota', total: 100, order: 'firstCome',
    verification: { stage: 'admission', listName: '来源入围名单', orderBasis: '按核定顺序', tieBreak: '' },
  }];
  source.rewards = [a, {
    ...structuredClone(a), id: 'winner', name: '按月排名奖励',
    standard: { mode: 'rank', rankSource: 'verifiedList', sortBy: { kind: 'measure', measureId: 'ATT' }, order: 'desc',
      verifiedRank: { listName: '来源名次清单', orderRule: '按核定排序' }, rows: [] },
    controls: [{ id: 'linked-list', type: 'admissionRef', matchBasis: '按业务工号关联', source: { rewardId: a.id, quotaId: 'source-quota' } }],
  }];
  const copy = structuredClone(source);
  prefillCopiedDates(copy, 365);
  const listErrors = (s: typeof copy) => checkScheme(s).filter(({ text }) => text.includes('尚未核对适用范围'));
  assert.deepEqual(dataAvailability(copy).inputs.filter((input) => input.copiedPending).map(({ name }) => name), [
    '来源参与名单', '来源入围名单', '来源名次清单',
  ]);
  assert.equal(listErrors(copy).length, 3);
  assert.equal(listErrors(source).length, 0);
  confirmCopyDate(copy, copyDateKey.standard('winner'));
  assert.equal(listErrors(copy).length, 3);
  const named = dataAvailability(copy).inputs.find(({ name }) => name === '来源入围名单')!;
  assert.match(named.location, /同时用于按月排名奖励/);
  assert.match(schemeReviewDocument(copy, checkScheme(copy), { readonly: false }), /来源入围名单.*复制带入，适用范围待核对/);
  assert.ok(confirmCopiedList(copy, copiedListKey(named), named.copySignature!));
  assert.equal(listErrors(copy).length, 2);
  assert.ok(!dataAvailability(copy).inputs.find(({ name }) => name === '来源入围名单')?.copiedPending);

  copyRewardItem(copy, 'winner', 'winner-copy');
  assert.equal(dataAvailability(copy).inputs.filter((input) => input.name === '来源入围名单').length, 1);
  const copiedRanks = dataAvailability(copy).inputs.filter((input) => input.name === '来源名次清单');
  assert.deepEqual(copiedRanks.map((input) => input.copiedPending), [true, true]);
  assert.ok(confirmCopiedList(copy, copiedListKey(copiedRanks[1]), copiedRanks[1].copySignature!));
  assert.equal(listErrors(copy).length, 2);
});

test('复制名单确认绑定其适用范围，期间或机构变更后需重新核对', () => {
  const s = buildSeed().schemes.find(({ id }) => id === 'S-HB-41')!;
  s.participants.population = { mode: 'list', listName: '引进核定名单', dataStatus: 'import' };
  prefillCopiedDates(s, 365);
  const row = () => dataAvailability(s).inputs.find(({ name }) => name === '引进核定名单')!;
  const key = copiedListKey(row());
  const before = row().copySignature!;
  assert.ok(before);
  assert.ok(confirmCopiedList(s, key, before));
  assert.equal(row().copiedPending, false);
  s.basic.budgetAmount = (s.basic.budgetAmount ?? 0) + 1;
  assert.equal(row().copiedPending, false);
  const oldEnd = s.basic.periodEnd;
  assert.ok(oldEnd);
  s.basic.periodEnd = shiftMonths(oldEnd, 1);
  assert.equal(row().copiedPending, true);
  assert.equal(row().copiedRecheck, true);
  assert.equal(confirmCopiedList(s, key, before), false);
  assert.ok(checkScheme(s).some(({ level, text }) => level === 'error' && text.includes('适用范围已变化')));
  assert.match(schemeReviewDocument(s, checkScheme(s), { readonly: false }), /引进核定名单.*适用范围已变化，待重新核对/);
  s.basic.periodEnd = oldEnd;
  assert.equal(row().copiedPending, false);
  const oldOrg = [...s.participants.orgScope];
  s.participants.orgScope = ['HQ', 'HB'];
  assert.equal(row().copiedPending, true);
  assert.ok(confirmCopiedList(s, key, row().copySignature!));
  s.participants.orgScope = ['HB', 'HQ'];
  assert.equal(row().copiedPending, false);
  s.participants.orgScope = oldOrg;
  assert.equal(row().copiedPending, true);
  const ready = row().copySignature!;
  s.basic.periodEnd = null;
  assert.equal(confirmCopiedList(s, key, ready), false);
  assert.equal(confirmCopiedList(s, key, row().copySignature!), false);
  s.basic.periodEnd = oldEnd;
  assert.ok(confirmCopiedList(s, key, row().copySignature!));
  const copy = structuredClone(s);
  prefillCopiedDates(copy, 0);
  assert.ok(dataAvailability(copy).inputs.find(({ name }) => name === '引进核定名单')?.copiedPending);
  assert.equal(s.copiedListConfirmations?.[key], ready);
});

test('已批立项关联原审批版本，原版本缺失时不使用后续变更配置', () => {
  const world = buildSeed();
  const current = world.schemes.find(({ id }) => id === 'S-HB-41')!;
  const runtime = world.lc.runtimes.find(({ schemeId }) => schemeId === current.id)!;
  const original = { ...structuredClone(current), id: 'initiation-snapshot', status: 'archived' as const, version: 1 };
  current.version = 2;
  runtime.versions = [
    { docId: 'orig-doc', version: 1, snapshotId: original.id, effective: '2026-07-01', note: '立项' },
    { docId: 'change-doc', version: 2, effective: '2026-08-01', note: '变更' },
  ];
  const doc = { id: 'orig-doc', status: 'approved' as const };
  assert.equal(initiationSchemeVersion(doc, current, runtime, [...world.schemes, original]), original);
  assert.equal(initiationSchemeVersion(doc, current, runtime, world.schemes), undefined);
  assert.equal(initiationSchemeVersion({ ...doc, id: 'unrecorded' }, current, runtime, [...world.schemes, original]), undefined);
  assert.equal(initiationSchemeVersion({ ...doc, status: 'approving' }, current, runtime, world.schemes), current);
  current.version = 1;
  assert.equal(initiationSchemeVersion(doc, current, runtime, world.schemes), current);
  assert.equal(initiationSchemeVersion({ ...doc, id: 'unrecorded' }, current, undefined, world.schemes), current);
});

test('分期按一次计奖金额计算，后期条件缺数或不满足只影响本期', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-41')!;
  const r = s.rewards[0];
  r.settlementMonthEligibility = { id: 'month', logic: 'and', items: [
    { id: 'active', field: { kind: 'dimension', dimensionId: 'D05-08' }, op: 'eq', value: '在职' },
  ] };
  const parts: NonNullable<typeof r.installments> = [
    { id: 'initial', label: '先行兑现', pct: 80, when: '初核通过后' },
    { id: 'later', label: '期末补齐', pct: 20, when: '期末核定后', condition: { id: 'later-condition', logic: 'and', items: [
      { id: 'later-att', field: { kind: 'measure', measureId: 'ATT' }, op: 'gte', value: 60 },
    ] } },
  ];
  r.installments = parts;
  assert.ok(collectTrialFields(r, undefined, undefined, s, parts[0]).some((field) => field.key === 'settlementMonth:initial:d:D05-08'));
  assert.ok(!collectTrialFields(r, undefined, undefined, s, parts[0]).some((field) => field.use === 'installment'));
  assert.ok(collectTrialFields(r, undefined, undefined, s, parts[1]).some((field) => field.key === 'installment:later:m:ATT'));
  const input = { 'm:ATT': 80, 'm:GUEST': 3, 'd:D05-05': 45, 'settlementMonth:initial:d:D05-08': '在职' };
  assert.equal(runTrial(r, input, schemeCtx(s, r), { assumeEligible: true }).final, 2000);
  const results = (lateStatus?: string, lateAttendance?: number) => trialInstallments(r, {
    ...input, 'settlementMonth:later:d:D05-08': lateStatus, 'installment:later:m:ATT': lateAttendance,
  }, 2000).rows.map(({ planned, payable }) => [planned, payable]);
  assert.deepEqual(results(), [[1600, 1600], [400, null]]);
  assert.deepEqual(results('在职'), [[1600, 1600], [400, null]]);
  assert.deepEqual(results('离职', 80), [[1600, 1600], [400, 0]]);
  assert.deepEqual(results('在职', 59), [[1600, 1600], [400, 0]]);
  assert.deepEqual(results('在职', 60), [[1600, 1600], [400, 400]]);
  assert.deepEqual(installmentPlanProblems(parts), []);
  parts[0].when = '';
  assert.match(installmentPlanProblems(parts).join('，'), /第1期请填写兑现时间/);
  assert.deepEqual(trialInstallments(r, {}, 2000).rows, []);
  assert.ok(checkScheme(s).some((item) => item.level === 'error' && item.path?.endsWith('.installments')));
});

test('总部费用分期：补发与追回分别判定，且只能选前序期次', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  const s = world.schemes.find((item) => item.id === 'S-REVIEW-HQ-03')!;
  const r = s.rewards[0];
  const ratio = { kind: 'measure', measureId: 'CONT' } as const;
  r.installments = [
    { id: 'initial', label: '首批划拨', pct: 80, when: '首批核定后' },
    { id: 'final', label: '第二批划拨', pct: 20, when: '13个月保费继续率核定后', condition: {
      id: 'eligible', logic: 'and', items: [{ id: 'pay', field: ratio, op: 'gte', value: 90 }],
    }, recovery: { previousIds: ['initial'], condition: {
      id: 'recover', logic: 'and', items: [{ id: 'reclaim', field: ratio, op: 'lt', value: 85 }],
    } } },
  ];
  const [initial, final] = r.installments;
  const result = (value?: number, base: number | null = 1000) => trialInstallments(r, { 'installment:final:m:CONT': value }, base).rows
    .map(({ payable, recoveryOk }) => [payable, recoveryOk]);
  assert.deepEqual(collectTrialFields(r, undefined, undefined, s, final).filter((field) => field.use === 'installment').map((field) => field.key), ['installment:final:m:CONT']);
  assert.deepEqual(result(), [[800, undefined], [null, null]]);
  assert.deepEqual(result(84.99), [[800, undefined], [0, true]]);
  assert.deepEqual(result(85), [[800, undefined], [0, false]]);
  assert.deepEqual(result(89.99), [[800, undefined], [0, false]]);
  assert.deepEqual(result(90), [[800, undefined], [200, false]]);
  assert.deepEqual(result(84.99, null), [[null, undefined], [null, true]]);
  assert.match(rewardNarrative(r, s).flatMap((part) => part.lines).join('\n'), /第二批划拨核对追回条件.*< 85%.*追回「首批划拨」已兑金额/);
  const review = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(review, /核对追回条件.*&lt; 85%.*追回「首批划拨」已兑金额/);
  copyRewardItem(s, r.id, 'copy-recovery');
  const copy = s.rewards.find((item) => item.id === 'copy-recovery')!;
  assert.deepEqual(copy.installments?.[1].recovery?.previousIds, ['initial']);
  assert.deepEqual(installmentPlanProblems(copy.installments ?? []), []);
  assert.notEqual(copy.installments?.[1].recovery?.condition?.items[0].id, final.recovery?.condition?.items[0].id);
  assert.deepEqual(installmentPlanProblems(r.installments), []);
  initial.recovery = { previousIds: ['final'] };
  assert.deepEqual(installmentPlanProblems(r.installments), ['第1期追回需选择仍有效的前序期次', '第1期请设置追回触发条件']);
  delete initial.recovery;
  final.recovery!.previousIds = ['missing'];
  assert.ok(checkScheme(s).some((issue) => issue.level === 'error' && issue.text.includes('仍有效的前序期次')));
  delete final.recovery;
  assert.deepEqual(result(90), [[800, undefined], [200, undefined]]);
});

test('分期条件供数区分本人、所辖团队和领取分公司，并保留显式统计期间', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  const s = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-03')!;
  s.participants.objectType = 'person';
  s.participants.scopes = [{ id: 'self', relation: 'self' }, { id: 'team', relation: 'team' }, { id: 'branch', relation: 'ownOrg', level: '分公司' }];
  const continued = s.measures.find(({ id }) => id === 'CONT')!;
  continued.scopeId = 'self';
  const team = { ...structuredClone(continued), id: 'TEAM-CONT', scopeId: 'team' };
  s.measures = [continued, team];
  const [r] = s.rewards;
  r.calculationGrain = 'object';
  r.eligibility = [];
  r.controls = [];
  r.organizationPayout = { enabled: true, scopeId: 'branch', period: 'scheme' };
  r.installments = [
    { id: 'paid', label: '首批', pct: 80, when: '核定后' },
    { id: 'due', label: '第二批', pct: 20, when: '后续继续率核定后', condition: {
      id: 'team-due', logic: 'and', items: [{ id: 'team-rate', field: { kind: 'measure', measureId: team.id }, op: 'gte', value: 90 }],
    }, recovery: { previousIds: ['paid'], condition: {
      id: 'person-check', logic: 'and', items: [{ id: 'individual-rate', field: { kind: 'measure', measureId: continued.id }, op: 'lt', value: 85 }],
    } } },
  ];
  const rows = () => reviewMeasureRows(s, dataAvailability(s));
  assert.deepEqual(rows().find(({ measure }) => measure.id === continued.id)?.uses, [
    { label: `${r.name} · 第二批追回条件`, scope: '本人', period: '按本期核定' },
  ]);
  assert.deepEqual(rows().find(({ measure }) => measure.id === team.id)?.uses, [
    { label: `${r.name} · 第二批兑现条件`, scope: '所辖团队', period: '按本期核定' },
  ]);
  assert.deepEqual(collectTrialFields(r, undefined, undefined, s, r.installments[1]).filter((field) => field.use === 'installment')
    .map((field) => field.key).sort(), ['installment:due:m:CONT', 'installment:due:m:TEAM-CONT']);
  team.period = { mode: 'fixed', start: '2025-01-01', end: '2025-12-31' };
  assert.equal(rows().find(({ measure }) => measure.id === team.id)?.uses[0].period, '2025-01-01 至 2025-12-31');
  const html = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(html, /按方案期汇总各期至所在分公司并向该机构兑现/);
  assert.match(html, /第二批兑现条件 · 所辖团队 · 2025-01-01 至 2025-12-31/);
  assert.match(html, /第二批追回条件 · 本人 · 按本期核定/);
});

test('先预兑后核定可按实际已兑冲抵，超发与追回触发分别核对', () => {
  const s = buildSeed().schemes.find(({ id }) => id === 'S-HB-41')!;
  const [r] = s.rewards;
  const rate = { kind: 'measure', measureId: 'ATT' } as const;
  r.installmentBalance = { advanceBasis: '按核定人员清单预兑', difference: 'review' };
  r.installments = [
    { id: 'advance', label: '预兑现', pct: 0, when: '1月预兑核定后' },
    { id: 'final', label: '最终核定', pct: 0, when: '6月底核定后', condition: {
      id: 'final-qualify', logic: 'and', items: [{ id: 'gte60', field: rate, op: 'gte', value: 60 }],
    }, recovery: { previousIds: ['advance'], condition: {
      id: 'recover', logic: 'and', items: [{ id: 'lt60', field: rate, op: 'lt', value: 60 }],
    } } },
  ];
  const result = (input?: number, actual?: number, final: number | null = 8000) => trialInstallments(r, { 'installment:final:m:ATT': input }, final, actual);
  assert.deepEqual(installmentPlanProblems(r.installments, r.installmentBalance), []);
  assert.ok(installmentPlanProblems(r.installments).some((text) => text.includes('比例须大于')));
  assert.ok(checkScheme(s).some((issue) => issue.level === 'warn' && issue.text.includes('冲抵口径待确认')));
  assert.equal(result(60, 4500).rows[1].payable, null);
  r.installmentBalance.difference = 'deduct';
  assert.equal(result(60).rows[1].payable, null);
  assert.equal(result(undefined, 4500).rows[1].payable, null);
  assert.equal(result(60, 0).rows[1].payable, 8000);
  assert.equal(result(60, 4500.01).rows[1].payable, 3499.99);
  assert.equal(result(60, 8000).rows[1].payable, 0);
  assert.equal(result(60, 8000.01).rows[1].payable, null);
  assert.equal(result(60, 8000.01).difference, -0.01);
  assert.equal(result(60, 4500, null).rows[1].payable, null);
  assert.equal(result(59, 4500).rows[1].payable, 0);
  assert.equal(result(59, 4500).rows[1].recoveryOk, true);
  assert.equal(result(60, 4500).rows[1].recoveryOk, false);
  assert.equal(result(60, 4500).rows[0].payable, null);
  const review = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(review, /预兑现核定依据.*按核定人员清单预兑/);
  assert.match(review, /终核以核定金额扣除实际已兑现额/);
  assert.doesNotMatch(review, /预兑现：0%/);
  assert.ok(installmentPlanProblems(r.installments.slice(1), r.installmentBalance).some((message) => message.includes('预兑现期次与终核期次')));
});

test('分期兑现跟随已选节点，防止期次引用丢失或指向新节点', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const draft = world.schemes.find(({ id }) => id === 'S-LUO-10-DRAGON')!;
  const reward = draft.rewards.find(({ id }) => id === 'dragon')!;
  const part = reward.installments![1];
  draft.basic.milestones = [];
  const nodeId = addMilestone(draft, { kind: 'range', name: '原终核安排', start: '2026-04-02', end: '2026-04-30' });
  const spec = { mode: 'milestone' as const, milestoneId: nodeId };
  draft.statPeriods = [{ id: 'end-review', spec }];
  part.whenNodeId = nodeId;
  const node = draft.basic.milestones[0];
  node.name = '最新终核安排';
  node.end = '2026-05-02';
  const narrative = () => rewardNarrative(reward, draft).find(({ title }) => title === '分期兑现')?.lines.join('\n') ?? '';
  assert.match(narrative(), /最新终核安排（2026-04-02 至 2026-05-02）/);
  prefillCopiedDates(draft, 365);
  assert.equal(part.whenNodeId, nodeId);
  assert.match(narrative(), /最新终核安排（2027-04-02 至 2027-05-02）/);
  assert.ok(draft.copyReview?.includes(copyDateKey.installment(reward.id, part.id)));
  const oldPlan = reward.installments;
  draft.rewardInstallmentDrafts = { [reward.id]: { installments: oldPlan } };
  delete reward.installments;
  removeStatPeriod(draft, 'end-review');
  setStatPeriod(draft, 'end-review', { mode: 'fixed', start: '2027-04-02', end: '2027-05-02' });
  assert.deepEqual(draft.statPeriods, [{ id: 'end-review', spec }]);
  reward.installments = oldPlan;
  delete draft.rewardInstallmentDrafts;
  draft.basic.milestones = [];
  assert.match(narrative(), /时间节点已移除/);
  assert.ok(checkScheme(draft).some((issue) => issue.level === 'error' && issue.text.includes('时间节点已移除')));
  assert.deepEqual(trialInstallments(reward, {}, 1000, null, draft.basic.milestones).rows, []);
  assert.notEqual(addMilestone(draft, { kind: 'deadline', name: '其他截止日期', end: '2027-06-01' }), nodeId);
});

test('复制分期安排时预填日期和节点，保留文字安排并逐期核对', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const dragon = world.schemes.find(({ id }) => id === 'S-LUO-10-DRAGON')!;
  const reward = dragon.rewards.find(({ id }) => id === 'dragon')!;
  const [first, second] = reward.installments!;
  dragon.basic.milestones.push({ id: 'test-verify', name: '二批核验', kind: 'deadline', end: '2026-12-31' });
  first.when = '2025-12-01';
  second.when = '二批核验（2026-12-31）';
  prefillCopiedDates(dragon, 365);
  assert.equal(first.when, '2026-12-01');
  assert.equal(second.when, '二批核验（2027-12-31）');
  const scheduleIssues = () => checkScheme(dragon).filter((issue) =>
    issue.level === 'error' && issue.section === 'settlement' && issue.focus === 'settlement-reward-release-dragon'
      && issue.text.includes('兑现安排尚未核对'));
  assert.equal(scheduleIssues().length, 2);
  confirmCopyDate(dragon, copyDateKey.installment(reward.id, first.id));
  assert.equal(scheduleIssues().length, 1);
  assert.match(scheduleIssues()[0].text, /二批/);

  const strong = world.schemes.find(({ id }) => id === 'S-LUO-14-STRONG')!;
  const agent = strong.rewards.find(({ id }) => id === 'agent')!;
  const when = agent.installments![1].when;
  prefillCopiedDates(strong, 365);
  assert.equal(agent.installments![1].when, when);
  assert.ok(strong.copyReview?.includes(copyDateKey.installment(agent.id, agent.installments![1].id)));
});

test('暂存的分期条件保留指标引用，使用当前方式检查及试算', () => {
  const world = buildSeed();
  addConsultingReviewDrafts(world, '2026-11-27 09:00');
  const draft = world.schemes.find(({ id }) => id === 'S-LUO-10-DRAGON')!;
  const reward = draft.rewards.find(({ id }) => id === 'dragon')!;
  const original = { installments: reward.installments, installmentRemainder: reward.installmentRemainder };
  const continues = 'CONT';
  assert.ok(dataAvailability(draft).calc.some(({ id }) => id === continues));
  delete reward.installments;
  delete reward.installmentRemainder;
  const activeKey = submissionReviewKey(draft);
  draft.rewardInstallmentDrafts = { [reward.id]: original };
  assert.ok(measureUsedInRewardDraft(draft, continues));
  assert.equal(measureUses(draft, continues).length, 0);
  assert.ok(!dataAvailability(draft).calc.some(({ id }) => id === continues));
  assert.equal(submissionReviewKey(draft), activeKey);
  const restored = draft.rewardInstallmentDrafts[reward.id];
  Object.assign(reward, restored);
  delete draft.rewardInstallmentDrafts;
  assert.ok(dataAvailability(draft).calc.some(({ id }) => id === continues));
  assert.equal(reward.installments?.[1]?.recovery?.previousIds[0], 'first');
});

test('分期按分核对，只有明确选用末期调整且末期金额足够时才处理尾差', () => {
  const r = buildSeed().schemes.find((item) => item.id === 'S-HB-41')!.rewards[0];
  const parts = (shares: number[]): NonNullable<typeof r.installments> => shares.map((pct, index) => ({
    id: `part${index}`, label: `第${index + 1}期`, pct, when: `第${index + 1}个核定节点`,
  }));
  r.installments = parts([50, 50]);
  const without = trialInstallments(r, {}, 1000.01);
  assert.deepEqual(without.rows.map(({ planned, payable }) => [planned, payable]), [[500.01, null], [500.01, null]]);
  assert.equal(without.reconciliation?.total, 1000.01);
  assert.equal(without.reconciliation?.subtotal, 1000.02);
  assert.equal(without.reconciliation?.difference, -0.01);
  r.installmentRemainder = 'last';
  const withLast = trialInstallments(r, {}, 1000.01);
  assert.deepEqual(withLast.rows.map(({ planned, payable }) => [planned, payable]), [[500.01, 500.01], [500, 500]]);
  assert.equal(withLast.reconciliation?.subtotal, 1000.01);
  assert.equal(withLast.reconciliation?.adjustment, -0.01);
  assert.equal(withLast.reconciliation?.difference, 0);
  assert.match(rewardNarrative(r, buildSeed().schemes[0]).flatMap((part) => part.lines).join('\n'), /分币尾差调整末期金额/);
  r.installments = parts([20, 20, 20, 20, 20]);
  const tooSmall = trialInstallments(r, {}, 0.03);
  assert.equal(tooSmall.reconciliation?.cannotAdjust, true);
  assert.equal(tooSmall.reconciliation?.difference, -0.02);
  assert.ok(tooSmall.rows.every(({ payable }) => payable == null));
  r.installments = parts([33.33, 33.33, 33.34]);
  assert.deepEqual(trialInstallments(r, {}, 0.01).rows.map(({ planned }) => planned), [0, 0, 0.01]);
  r.installments = parts([80, 20]);
  delete r.installmentRemainder;
  assert.deepEqual(trialInstallments(r, {}, 500).rows.map(({ planned, payable }) => [planned, payable]), [[400, 400], [100, 100]]);
});

const hebeiPool = { id: 'P-HEBEI-BANK-2026', orgId: 'BR-05', channel: '银代', year: 2026, subject: '11500010 激励推动费' };

test('同版本更新预置样例或在其他页签保存后，继续编辑会保留已保存内容', () => {
  const saved = buildSeed();
  saved.schemes[0].basic.name = '用户已保存的试配草稿';
  saved.lc.docs[0].note = '用户已登记的办理说明';
  const raw = JSON.stringify({ ...saved, schemaVersion: SCHEMA_VERSION, seedMark: '上一批预置样例' });
  const priorStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const memory = new Map([[DATA_KEY, raw]]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  } });
  try {
    reload();
    assert.equal(boot().schemes[0].basic.name, '用户已保存的试配草稿');
    assert.equal(boot().lc.docs[0].note, '用户已登记的办理说明');
    const migrated = JSON.parse(memory.get(DATA_KEY)!) as typeof saved;
    const previous = JSON.parse(raw) as typeof saved;
    assert.deepEqual(migrated.schemes.slice(0, previous.schemes.length), previous.schemes);
    assert.deepEqual(migrated.lc.docs, previous.lc.docs);
    assert.deepEqual(migrated.lc.pools.filter(pool => !pool.id.startsWith('TEST-')), [...previous.lc.pools, hebeiPool]);
    const drafts = migrated.schemes.slice(saved.schemes.length);
    assert.equal(drafts.filter(({ id }) => id.startsWith('S-REVIEW-')).length, 15);
    assert.equal(drafts.filter(({ id }) => id.startsWith('S-LUO-')).length, 38);
    assert.equal(new Set(drafts.map(({id}) => id)).size, drafts.length);
    assert.ok(drafts.every(({ status }) => status === 'draft'));
    assert.equal(migrated.lc.runtimes.filter((runtime) => drafts.some((draft) => draft.id === runtime.schemeId)).length, drafts.length);
    const remote = JSON.parse(raw) as typeof saved;
    remote.schemes[0].basic.name = '另一页签已保存的名称';
    memory.set(DATA_KEY, JSON.stringify({ ...remote, schemaVersion: SCHEMA_VERSION }));
    let refreshes = 0;
    const unsubscribe = subscribe(() => { refreshes++; });
    try {
      const latest = refreshSavedWorld();
      assert.equal(latest.schemes[0].basic.name, '另一页签已保存的名称');
      assert.strictEqual(refreshSavedWorld(), latest);
      assert.equal(refreshes, 1);
      const edited = structuredClone(latest);
      edited.schemes[0].rewards[0].name = '当前页签编辑的奖励项';
      commit(edited);
      const persisted = JSON.parse(memory.get(DATA_KEY)!) as typeof saved;
      assert.equal(persisted.schemes[0].basic.name, '另一页签已保存的名称');
      assert.equal(persisted.schemes[0].rewards[0].name, '当前页签编辑的奖励项');
      assert.equal(persisted.lc.docs[0].note, '用户已登记的办理说明');
      const removed = drafts[0].id;
      persisted.schemes = persisted.schemes.filter((draft) => draft.id !== removed);
      commit(persisted);
      reload();
      assert.ok(!boot().schemes.some((draft) => draft.id === removed));
    } finally { unsubscribe(); }
  } finally {
    if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('旧版升级到主方案通用规则时保留自建草稿、单据、预算以及编辑过的演示配置', () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let raw = '';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === DATA_KEY ? raw : null,
    removeItem: () => {},
    setItem: (key: string, value: string) => { if (key === DATA_KEY) raw = value; },
  } });
  try {
    for (const schemaVersion of [14, SCHEMA_VERSION]) for (const customized of [false, true]) {
      const saved = buildSeed();
      const main = saved.lc.masters.find(({ id }) => id === 'M-HB-2607A')!;
      delete main.rules;
      const sample = saved.schemes.find(({ id }) => id === 'S-HB-43')!;
      delete sample.masterRules;
      if (customized) {
        sample.updatedAt = '2026-11-30 14:00';
        sample.settlement.interpretation = '旧版中另行登记的条款';
      }
      const custom = structuredClone(saved.schemes.find(({ status, rewards }) => status === 'draft' && rewards.length)!);
      custom.id = 'S-previous-local';
      custom.rewards[0].name = '旧版中已保存的奖励项';
      saved.schemes.push(custom);
      const before = JSON.parse(JSON.stringify(saved)) as typeof saved;
      if (customized) main.goal = '已经调整的主方案目标';
      raw = JSON.stringify({ ...saved, schemaVersion, historicalReviewLoaded: 8 });
      reload();
      const upgraded = boot();
      assert.deepEqual(upgraded.schemes.find(({ id }) => id === custom.id), before.schemes.at(-1));
      assert.deepEqual(upgraded.lc.docs, before.lc.docs);
      assert.deepEqual(upgraded.lc.pools.filter(pool => !pool.id.startsWith('TEST-')), [...before.lc.pools, hebeiPool]);
      const upgradedMaster = upgraded.lc.masters.find(({ id }) => id === main.id)!;
      assert.equal(upgradedMaster.rules?.version, 1);
      assert.equal(upgradedMaster.goal, main.goal);
      const upgradedChild = upgraded.schemes.find(({ id }) => id === sample.id)!;
      assert.equal(upgradedChild.masterRules?.version, 1);
      assert.equal(upgradedChild.settlement.interpretation, upgradedMaster.rules!.carrier.settlement.interpretation);
      if (customized) assert.ok(upgraded.lc.logs.some((x) => x.target.includes('旧版中另行登记的条款')));
      assert.equal(JSON.parse(raw).schemaVersion, SCHEMA_VERSION);
      const after = raw;
      reload();
      assert.equal(raw, after);
    }
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('已载入前一批的浏览器补入达鑫和咨询试配草稿，保留原编辑和已删除的样例', () => {
  const saved = buildSeed();
  saved.schemes[0].basic.name = '用户自改方案名称';
  saved.lc.docs[0].note = '用户原有审批说明';
  const legacy = JSON.stringify({ ...saved, schemaVersion: SCHEMA_VERSION, historicalReviewLoaded: true });
  const prior = JSON.parse(legacy) as typeof saved;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored = legacy;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === DATA_KEY ? stored : null,
    removeItem: () => {},
    setItem: (key: string, value: string) => { if (key === DATA_KEY) stored = value; },
  } });
  try {
    reload();
    const first = boot();
    const added = first.schemes.slice(saved.schemes.length);
    assert.deepEqual(added.filter(({ id }) => id.startsWith('S-REVIEW-')).map(({ id, status }) => ({ id, status })), [
      { id: 'S-REVIEW-NM-04', status: 'draft' },
      { id: 'S-REVIEW-HB-JUNE-72', status: 'draft' },
      { id: 'S-REVIEW-HB-JUNE-GROUPS', status: 'draft' },
    ]);
    assert.equal(added.filter(({ id, status }) => id.startsWith('S-LUO-') && status === 'draft').length, 38);
    assert.deepEqual(first.schemes.slice(0, prior.schemes.length), prior.schemes);
    assert.deepEqual(first.lc.docs, prior.lc.docs);
    assert.deepEqual(first.lc.pools.filter(pool => !pool.id.startsWith('TEST-')), [...prior.lc.pools, hebeiPool]);
    assert.equal(first.lc.runtimes.filter(({ schemeId }) => schemeId === added[0].id).length, 1);
    stored = legacy;
    const updated = refreshSavedWorld();
    assert.deepEqual(updated.schemes.map(({ id }) => id), first.schemes.map(({ id }) => id));
    assert.deepEqual(updated.lc.docs, prior.lc.docs);
    const afterUpgrade = stored;
    reload();
    assert.equal(stored, afterUpgrade);
    assert.deepEqual(boot(), JSON.parse(JSON.stringify(updated)));
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('湖北收费率旧草稿加载后修复折算单位并保留其他编辑', () => {
  const saved = buildSeed();
  addHubeiJuneReviewDrafts(saved, '2026-11-27 09:00');
  const draft = saved.schemes.find(({ id }) => id === 'S-REVIEW-HB-JUNE-72')!;
  const reward = draft.rewards.find(({ id }) => id === 'discount')!;
  assert.ok(reward.standard.mode === 'formula' && reward.standard.tree?.kind === 'binary');
  reward.standard.tree.right = { kind: 'number', value: 1.2, unit: '' };
  draft.basic.note = '用户已保存的备注';
  const deletedId = 'S-REVIEW-HB-JUNE-GROUPS';
  saved.schemes = saved.schemes.filter(({ id }) => id !== deletedId);
  let raw = JSON.stringify({ ...saved, schemaVersion: SCHEMA_VERSION, historicalReviewLoaded: 5 });
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === DATA_KEY ? raw : null,
    setItem: (key: string, value: string) => { if (key === DATA_KEY) raw = value; },
    removeItem: () => {},
  } });
  try {
    reload();
    const world = boot();
    const repaired = world.schemes.find(({ id }) => id === draft.id)!;
    const discount = repaired.rewards.find(({ id }) => id === reward.id)!;
    assert.ok(discount.standard.mode === 'formula' && discount.standard.tree?.kind === 'binary');
    assert.deepEqual(discount.standard.tree.right, { kind: 'number', value: 120, unit: '比例' });
    assert.equal(repaired.basic.note, '用户已保存的备注');
    assert.equal(repaired.status, 'draft');
    assert.ok(!world.schemes.some(({ id }) => id === deletedId));
    const ctx = schemeCtx(repaired, discount);
    assert.deepEqual(formulaProblems(discount.standard, ctx), []);
    assert.equal(runTrial(discount, { 'm:FYP': 240000, 'm:CURRENT': 70, 'm:CUMULATIVE': 71 }, ctx).final, 6000);
    const migrated = raw;
    reload();
    assert.equal(raw, migrated);
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('湖北三优组旧草稿补齐组内鑫人力口径，人数门槛可单独修改', () => {
  const saved = buildSeed();
  addHubeiJuneReviewDrafts(saved, '2026-11-27 09:00');
  const old = saved.schemes.find(({ id }) => id === 'S-REVIEW-HB-JUNE-GROUPS')!;
  const groups = old.measures.find(({ id }) => id === 'GROUPS')!;
  groups.source = { indicatorId: 'IDX-25', slices: {}, params: { threshold: 3 } };
  groups.dedupe = '按中支内直辖营业组标识去重，组内按鑫人力人员标识去重，含达标主管，以基本法核定清单为准。';
  delete old.rewards.find(({ id }) => id === 'groups')!.recordProcessing;
  old.basic.note = '用户已保存的备注';
  let raw = JSON.stringify({ ...saved, schemaVersion: SCHEMA_VERSION, historicalReviewLoaded: 6 });
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === DATA_KEY ? raw : null,
    removeItem: () => {},
    setItem: (key: string, value: string) => { if (key === DATA_KEY) raw = value; },
  } });
  try {
    reload();
    const draft = boot().schemes.find(({ id }) => id === old.id)!;
    assert.equal(draft.basic.note, old.basic.note);
    assert.equal(draft.status, 'draft');
    const award = draft.rewards.find(({ id }) => id === 'groups')!;
    const step = award.recordProcessing?.steps[0];
    assert.ok(step?.kind === 'countGroup');
    assert.deepEqual(step.qualifyingMeasure, { kind: 'measure', measureId: 'XIN' });
    assert.equal(step.min, 3);
    assert.ok(measureUses(draft, 'XIN').some(({ rewardId }) => rewardId === award.id));
    const display = () => schemeReviewDocument(draft, [], { readonly: true });
    assert.match(display(), /FYC ≥ 3,000.*直辖营业组编号分组.*3 人时/);
    assert.deepEqual(checkScheme(draft).filter(({ path }) => path?.endsWith('.recordProcessing')).map(({ level }) => level), ['warn']);
    const supply = () => dataAvailability(draft).inputs.find(({ rewardId }) => rewardId === award.id)!;
    draft.copyReview = [copiedListKey(supply())];
    const supplyKey = () => supply().copySignature;
    const before = supplyKey();
    assert.ok(before);
    draft.measures.find(({ id }) => id === 'XIN')!.source.params!.threshold = 4000;
    assert.notEqual(supplyKey(), before);
    step.min = 4;
    assert.match(display(), /FYC ≥ 4,000.*直辖营业组编号分组.*4 人时/);
    step.qualifyingMeasure = { kind: 'measure', measureId: 'GROUPS' };
    assert.ok(checkScheme(draft).some(({ level, text }) => level === 'error' && text.includes('选择有效的组内人员口径')));
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('湖北六月试配恢复期间和两次重复分组，之后的业务修改可保存', () => {
  const saved = buildSeed();
  addHubeiJuneReviewDrafts(saved, '2026-11-27 09:00');
  const old = saved.schemes.find(({ id }) => id === 'S-REVIEW-HB-JUNE-GROUPS')!;
  const award = old.rewards.find((r) => r.id === 'groups')!;
  award.period = { mode: 'range', start: '2026-11-05', end: '2026-12-31' } as typeof award.period;
  old.participants.objectType = 'person';
  const rule = award.recordProcessing!;
  rule.steps = [...rule.steps, { ...rule.steps[0], id: 'duplicate' }];
  old.basic.note = '保留经办人备注';
  const other = saved.schemes.find((s) => s.id === 'S-REVIEW-HB-JUNE-72')!;
  const otherRewards = JSON.stringify(other.rewards);
  let raw = JSON.stringify({ ...saved, schemaVersion: SCHEMA_VERSION, historicalReviewLoaded: 9 });
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === DATA_KEY ? raw : null,
    removeItem: () => {},
    setItem: (key: string, value: string) => { if (key === DATA_KEY) raw = value; },
  } });
  try {
    reload();
    const draft = boot().schemes.find(({ id }) => id === old.id)!;
    const current = draft.rewards.find((r) => r.id === 'groups')!;
    assert.deepEqual(current.period, { mode: 'scheme' });
    assert.equal(draft.basic.note, '保留经办人备注');
    assert.equal(draft.participants.objectType, 'org');
    assert.equal(current.recordProcessing?.steps.length, 1);
    const step = current.recordProcessing!.steps[0];
    assert.ok(step.kind === 'countGroup');
    assert.equal(step.groupKey, 'directGroupId');
    assert.equal(step.distinctKey, 'personId');
    assert.equal(step.leaderPolicy, 'include');
    assert.equal(JSON.stringify(boot().schemes.find((s) => s.id === other.id)!.rewards), otherRewards);
    step.min = 4;
    step.leaderPolicy = 'exclude';
    assert.match(schemeReviewDocument(draft, [], { readonly: true }), /主管不计入.*4 人时/);
    const edited = JSON.parse(raw);
    edited.schemes.find((s: typeof draft) => s.id === old.id).rewards = draft.rewards;
    raw = JSON.stringify(edited);
    reload();
    const again = boot().schemes.find((s) => s.id === old.id)!;
    assert.deepEqual(again.rewards.find((r) => r.id === 'groups')!.recordProcessing!.steps[0], step);
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('草稿写入失败后可重试，并保护其他页签期间写入的数据', () => {
  const saved = buildSeed();
  const raw = JSON.stringify({ ...saved, schemaVersion: SCHEMA_VERSION, seedMark: '保存测试' });
  let stored = raw;
  let writable = true;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === DATA_KEY ? stored : null,
    removeItem: () => {},
    setItem: (key: string, value: string) => {
      if (!writable) throw new Error('测试存储不可写');
      if (key === DATA_KEY) stored = value;
    },
  } });
  try {
    reload();
    const migrated = stored;
    const edited = structuredClone(boot());
    edited.schemes[0].basic.name = '本页待保存的名称';
    writable = false;
    commit(edited);
    assert.equal(persistFailed(), true);
    assert.equal(hasUnsavedScheme(edited.schemes[0]), true);
    assert.equal(hasUnsavedScheme(edited.schemes[1]), false);
    assert.equal(retrySave(), 'failed');
    assert.equal(stored, migrated);

    writable = true;
    assert.equal(retrySave(), 'saved');
    assert.equal(persistFailed(), false);
    assert.equal(hasUnsavedScheme(edited.schemes[0]), false);
    reload();
    assert.equal(boot().schemes[0].basic.name, '本页待保存的名称');

    const local = structuredClone(boot());
    local.schemes[0].basic.name = '本页未保存的改动';
    writable = false;
    commit(local);
    const elsewhere = structuredClone(saved);
    elsewhere.schemes[0].basic.name = '另一页签的已保存版本';
    stored = JSON.stringify({ ...elsewhere, schemaVersion: SCHEMA_VERSION });
    writable = true;
    assert.equal(retrySave(), 'conflict');
    assert.equal(boot().schemes[0].basic.name, '本页未保存的改动');
    commit(structuredClone(boot()));
    assert.equal(persistFailed(), true);
    assert.equal(JSON.parse(stored).schemes[0].basic.name, '另一页签的已保存版本');
    reload();
    assert.equal(persistFailed(), false);

    const draftContext = { schemeId: 'S-ZJ-02', user: USERS.find(({ id }) => id === 'u-zj-1')! };
    const pendingDraft = structuredClone(boot());
    pendingDraft.schemes.find(({ id }) => id === draftContext.schemeId)!.basic.note = '本页草稿备注';
    writable = false;
    commit(pendingDraft);
    const savedElsewhere = JSON.parse(stored) as ReturnType<typeof boot>;
    savedElsewhere.schemes.find(({ id }) => id === 'S-REVIEW-NM-04')!.basic.note = '另一个草稿备注';
    stored = JSON.stringify(savedElsewhere);
    writable = true;
    assert.equal(retrySave({ ...draftContext, user: USERS.find(({ id }) => id === 'u-zj-3')! }), 'conflict');
    assert.equal(retrySave(draftContext), 'saved');
    reload();
    assert.equal(boot().schemes.find(({ id }) => id === draftContext.schemeId)?.basic.note, '本页草稿备注');
    assert.equal(boot().schemes.find(({ id }) => id === 'S-REVIEW-NM-04')?.basic.note, '另一个草稿备注');

    const pendingToo = structuredClone(boot());
    pendingToo.schemes.find(({ id }) => id === draftContext.schemeId)!.basic.note = '第二次待保存';
    writable = false;
    commit(pendingToo);
    const changedSettings = JSON.parse(stored) as ReturnType<typeof boot>;
    changedSettings.lc.settings.alert.approvalDays += 1;
    stored = JSON.stringify(changedSettings);
    writable = true;
    assert.equal(retrySave(draftContext), 'conflict');
    assert.equal(boot().schemes.find(({ id }) => id === draftContext.schemeId)?.basic.note, '第二次待保存');
    reload();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('跨渠道或跨机构复制后，预算和对象分别按当前归属确认', () => {
  const s = scheme('S-ZJ-02');
  s.copyScope = { source: { orgId: s.basic.orgId, channel: s.basic.channel } };
  assert.equal(copyScopeReview(s), undefined);
  const eligibility = structuredClone(s.participants.eligibility);
  const budgetSubject = s.basic.budgetSubject;
  s.basic.channel = '个险';
  const copyIssues = () => checkScheme(s).filter(({ path }) => path?.endsWith('.copyScope')).map(({ path }) => path);
  assert.deepEqual(copyIssues(), ['basic.copyScope', 'participants.copyScope']);
  confirmCopyScope(s, 'budget');
  assert.deepEqual(copyIssues(), ['participants.copyScope']);
  confirmCopyScope(s, 'audience');
  assert.deepEqual(copyIssues(), []);
  assert.deepEqual(s.participants.eligibility, eligibility);
  assert.equal(s.basic.budgetSubject, budgetSubject);

  s.basic.name += '（改名）';
  s.basic.budgetAmount = 150_000;
  assert.deepEqual(copyIssues(), []);
  s.participants.population = { mode: 'list', listName: '目标渠道参与名单', dataStatus: 'import' };
  assert.deepEqual(copyIssues(), ['participants.copyScope']);
  const before = copyScopeReview(s)?.signatures.audience;
  s.participants.orgScope = s.participants.orgScope.includes('ZJ-LS') ? ['ZJ'] : ['ZJ-LS'];
  assert.equal(confirmCopyScope(s, 'audience', before), false);
  assert.deepEqual(copyIssues(), ['participants.copyScope']);
  assert.equal(confirmCopyScope(s, 'audience'), true);
  s.participants.scopes.push({ id: 'test-team', relation: 'team' });
  assert.deepEqual(copyIssues(), ['participants.copyScope']);
  assert.equal(confirmCopyScope(s, 'audience'), true);
  s.basic.budgetSubject = '12600010 新增组织发展';
  assert.deepEqual(copyIssues(), ['basic.copyScope']);
  assert.equal(confirmCopyScope(s, 'budget'), true);
  s.basic.periodEnd = '2027-01-10';
  assert.deepEqual(copyIssues(), ['basic.copyScope']);
  assert.equal(confirmCopyScope(s, 'budget'), true);

  const old = structuredClone(s);
  const legacyTarget = JSON.stringify([old.basic.orgId, old.basic.channel]);
  old.copyScope!.confirmed = { budget: legacyTarget, audience: legacyTarget };
  old.status = 'approved';
  assert.equal(copyScopeReview(old)?.audience, false);
  assert.equal(copyScopeReview(old)?.budget, false);
  old.status = 'draft';
  assert.equal(copyScopeReview(old)?.audience, true);
  assert.equal(copyScopeReview(old)?.budget, true);

  s.basic.orgId = 'ZJ';
  assert.deepEqual(copyIssues(), ['basic.copyScope', 'participants.copyScope']);
});

test('提交说明需要覆盖当前须说明事项，新增、改名或旧数据都会触发复核', () => {
  const warning = { level: 'warn', section: 'settlement', path: 'settlement.crossScheme', text: '核对活动方案甲' } as const;
  const other = { level: 'warn', section: 'basic', path: 'basic.targets.1', text: '核对目标期间' } as const;
  const info = { level: 'info', section: 'measures', text: '存在待接入指标' } as const;
  const note = { submitNote: '待调取甲方案明细', submitNoteCheckKey: warningCheckKey([warning]) };
  assert.equal(currentSubmitNote(note, [warning, info]), '待调取甲方案明细');
  assert.equal(warningCheckKey([warning, other]), warningCheckKey([other, warning, info]));
  assert.equal(currentSubmitNote(note, [warning, other]), undefined);
  assert.equal(currentSubmitNote(note, [{ ...warning, text: '核对活动方案乙' }]), undefined);
  assert.equal(currentSubmitNote(note, []), undefined);
  assert.equal(currentSubmitNote({ submitNote: note.submitNote }, [warning]), undefined);
  const s = scheme('S-HB-01');
  s.settlement.crossSchemePolicy = 'specified';
  s.settlement.crossScheme = [{ schemeName: '活动方案甲', relation: 'exclusive' }];
  const savedKey = warningCheckKey(checkScheme(s));
  s.settlement.crossScheme[0].relation = 'highest';
  assert.notEqual(warningCheckKey(checkScheme(s)), savedKey);
});

test('提示文字相同时，预兑依据和名额名单变更仍需要核对提交说明', () => {
  const { lc, schemes } = buildSeed();
  const s = schemes.find(({ id }) => id === 'S-HB-41')!;
  s.status = 'draft';
  const runtime = lc.runtimes.find(({ schemeId }) => schemeId === s.id)!;
  const [reward] = s.rewards;
  reward.installmentBalance = { advanceBasis: '原预兑核定清单', difference: 'review' };
  reward.installments = [
    { id: 'advance', label: '预兑', pct: 0, when: '首批核定后' },
    { id: 'final', label: '终核', pct: 0, when: '期末核定后' },
  ];
  reward.controls.push({
    id: 'quota-scope', type: 'quota', total: 120, order: 'firstCome',
    verification: { stage: 'admission', listName: '旧入围名单', orderBasis: '按任命日期', tieBreak: '' },
  });
  const warnings = () => checkScheme(s).filter(({ level }) => level === 'warn');
  const text = warnings().map(({ text }) => text);
  const doc = { ...lc.docs.find(({ type }) => type === 'initiation')!, type: 'initiation' as const, status: 'rejected' as const,
    payload: { items: [{ schemeId: s.id, poolId: runtime.poolId ?? 'pool', amount: 10000 }] } };
  const preview = () => returnedConfiguration(doc, schemes, lc.runtimes);
  s.submitNote = '核对原预兑及入围事项';
  s.submitNoteCheckKey = warningCheckKey(warnings());
  assert.equal(preview().explanationKey, undefined);
  reward.installmentBalance.advanceBasis = '更新后的预兑核定清单';
  assert.deepEqual(warnings().map(({ text }) => text), text);
  assert.equal(preview().rows[0].coveredNote, undefined);
  const firstChange = preview().explanationKey;
  assert.ok(firstChange);
  s.submitNoteCheckKey = warningCheckKey(warnings());
  assert.equal(preview().explanationKey, undefined);
  const quota = reward.controls.find((item) => item.type === 'quota' && item.id === 'quota-scope')!;
  if (quota.type !== 'quota' || !quota.verification) throw new Error('样本需有名单规则');
  quota.verification.listName = '本批入围名单';
  assert.deepEqual(warnings().map(({ text }) => text), text);
  assert.equal(preview().rows[0].coveredNote, undefined);
  assert.notEqual(preview().explanationKey, firstChange);
  const next = preview().explanationKey;
  assert.ok(next);
  quota.verification.orderBasis = '按完成上编时间';
  assert.notEqual(preview().explanationKey, next);
  s.submitNoteCheckKey = warningCheckKey(warnings());
  s.basic.note = '补充与核定依据无关的内部备注';
  assert.equal(preview().explanationKey, undefined);
  s.submitNoteCheckKey = warningCheckKey(warnings().map(({ explanationScope: _scope, ...issue }) => issue));
  assert.equal(preview().rows[0].coveredNote, undefined);
});

test('目标值、适用机构和历史取数口径变更后，原提交说明保留但需要复核', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  addConsultingReviewDrafts(world, '2026-11-27');
  const plan = (id: string) => world.schemes.find((item) => item.id === id)!;
  const checkNote = (draft: ReturnType<typeof plan>, update: () => void) => {
    const warnings = () => checkScheme(draft, world.schemes).filter(({ level }) => level === 'warn');
    assert.ok(warnings().length);
    draft.submitNote = '已核对原目标统计及取数范围';
    draft.submitNoteCheckKey = warningCheckKey(warnings());
    const previous = warnings().map(({ text }) => text);
    draft.basic.note = '内部备注调整';
    assert.equal(currentSubmitNote(draft, warnings()), draft.submitNote);
    update();
    assert.deepEqual(warnings().map(({ text }) => text), previous);
    assert.equal(currentSubmitNote(draft, warnings()), undefined);
    assert.equal(draft.submitNote, '已核对原目标统计及取数范围');
    draft.submitNoteCheckKey = warningCheckKey(warnings());
    assert.equal(currentSubmitNote(draft, warnings()), draft.submitNote);
  };

  const target = plan('S-LUO-07-DIV');
  checkNote(target, () => { target.basic.targets[0].value = { kind: 'single', value: 29_500_000 }; });
  const training = plan('S-HB-44');
  checkNote(training, () => { training.participants.orgScope = ['HB-01']; });
  const structure = plan('S-REVIEW-HQ-03');
  checkNote(structure, () => { structure.basic.orgBasis = 'history'; });

  const take = structure.measures.find(({ id }) => id === 'BASE-FYP')!;
  const warning = () => checkScheme(structure).filter(({ level, path }) => level === 'warn' && path === `measures.${take.id}`);
  const text = warning().map((issue) => issue.text);
  const originalKey = warningCheckKey(warning());
  take.filters.push({ id: 'case-follow-up', field: { kind: 'dimension', dimensionId: 'D04-11' }, op: 'eq', value: '回访成功' });
  assert.deepEqual(warning().map((issue) => issue.text), text);
  assert.notEqual(warningCheckKey(warning()), originalKey);
});

test('参与名单暂停后可随草稿恢复，按条件筛选时不要求提供原名单', () => {
  const draft = scheme('S-HB-01');
  const original = { mode: 'list', listName: '参训名单', dataStatus: 'import' } as const;
  draft.participants.population = original;
  setPopulationMode(draft, 'rule');
  assert.equal(draft.participants.population.mode, 'rule');
  assert.ok(!dataAvailability(draft).inputs.some(({ name }) => name === original.listName));
  const restored = JSON.parse(JSON.stringify(draft)) as typeof draft;
  setPopulationMode(restored, 'list');
  assert.deepEqual(restored.participants.population, original);
});

test('立项确认识别业务配置及归属更新，忽略自动保存的元数据', () => {
  const s = scheme('S-HB-11');
  const master = buildSeed().lc.masters.find(item => item.id === 'M-HB-2608')!;
  const reviewed = submissionReviewKey(s, master);
  s.updatedAt = '2026-11-30 17:15';
  s.updatedBy = '试配经办';
  s.submitNote = '经办输入的说明';
  s.submitNoteCheckKey = '本轮核对项';
  assert.equal(submissionReviewKey(s, master), reviewed);
  assert.notEqual(submissionReviewKey(s, { ...master, name: '已调整的主方案名称' }), reviewed);
  s.settlement.evidence = ['更新的凭证登记'];
  assert.notEqual(submissionReviewKey(s, master), reviewed);
});

test('退回立项与变更重提核对对应草稿、必填项及最新须说明事项', () => {
  const { lc, schemes: drafts } = buildSeed();
  const initiation = lc.docs.find((doc) => doc.type === 'initiation' && doc.masterId === 'M-HB-2612')!;
  const draft = drafts.find((item) => item.id === initiation.payload.items![0].schemeId)!;
  const select = () => returnedConfiguration(initiation, drafts, lc.runtimes, lc.masters);
  assert.equal(select().blocked, true, '当前仍在审的配置不能重提');
  draft.status = 'draft';
  assert.deepEqual(select().rows[0].errors, []);
  const runtime = lc.runtimes.find((item) => item.schemeId === draft.id)!;
  const master = lc.masters.find((item) => item.id === runtime.masterId)!;
  draft.participants.orgScope = ['HB-01'];
  assert.ok(!configurationIssues(draft, runtime, master).some((issue) => issue.focus === 'basic-affiliation'), '适用机构可限定到中支');
  draft.basic.orgId = 'HB-01';
  assert.ok(configurationIssues(draft, runtime, master).some((issue) => issue.focus === 'basic-affiliation'), '主方案批量立项检查与配置工作区使用同一归属口径');
  assert.ok(select().rows[0].errors.some((error) => error.includes('与所属主方案不一致')));
  assert.equal(select().blocked, true);
  draft.basic.orgId = master.orgId;
  draft.basic.channel = '银代';
  assert.equal(select().blocked, true);
  draft.basic.channel = master.channel;
  assert.equal(select().blocked, false);
  const targets = draft.basic.targets;
  draft.basic.targets = [];
  assert.ok(select().rows[0].errors.some((error) => error.includes('目标')));
  assert.equal(select().blocked, true);
  draft.basic.targets = targets;
  draft.settlement.crossSchemePolicy = 'specified';
  draft.settlement.crossScheme = [{ schemeName: '活动方案甲', relation: 'exclusive' }];
  const before = select();
  assert.equal(before.blocked, false);
  assert.ok(before.explanationKey);
  draft.submitNote = '凭同期名单核实活动方案甲';
  draft.submitNoteCheckKey = warningCheckKey(before.rows[0].warnings);
  assert.equal(select().explanationKey, undefined);
  const change = lc.docs.find((doc) => doc.type === 'change')!;
  assert.equal(returnedConfiguration(change, drafts, lc.runtimes).blocked, true, '归档版本不能作为草稿重提');
  const changeDraft = { ...draft, id: 'S-TEST-RETURN-CHANGE' };
  change.payload.draftId = changeDraft.id;
  assert.equal(returnedConfiguration(change, drafts, lc.runtimes).blocked, true, '无法找到变更草稿');
  changeDraft.settlement.crossScheme[0].relation = 'highest';
  const latest = returnedConfiguration(change, [...drafts, changeDraft], lc.runtimes);
  assert.equal(latest.blocked, false);
  assert.ok(latest.explanationKey);
  assert.equal(latest.rows[0].coveredNote, undefined);
  assert.deepEqual(initiationTiming([draft], '2026-11-30'), { crossYear: false, supplement: false });
  draft.basic.periodStart = '2026-11-26';
  assert.deepEqual(initiationTiming([draft], '2026-11-30'), { crossYear: false, supplement: true });
  draft.basic.periodEnd = '2027-01-31';
  assert.deepEqual(initiationTiming([draft], '2026-11-30'), { crossYear: true, supplement: false });
});

test('批量立项说明只针对命中现有办理条件的子方案', () => {
  const { schemes: drafts } = buildSeed();
  const overdue = drafts.find((draft) => draft.id === 'S-HB-45')!;
  const recent = drafts.find((draft) => draft.id === 'S-HB-44')!;
  Object.assign(recent.basic, { periodStart: '2026-11-27', periodEnd: '2026-12-09' });
  const crossYear = scheme('S-ZJ-02');
  Object.assign(crossYear.basic, { periodStart: '2026-12-20', periodEnd: '2027-01-31' });
  const today = '2026-11-30';
  assert.deepEqual(initiationTimingScope([overdue, recent, crossYear], today), { kind: 'crossYear', schemes: [crossYear] });
  assert.deepEqual(initiationTimingScope([recent, overdue], today), { kind: 'supplement', schemes: [overdue] });
  assert.deepEqual(initiationTimingScope([recent], today), { kind: 'supplement', schemes: [] });
});

test('批量立项分批重报时保留原单及剩余草稿，整单重报归档上轮说明', () => {
  const w = buildSeed();
  const user = USERS.find(({ id }) => id === 'u-hb-1')!;
  const ctx = { w, user, now: '2026-11-30 10:00' };
  const masterId = 'M-HB-2601';
  const ids = ['S-HB-01', 'S-HB-02'].map((id) => {
    const draft = scheme(id);
    Object.assign(draft, { id: id + '-retry', status: 'draft', code: '' });
    w.schemes.push(draft);
    attachScheme(ctx, draft.id, masterId);
    return draft.id;
  });
  const items = ids.map((schemeId, index) => ({ schemeId, amount: 100 * (index + 1) }));
  const opt = { supplement: '核对历史试配案件的报送轨迹' };
  const attachment = { name: '原报送签报.pdf', kind: '签报', by: user.name, at: ctx.now };
  const originId = submitInitiation(ctx, masterId, items, '两项首次报送说明', { ...opt, attachments: [attachment] });
  withdraw(ctx, originId);
  const original = w.lc.docs.find(({ id }) => id === originId)!;
  const prior = structuredClone(original);

  const firstId = submitInitiation(ctx, masterId, [items[0]], '仅重报第一项', opt);
  assert.notEqual(firstId, originId);
  assert.deepEqual(original.schemeIds, prior.schemeIds);
  assert.deepEqual(original.steps, prior.steps);
  assert.equal(original.note, prior.note);
  assert.deepEqual(original.attachments, prior.attachments);
  assert.equal(original.amount, prior.amount);
  assert.deepEqual(pendingInitiationItems(original).map(({ schemeId }) => schemeId), [ids[1]]);
  assert.deepEqual(busyDocs(w.lc, ids[0], 'initiation').map(({ id }) => id), [firstId]);
  assert.deepEqual(busyDocs(w.lc, ids[1], 'initiation').map(({ id }) => id), [originId]);
  assert.throws(() => resubmit(ctx, originId), /原单所含子方案已变化/);

  const inherited = { ...attachment, sourceDocId: originId };
  const secondId = submitInitiation(ctx, masterId, [items[1]], '仅重报第二项', { ...opt, attachments: [inherited] });
  assert.deepEqual(original.payload.items?.map(({ resubmittedDocId }) => resubmittedDocId), [firstId, secondId]);
  assert.equal(isBusy(original), false);
  const second = w.lc.docs.find(({ id }) => id === secondId)!;
  assert.deepEqual(second.payload.resubmittedFrom, [originId]);
  withdraw(ctx, secondId);
  const replacement = { ...attachment, name: '更正报送签报.pdf' };
  assert.equal(resubmit(ctx, secondId, { note: '第二项整单的新说明', attachments: [replacement] }), secondId);
  assert.deepEqual(second.payload.resubmittedFrom, [originId]);
  assert.equal(second.history?.[0].note, '仅重报第二项');
  assert.deepEqual(second.history?.[0].attachments, [inherited]);
  assert.deepEqual(second.attachments, [replacement]);
  assert.equal(second.note, '第二项整单的新说明');
});

test('更换奖励对象后校验保留的参与条件，指标的取数条件仍按指标使用', () => {
  const org = buildSeed().schemes.find(({ id }) => id === 'S-HB-45')!;
  const person = scheme('S-ZJ-02');
  const conflicts = (s: typeof org) => checkScheme(s).filter((issue) => issue.level === 'error' && issue.text.includes('与当前奖励对象不匹配'));
  assert.deepEqual(conflicts(org), []);
  assert.deepEqual(conflicts(person), []);
  org.participants.objectType = 'person';
  assert.ok(conflicts(org).some((issue) => issue.path === 'participants.eligibility' && issue.text.includes('机构层级')));
  person.participants.objectType = 'org';
  assert.ok(conflicts(person).some((issue) => issue.text.includes('在职状态')));
  const previous = person.participants.eligibility.items;
  person.participants.eligibility.items = [{ id: 'g1', logic: 'and', items: previous }];
  assert.ok(conflicts(person).some((issue) => issue.path === 'participants.thresholds'));
  person.participants.objectType = 'person';
  assert.deepEqual(conflicts(person), []);
});

test('奖励对象层级必须满足直接参与条件，下辖统计范围可使用不同层级', () => {
  const s = buildSeed().schemes.find(({ id }) => id === 'S-HB-45')!;
  const conflict = () => checkScheme(s).find((issue) => issue.level === 'error' && issue.text.startsWith('奖励对象层级为'));
  assert.equal(conflict(), undefined);
  s.participants.orgLevel = '分公司';
  assert.match(conflict()?.text ?? '', /分公司.*中支/);
  const row = s.participants.eligibility.items[0];
  assert.ok(!('items' in row));
  row.op = 'in';
  row.value = ['中支', '分公司'];
  assert.equal(conflict(), undefined, '多选条件包含奖励对象层级即可');
  addScope(s, 'subOrg', '中支');
  assert.equal(conflict(), undefined, '下辖机构范围按独立层级判断');
  row.value = ['中支', '服务部'];
  assert.ok(conflict());
  s.participants.eligibility.logic = 'or';
  assert.equal(conflict(), undefined, '已有或条件保留分支逻辑');
});

test('回切机构恢复同一草稿的专属设置，人员配置及其他草稿保持各自范围', () => {
  const draft = buildSeed().schemes.find(({ id }) => id === 'S-HB-45')!;
  draft.participants.orgLevel = '分公司';
  draft.settlement.redistribution = '机构费用办法示例';
  setRewardObjectType(draft, 'person');
  assert.equal(draft.participants.orgLevel, undefined);
  assert.equal(draft.settlement.redistribution, undefined);
  const reopened = JSON.parse(JSON.stringify(draft)) as typeof draft;
  const otherDraft = structuredClone(reopened);
  otherDraft.id = '另一份草稿';
  setRewardObjectType(otherDraft, 'org');
  assert.equal(otherDraft.participants.orgLevel, '中支');
  assert.equal(otherDraft.settlement.redistribution, undefined);
  setRewardObjectType(reopened, 'org');
  assert.equal(reopened.participants.orgLevel, '分公司');
  assert.equal(reopened.settlement.redistribution, '机构费用办法示例');
  assert.equal(reopened.participants.savedOrgSettings, undefined);
});

test('回切恢复范围筛选及名单，暂停期间不计入计算引用', () => {
  const draft = scheme('S-ZJ-02');
  const spare = { ...structuredClone(draft.measures[0]), id: 'TEMP-SCOPE-METRIC' };
  draft.measures.push(spare);
  const personScope = addScope(draft, 'directRecruit');
  setScopeMembers(draft, personScope, [{ id: 'temp-c', field: { kind: 'measure', measureId: spare.id }, op: 'gte', value: 10 }]);
  assert.ok(calculationMeasures(draft).some(({ id }) => id === spare.id));
  applyObjectScopeChanges(draft, 'org');
  setRewardObjectType(draft, 'org');
  assert.ok(!draft.participants.scopes.some(({ id }) => id === personScope));
  assert.ok(!calculationMeasures(draft).some(({ id }) => id === spare.id));
  const listId = addScope(draft, 'subOrg');
  draft.participants.scopes.find(({ id }) => id === listId)!.memberListName = '四级试点机构名单';
  applyObjectScopeChanges(draft, 'person');
  setRewardObjectType(draft, 'person');
  const reopened = JSON.parse(JSON.stringify(draft)) as typeof draft;
  assert.ok(calculationMeasures(reopened).some(({ id }) => id === spare.id));
  assert.notEqual(addScope(reopened, 'subOrg'), listId);
  applyObjectScopeChanges(reopened, 'org');
  assert.equal(reopened.participants.scopes.find(({ id }) => id === listId)?.memberListName, '四级试点机构名单');
  assert.equal(reopened.participants.scopes.filter(({ relation }) => relation === 'subOrg').length, 2);
});

test('暂停未引用指标时保留原统计范围，并为当前对象的新指标预留独立编号', () => {
  const s = scheme('S-ZJ-02');
  const outlet = addScope(s, 'outlet');
  const period = { mode: 'fixed', start: '2026-01-03', end: '2026-01-22' } as const;
  const outletTake = ensureVariant(s, 'FYP', { scopeId: outlet, period });
  applyObjectScopeChanges(s, 'org');
  setRewardObjectType(s, 'org');
  assert.ok(!s.measures.some(({ id }) => id === outletTake));
  const otherTake = ensureVariant(s, 'FYP', { period });
  assert.notEqual(otherTake, outletTake);
  const reopened = JSON.parse(JSON.stringify(s)) as typeof s;
  applyObjectScopeChanges(reopened, 'person');
  setRewardObjectType(reopened, 'person');
  const restored = reopened.measures.find(({ id }) => id === outletTake);
  assert.equal(restored?.scopeId, outlet);
  assert.deepEqual(restored?.period, period);
  assert.equal(reopened.measures.find(({ id }) => id === otherTake)?.scopeId, 'self');
});

test('暂存范围继续保护其筛选和指标参数的依赖，但不计作现行计奖引用', () => {
  const draft = scheme('S-ZJ-02');
  const scopeId = addScope(draft, 'outlet');
  setScopeMembers(draft, scopeId, [{ id: 'need-fyp', field: { kind: 'measure', measureId: 'FYP' }, op: 'gte', value: 100 }]);
  draft.measures.push({
    id: 'bank-tier', scopeId, source: { indicatorId: 'IDX-65', slices: {}, params: { basis: 'PREM', threshold: 100 } },
    filters: [], aggregate: 'count', unitLabel: '人', dataStatus: 'pending',
  });
  draft.rewards = [draft.rewards[0]];
  draft.basic.targets = [];
  applyObjectScopeChanges(draft, 'org');
  setRewardObjectType(draft, 'org');
  assert.ok(measureUsedInObjectScopeDraft(draft, 'FYP'));
  assert.ok(measureUsedInObjectScopeDraft(draft, 'PREM'));
  assert.ok(!measureUses(draft, 'FYP').some((use) => use.kind === 'eligibility'));
  const oldIndicator = draft.measures.find((measure) => measure.id === 'FYP')!.source.indicatorId;
  assert.equal(replaceWithBase(draft, 'FYP', 'IDX-04', draft.rewards[0].id), true);
  assert.equal(draft.measures.find((measure) => measure.id === 'FYP')?.source.indicatorId, oldIndicator);
  assert.ok(!measureUses(draft, 'FYP').some((use) => use.kind === 'reward'));
  applyObjectScopeChanges(draft, 'person');
  assert.ok(measureUses(draft, 'FYP').some((use) => use.kind === 'eligibility'));
  assert.equal(measureUsedInObjectScopeDraft(draft, 'FYP'), false);
});

test('切换奖励标准和计算周期后，原统计范围仍保留暂存依赖', () => {
  for (const { id, scopeId, measureId } of [
    { id: 'S-ZJ-01', scopeId: 'outlet', measureId: 'BRPREM' },
    { id: 'S-HB-48', scopeId: 'team', measureId: 'TEAMXIN' },
  ]) {
    const draft = buildSeed().schemes.find((item) => item.id === id)!;
    const [reward] = draft.rewards;
    const current = scopeMeasureReferences(draft, scopeId);
    assert.equal(current[0]?.measure.id, measureId);
    assert.equal(current[0]?.saved, false);
    if (id === 'S-ZJ-01') reward.eligibility = [];
    const original = structuredClone(reward.standard);
    draft.rewardStandardDrafts = { [reward.id]: { [original.mode]: original } };
    reward.standard = { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: null } } };
    if (reward.periodic) {
      draft.rewardPeriodicDrafts = { [reward.id]: reward.periodic };
      delete reward.periodic;
    }
    assert.equal(measureUses(draft, measureId).length, 0);
    const [reference] = scopeMeasureReferences(draft, scopeId);
    assert.equal(reference.measure.id, measureId);
    assert.deepEqual(reference.labels, ['暂存的计奖配置']);
    assert.equal(reference.saved, true);
    delete draft.rewardStandardDrafts;
    if (id === 'S-HB-48') assert.equal(scopeMeasureReferences(draft, scopeId)[0]?.saved, true);
    delete draft.rewardPeriodicDrafts;
    assert.deepEqual(scopeMeasureReferences(draft, scopeId), []);
  }
});

test('后半月活动和网点分档的独立统计期间可识别暂存引用', () => {
  const { schemes: samples } = buildSeed();
  const newcomer = samples.find(({ id }) => id === 'S-HB-46')!;
  const newcomerPeriod = newcomer.measures.find(({ id }) => id === 'ACT2')!.period!;
  const bank = samples.find(({ id }) => id === 'S-ZJ-01')!;
  const bankPeriod = { mode: 'fixed', start: '2026-01-08', end: '2026-01-21' } as const;
  const bankBasis = ensureVariant(bank, 'BRPREM', { period: bankPeriod });
  const bankStandard = bank.rewards[0].standard;
  assert.ok(bankStandard.mode === 'tier');
  bankStandard.keys[1] = { kind: 'measure', measureId: bankBasis };

  for (const { draft, period, measureId } of [
    { draft: newcomer, period: newcomerPeriod, measureId: 'ACT2' },
    { draft: bank, period: bankPeriod, measureId: bankBasis },
  ]) {
    const [reward] = draft.rewards;
    const getReferences = () => measureReferences(draft, periodUsers(draft, period).measures);
    assert.equal(getReferences()[0]?.active, true);
    draft.rewardStandardDrafts = { [reward.id]: { [reward.standard.mode]: structuredClone(reward.standard) } };
    reward.standard = { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: null } } };
    const [ref] = getReferences();
    assert.equal(ref.measure.id, measureId);
    assert.equal(ref.active, false);
    assert.equal(ref.saved, true);
    assert.deepEqual(ref.labels, ['暂存的计奖配置']);
    assert.deepEqual(ref.measure.period, period);
    assert.deepEqual(measureReferences(draft, periodUsers(draft, { mode: 'fixed', start: '2026-01-01', end: '2026-01-03' }).measures), []);
  }
});

test('登记期间被暂存指标引用时受到保护，编辑后随该指标恢复', () => {
  const draft = scheme('S-ZJ-02');
  const scopeId = addScope(draft, 'outlet');
  const before = { mode: 'fixed', start: '2026-01-01', end: '2026-01-15' } as const;
  const after = { ...before, end: '2026-01-20' };
  const take = ensureVariant(draft, 'FYP', { scopeId, period: before });
  draft.statPeriods = [{ id: 'bank-stage', spec: before }];
  applyObjectScopeChanges(draft, 'org');
  setRewardObjectType(draft, 'org');
  assert.equal(periodUsers(draft, before).measures.length, 0);
  assert.deepEqual(periodUsers(draft, before).savedMeasures.map(({ id }) => id), [take]);
  removeStatPeriod(draft, 'bank-stage');
  assert.equal(draft.statPeriods?.length, 1);
  setStatPeriod(draft, 'bank-stage', after);
  assert.equal(periodUsers(draft, before).savedMeasures.length, 0);
  assert.deepEqual(periodUsers(draft, after).savedMeasures.map(({ id }) => id), [take]);
  applyObjectScopeChanges(draft, 'person');
  setRewardObjectType(draft, 'person');
  assert.deepEqual(draft.measures.find(({ id }) => id === take)?.period, after);
});

test('内容相同的两个登记期间保持独立引用，归属不明的旧引用保留原日期', () => {
  const draft = scheme('S-ZJ-02');
  const before = { mode: 'fixed', start: '2026-01-01', end: '2026-01-15' } as const;
  const first = { id: 'first', spec: before };
  const second = { id: 'second', spec: before };
  draft.statPeriods = [first, second];
  const reward = draft.rewards[0];
  reward.period = periodFromEntry(second);
  const firstTake = ensureVariant(draft, 'FYP', { period: periodFromEntry(first) });
  const secondTake = ensureVariant(draft, 'FYP', { period: periodFromEntry(second) });
  const legacyTake = ensureVariant(draft, 'FYP', { period: { ...before } });
  const periodOf = (id: string) => draft.measures.find((measure) => measure.id === id)?.period;
  assert.notEqual(firstTake, secondTake);
  assert.deepEqual(periodUsers(draft, before, first.id).measures.map(({ id }) => id), [firstTake]);
  assert.deepEqual(periodUsers(draft, before, second.id).rewards.map(({ id }) => id), [reward.id]);
  assert.equal(registeredPeriod(draft, periodOf(legacyTake)), undefined);

  const after = { ...before, end: '2026-01-20' };
  setStatPeriod(draft, first.id, after);
  assert.deepEqual(periodOf(firstTake), { ...after, registryId: first.id });
  assert.deepEqual(periodOf(secondTake), { ...before, registryId: second.id });
  assert.deepEqual(reward.period, { ...before, registryId: second.id });
  assert.deepEqual(periodOf(legacyTake), { ...before, registryId: null });
  removeStatPeriod(draft, first.id);
  assert.equal(periodOf(firstTake), undefined);
  assert.deepEqual(reward.period, { ...before, registryId: second.id });
});

test('只含核定依据的定性目标可以通过目标检查，完整复制需核对', () => {
  const s = scheme('S-HB-01');
  s.basic.targets = [];
  const targetIssues = () => checkScheme(s).filter((issue) => issue.path === 'basic.targets');
  assert.ok(targetIssues().some((issue) => issue.level === 'error'));
  s.basic.qualitativeTarget = { objective: '完成试点机构架构建设', evidence: ' ' };
  assert.ok(targetIssues().some((issue) => issue.text.includes('评价依据')));
  s.basic.qualitativeTarget.evidence = '按季度核定架构搭建结果';
  assert.deepEqual(targetIssues(), []);
  assert.deepEqual(schemeTargetLines(s), ['定性目标：完成试点机构架构建设', '评价依据：按季度核定架构搭建结果']);
  prefillCopiedDates(s, makeDateShifter({
    start: s.basic.periodStart, end: s.basic.periodEnd,
  }, {
    start: s.basic.periodStart, end: s.basic.periodEnd,
  }));
  assert.ok(s.copyReview?.includes(copyDateKey.targets));
});

test('数据准备按实际使用列出报送名单和核定结果，并单列仅用于目标的指标', () => {
  const s = scheme('S-HB-01');
  const [r] = s.rewards;
  s.rewards = [r];
  s.participants.objectType = 'org';
  s.participants.eligibility.items = [];
  s.participants.population = { mode: 'list', listName: '参与机构名册', dataStatus: 'import' };
  const used = addScope(s, 'subOrg');
  s.participants.scopes.find((item) => item.id === used)!.memberListName = '试点范围清单';
  const unused = addScope(s, 'subOrg');
  assert.notEqual(used, unused);
  s.participants.scopes.find((item) => item.id === unused)!.memberListName = '未采用的名单';
  r.calculationGrain = 'subOrg';
  r.calculationScopeId = used;
  r.standard = { mode: 'list', importName: '季度达标结果', outputByLevel: [{ level: '达标', output: { type: 'amount', value: { kind: 'single', value: 50000 } } }] };
  r.eligibility = [];
  r.controls = [];
  r.extraParts = undefined;
  const data = dataAvailability(s);
  assert.deepEqual(data.inputs.map((input) => input.name), ['参与机构名册', '试点范围清单', '季度达标结果']);
  assert.deepEqual(data.inputs.map((input) => input.scopeId).filter(Boolean), [used]);
  assert.deepEqual(data.inputs.map(({ focus }) => focus), ['participants-roster', `scope-coverage-${used}`, 'reward-standard']);
  assert.deepEqual(data.inputs.map(({ location }) => location), ['方案参与资格', '统计范围 · 下辖机构', r.name]);
  assert.equal(data.inputs[2].rewardId, r.id);
  assert.ok(data.targetOnly.some((item) => item.id === s.basic.targets[0].measureId));
  assert.doesNotMatch(data.text, /自动取数/);
});

test('数据准备列出资格字段、保留其配置位置并按字段汇总，供数提醒不阻断立项', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-41')!;
  const [reward] = s.rewards;
  const first = { id: 'first-sign', field: { kind: 'dimension', dimensionId: 'D05-09' }, op: 'in', value: ['首次入司'] } satisfies Condition;
  const employed = { id: 'employed', field: { kind: 'dimension', dimensionId: 'D05-08' }, op: 'eq', value: '在职' } satisfies Condition;
  const renewal = { id: 'renewal', field: { kind: 'dimension', dimensionId: 'NEW-03' }, op: 'isFalse' } satisfies Condition;
  s.participants.eligibility.items = [first, employed,
    { id: 'acceptance', logic: 'or', items: [renewal, { ...renewal, id: 'repeat-renewal' }] }];
  reward.eligibility = [{ id: 'reward-test', logic: 'and', items: [renewal] }];
  reward.settlementMonthEligibility = { id: 'month-test', logic: 'and', items: [renewal] };
  const result = dataAvailability(s);
  assert.deepEqual(result.eligibility.map(({ dataStatus, focus, rewardId }) => [dataStatus, focus, rewardId]), [
    ['pending', 'participants-eligibility', undefined],
    ['import', 'participants-thresholds', undefined],
    ['import', 'reward-eligibility', reward.id],
    ['import', 'reward-eligibility', reward.id],
  ]);
  assert.equal(new Set(result.eligibility.map(({ key }) => key)).size, 4);
  assert.match(result.text, /资格字段 1 项未接入、1 项需导入数据/);
  assert.deepEqual(checkScheme(s).filter((issue) => issue.focus === 'review-data-preparation').map((issue) => issue.level), ['info']);
  s.participants.eligibility.items = [employed];
  reward.eligibility = [];
  delete reward.settlementMonthEligibility;
  assert.deepEqual(dataAvailability(s).eligibility, []);
});

test('数据准备仅汇总生效的取值筛选，并能区分共用统计范围和指标自身口径', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-46')!;
  const measure = s.measures.find((item) => item.id === 'ACT1')!;
  const first = { id: 'scope-first-sign', field: { kind: 'dimension', dimensionId: 'D05-09' }, op: 'in', value: ['首次入司'] } satisfies Condition;
  measure.filters = measure.filters.filter(({ field }) => !(field.kind === 'dimension' && field.dimensionId === 'D05-09'));
  const scopeId = addScope(s, 'directRecruit');
  measure.scopeId = scopeId;
  setScopeMembers(s, scopeId, [first]);
  const unused = addScope(s, 'directRecruit');
  setScopeMembers(s, unused, [first]);
  const scopeRows = () => dataAvailability(s).statistics.filter((input) => input.dimensionId === 'D05-09');
  assert.ok(scopeRows().some((input) => input.focus === `person-box-${scopeId}`));
  assert.ok(scopeRows().every((input) => input.focus !== `person-box-${unused}`));
  measure.filters.push({ ...first, id: 'own-first', value: ['二次入司'] });
  setScopeMembers(s, scopeId, [first]);
  assert.ok(scopeRows().every((input) => input.focus !== `person-box-${scopeId}`));
  assert.ok(scopeRows().some((input) => input.section === 'measures' && input.focus === 'measure-ACT1'));

  const bank = buildSeed().schemes.find((item) => item.id === 'S-ZJ-02')!;
  const list = dataAvailability(bank);
  const cancellation = list.statistics.filter((input) => input.dimensionId === 'D04-12');
  assert.deepEqual(cancellation.map(({ focus, dataStatus }) => [focus, dataStatus]), [['measure-FYP', 'gap'], ['measure-PREM', 'gap']]);
  assert.match(list.text, /统计字段 [^·]*1 项无数据源/);
});

test('数据准备按指标取值显示独立期间，也能列出同一取值的兑现月用途', () => {
  const samples = buildSeed().schemes;
  const newcomer = samples.find(({ id }) => id === 'S-HB-46')!;
  const rows = reviewMeasureRows(newcomer, dataAvailability(newcomer));
  assert.match(rows.find(({ measure }) => measure.id === 'ACT1')!.uses[0].period, /2026-07-01 至 2026-07-31/);
  assert.match(rows.find(({ measure }) => measure.id === 'ACT2')!.uses[0].period, /2026-07-16 至 2026-08-10/);
  assert.match(rows.find(({ measure }) => measure.id === 'TGT')!.uses[0].label, /方案目标/);

  const bank = samples.find(({ id }) => id === 'S-ZJ-01')!;
  const [reward] = bank.rewards;
  reward.settlementMonthEligibility = { id: 'pay-bank', logic: 'and', items: [
    { id: 'pay-bank-prem', field: { kind: 'measure', measureId: 'BRPREM' }, op: 'gte', value: 1 },
  ] };
  const bankRows = reviewMeasureRows(bank, dataAvailability(bank));
  const [bankRow, ...duplicates] = bankRows.filter(({ measure }) => measure.id === 'BRPREM');
  assert.equal(duplicates.length, 0);
  assert.equal(bankRow.uses.length, 2);
  assert.match(bankRow.uses[0].period, /2026-01-01 至 2026-01-31/);
  assert.match(bankRow.uses[1].label, /兑现月条件/);
  assert.equal(bankRow.uses[1].period, '兑现月');
  assert.equal(bankRow.uses[1].scope, '所辖网点');
  const html = schemeReviewDocument(bank, checkScheme(bank), { readonly: false });
  const dataSection = html.split('<h2>数据准备</h2>')[1].split('<h2>方案目标</h2>')[0];
  assert.match(dataSection, /所辖网点 · 方案期间（2026-01-01 至 2026-01-31）/);
  assert.match(dataSection, /兑现月条件 · 所辖网点 · 兑现月/);
});

test('数据准备汇总奖励标准的实际字段，保留分档定位并排除已接入或停用的输入', () => {
  const { schemes: samples } = buildSeed();
  const bank = samples.find((item) => item.id === 'S-ZJ-02')!;
  const bankField = { kind: 'dimension', dimensionId: 'NEW-02' } as const;
  const bankRows = () => dataAvailability(bank).rewardFields.filter((input) => input.dimensionId === bankField.dimensionId);
  const banks = bankRows();
  assert.equal(banks.length, 11);
  assert.equal(new Set(banks.map((input) => input.key)).size, 11);
  assert.ok(banks.every((input) => input.section === 'rewards' && input.focus === 'reward-standard' && input.dataStatus === 'pending'));
  assert.ok(dataAvailability(bank).rewardFields.every((input) => input.dimensionId !== 'D04-05'));
  assert.equal(checkScheme(bank).find((issue) => issue.focus === 'review-data-preparation')?.level, 'info');

  const newAgent = samples.find((item) => item.id === 'S-HB-41')!;
  assert.equal(newAgent.rewards[0].standard.mode, 'tier');
  assert.ok(dataAvailability(newAgent).rewardFields.every((input) => input.dimensionId !== 'D05-05'));

  const [reward] = bank.rewards;
  const base = reward.standard;
  assert.equal(base.mode, 'tier');
  bank.rewards = [reward];
  reward.standard = { mode: 'formula', expression: '', tree: { kind: 'number', value: 100, unit: '元' }, baseStandard: base };
  assert.deepEqual(bankRows(), []);
  reward.standard.tree = { kind: 'base' };
  assert.equal(bankRows().length, 1);
  reward.standard = { mode: 'rank', sortBy: bankField, groupBy: bankField.dimensionId,
    order: 'desc', tieBreak: '', rankSource: 'verifiedList', verifiedRank: { listName: '核定排名', orderRule: '' }, rows: [] };
  assert.deepEqual(bankRows(), []);
  reward.standard.rankSource = 'metric';
  assert.equal(bankRows().length, 1);
});

test('公式停用原分档时只检查有效指标，恢复原标准后重新检查', () => {
  const draft = scheme('S-HB-02');
  draft.status = 'draft';
  const [reward] = draft.rewards;
  const base = reward.standard;
  assert.equal(base.mode, 'tier');
  base.rows[0].precondition = { id: 'receipt-limit', logic: 'and', items: [{ id: 'old-tier-date',
    field: { kind: 'dimension', dimensionId: 'D04-21' }, op: 'gte', value: '2025-12-01' }] };
  const singlePremium = draft.measures.find(({ id }) => id === 'PPREM')!;
  singlePremium.period = { mode: 'fixed', start: null, end: null };
  reward.standard = { mode: 'formula', expression: '', tree: { kind: 'number', value: 123, unit: '元' }, baseStandard: base };
  const formula = reward.standard;
  prefillCopiedDates(draft, 0);
  const issues = () => checkScheme(draft);
  assert.ok(draft.copyReview?.includes(copyDateKey.condition('old-tier-date')));
  assert.equal(grainOf(reward, draft.measures), null);
  assert.ok(!rewardMeasureIds(reward).includes('PPREM'));
  assert.ok(!dataAvailability(draft).calc.some(({ id }) => id === 'PPREM'));
  assert.ok(measureUsedInRewardDraft(draft, 'PPREM'));
  assert.ok(!issues().some(({ level, path }) => level === 'error' && path === 'measures.PPREM'));
  assert.ok(!issues().some(({ level, path, text }) => level === 'error' && path?.includes('.conditions') && text.includes('日期')));

  formula.tree = { kind: 'base' };
  assert.equal(grainOf(reward, draft.measures), 'policy');
  assert.ok(rewardMeasureIds(reward).includes('PPREM'));
  assert.ok(dataAvailability(draft).calc.some(({ id }) => id === 'PPREM'));
  assert.ok(issues().some(({ level, path }) => level === 'error' && path === 'measures.PPREM'));
  assert.ok(issues().some(({ level, rewardId, text }) => level === 'error' && rewardId === reward.id && text.includes('复制带入的日期尚未核对')));

  formula.tree = { kind: 'field', ref: { kind: 'measure', measureId: 'PPREM' } };
  assert.ok(replaceWithBase(draft, 'PPREM', 'IDX-01', reward.id));
  assert.ok(!rewardMeasureIds(reward).includes('PPREM'));
  assert.deepEqual(base.keys, [{ kind: 'measure', measureId: 'PPREM' }]);
  assert.ok(measureUsedInRewardDraft(draft, 'PPREM'));

  reward.standard = { mode: 'formula', expression: '', tree: { kind: 'number', value: 123, unit: '元' },
    baseStandard: { mode: 'fixed', output: { type: 'honor', name: '表彰' } } };
  assert.deepEqual(deriveRewardForms(draft).map(({ form }) => form), ['奖金']);
});

test('完整复制后，暂存标准的活动指标只提示核对，恢复引用后重新检查原日期', () => {
  const draft = buildSeed().schemes.find(({ id }) => id === 'S-HB-46')!;
  const [reward] = draft.rewards;
  const original = reward.standard;
  assert.equal(original.mode, 'conditional');
  prefillCopiedDates(draft, 0);
  const datesPending = (id: string) => checkScheme(draft).some(({ level, path, text }) =>
    path === `measures.${id}` && level === 'error' && text.includes('日期尚未核对'));
  assert.ok(datesPending('ACT1'));
  assert.ok(datesPending('ACT2'));
  draft.rewardStandardDrafts = { [reward.id]: { conditional: original } };
  reward.standard = { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: 1000 } } };
  assert.ok(!datesPending('ACT1'));
  assert.ok(!datesPending('ACT2'));
  assert.ok(checkScheme(draft).some(({ level, path, text }) => level === 'info' && path === 'measures.ACT2' && text.includes('暂存')));
  assert.ok(calculationMeasures(draft).some(({ id }) => id === 'TRAIN'));
  assert.ok(!dataAvailability(draft).calc.some(({ id }) => id === 'ACT1' || id === 'ACT2'));

  const reloaded = JSON.parse(JSON.stringify(draft)) as typeof draft;
  reloaded.rewards[0].standard = reloaded.rewardStandardDrafts![reward.id].conditional!;
  assert.ok(checkScheme(reloaded).some(({ level, path, text }) => level === 'error' && path === 'measures.ACT2'
    && text.includes('日期尚未核对')));
});

test('完整复制后删除奖励，只对仍在生效的指标保留日期检查', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26');
  const hq = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-01')!;
  const [support] = hq.rewards;
  prefillCopiedDates(hq, 0);
  const hasDateError = (draft: typeof hq, id: string) => checkScheme(draft).some(({ level, path, text }) =>
    level === 'error' && path === `measures.${id}` && text.includes('日期尚未核对'));
  assert.ok(hasDateError(hq, 'DIV5'));
  assert.ok(hasDateError(hq, 'LONG'));
  hq.rewards = [];
  assert.equal(hasDateError(hq, 'DIV5'), false);
  assert.ok(checkScheme(hq).some(({ level, path, text }) => level === 'info' && path === 'measures.DIV5'
    && text.includes('选用时请核对日期')));
  assert.ok(hasDateError(hq, 'LONG'));
  hq.rewards = [support];
  assert.ok(hasDateError(hq, 'DIV5'));

  const branch = world.schemes.find(({ id }) => id === 'S-HB-04')!;
  prefillCopiedDates(branch, 0);
  branch.rewards = [];
  assert.ok(hasDateError(branch, 'FYP'), '5 万 P 人力方案目标间接引用了保费口径');
});

test('数据准备列出凭证细节及控制、分期字段的实际使用位置', () => {
  const { schemes: samples } = buildSeed();
  const outlet = samples.find((item) => item.id === 'S-ZJ-01')!;
  const current = dataAvailability(outlet);
  assert.deepEqual(current.evidence, ['签到表']);
  assert.ok(current.rewardFields.some((row) => row.dimensionId === 'NEW-06' && row.focus === 'reward-standard'));
  assert.ok(current.controlFields.some((row) => row.dimensionId === 'NEW-06' && row.focus === 'reward-control'));

  const s = samples.find((item) => item.id === 'S-HB-41')!;
  const [reward] = s.rewards;
  const condition = { id: 'r66-end', logic: 'and' as const, items: [
    { id: 'r66-type', field: { kind: 'dimension' as const, dimensionId: 'D05-09' }, op: 'in' as const, value: ['首次入司'] },
  ] };
  reward.installments = [
    { id: 'first', label: '首期', pct: 80, when: '首次核定后' },
    { id: 'last', label: '期末补齐', pct: 20, when: '方案结束后', condition },
  ];
  s.settlement.evidence = [' 签到表 ', '签到表', ' '];
  s.settlement.evidenceNote = ' 活动照片须带水印 ';
  const withInstallment = dataAvailability(s);
  assert.deepEqual(withInstallment.evidence, ['签到表']);
  assert.equal(withInstallment.evidenceNote, '活动照片须带水印');
  assert.deepEqual(withInstallment.controlFields.map(({ section, focus, location }) => [section, focus, location]), [
    ['settlement', 'settlement-reward-release-r1', `${reward.name} · 第 2 期 期末补齐`],
  ]);
  assert.match(withInstallment.text, /控制与分期字段 1 项未接入/);
  assert.match(withInstallment.text, /兑现凭证 1 项/);
  delete reward.installments;
  assert.deepEqual(dataAvailability(s).controlFields, []);
});

test('导出的方案说明保留草稿状态、检查与兑现准备，并转义业务文本', () => {
  const s = scheme('S-HB-11');
  s.status = 'draft';
  s.updatedAt = '2026-11-30 10:15';
  s.pending.push({ id: 'resolved', path: 'basic', kind: 'business', text: '已核实的旧口径', resolved: true });
  s.settlement.evidenceNote = '签字 & 复核\n保留 <日期> 水印';
  const attendance = s.measures.find(({ id }) => id === 'ATT')!;
  attendance.dataStatus = 'mapped';
  attendance.ref = { id: 'review-attendance', name: '出勤率 & 复核', version: 2 };
  const secondTake = ensureVariant(s, attendance.id, { period: { mode: 'fixed', start: '2026-08-16', end: '2026-08-31' } });
  const secondCondition = s.rewards[0].eligibility[1].items[0];
  assert.ok(!isGroup(secondCondition));
  secondCondition.field = { kind: 'measure', measureId: secondTake };
  const issues = checkScheme(s);
  const word = schemeReviewDocument(s, issues, { readonly: false, unmatchedBudgetScope: '湖北分公司｜个险｜2026 年度' });
  assert.match(word, /方案状态 草稿 · 版本 v\d+ · 更新于 2026-11-30 10:15/);
  assert.ok(word.includes(`草稿复核编号 ${schemeReviewCode(s)}`));
  assert.match(word, /<h2>兑现与控制<\/h2>/);
  const indicatorDetails = word.split('<h2>引用指标及口径</h2>')[1].split('<h2>')[0];
  assert.equal(indicatorDetails.match(/<h3>出勤率 &amp; 复核<\/h3>/g)?.length, 2);
  assert.match(indicatorDetails, /引用版本 v2 · % · 已接入/);
  assert.match(indicatorDetails, /首个考核月/);
  assert.match(indicatorDetails, /2026-08-16 至 2026-08-31/);
  assert.match(word, /同期其他活动类方案.*不可兼得/);
  const unchanged = { ...s, updatedAt: '2026-11-30 10:16' };
  assert.equal(schemeReviewCode(unchanged), schemeReviewCode(s));
  const sameMinuteEdit = { ...s, settlement: { ...s.settlement, method: 'manual' as const } };
  assert.notEqual(schemeReviewCode(sameMinuteEdit), schemeReviewCode(s));
  assert.notEqual(schemeReviewCode({ ...s, id: s.id + '-copy' }), schemeReviewCode(s));
  assert.match(word, /必须处理（\d+ 项）/);
  assert.match(word, /年龄计算时点/);
  assert.match(word, /立项待匹配预算池/);
  assert.match(word, /兑现凭证要求/);
  assert.match(word, /签字 &amp; 复核<br>保留 &lt;日期&gt; 水印/);
  assert.doesNotMatch(word, /已核实的旧口径/);

  const bank = buildSeed().schemes.find((item) => item.id === 'S-ZJ-02')!;
  const review = schemeReviewDocument(bank, checkScheme(bank), { readonly: true });
  assert.match(review, /配置复核发现/);
  assert.match(review, /合作银行 \/ 网点 · 未接入/);
  assert.match(review, /犹豫期撤单 · 无数据源/);
  assert.doesNotMatch(review, /立项待匹配预算池/);
});

test('丽水方案的渠道在资格摘要与导出中统一显示，原渠道键保留', () => {
  for (const id of ['S-ZJ-01', 'S-ZJ-02']) {
    const draft = scheme(id);
    const condition = draft.participants.eligibility.items.find((item): item is Condition =>
      !isGroup(item) && item.field.kind === 'dimension' && item.field.dimensionId === 'D05-15');
    assert.ok(condition, id);
    assert.equal(draft.basic.channel, '银代');
    assert.equal(condition.value, '银代');
    assert.equal(conditionText(condition), '业务渠道 = 银保');
    assert.equal(conditionText({ ...condition, op: 'in', value: ['银代', '个险', '外勤'] }), '业务渠道 属于 银保、个险、外勤');
    const review = schemeReviewDocument(draft, checkScheme(draft), { readonly: false });
    assert.match(review, /｜银保｜方案期间/);
    assert.match(review, /业务渠道 = 银保/);
    assert.equal(condition.value, '银代');
  }
});

test('方案说明下载交付真实 Word 兼容文件并在文件名标明版本和状态', async (t) => {
  const downloads: { fileName: string; url: string; file: NonNullable<ReturnType<typeof resolveObjectURL>> }[] = [];
  const links = new Set<unknown>();
  const cleanups: (() => void)[] = [];
  const createElement = (tag: string) => {
    assert.equal(tag, 'a');
    const link = {
      href: '', download: '',
      click() {
        assert.ok(links.has(link));
        const file = resolveObjectURL(link.href);
        assert.ok(file);
        downloads.push({ fileName: link.download, url: link.href, file });
      },
      remove() { links.delete(link); },
    };
    return link;
  };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { createElement, body: { appendChild: (link: unknown) => links.add(link) } },
  });
  t.mock.method(globalThis, 'setTimeout', (callback: () => void, timeout: number) => {
    assert.equal(timeout, 1000);
    cleanups.push(callback);
  });
  try {
    const { schemes: samples } = buildSeed();
    for (const [id, fileSuffix, evidence] of [
      ['S-HB-11', '-v2-已评价.doc', '兑现凭证要求'],
      ['S-ZJ-02', '-v1-草稿.doc', '11 处使用'],
    ]) {
      const s = samples.find((item) => item.id === id)!;
      downloadSchemeReview(s, checkScheme(s), { readonly: s.status !== 'draft' });
      const download = downloads.at(-1)!;
      const versionIdentifier = s.status === 'draft' ? `-${schemeReviewCode(s)}` : '';
      assert.equal(download.fileName, `${s.basic.name}-方案说明${versionIdentifier}${fileSuffix}`);
      assert.equal(download.file.type, 'application/msword');
      assert.deepEqual([...new Uint8Array(await download.file.slice(0, 3).arrayBuffer())], [239, 187, 191]);
      assert.ok((await download.file.text()).includes(evidence));
      assert.equal(links.size, 0);
    }
    assert.equal(downloads.length, 2);
    const draft = samples.find(({ id }) => id === 'S-ZJ-02')!;
    downloadSchemeReview(draft, checkScheme(draft), { readonly: false, unsaved: true });
    const unsaved = downloads.at(-1)!;
    assert.match(unsaved.fileName, /-草稿-未保存\.doc$/);
    assert.match(await unsaved.file.text(), /保存状态 · 未保存/);
    assert.ok(unsaved.fileName.includes(schemeReviewCode(draft)));
  } finally {
    cleanups.forEach((cleanup) => cleanup());
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
  assert.ok(downloads.every((download) => !resolveObjectURL(download.url)));
});

test('共用筛选只更新没有自带该字段的指标，保留不同入司窗口与本人条件', () => {
  const s = buildSeed().schemes.find((candidate) => candidate.id === 'S-HB-43')!;
  const train = s.measures.find((measure) => measure.id === 'TRAIN')!;
  const conversion = s.measures.find((measure) => measure.id === 'ZZ')!;
  const before = s.participants.scopes.find((scope) => scope.id === train.scopeId)?.members ?? [];
  const field = { kind: 'dimension', dimensionId: 'D05-03' } as const;
  const scoped: Condition = { id: 'scoped-date', field, op: 'between', value: ['2026-07-01', '2026-07-15'], bounds: '[]' };
  const individual: Condition = { id: 'own-date', field, op: 'between', value: ['2026-07-16', '2026-08-10'], bounds: '[]' };
  conversion.filters.push(individual);
  const next = [...before, scoped];
  const eligibility = structuredClone(s.participants.eligibility);
  assert.ok(scopeMemberUseChanges(train, before, next));
  assert.equal(scopeMemberUseChanges(conversion, before, next), false);
  assert.notEqual(condKey(scoped), condKey({ ...scoped, bounds: '[)' }));
  assert.notEqual(condKey(scoped), condKey({ ...scoped, value: ['2026-07-15', '2026-07-01'] }));
  setScopeMembers(s, train.scopeId, next);
  assert.deepEqual(train.filters.find((condition) => condition.fixed === 'scope' && condition.field.kind === 'dimension' && condition.field.dimensionId === field.dimensionId)?.value, scoped.value);
  assert.deepEqual(conversion.filters.filter((condition) => condition.field.kind === 'dimension' && condition.field.dimensionId === field.dimensionId), [individual]);
  assert.deepEqual(s.participants.eligibility, eligibility);
});

test('新人活动奖励摘要将实际继承的范围与使用独立入司日期的指标分别展示', () => {
  const s = buildSeed().schemes.find((candidate) => candidate.id === 'S-HB-46')!;
  const early = s.measures.find((measure) => measure.id === 'ACT1')!;
  const late = s.measures.find((measure) => measure.id === 'ACT2')!;
  const training = s.measures.find((measure) => measure.id === 'TRAIN')!;
  const ownDate = early.filters.find((condition) => condition.field.kind === 'dimension' && condition.field.dimensionId === 'D05-03')!;
  const scope = s.participants.scopes.find(({ id }) => id === training.scopeId)!;
  setScopeMembers(s, scope.id, [ownDate]);

  assert.match(scopeLabelFor(training, s), /2026-07-15/);
  assert.equal(scopeLabelFor(late, s), '直接增员');
  assert.deepEqual(scopeOverridesFor(training, scope), []);
  assert.deepEqual(scopeOverridesFor(late, scope), ['签约日（入司时间）']);
  const summary = ruleSlots(s.rewards[0], s).find(({ key }) => key === 'measure')!.text;
  const inherited = summary.split('；').find((line) => line.includes('2026-07-15'))!;
  assert.match(inherited, /首次签约新人结训人数/);
  assert.doesNotMatch(inherited, /7月16日至8月10日签约新人活动场次/);
  assert.match(summary, /按指标设置）[^；]*7月16日至8月10日签约新人活动场次/);
});

test('方案目标可单独统计全年累计，且提示不影响计奖期间', () => {
  const s = scheme('S-HB-01');
  const target = s.basic.targets[0];
  const regularId = target.measureId;
  const rewardBefore = structuredClone(s.rewards);
  target.measureId = ensureVariant(s, regularId, {
    scopeId: 'self', period: { mode: 'fixed', start: '2025-01-01', end: s.basic.periodEnd },
  });
  assert.notEqual(target.measureId, regularId);
  assert.deepEqual(s.rewards, rewardBefore);
  const outOfPeriod = () => checkScheme(s).filter((issue) => issue.text.includes('统计期间超出方案期间'));
  assert.ok(outOfPeriod().some((issue) => issue.level === 'warn' && issue.path === `basic.targets.${target.id}`));
  assert.ok(!outOfPeriod().some((issue) => issue.level === 'error' && issue.path === `measures.${target.measureId}`));
  target.measureId = ensureVariant(s, target.measureId, { scopeId: 'self', period: null });
  assert.ok(!outOfPeriod().some((issue) => issue.path === `basic.targets.${target.id}`));
});

test('历史基准指标进入提交说明，奖励项期间和缺失日期仍需处理', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26 15:00');
  const s = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-03')!;
  const baseline = s.measures.find(({ id }) => id === 'BASE-FYP')!;
  const checkPeriod = () => checkScheme(s).filter(({ path }) => path === 'measures.BASE-FYP');
  const warning = checkPeriod().find(({ level }) => level === 'warn');
  assert.match(warning?.text ?? '', /下辖支公司.*2025-01-01 至 2025-06-30.*方案期外数据.*取数依据/);
  assert.ok(!checkPeriod().some(({ level }) => level === 'error'));
  const warnings = checkScheme(s).filter(({ level }) => level === 'warn');
  s.submitNote = '按发文指定历史基准取数';
  s.submitNoteCheckKey = warningCheckKey(warnings);
  assert.equal(currentSubmitNote(s, warnings), s.submitNote);

  baseline.period = { mode: 'fixed', start: '2025-02-01', end: '2025-06-30' };
  assert.equal(currentSubmitNote(s, checkScheme(s)), undefined);
  baseline.period = { mode: 'fixed', start: '2025-06-30', end: null };
  assert.ok(checkPeriod().some(({ level, text }) => level === 'error' && text.includes('有效的统计起止日期')));

  const reward = s.rewards[0];
  reward.period = { mode: 'fixed', start: '2025-01-01', end: '2025-06-30' };
  assert.ok(checkScheme(s).some(({ level, text, rewardId }) =>
    level === 'error' && rewardId === reward.id && text.includes('奖励项统计期间超出方案期间')));
});

test('相对统计期间和逐期首段须填写有效且不重叠的日期', () => {
  const s = scheme('S-HB-11');
  const reward = s.rewards[0];
  const period = reward.period;
  assert.equal(period.mode, 'relative');
  const issues = () => checkScheme(s).filter((issue) =>
    issue.level === 'error' && issue.rewardId === reward.id && issue.code === 'calculation-period');

  const first = { label: '首段', anchorDayFrom: 1, anchorDayTo: 15, endOffsetMonths: 0 };
  const second = { label: '次段', anchorDayFrom: 16, anchorDayTo: 31, endOffsetMonths: 1 };
  reward.period = { ...period, segments: [] };
  assert.ok(issues().some(({ text }) => text.includes('请添加分段')));
  reward.period = { ...period, segments: [first, { ...second, endOffsetMonths: null }] };
  assert.ok(issues().some(({ text }) => text.includes('请填写起止日和统计截止月份')));
  reward.period = { ...period, segments: [first, { ...second, anchorDayFrom: 15 }] };
  assert.ok(issues().some(({ text }) => text.includes('分段日期重叠')));
  reward.period = { ...period, segments: [first, second] };
  assert.deepEqual(issues(), []);
  reward.period = { ...period, segments: undefined, offset: { from: 0, to: 0, unit: 'month' } };
  assert.deepEqual(issues(), []);

  const cycle = { mode: 'relative', anchorDimensionId: period.anchorDimensionId, count: 2, unit: 'month' } as const;
  reward.periodic = { periods: { ...cycle, firstSegments: [] } };
  assert.deepEqual(issues(), []);
  reward.periodic = { periods: { ...cycle, firstSegments: [first, { ...second, anchorDayFrom: 15 }] } };
  assert.ok(issues().some(({ text }) => text.includes('首期分段日期重叠')));
});

test('先到先得区分尾笔部分兑现、停止兑现和未选处理方式', () => {
  const s = scheme('S-HB-01');
  s.basic.budgetUnlimited = false;
  s.basic.budgetAmount = 150000;
  const cap = s.settlement.schemeCap;
  cap.overflow = 'truncate';
  const issues = () => checkScheme(s).filter((issue) => issue.path === 'settlement.schemeCap');
  assert.ok(issues().some((issue) => issue.level === 'error' && issue.text.includes('余额不足')));
  cap.firstCome = { orderBasis: '', tieBreak: '', remainder: 'partial' };
  assert.ok(issues().some((issue) => issue.level === 'warn' && issue.text.includes('同序处理')));
  assert.ok(!issues().some((issue) => issue.level === 'error' && issue.text.includes('余额不足')));
  assert.ok(firstComeLines(cap).includes('余额不足时：尾笔按剩余额度部分兑现'));
  cap.firstCome.remainder = 'stop';
  assert.ok(firstComeLines(cap).includes('余额不足时：尾笔不足时停止兑现'));
  cap.overflow = 'prorate';
  assert.deepEqual(firstComeLines(cap), []);
  assert.ok(!issues().some((issue) => issue.text.includes('先到先得')));
});

test('用已接入的缴费年数字段配置三年等于和五年以上，开放区间可试算', () => {
  const s = scheme('S-HB-01');
  const r = s.rewards[0];
  const term = { kind: 'dimension', dimensionId: 'D04-05' } as const;
  const premium = { kind: 'measure', measureId: 'FYP' } as const;
  r.calculationGrain = 'policy';
  r.eligibility = [];
  r.controls = [];
  r.standard = { mode: 'conditional', pick: 'highest', rows: [
    { id: 'three', label: '三年交', condition: { id: 't3', logic: 'and', items: [{ id: 'c3', field: term, op: 'eq', value: 3 }] },
      output: { type: 'rate', value: { kind: 'single', value: 0.03 }, base: premium } },
    { id: 'five', label: '五年及以上', condition: { id: 't5', logic: 'and', items: [{ id: 'c5', field: term, op: 'gte', value: 5 }] },
      output: { type: 'rate', value: { kind: 'single', value: 0.05 }, base: premium } },
  ] };
  const trial = (years: number | string) => runTrial(r, { 'd:D04-05': years, 'm:FYP': 10000 }, schemeCtx(s, r), { assumeEligible: true }).final;
  assert.equal(trial(3), 300);
  assert.equal(trial(4), 0);
  assert.equal(trial(5), 500);
  assert.equal(trial('6'), 500);
  assert.equal(trial(1), 0);
  assert.equal(trial('长期'), null);
  assert.ok(collectTrialFields(r).some((entry) => refKey(entry.ref) === 'd:D04-05'));
  assert.ok(rewardNarrative(r, s).flatMap((section) => section.lines).some((line) => line.includes('≥ 5年')));
});

test('逐个下辖机构独立判断，归属机构与计奖明细范围独立保存', () => {
  const s = scheme('S-HB-01');
  const r = s.rewards[0];
  s.participants.objectType = 'org';
  s.participants.orgLevel = '分公司';
  const scopeId = addScope(s, 'subOrg');
  const scope = s.participants.scopes.find((item) => item.id === scopeId)!;
  r.calculationGrain = 'subOrg';
  const scopeErrors = () => checkScheme(s).filter((issue) => issue.level === 'error' &&
    (issue.path === `rewards.${r.id}.period` || issue.path === `participants.scopes.${scopeId}`));
  assert.ok(scopeErrors().some((issue) => issue.text.includes('选择下辖机构统计范围')));
  r.calculationScopeId = scopeId;
  assert.ok(scopeErrors().some((issue) => issue.text.includes('选择层级或填写报送名单')));
  scope.level = '中支';
  assert.deepEqual(scopeErrors(), []);
  s.participants.orgLevel = '服务部';
  assert.deepEqual(scopeErrors().map((issue) => [issue.focus, issue.rewardIds]), [[`scope-${scopeId}`, [r.id]]]);
  scope.memberListName = '试点四级机构名单';
  assert.equal(scopeErrors().length, 1);
  delete scope.level;
  assert.deepEqual(scopeErrors(), []);
  assert.equal(scopeLabelFor({ scopeId }, s, r.id), '当前下辖机构（名单：试点四级机构名单）');
  s.participants.orgLevel = '分公司';
  const summary = rewardNarrative(r, s)[0].lines.join('\n');
  assert.match(summary, /独立判断、计奖，结果汇总至所属分公司/);
  assert.match(summary, /试点四级机构名单/);
  assert.match(ruleSlots(r, s).find((slot) => slot.key === 'measure')?.text ?? '', /逐个计奖范围：.*试点四级机构名单/);
  r.calculationGrain = 'object';
  assert.doesNotMatch(rewardNarrative(r, s)[0].lines.join('\n'), /逐个下辖机构/);
});

test('批准名单只按人工选定的唯一等级试算，取值不足或等级不明确时不给出金额', () => {
  const s = scheme('S-HB-01');
  const [r] = s.rewards;
  const base = { kind: 'measure', measureId: s.measures[0].id } as const;
  r.eligibility = [];
  r.controls = [];
  r.extraParts = undefined;
  r.standard = { mode: 'list', importName: '季度达标结果', outputByLevel: [
    { level: '架构新增达标', output: { type: 'amount', value: { kind: 'single', value: 50000 } } },
    { level: '比例奖', output: { type: 'rate', value: { kind: 'single', value: 0.02 }, base } },
  ] };
  const trial = (approvedLevel?: string, baseValue?: number) => runTrial(r, { [refKey(base)]: baseValue }, schemeCtx(s, r), { approvedLevel });
  assert.equal(trial().final, null);
  assert.equal(trial('名单未列等级').final, null);
  assert.equal(trial('架构新增达标').final, 50000);
  assert.equal(trial('比例奖').final, null);
  assert.equal(trial('比例奖', 10000).final, 200);
  assert.deepEqual(collectTrialFields(r, undefined, '比例奖').map(({ ref }) => ref), [base]);
  assert.deepEqual(collectTrialFields(r, undefined, '架构新增达标'), []);
  r.standard.outputByLevel.push({ ...r.standard.outputByLevel[0], level: ' 架构新增达标 ' });
  assert.equal(trial('架构新增达标').final, null);
  assert.ok(checkScheme(s).some((issue) => issue.text.includes('名单等级名称有重复')));
});

test('荣耀累计奖：缺项与零金额分开，混合档金额按命中标准计算', () => {
  const s = scheme('S-HB-01');
  const r = s.rewards[0], ctx = schemeCtx(s, r);
  assert.equal(runTrial(r, {}, ctx).final, null);
  // 兑现时离职/解约改在“退出与追回”统一设置，奖励项不再有“兑现时未解约”资格条件；缺少档位前置条件所需的件数时仍为“无法计算”
  assert.equal(r.eligibility.length, 0);
  assert.ok(s.settlement.clawbacks.some((c) => c.trigger === '离职/解约'));
  assert.equal(runTrial(r, { 'm:FYP': 300000 }, ctx, { assumeEligible: true }).final, null);
  const full = { 'm:FYP': 300000, 'm:PRE1': 50000, 'm:PRE2': 100000 };
  assert.equal(runTrial(r, full, ctx, { assumeEligible: true }).final, 30000);
  assert.equal(runTrial(r, { ...full, 'm:FYP': 49999 }, ctx, { assumeEligible: true }).final, 0);
});

test('丽水银保费率：试算字段包含已配置的历史银行及区县', () => {
  const s = scheme('S-ZJ-02');
  const r = s.rewards[0];
  const fields = collectTrialFields(r);
  const valuesOf = (key: string) => fields.find(({ ref }) => refKey(ref) === key)?.values;
  assert.ok(valuesOf('d:NEW-02')?.has('中信银行'));
  assert.ok(valuesOf('d:NEW-02')?.has('宁波银行'));
  assert.ok(valuesOf('d:D04-26')?.has('青田'));
  const sample = { 'd:D04-03': '福盛世家添翼版终身寿险', 'd:D04-05': 10, 'm:FYP': 10000 };
  const opts = { assumeEligible: true };
  assert.equal(runTrial(r, { ...sample, 'd:NEW-02': '中信银行' }, schemeCtx(s, r), opts).final, 1200);
  const ningbo = runTrial(r, { ...sample, 'd:NEW-02': '宁波银行' }, schemeCtx(s, r), opts);
  assert.ok(ningbo.steps.some(step => step.detail.includes(' = 1,400')));
  assert.ok(ningbo.final != null && Math.abs(ningbo.final - 1400) < 0.000001);
});

test('银行业务单张保单计奖与分公司汇总后调节分别配置、保留并核对', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26 16:45');
  const s = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-02')!;
  const reward = s.rewards[0];
  const control = reward.controls.find((item) => item.type === 'coefficient')!;
  assert.equal(control.phase, 'objectTotal');
  assert.match(rewardNarrative(reward, s).find(({ title }) => title === '限制与调整')!.lines[0], /汇总到奖励对象后调整.*0.7/);
  assert.match(schemeReviewDocument(s, checkScheme(s), { readonly: false }), /汇总到奖励对象后调整/);
  assert.deepEqual(collectTrialFields(reward, undefined, undefined, s).map(({ key }) => key), ['m:POLICY']);
  const result = runTrial(reward, { 'm:POLICY': 500_000 }, schemeCtx(s, reward), { assumeEligible: true });
  assert.equal(result.final, 5_000);
  assert.equal(result.hasDeferredControls, true);
  assert.ok(result.steps.some(({ label, detail }) => label === '待汇总核验' && detail.includes('汇总到奖励对象后调整')));

  copyRewardItem(s, reward.id, 'test-copy');
  const copied = s.rewards.find(({ id }) => id === 'test-copy')!;
  assert.ok(copied.controls.some((item) => item.type === 'coefficient' && item.phase === 'objectTotal'));

  delete control.phase;
  const old = runTrial(reward, { 'm:POLICY': 500_000, 'm:GROWTH': 0, 'm:PROGRESS': 10 }, schemeCtx(s, reward), { assumeEligible: true });
  assert.equal(old.final, 3_500);
  assert.equal(old.hasDeferredControls, false);

  control.phase = 'objectTotal';
  control.when = { id: 'empty-group', logic: 'and', items: [] };
  assert.ok(checkScheme(s).some(({ level, text, rewardId }) =>
    level === 'error' && rewardId === reward.id && text.includes('请设置至少一条条件')));
});

test('个人排名可按所属分公司归集，机构实际比例可用于汇总后的系数档', () => {
  const world = buildSeed();
  addHistoricalReviewDrafts(world, world, '2026-11-26 17:10');
  const s = world.schemes.find(({ id }) => id === 'S-REVIEW-ZJ-02')!;
  const r = s.rewards[0];
  const did = 'branch-rate';
  s.participants.scopes.push({ id: 'branch', relation: 'ownOrg', level: '分公司' });
  s.measures.push({
    id: did, source: { indicatorId: 'IDX-39', slices: {} }, scopeId: 'branch',
    period: { mode: 'scheme' }, filters: [], aggregate: 'ratio', unitLabel: '%', dataStatus: 'import',
  });
  r.calculationGrain = 'object';
  r.periodic = { periods: { mode: 'calendar', unit: 'month' } };
  r.organizationPayout = { enabled: true, scopeId: 'branch', period: 'scheme' };
  const control = {
    id: 'branch-factor', type: 'coefficient' as const, phase: 'organizationPayout' as const, label: '分公司达成率',
    keyRef: { kind: 'measure' as const, measureId: did },
    table: [
      { range: { max: 80, bounds: '[)' as const }, factor: 0 },
      { range: { min: 80, max: 100, bounds: '[)' as const }, factor: 1, useActualRate: true },
      { range: { min: 100, bounds: '[)' as const }, factor: 1 },
    ],
  };
  r.controls = [control];

  const relevant = () => checkScheme(s).filter((issue) => issue.rewardId === r.id && issue.level === 'error');
  assert.deepEqual(relevant(), []);
  const text = schemeReviewDocument(s, checkScheme(s), { readonly: false });
  assert.match(text, /按人员计奖，按方案期汇总各期至所在分公司并向该机构兑现/);
  assert.match(text, /汇总到领取机构后调整.*按实际百分比/);
  assert.ok(!collectTrialFields(r, undefined, undefined, s).some(({ key }) => key === 'm:' + did));

  const measure = s.measures.find(({ id }) => id === did)!;
  measure.scopeId = 'self';
  assert.ok(relevant().some(({ text }) => text.includes('与领取机构范围一致')));
  measure.scopeId = 'branch';
  delete measure.period;
  assert.ok(relevant().some(({ text }) => text.includes('单独指定机构调整指标的统计期间')));
  measure.period = { mode: 'scheme' };
  measure.unitLabel = '元';
  assert.ok(relevant().some(({ text }) => text.includes('须为百分比指标')));
  measure.unitLabel = '%';

  r.organizationPayout.enabled = false;
  assert.ok(relevant().some(({ text }) => text.includes('请先在领取与分配')));
  r.organizationPayout.enabled = true;
  assert.deepEqual(relevant(), []);
  assert.equal(r.organizationPayout.scopeId, 'branch');

  // In the single-unit preview, a fixed award with an org payout remains a pre-aggregation amount.
  r.standard = { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: 1000 } } };
  r.eligibility = [];
  const options = { assumeEligible: true };
  const preview = runTrial(r, {}, schemeCtx(s, r), options);
  assert.ok(preview.hasDeferredControls);
  assert.ok(preview.steps.some(({ detail }) => detail.includes('汇总到领取机构后调整')));

  const branch = world.schemes.find(({ id }) => id === 'S-REVIEW-HQ-02')!;
  const branchReward = branch.rewards[0];
  branchReward.calculationGrain = 'object';
  branchReward.standard = r.standard;
  branchReward.controls = [{ ...control, phase: 'objectTotal', keyRef: { kind: 'measure', measureId: 'PROGRESS' } }];
  const atRate = (value: number) => runTrial(branchReward, { 'm:PROGRESS': value }, schemeCtx(branch, branchReward), options).final;
  assert.deepEqual([atRate(79), atRate(80), atRate(85), atRate(100)], [0, 800, 850, 1000]);
});

test('网点活动和产品加佣的试算只应用与当前记录粒度一致的金额封顶', () => {
  const activity = scheme('S-ZJ-01');
  const r = activity.rewards[0];
  const sample = { 'd:NEW-06': 8, 'm:BRPREM': 100000 };
  const options = { assumeEligible: true };
  const result = (inputs = sample) => runTrial(r, inputs, schemeCtx(activity, r), options);
  r.controls.push({ id: 'eventCap', type: 'cap', scope: 'perEvent', measure: 'amount', value: { kind: 'single', value: 400 } });
  r.controls.push({ id: 'objectCap', type: 'cap', scope: 'perObject', measure: 'amount', value: { kind: 'single', value: 300 } });
  assert.equal(result().final, 400);
  assert.equal(result().hasDeferredControls, true);
  assert.ok(result().steps.some(({ label, detail }) => label === '待汇总核验' && detail.includes('每个对象封顶')));
  assert.equal(result({ ...sample, 'd:NEW-06': 3 }).final, 0);
  assert.equal(result({ ...sample, 'd:NEW-06': NaN }).final, null);

  const policy = scheme('S-ZJ-02');
  const rate = policy.rewards[0];
  rate.controls.push({ id: 'policyCap', type: 'cap', scope: 'perPolicy', measure: 'amount', value: { kind: 'single', value: 1000 } });
  const data = { 'd:D04-03': '福盛世家添翼版终身寿险', 'd:D04-05': 10, 'm:FYP': 10000, 'd:NEW-02': '中信银行' };
  assert.equal(runTrial(rate, data, schemeCtx(policy, rate), options).final, 1000);
});

test('按核定名次清单：补齐清单口径后仍提示需要外部结果', () => {
  const s = scheme('S-HB-11');
  const r = s.rewards[0];
  r.standard = {
    mode: 'rank', rankSource: 'verifiedList', sortBy: { kind: 'measure', measureId: '' }, order: 'desc', tieBreak: '',
    rows: [{ id: 'r1', from: 1, to: 1, output: { type: 'amount', value: { kind: 'single', value: 100 } } }],
  };
  assert.ok(checkScheme(s).some(issue => issue.level === 'error' && issue.text.includes('名次清单名称')));
  assert.ok(checkScheme(s).some(issue => issue.level === 'error' && issue.text.includes('排序口径')));
  r.standard.verifiedRank = { listName: '核定名次清单', orderRule: '按业务确认的录入时间排序' };
  const issues = checkScheme(s);
  assert.ok(!issues.some(issue => issue.level === 'error' && /排名依据|排序口径|名次清单名称/.test(issue.text)));
  assert.ok(issues.some(issue => issue.level === 'warn' && issue.text.includes('系统不会根据排序说明生成名次')));
});

test('名次段按相同单位识别重叠，审批说明随奖额变化重新核对', () => {
  const s = scheme('S-HB-11');
  const reward = s.rewards[0];
  const row = (id: string, from: number, to: number | null, byPercent?: boolean) => ({
    id, from, to, byPercent, output: { type: 'amount' as const, value: { kind: 'single' as const, value: 100 } },
  });
  const second = row('count-2', 3, null);
  const fourth = row('percent-2', 5, null, true);
  reward.standard = {
    mode: 'rank', rankSource: 'verifiedList', sortBy: { kind: 'measure', measureId: '' }, order: 'desc', tieBreak: '',
    verifiedRank: { listName: '试配名次清单', orderRule: '按核定名次' },
    rows: [row('count-1', 1, 3), second, row('percent-1', 3, 6, true), fourth],
  };
  const overlaps = () => checkScheme(s).filter(issue => issue.text.includes('名次区间重叠'));
  assert.deepEqual(overlaps().map(({ level, controlFocus }) => [level, controlFocus]), [
    ['warn', 'reward-rank-count-2-from'], ['warn', 'reward-rank-percent-2-from'],
  ]);
  const approvedKey = warningCheckKey(overlaps());
  second.output.value.value = 200;
  assert.notEqual(warningCheckKey(overlaps()), approvedKey);
  second.from = 4;
  fourth.from = 7;
  assert.deepEqual(overlaps(), []);
  const summary = standardText(reward.standard, schemeCtx(s, reward)).join('\n');
  assert.match(summary, /第 4 名及以后 →/);
  assert.match(summary, /排名百分位 3%–6% →/);
  assert.match(summary, /排名百分位 7%及以后 →/);
});

test('新人学习津贴：45 岁和 46 岁边界、参与条件和资格', () => {
  const s = scheme('S-HB-11');
  const r = s.rewards[0], ctx = schemeCtx(s, r);
  const opts = { schemeEligibility: s.participants.eligibility };
  const inputs = { 'd:D05-03': '2026-08-15', 'd:D05-09': '首次入司', 'm:ATT': 80, 'm:GUEST': 3 };
  assert.equal(runTrial(r, { ...inputs, 'd:D05-05': 45 }, ctx, opts).final, 2000);
  assert.equal(runTrial(r, { ...inputs, 'd:D05-05': 46 }, ctx, opts).final, 1000);
  assert.equal(runTrial(r, { ...inputs, 'd:D05-05': 46, 'm:GUEST': 2 }, ctx, opts).final, 0);
  assert.equal(runTrial(r, { ...inputs, 'd:D05-05': 45, 'd:D05-03': '2026-09-01' }, ctx, opts).final, 0);
});

test('同一草稿保存的其他奖励标准不进入当前配置检查和试算', () => {
  const s = scheme('S-HB-11');
  const r = s.rewards[0];
  const before = checkScheme(s);
  const trialInputs = { 'd:D05-05': 45, 'm:ATT': 80, 'm:GUEST': 3 };
  s.rewardStandardDrafts = {
    [r.id]: { formula: { mode: 'formula', expression: '', tree: { kind: 'field', ref: { kind: 'measure', measureId: '原引用已删除' } } } },
  };
  const reloaded = JSON.parse(JSON.stringify(s)) as typeof s;
  assert.deepEqual(checkScheme(reloaded), before);
  const active = reloaded.rewards[0];
  assert.equal(runTrial(active, trialInputs, schemeCtx(reloaded, active), { assumeEligible: true }).final, 2000);
});

test('原标准自动进入公式，允许追加和取小', () => {
  const s = scheme('S-HB-04');
  const r = s.rewards[0], ctx = schemeCtx(s, r);
  assert.ok(r.standard.mode !== 'formula');
  assert.equal(runTrial(r, { 'm:N5W': 4, 'm:ACH': 95 }, ctx).final, 2000);
  r.standard = {
    mode: 'formula', expression: '', baseStandard: r.standard,
    tree: {
      kind: 'binary', op: 'min',
      left: { kind: 'binary', op: 'add', left: { kind: 'base' }, right: { kind: 'number', value: 300, unit: '元' } },
      right: { kind: 'number', value: 2200, unit: '元' },
    },
  };
  assert.deepEqual(formulaProblems(r.standard, ctx), []);
  assert.deepEqual(parseFormulaTree(JSON.stringify(r.standard.tree)), r.standard.tree);
  assert.equal(runTrial(r, { 'm:N5W': 4, 'm:ACH': 95 }, ctx).final, 2200);
});

test('公式百分数按百分点输入，错误单位和未知算子可定位', () => {
  const s = scheme('S-HB-04');
  const r = s.rewards[0], ctx = schemeCtx(s, r);
  r.standard = {
    mode: 'formula', expression: '',
    tree: { kind: 'binary', op: 'multiply', left: { kind: 'number', value: 10000, unit: '元' }, right: { kind: 'number', value: 0.5, unit: '比例' } },
  };
  assert.equal(runTrial(r, { 'm:ACH': 95 }, ctx).final, 50);
  r.standard.tree = {
    kind: 'binary', op: 'add',
    left: { kind: 'binary', op: 'divide', left: { kind: 'number', value: 10000, unit: '元' }, right: { kind: 'number', value: 0, unit: '比例' } },
    right: { kind: 'number', value: null, unit: '件' },
  };
  const issues = checkScheme(s).filter(i => i.path === 'rewards.r1.standard' && i.formulaFocus);
  assert.deepEqual(issues.map(i => i.formulaFocus), ['number:LR', 'number:R', 'step:']);
  assert.match(issues[0].text, /第 1 步，除数不能为 0/);
  assert.match(issues[1].text, /第 2 步第 2 项，请输入有效数值/);
  assert.match(issues[2].text, /第 2 步，单位 元 与 件/);
  assert.equal(runTrial(r, {}, ctx).final, null);
  assert.throws(() => parseFormulaTree('{"kind":"binary","op":"unknown"}'));
});

test('公式引用同一保费指标的不同时段和范围时，可分别辨认并试算', () => {
  const s = scheme('S-ZJ-02');
  const reward = s.rewards.find(({ id }) => id === 'r12')!;
  const original = s.measures.find(({ id }) => id === 'PREM')!;
  s.basic.milestones.push(
    { id: 'test-early', name: '上旬', kind: 'range', start: '2026-01-01', end: '2026-01-10' },
    { id: 'test-late', name: '下旬', kind: 'range', start: '2026-01-21', end: '2026-01-31' },
  );
  const early = ensureVariant(s, original.id, { period: { mode: 'milestone', milestoneId: 'test-early' } });
  const late = ensureVariant(s, original.id, { newScope: { relation: 'outlet' }, period: { mode: 'milestone', milestoneId: 'test-late' } });
  const tree = {
    kind: 'binary', op: 'add',
    left: { kind: 'field', ref: { kind: 'measure', measureId: early } },
    right: { kind: 'field', ref: { kind: 'measure', measureId: late } },
  } as const;
  reward.standard = { mode: 'formula', tree, expression: '' };
  reward.eligibility = [];
  const ctx = schemeCtx(s, reward);
  assert.match(formulaText(tree, ctx), /本人 · 上旬.*＋.*所辖网点 · 下旬/);
  assert.deepEqual(formulaProblems(reward.standard, ctx), []);
  assert.equal(runTrial(reward, { [`m:${early}`]: 1200, [`m:${late}`]: 400 }, ctx, { assumeEligible: true }).final, 1600);
  assert.equal(runTrial(reward, { [`m:${early}`]: 1200 }, ctx, { assumeEligible: true }).final, null);
});

test('分档空档按区间顺序检查，定位仍指向实际表格行及边界比较方式', () => {
  const s = scheme('S-HB-11');
  const reward = s.rewards[0];
  assert.ok(reward.standard.mode === 'tier');
  const [first, second] = reward.standard.rows;
  first.ranges[0].bounds = '()';
  reward.standard.rows = [second, first];
  const issue = checkScheme(s).find(item => item.text.includes('恰好等于 45'));
  assert.equal(issue?.level, 'warn');
  assert.equal(issue?.focus, 'reward-standard');
  assert.equal(issue?.controlFocus, 'reward-tier-t2-0-lower-edge');
  first.ranges[0].bounds = '(]';
  assert.ok(!checkScheme(s).some(item => item.text.includes('恰好等于 45')));
});

test('系数表区分同界重叠、空区间及缺失依据，且允许已有的全区间设置', () => {
  const s = scheme('S-HB-04');
  const reward = s.rewards[0];
  const control = reward.controls[0];
  assert.ok(control.type === 'coefficient' && control.table);
  const issues = () => checkScheme(s).filter(issue => issue.path === `rewards.${reward.id}.controls`);
  assert.ok(!issues().some(issue => issue.text.includes('系数表')));
  const middle = control.table[1].range;
  middle.bounds = '[]';
  const overlap = issues().find(issue => issue.text.includes('第 1 档与第 2 档区间重叠'));
  assert.equal(overlap?.level, 'warn');
  assert.equal(overlap?.controlFocus, 'reward-coefficient-x1-1-upper-edge');
  assert.ok(overlap?.explanationScope?.includes('bounds'));
  middle.max = 79;
  const empty = issues().find(issue => issue.text.includes('第 2 档区间为空'));
  assert.equal(empty?.level, 'error');
  assert.equal(empty?.controlFocus, 'reward-coefficient-x1-1-max');
  assert.ok(!issues().some(issue => issue.text.includes('第 1 档与第 2 档区间重叠')));
  control.table = [{ range: { bounds: '[)' }, factor: 1 }];
  assert.ok(!issues().some(issue => issue.text.includes('系数表')));
  assert.match(JSON.stringify(rewardNarrative(reward, s)), /全部取值/);
  delete control.keyRef;
  assert.ok(issues().some(issue => issue.level === 'error' && issue.text.includes('请选择调节依据')));
});

test('系数方式跨刷新恢复，暂存引用受保护，删除控制项后释放引用', () => {
  const s = scheme('S-HB-04');
  const reward = s.rewards[0];
  const control = reward.controls[0];
  assert.ok(control.type === 'coefficient' && control.table);
  s.measures.find(({ id }) => id === 'ACH')!.dataStatus = 'import';
  const currentImport = (draft: typeof s) => checkScheme(draft).some(({ path, text }) =>
    path === 'measures.ACH' && text.includes('需在兑现前导入数据'));
  assert.ok(currentImport(s));
  const original = structuredClone(control.table);
  switchCoefficientMode(s, reward.id, control.id, 'when', 'test-trigger');
  assert.equal(control.table, undefined);
  assert.equal(control.keyRef, undefined);
  assert.ok(control.when);
  control.when.items.push({ id: 'test-gate', field: { kind: 'measure', measureId: 'N5W' }, op: 'gte', value: 3 });
  control.value = 0;
  assert.ok(!calculationMeasures(s).some(measure => measure.id === 'ACH'));
  assert.ok(measureUsedInRewardDraft(s, 'ACH'));
  assert.equal(currentImport(s), false);
  assert.ok(!checkScheme(s).some(issue => issue.path === `rewards.${reward.id}.controls` && /系数表|调节依据/.test(issue.text)));

  const reloaded = JSON.parse(JSON.stringify(s)) as typeof s;
  switchCoefficientMode(reloaded, reward.id, control.id, 'table', 'unused');
  const restored = reloaded.rewards[0].controls[0];
  assert.ok(restored.type === 'coefficient');
  assert.deepEqual(restored.table, original);
  assert.deepEqual(restored.keyRef, { kind: 'measure', measureId: 'ACH' });
  assert.equal(restored.when, undefined);
  assert.equal(restored.value, undefined);
  assert.ok(calculationMeasures(reloaded).some(measure => measure.id === 'ACH'));
  assert.ok(currentImport(reloaded));

  switchCoefficientMode(reloaded, reward.id, control.id, 'when', 'unused');
  assert.deepEqual(restored.when, control.when);
  assert.equal(restored.value, 0);
  replaceRewardControls(reloaded, reward.id, []);
  assert.equal(reloaded.rewardCoefficientDrafts, undefined);
  assert.ok(!measureUsedInRewardDraft(reloaded, 'ACH'));
});

test('分机构按对象机构取参数，0 与缺值区分', () => {
  const s = scheme('S-ZJ-01');
  const r = s.rewards[0], ctx = schemeCtx(s, r);
  r.eligibility = [];
  r.controls = [];
  const amounts = { kind: 'byOrg' as const, rows: [{ orgId: 'ZJ-LS', value: 0 }, { orgId: 'HB-01', value: null }], defaultValue: 300 };
  r.standard = {
    mode: 'fixed',
    output: { type: 'amount', value: amounts },
  };
  const check = (orgId: string | undefined, expected: number | null, detail: RegExp) => {
    const result = runTrial(r, {}, ctx, { orgId });
    assert.equal(result.final, expected);
    assert.match(result.steps.find((step) => step.parameterScope === 'organization')?.detail ?? '', detail);
  };
  check('ZJ-LS', 0, /丽水中支.*专属奖励金额 0元/);
  check('HB-01', null, /武汉中支的专属奖励金额未填写/);
  check('NM-HH', 300, /呼和浩特中支.*默认奖励金额 300元/);
  check(undefined, 300, /未选择机构.*默认奖励金额/);
  r.standard = { mode: 'fixed', output: { type: 'amount', value: { ...amounts, defaultValue: null } } };
  check('NM-HH', null, /没有专属奖励金额.*没有设置默认值/);
  check(undefined, null, /请选择试算对象所属机构/);
});

test('备选指标的复制日期在统计期间或指标实际引用后才阻断配置', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-44')!;
  const activeReward = s.rewards[0];
  const measure = s.measures.find(({ id }) => id === 'TRAIN708')!;
  s.rewards = [];
  s.basic.targets = [];
  s.copyScope = { source: { orgId: s.basic.orgId, channel: s.basic.channel }, mode: 'shared' };
  s.basic.milestones.push({ id: 'candidate-window', name: '结训统计期', kind: 'range', start: '2026-07-01', end: '2026-07-08' });
  measure.period = { mode: 'milestone', milestoneId: 'candidate-window' };
  s.statPeriods = [{ id: 'candidate', spec: { ...measure.period } }];
  prefillCopiedDates(s, 0);
  const periodCheck = () => checkScheme(s).find((issue) => issue.text.includes('期间「结训统计期」'));
  assert.equal(periodCheck()?.level, 'info');
  s.rewards.push(activeReward);
  assert.equal(periodCheck()?.level, 'error');
  assert.ok(periodCheck()?.text.includes('尚未核对'));
});

test('新人学习津贴分机构名额留待汇总核验，单人金额无需机构输入', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-41')!;
  const r = s.rewards[0];
  const result = runTrial(r, { 'm:ATT': 80, 'm:GUEST': 3, 'd:D05-05': 45 }, schemeCtx(s, r), { assumeEligible: true });
  assert.equal(result.final, 2000);
  assert.equal(result.hasDeferredControls, true);
  assert.ok(!result.steps.some((step) => step.parameterScope === 'organization'));
});

test('自定义上限、分层兑现与失效奖励关系给出明确检查结果', () => {
  const s = scheme('S-HB-01');
  s.settlement.schemeCap = { enabled: true, base: 'custom', value: null, overflow: 'priority', priorityRewardIds: [] };
  s.settlement.relations.push({ a: s.rewards[0].id, b: '已删除奖励项', relation: 'exclusive' });
  const issues = checkScheme(s);
  assert.equal(issues.filter(x => x.level === 'error' && x.path === 'settlement.schemeCap').length, 2);
  assert.ok(issues.some(x => x.level === 'error' && x.path === 'settlement.relations'));
});

test('复制方案：条件中的日期一并平移并待核对，日期按期间起止与整月对齐', () => {
  const s = scheme('S-HB-01');
  // 与原期间起止相同的日期对应新期间起止；起日日号相同按整月平移
  const f = makeDateShifter({ start: '2025-11-21', end: '2026-01-03' }, { start: '2025-12-21', end: '2026-02-03' });
  assert.equal(f('2025-11-21'), '2025-12-21');
  assert.equal(f('2026-01-03'), '2026-02-03');
  assert.equal(f('2026-01-01'), '2026-02-01');
  assert.equal(shiftMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(makeDateShifter({ start: '2026-01-01', end: '2026-01-31' }, { start: '2026-01-10', end: '2026-02-09' })('2026-01-15'), '2026-01-24');
  s.basic.periodStart = '2025-12-21'; s.basic.periodEnd = '2026-02-03';
  prefillCopiedDates(s, f);
  const condKeys = (s.copyReview ?? []).filter((k) => k.startsWith('conditions.'));
  assert.ok(condKeys.length >= 2);
  const fyp = s.measures.find((m) => m.id === 'FYP')!;
  const uw = fyp.filters.find((c) => c.field.kind === 'dimension' && c.field.dimensionId === 'D04-08')!;
  assert.deepEqual(uw.value, ['2026-02-01', '2026-02-03']);
  const issues = checkScheme(s);
  assert.ok(issues.some((i) => i.level === 'error' && i.text.includes('时间限定中的日期')));
  (s.copyReview ?? []).slice().forEach((k) => confirmCopyDate(s, k));
  assert.ok(!checkScheme(s).some((i) => i.text.startsWith('复制带入')));
});

test('复制业绩认定日期只在方案级核对一次，独立指标日期和旧标记仍可分别确认', () => {
  const s = scheme('S-HB-01');
  const base = s.measures.find((measure) => measure.id === 'FYP')!;
  const field = { kind: 'dimension', dimensionId: 'D04-08' } as const;
  const shared: Condition = { id: 'uw-shared', field, op: 'between', value: ['2026-06-01', '2026-06-30'], bounds: '[]' };
  const inherited = { ...structuredClone(base), id: 'inherited', ownTime: false, filters: [] };
  const independent = { ...structuredClone(base), id: 'independent', ownTime: true, filters: [
    { ...shared, id: 'uw-independent', value: ['2026-06-05', '2026-06-20'], fixed: 'time' as const },
  ] };
  s.policy = { basis: '预收日', dates: [shared] };
  s.measures.push(inherited, independent);
  applyDates(s);
  s.basic.periodStart = '2026-07-01';
  s.basic.periodEnd = '2026-07-31';
  prefillCopiedDates(s, makeDateShifter({ start: '2026-06-01', end: '2026-06-30' }, { start: s.basic.periodStart, end: s.basic.periodEnd }));
  assert.deepEqual(s.policy.dates?.[0].value, ['2026-07-01', '2026-07-31']);
  assert.deepEqual(timeLimits(inherited)[0].value, ['2026-07-01', '2026-07-31']);
  assert.equal(measureCopyDateConditions(s, inherited).length, 0);
  assert.deepEqual(measureCopyDateConditions(s, independent)[0].value, ['2026-07-05', '2026-07-20']);
  assert.ok(s.copyReview?.includes(copyDateKey.condition('uw-shared')));
  const oldKey = copyDateKey.condition(timeLimits(inherited)[0].id);
  assert.ok(!s.copyReview?.includes(oldKey));
  s.copyReview = [oldKey, copyDateKey.condition('uw-independent')];
  const dateIssues = () => checkScheme(s).filter((issue) => issue.text.startsWith('复制带入'));
  assert.deepEqual(dateIssues().map((issue) => issue.path), ['participants.policy']);
  assert.ok(checkScheme(s).some(({ level, path, text }) => level === 'info' && path === 'measures.independent'
    && text.includes('选用时请核对日期')));
  s.rewards[0].eligibility.push({ id: 'activate-independent', logic: 'and', items: [{ id: 'activate-measure',
    field: { kind: 'measure', measureId: independent.id }, op: 'gte', value: 1 }] });
  assert.deepEqual(dateIssues().map((issue) => [issue.path, issue.focus]).sort(), [
    ['measures.independent', 'measure-independent'], ['participants.policy', 'participants-policy'],
  ]);
  policyCopyDateKeys(s).forEach((key) => confirmCopyDate(s, key));
  assert.deepEqual(dateIssues().map((issue) => issue.path), ['measures.independent']);
});

test('跨月复制平移共用范围日期，保留指标各自窗口，并识别旧稿的范围日期差异', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-46')!;
  const scope = s.participants.scopes.find((item) => item.id === 'directRecruit')!;
  const shared: Condition = { id: 'shared-join-date', field: { kind: 'dimension', dimensionId: 'D05-03' }, op: 'lte', value: '2026-07-15' };
  setScopeMembers(s, scope.id, [...(scope.members ?? []), shared]);
  const source = structuredClone(s);
  s.basic.periodStart = '2026-08-01';
  s.basic.periodEnd = '2026-09-10';
  prefillCopiedDates(s, makeDateShifter({ start: source.basic.periodStart, end: source.basic.periodEnd }, { start: s.basic.periodStart, end: s.basic.periodEnd }));
  const datesOf = (id: string) => s.measures.find((measure) => measure.id === id)!.filters
    .filter((condition) => condition.field.kind === 'dimension' && condition.field.dimensionId === 'D05-03');
  const expanded = datesOf('TRAIN')[0];
  const early = datesOf('ACT1')[0];
  const late = datesOf('ACT2')[0];
  assert.equal(scope.members?.find((condition) => condition.id === shared.id)?.value, '2026-08-15');
  assert.equal(expanded.value, '2026-08-15');
  assert.equal(expanded.fixed, 'scope');
  assert.equal(early.value, '2026-08-15');
  assert.deepEqual(late.value, ['2026-08-16', '2026-09-10']);
  assert.notEqual(late.fixed, 'scope');
  assert.match(scopeLabelFor(s.measures.find((measure) => measure.id === 'TRAIN')!, s), /2026-08-15/);
  assert.doesNotMatch(scopeLabelFor(s.measures.find((measure) => measure.id === 'ACT2')!, s), /2026-08-15/);
  assert.equal(scopeCopyDatesNeedSync(s, scope), false);
  assert.ok(s.copyReview?.includes(copyDateKey.condition(shared.id)));
  assert.ok(s.copyReview?.includes(copyDateKey.condition(late.id)));
  assert.ok(!s.copyReview?.includes(copyDateKey.condition(expanded.id)));
  assert.equal(source.participants.scopes.find((item) => item.id === scope.id)?.members?.find((condition) => condition.id === shared.id)?.value, '2026-07-15');

  scope.members!.find((condition) => condition.id === shared.id)!.value = '2026-07-15';
  s.copyReview = [copyDateKey.condition(expanded.id), copyDateKey.condition(late.id)];
  assert.equal(scopeCopyDatesNeedSync(s, scope), true);
  const legacy = checkScheme(s).filter((issue) => issue.text.startsWith('复制带入'));
  assert.deepEqual(legacy.map((issue) => issue.focus).sort(), ['measure-ACT2', 'person-box-directRecruit']);
  const [activity] = s.rewards;
  s.rewards = [];
  assert.ok(checkScheme(s).some(({ level, focus, text }) => level === 'info' && focus === 'person-box-directRecruit'
    && text.includes('选用时请核对日期')));
  assert.ok(!checkScheme(s).some(({ level, focus, text }) => level === 'error' && focus === 'person-box-directRecruit'
    && text.includes('尚未核对')));
  s.rewards = [activity];
  assert.ok(checkScheme(s).some(({ level, focus, text }) => level === 'error' && focus === 'person-box-directRecruit'
    && text.includes('尚未核对')));
  const keys = scopeCopyDateKeys(s, scope);
  setScopeMembers(s, scope.id, scope.members!.map((condition) => condition.id === shared.id ? { ...condition, value: expanded.value } : condition));
  keys.forEach((key) => confirmCopyDate(s, key));
  assert.equal(scopeCopyDatesNeedSync(s, scope), false);
  assert.deepEqual(s.copyReview, [copyDateKey.condition(late.id)]);
});

test('复制奖励项沿用统计范围，各自核对并保留原兑现关系', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-43')!;
  const source = s.rewards[0];
  const relations = structuredClone(s.settlement.relations);
  const originalConditions: string[] = [];
  eachCondition(source, (condition) => originalConditions.push(condition.id));
  copyRewardItem(s, source.id, 'copy1');
  copyRewardItem(s, source.id, 'copy2');
  const draft: typeof s = JSON.parse(JSON.stringify(s));
  const copy = draft.rewards.find((reward) => reward.id === 'copy1')!;
  assert.deepEqual(copy.standard, source.standard);
  assert.deepEqual(draft.settlement.relations, relations);
  assert.match(rewardNarrative(copy, draft).flatMap((section) => section.lines).join(' '), /直接增员/);
  const copyConditions: string[] = [];
  eachCondition(copy, (condition) => copyConditions.push(condition.id));
  assert.equal(copyConditions.length, originalConditions.length);
  assert.ok(copyConditions.every((id) => !originalConditions.includes(id)));
  const pending = () => checkScheme(draft).filter((issue) => issue.level === 'error' && issue.focus === 'reward-copy-review');
  assert.deepEqual(pending().map((issue) => issue.rewardId), ['copy1', 'copy2']);
  confirmCopyDate(draft, copyDateKey.rewardItem('copy1'));
  assert.deepEqual(pending().map((issue) => issue.rewardId), ['copy2']);
});

test('更换推荐奖励的共用指标只变更本项，沿用统计范围与待核对期间', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-43')!;
  const [changed, unchanged] = s.rewards;
  const original = s.measures.find((item) => item.id === 'TRAIN')!;
  const previous = structuredClone(original);
  (s.copyReview ??= []).push(copyDateKey.measure(original.id));

  assert.ok(replaceWithBase(s, original.id, previous.source.indicatorId, changed.id));

  const [nextId] = rewardMeasureIds(changed);
  const next = s.measures.find((item) => item.id === nextId)!;
  assert.notEqual(nextId, original.id);
  assert.equal(next.ref, undefined);
  assert.equal(next.scopeId, previous.scopeId);
  assert.deepEqual(next.period, previous.period);
  assert.ok(s.copyReview?.includes(copyDateKey.measure(nextId)));
  assert.ok(rewardMeasureIds(unchanged).includes(original.id));
  assert.deepEqual(original.source, previous.source);
  assert.deepEqual(original.ref, previous.ref);
});

test('产品计奖可单独升级指标版本，方案目标随汇总页的主动升级更新', () => {
  const world = buildSeed();
  const s = world.schemes.find((item) => item.id === 'S-ZJ-02')!;
  const original = s.measures.find((item) => item.id === 'PREM')!;
  const current = world.lc.indicators.find((item) => item.id === original.ref?.id)!;
  const changed = s.rewards.find((item) => item.id === 'r12')!;
  const other = s.rewards.find((item) => item.id === 'r13')!;
  assert.ok(original.ref && original.ref.version < current.version);
  assert.equal(s.basic.targets[0].measureId, original.id);

  assert.ok(refreshRef(s, current, world.lc.indicators, { measureId: original.id, rewardId: changed.id }));
  const [nextId] = rewardMeasureIds(changed);
  assert.notEqual(nextId, original.id);
  assert.equal(s.measures.find((item) => item.id === nextId)?.ref?.version, current.version);
  assert.deepEqual(rewardMeasureIds(other), [original.id]);
  assert.equal(s.basic.targets[0].measureId, original.id);
  assert.ok(original.ref.version < current.version);

  refreshRef(s, current, world.lc.indicators);
  assert.equal(s.measures.find((item) => item.id === s.basic.targets[0].measureId)?.ref?.version, current.version);
});

test('奖励标准定位到计算单位不符的计价规则并保留原参数供核对', () => {
  const byRate = scheme('S-ZJ-02');
  const z = byRate.rewards.find((reward) => reward.id === 'r12')!;
  const money = byRate.measures.find((metric) => metric.id === 'PREM')!;
  const moneyIndicator = money.source.indicatorId;
  const originalOutput = structuredClone(z.standard);
  assert.ok(replaceWithBase(byRate, money.id, 'IDX-08', z.id));
  const [countId] = rewardMeasureIds(z);
  const count = byRate.measures.find((metric) => metric.id === countId)!;
  assert.equal(count.unitLabel, '件');
  assert.equal(count.aggregate, 'sum');
  assert.ok(checkScheme(byRate).some((issue) => issue.code === 'calculation-unit' && issue.rewardId === z.id && issue.focus === 'reward-standard'));
  assert.ok(z.standard.mode === 'fixed' && z.standard.output.type === 'rate');
  assert.ok(originalOutput.mode === 'fixed' && originalOutput.output.type === 'rate');
  assert.deepEqual(z.standard.output.value, originalOutput.output.value);
  assert.ok(replaceWithBase(byRate, count.id, moneyIndicator, z.id));
  assert.ok(!checkScheme(byRate).some((issue) => issue.code === 'calculation-unit' && issue.rewardId === z.id));

  const topUp = scheme('S-ZJ-12');
  topUp.measures.find((metric) => metric.id === 'MGMT')!.unitLabel = '人';
  assert.ok(checkScheme(topUp).some((issue) => issue.code === 'calculation-unit' && issue.text.includes('差额补足')));
});

test('逐期设置暂存后不参与计奖，仍使用逐期条件时须先处理', () => {
  const s = buildSeed().schemes.find((item) => item.id === 'S-HB-42')!;
  const r = s.rewards[0];
  assert.equal(r.periodic?.periods.mode, 'relative');
  assert.ok(!checkScheme(s).some((issue) => issue.code === 'calculation-period'));
  s.rewardPeriodicDrafts = { [r.id]: structuredClone(r.periodic!) };
  delete r.periodic;
  const restoredDraft: typeof s = JSON.parse(JSON.stringify(s));
  assert.ok(measureUsedInRewardDraft(restoredDraft, 'FYC'));
  assert.ok(checkScheme(restoredDraft).some((issue) => issue.code === 'calculation-period' && issue.focus === 'reward-object'));
  restoredDraft.rewards[0].periodic = restoredDraft.rewardPeriodicDrafts![r.id];
  assert.ok(!checkScheme(restoredDraft).some((issue) => issue.code === 'calculation-period'));
});

test('个人考核期和自然周期分别保留，只有使用中的周期纳入检查', () => {
  const s = scheme('S-HB-12');
  const reward = s.rewards[0];
  assert.ok(reward.periodic);
  const initial = structuredClone(reward.periodic);
  assert.equal(initial.periods.mode, 'relative');
  const review = submissionReviewKey(s);
  switchRewardPeriodMode(s, reward.id, 'calendar');
  reward.periodic.periods = { mode: 'calendar', unit: 'quarter' };
  switchRewardPeriodMode(s, reward.id, 'relative');
  assert.deepEqual(reward.periodic, initial);
  assert.equal(submissionReviewKey(s), review);

  const saved: typeof s = JSON.parse(JSON.stringify(s));
  switchRewardPeriodMode(saved, reward.id, 'calendar');
  assert.deepEqual(saved.rewards[0].periodic?.periods, { mode: 'calendar', unit: 'quarter' });
  delete saved.rewardPeriodModeDrafts;
  switchRewardPeriodMode(saved, reward.id, 'relative');
  assert.ok(checkScheme(saved).some(issue => issue.code === 'calculation-period' && issue.text.includes('考核期数')));
});

test('奖励条件拦截空值和倒序区间，允许零值及单侧区间', () => {
  const world = buildSeed();
  const hb = world.schemes.find((item) => item.id === 'S-HB-43')!;
  const reward = hb.rewards[0];
  const condition = reward.eligibility[0].items[0];
  assert.ok(!isGroup(condition));
  const problems = (s: typeof hb) => checkScheme(s).filter((issue) => issue.code === 'condition-value');
  condition.value = null;
  assert.ok(problems(hb).some((issue) => issue.focus === 'reward-eligibility' && issue.text.includes('首次签约新人结训人数')));
  condition.value = 0;
  assert.ok(!problems(hb).some((issue) => issue.rewardId === reward.id));
  const open = changeConditionOperator(condition, 'between');
  assert.deepEqual(open.value, [0, null]);
  assert.equal(conditionValueProblem(open), undefined);
  assert.equal(conditionValueProblem({ ...open, value: [null, 3] }), undefined);
  assert.equal(conditionValueProblem({ ...open, value: [null, null] }), '请填写区间下限或上限');
  assert.equal(conditionValueProblem({ ...open, value: [10, 2] }), '区间下限须小于或等于上限');

  const zj = world.schemes.find((item) => item.id === 'S-ZJ-02')!;
  const policy = zj.rewards.find((item) => item.id === 'r13')!.eligibility[0].items[0];
  assert.ok(!isGroup(policy));
  const product = policy.value;
  assert.deepEqual(changeConditionOperator(changeConditionOperator(policy, 'eq'), 'in').value, product);
  policy.op = 'notIn';
  policy.value = [];
  assert.ok(problems(zj).some((issue) => issue.rewardId === 'r13' && issue.text.includes('险种')));
  policy.value = product;
  assert.ok(!problems(zj).some((issue) => issue.rewardId === 'r13'));

  const nested = world.schemes.find((item) => item.id === 'S-HB-42')!;
  const standard = nested.rewards[0].standard;
  assert.ok(standard.mode === 'conditional');
  standard.rows[0].condition.items.push({ id: 'empty-alternative', logic: 'or', items: [] });
  assert.ok(problems(nested).some((issue) => issue.focus === 'reward-standard' && issue.text.includes('第1档条件')));
});

test('两项奖励从任一顺序登记同一关系，预览双向显示并拦截冲突', () => {
  const s = scheme('S-ZJ-02');
  const a = s.rewards[0];
  const b = s.rewards[1];
  assert.ok(addRewardRelation(s, { a: b.id, b: a.id, relation: 'highest' }));
  assert.equal(addRewardRelation(s, { a: a.id, b: b.id, relation: 'exclusive' }), false);
  assert.equal(s.settlement.relations.length, 1);
  assert.ok(rewardNarrative(a, s).some((section) => section.lines.includes(`与「${b.name}」择高享受`)));
  assert.ok(rewardNarrative(b, s).some((section) => section.lines.includes(`与「${a.name}」择高享受`)));

  s.settlement.relations.push({ a: a.id, b: b.id, relation: 'exclusive' });
  assert.ok(checkScheme(s).some((issue) => issue.level === 'error' && issue.focus === 'settlement-relations' && issue.text.includes('关系不一致')));
  s.settlement.relations.pop();
  assert.ok(!checkScheme(s).some((issue) => issue.focus === 'settlement-relations'));
});

test('时间限定日期与统计期间不重叠时提示', () => {
  const s = scheme('S-HB-01');
  const fyp = s.measures.find((m) => m.id === 'FYP')!;
  const uw = fyp.filters.find((c) => c.field.kind === 'dimension' && c.field.dimensionId === 'D04-08')!;
  uw.value = ['2025-06-01', '2025-06-03'];
  assert.ok(checkScheme(s).some((i) => i.level === 'warn' && i.text.includes('与统计期间不重叠')));
});

test('整档适用（择高）：命中多档取最高档；区间未填时不提示重叠', () => {
  const s = scheme('S-HB-01');
  const r = s.rewards.find((x) => x.standard.mode === 'tier' && x.standard.method === 'highest' && x.standard.keys.length === 1 && x.standard.keys[0].kind === 'measure');
  if (r && r.standard.mode === 'tier') {
    r.standard.rows.push({ id: 'blank', ranges: [{ min: null, max: null, bounds: '[)' }], output: { type: 'amount', value: { kind: 'single', value: 1 } } });
    const texts = checkScheme(s).filter((i) => i.rewardId === r.id).map((i) => i.text);
    assert.ok(texts.some((t) => t.includes('请填写区间')));
    assert.ok(!texts.some((t) => t.includes('重叠')));
  }
});

test('多档试算可收起未命中并区分待判定字段、命中后缺少金额输入', () => {
  const s = scheme('S-ZJ-02');
  const r = s.rewards[0];
  const testInputs = { 'd:D04-03': '福盛世家添翼版终身寿险', 'd:NEW-02': '中信银行', 'd:D04-05': 10 };
  const trial = (inputs: Record<string, number | string | undefined>) => runTrial(r, inputs, schemeCtx(s, r), { assumeEligible: true });
  const incomplete = trial({ ...testInputs, 'd:NEW-02': undefined, 'd:D04-05': undefined });
  assert.equal(incomplete.final, null);
  const pending = trialStepGroups(incomplete.steps).filter(({ outcome }) => outcome === 'undetermined');
  assert.deepEqual(pending.map(({ steps }) => steps.length), [52]);
  assert.deepEqual(pending[0].steps[0].fieldsToCheck, ['合作银行 / 网点', '缴费年期（年数）']);
  const matchedWithoutAmount = trial(testInputs);
  assert.equal(matchedWithoutAmount.final, null);
  assert.match(matchedWithoutAmount.steps.find((step) => step.tierOutcome === 'matched')?.detail ?? '', /待补.*期交保费/);
  const complete = trial({ ...testInputs, 'm:FYP': 10000 });
  assert.equal(complete.final, 1200);
  const groups = trialStepGroups(complete.steps);
  assert.equal(groups.find(({ outcome }) => outcome === 'unmatched')?.steps.length, 51);
  assert.ok(groups[0].steps.some((step) => step.label === '第1档' && step.tierOutcome === 'matched'));
});

test('丽水按命中档位显示保费输入，参与条件和另一期间的计奖输入各自保留', () => {
  const s = scheme('S-ZJ-02');
  const r = s.rewards[0];
  const inputs = { 'd:NEW-02': '中信银行', 'd:D04-05': 10 };
  const measures = (input: Record<string, number | string>, eligibility?: typeof s.participants.eligibility) =>
    collectTrialFields(r, eligibility, undefined, s, undefined, input)
      .filter(({ ref }) => ref.kind === 'measure').map(({ key }) => key);
  assert.deepEqual(measures({}), []);
  assert.deepEqual(measures(inputs), ['m:FYP']);
  assert.deepEqual(measures({ ...inputs, 'd:D04-05': 1 }), ['m:PREM']);
  r.period = { mode: 'fixed', start: '2026-01-01', end: '2026-01-10' };
  const eligibility = { id: 'fyp', logic: 'and' as const,
    items: [{ id: 'threshold', field: { kind: 'measure' as const, measureId: 'FYP' }, op: 'gte' as const, value: 60 }] };
  assert.deepEqual(measures({}, eligibility), ['eligibility:m:FYP']);
  assert.deepEqual(measures(inputs, eligibility), ['eligibility:m:FYP', 'm:FYP']);
  assert.deepEqual(measures({ ...inputs, 'd:D04-05': 1 }, eligibility), ['eligibility:m:FYP', 'm:PREM']);
});

test('湖北首爆样例：档位、豁免与调节系数', () => {
  const a = scheme('S-HB-01'); const ra = a.rewards[0], ca = schemeCtx(a, ra);
  const o = { assumeEligible: true };
  const ex = { 'm:PRE1': 0, 'm:PRE2': 0, 'd:D05-03': '2020-01-01', 'd:D05-07': '2020-06-01' };
  assert.equal(runTrial(ra, { ...ex, 'm:FYP': 60000 }, ca, o).final, 1000);
  assert.equal(runTrial(ra, { ...ex, 'm:FYP': 300000 }, ca, o).final, 12000);
  assert.equal(runTrial(ra, { ...ex, 'm:FYP': 300000, 'm:PRE2': 100000 }, ca, o).final, 30000);
  assert.equal(runTrial(ra, { ...ex, 'm:FYP': 1000000, 'd:D05-03': '2025-12-05' }, ca, o).final, 120000);
  assert.equal(runTrial(ra, { ...ex, 'm:FYP': 300000, 'd:D05-03': '2025-10-15', 'd:D05-07': '2025-11-30' }, ca, o).final, 30000);
  const b = scheme('S-HB-02'); const rb = b.rewards[0], cb = schemeCtx(b, rb);
  assert.equal(runTrial(rb, { 'm:PPREM': 99999 }, cb, o).final, 0);
  assert.equal(runTrial(rb, { 'm:PPREM': 100000 }, cb, o).final, 666);
  assert.equal(runTrial(rb, { 'm:PPREM': 1000000 }, cb, o).final, 18888);
  assert.equal(runTrial(rb, { 'm:PPREM': 10000000 }, cb, o).final, 199999);
  const c = scheme('S-HB-04'); const rc = c.rewards[0], cc = schemeCtx(c, rc);
  assert.equal(runTrial(rc, { 'm:N5W': 400, 'm:ACH': 90 }, cc, o).final, 200000);
  assert.equal(runTrial(rc, { 'm:N5W': 400, 'm:ACH': 85 }, cc, o).final, 160000);
  assert.equal(runTrial(rc, { 'm:N5W': 220, 'm:ACH': 55 }, cc, o).final, 0);
});

test('单价奖励按对象截取计价数量，支持零、无上限与未填写上限', () => {
  const s = scheme('S-HB-01');
  const r = s.rewards[0];
  r.eligibility = [];
  r.controls = [];
  const output = {
    type: 'unitPrice' as const,
    qty: { kind: 'measure' as const, measureId: 'FYP' },
    value: { kind: 'single' as const, value: 500 },
    maxQuantity: 2 as number | null | undefined,
  };
  r.standard = { mode: 'fixed', output };
  const trial = (quantity: number) => runTrial(r, { 'm:FYP': quantity }, schemeCtx(s, r), { assumeEligible: true }).final;
  assert.equal(trial(1), 500);
  assert.equal(trial(3), 1000);
  output.maxQuantity = 0;
  assert.equal(trial(3), 0);
  output.maxQuantity = null;
  assert.equal(trial(3), null);
  assert.ok(checkScheme(s).some((issue) => issue.level === 'error' && issue.text.includes('计价数量上限')));
  delete output.maxQuantity;
  assert.equal(trial(3), 1500);
});


test('分公司领取时可以单独限定纳入统计的下辖试点机构', () => {
  const s = scheme('S-HB-11');
  s.participants.objectType = 'org';
  s.participants.orgLevel = '分公司';
  s.participants.population = { mode: 'rule' };
  const id = addScope(s, 'subOrg');
  const scope = s.participants.scopes.find((x) => x.id === id)!;
  assert.ok(checkScheme(s).some((x) => x.level === 'error' && x.text.includes('为下辖机构选择层级')));
  scope.memberListName = '四级机构试点名单';
  assert.ok(!checkScheme(s).some((x) => x.level === 'error' && x.text.includes('为下辖机构选择层级')));
  assert.ok(checkScheme(s).some((x) => x.level === 'warn' && x.text.includes('兑现前需提供名单')));
  assert.equal(scopeLabelFor({ scopeId: id }, s), '下辖机构（名单：四级机构试点名单）');
  assert.equal(s.participants.population.mode, 'rule');
  scope.level = '分公司';
  assert.ok(checkScheme(s).some((x) => x.level === 'error' && x.text.includes('层级与奖励对象不匹配')));
});

test('参加门槛允许填入零，并拦截未填写的默认门槛', () => {
  const s = scheme('S-HB-11');
  s.participants.eligibility.items = [attendanceSplit(s, null, null)];
  assert.ok(checkScheme(s).some((x) => x.level === 'error' && x.focus === 'participants-thresholds'));
  s.participants.eligibility.items = [attendanceSplit(s, 0, 0)];
  assert.ok(!checkScheme(s).some((x) => x.level === 'error' && x.focus === 'participants-thresholds'));
});


test('排除主管本人可与同一归集关系的原口径并存', () => {
  const s = scheme('S-ZJ-12');
  const existing = s.participants.scopes.find((x) => x.id === 'directGroup')!;
  existing.excludeSelf = true;
  assert.equal(scopeLabelFor({ scopeId: existing.id }, s), '直辖组 · 不含主管本人');
  const originalId = addScope(s, 'directGroup');
  assert.notEqual(originalId, existing.id);
  assert.equal(scopeLabelFor({ scopeId: originalId }, s), '直辖组');
  assert.ok(!checkScheme(s).some((x) => x.text.includes('重复登记')));
});

test('活动归属网点可用于按场计奖，缺少活动上下文时予以拦截', () => {
  const s = scheme('S-ZJ-01');
  const scopeId = addScope(s, 'eventOutlet');
  const metric = s.measures.find((m) => m.id === 'BRPREM')!;
  metric.scopeId = scopeId;
  assert.equal(scopeLabelFor(metric, s), '本场活动归属网点');
  assert.ok(checkScheme(s).some((x) => x.level === 'warn' && x.text.includes('活动记录的归属网点编码')));
  assert.ok(!checkScheme(s).some((x) => x.level === 'error' && x.text.includes('须在按场次计算')));
  s.rewards[0].standard = { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: 200 } } };
  assert.ok(checkScheme(s).some((x) => x.level === 'error' && x.text.includes('须在按场次计算')));
  s.rewards[0].calculationGrain = 'event';
  assert.ok(!checkScheme(s).some((x) => x.level === 'error' && x.text.includes('须在按场次计算')));
  s.participants.eligibility.items.push({ id: 'bad-scope-usage', field: { kind: 'measure', measureId: metric.id }, op: 'gt', value: 0 });
  assert.ok(checkScheme(s).some((x) => x.level === 'error' && x.text.includes('须在按场次计算') && x.text.includes('参与条件')));
});


test('互斥对象未被系统收录时，可登记原文名称并保留人工核对提示', () => {
  const s = scheme('S-ZJ-12');
  s.settlement.crossSchemePolicy = 'specified';
  s.settlement.crossScheme = [{ schemeName: '', relation: 'exclusive' }];
  assert.ok(checkScheme(s).some((x) => x.level === 'error' && x.text.includes('填写外部方案名称')));
  s.settlement.crossScheme[0].schemeName = '外部历史方案';
  assert.ok(!checkScheme(s).some((x) => x.level === 'error' && x.path === 'settlement.crossScheme'));
  assert.ok(checkScheme(s).some((x) => x.level === 'warn' && x.text.includes('需人工核对兑现历史')));
});


test('生态权益客户活动：按档位场数与定额复核历史兑现和预算上界', () => {
  const s = scheme('S-ZJ-01');
  const r = s.rewards[0];
  r.calculationGrain = 'event';
  r.controls = [];
  r.eligibility = [];
  r.standard = {
    mode: 'tier', method: 'highest', keys: [{ kind: 'dimension', dimensionId: 'NEW-06' }],
    rows: [
      { lower: 5, upper: 10, amount: 200 },
      { lower: 10, upper: 20, amount: 400 },
      { lower: 20, upper: 30, amount: 600 },
      { lower: 30, upper: null, amount: 800 },
    ].map(({lower, upper, amount}, index) => ({
      id: `tier-${index}`, ranges: [{ min: lower, max: upper, bounds: '[)' }],
      output: { type: 'amount', value: { kind: 'single', value: amount } }, recordLimit: 20,
    })),
  };
  s.basic.budgetAmount = 40000;
  const needsOverflow = () => checkScheme(s).some(issue => issue.level === 'error' && issue.text.includes('请选择预算超出时的处理方式'));
  const earned = [5, 10, 20, 30].map((count) => runTrial(r, { 'd:NEW-06': count }, schemeCtx(s, r), { assumeEligible: true }).final);
  assert.deepEqual(earned, [200, 400, 600, 800]);
  assert.equal([9, 6, 3, 1].reduce((sum, count, i) => sum + count * (earned[i] ?? 0), 0), 6800);
  assert.equal(cappedTierTotal(s), 40000);
  assert.ok(!needsOverflow());
  r.standard.rows[0].recordLimit = 21;
  assert.ok(needsOverflow());
  r.standard.rows[0].recordLimit = 20;
  r.controls.push({ id: 'adjust', type: 'coefficient', label: '调节', value: 1.2 });
  assert.equal(cappedTierTotal(s), undefined);
  assert.ok(needsOverflow());
  r.controls = [];
  r.calculationGrain = 'object';
  assert.ok(checkScheme(s).some(issue => issue.level === 'error' && issue.text.includes('档位数量上限适用于逐明细')));
});

test('分类推荐跟随子类变化，手选与历史预算科目保留', () => {
  const b = scheme('S-HB-01').basic;
  b.budgetSubject = null;
  setSchemeCategory(b, 'ZD', 'ZD-02');
  assert.equal(b.budgetSubject, '12600010 新增组织发展');
  setSchemeCategory(b, 'ZD', 'ZD-03');
  assert.equal(b.budgetSubject, '12600030 内部晋升组织发展');
  // 手工选择的值即使恰好等于原分类的推荐值，仍须保留。
  delete b.budgetSubjectFollowsCategory;
  setSchemeCategory(b, 'ZD', 'ZD-02');
  assert.equal(b.budgetSubject, '12600030 内部晋升组织发展');
  const legacy = structuredClone(b);
  legacy.budgetSubject = '历史科目';
  setSchemeCategory(legacy, 'BD', 'BD-01');
  assert.equal(legacy.budgetSubject, '历史科目');
});

test('分机构标准在摘要保留填写进度，在方案说明区分专属取值、空值及其他机构默认值', () => {
  const s = scheme('S-HB-01');
  const rule = s.rewards[0];
  rule.standard = { mode: 'fixed', output: { type: 'amount', value: {
    kind: 'byOrg', rows: [{ orgId: 'HB-01', value: 0 }, { orgId: 'HB-02', value: null }], defaultValue: 20000,
  } } };
  assert.doesNotMatch(standardText(rule.standard, schemeCtx(s, rule))[0], /其他机构默认值/);
  const word = schemeReviewDocument(s, [], { readonly: false });
  assert.match(word, /武汉[^；]*：0元；襄阳[^；]*：未填写；其他机构默认值：2万元/);
});

test('组发参会奖励保留统计期间；单独录入的归属日期仍反映在同一奖励说明', () => {
  const s = structuredClone(hb2607Schemes.find(item => item.id === 'S-HB-45')!);
  const timing = () => rewardNarrative(s.rewards[0], s)[0].lines.join(' ');
  assert.match(timing(), /统计期间：方案期间/);
  assert.doesNotMatch(timing(), /业绩归属日期/);
  s.measures[0].filters.push({ id: 'basis', field: { kind: 'dimension', dimensionId: 'D04-27' }, op: 'eq', value: '节点日' });
  assert.match(timing(), /业绩归属日期：节点日/);
});

test('导出说明逐条保留检查页的数据准备和待明确事项，计入原分级', () => {
  const s = scheme('S-HB-01');
  const word = schemeReviewDocument(s, [
    { level: 'error', section: 'participants', focus: ISSUE_FOCUS.dataPreparation, text: '请核对复制的名单' },
    { level: 'info', section: 'basic', text: '待明确：年龄口径' },
  ], { readonly: false });
  assert.match(word, /必须处理（1 项）<\/h3><ul><li>数据准备 · 请核对复制的名单/);
  assert.match(word, /提示（1 项）<\/h3><ul><li>基本信息 · 待明确：年龄口径/);
});

test('营业组计入条件按组计算业绩、逐人判定人数，并能保存为同口径指标', () => {
  const w = buildSeed();
  addHubeiJuneReviewDrafts(w, '2026-12-01 12:00');
  const s = w.schemes.find(x => x.id === 'S-REVIEW-HB-JUNE-GROUPS')!;
  const r = s.rewards.find(x => x.id === 'groups')!;
  const output = s.measures.find(x => x.id === 'GROUPS')!;
  const old = inheritedGroupRule(r, output)!;
  const spec = structuredClone(r.recordProcessing!);
  assert.equal(old.leaderPolicy, 'include');
  assert.equal(old.rows[0].field.measureId,'XIN');
  assert.equal(old.rows[0].value,3);
  const fyp = referBase(s, 'IDX-01'), fyc = referBase(s,'IDX-05');
  const rule: GroupInclusion = { ...old, rows: [
    { id:'g',level:'group',field:{kind:'measure',measureId:fyp},op:'>',value:100000 },
    { id:'p',level:'people',field:{kind:'measure',measureId:fyc},op:'≥',value:3000,peopleOp:'≥',peopleValue:3 },
  ] };
  assert.deepEqual(groupProblems(rule,s),[]);
  setGroupRule(r,output,rule);
  assert.equal(r.recordProcessing!.listName,spec.listName);
  assert.equal(r.recordProcessing!.sourceName,spec.sourceName);
  assert.deepEqual(r.recordProcessing!.steps,[]);
  assert.ok(!checkScheme(s).some(i=>i.level==='error' && i.path?.endsWith('.recordProcessing')));
  assert.ok(dataAvailability(s).inputs.some(input=>input.name===spec.listName));
  assert.match(schemeReviewDocument(s,[],{readonly:true}),/首年期交保费\] &gt; 100000 且 人数\(\[FYC\] ≥ 3000\) ≥ 3/);
  const ctx = { w,user:USERS.find(x=>x.id==='u-hb-1')!,now:'2026-12-01 12:00' };
  const id = saveGroupIndicator(ctx,s,rule,'组业绩及达标人数组数');
  const saved = w.lc.indicators.find(ci=>ci.id===id)!;
  assert.match(saved.def.source.formula!,/组数\(\[首年期交保费\] > 100000 且 人数\(\[FYC\] ≥ 3000\) ≥ 3\)/);
  assert.equal(saved.def.source.groupScope?.leaderPolicy,'include');
  const referred = referIndicator(s,saved,w.lc.indicators);
  assert.equal(s.measures.find(x=>x.id===referred)?.source.formula, saved.def.source.formula);
  assert.match(groupFormula({...rule,logic:'or'},row=>row.field.measureId),/ 或 /);
  assert.ok(groupProblems({...rule,rows:[{...rule.rows[1],peopleValue:null}]},s).length);
  r.recordProcessing!.steps = [{id:'before',kind:'exclude',key:'人员编号',listName:'排除清单'},...spec.steps];
  assert.equal(inheritedGroupRule(r,output),undefined);
});

test('中支奖励以跨月保费计价，按二月目标的未舍入达成率分档，分档后才取系数精度', async () => {
  const { addHubeiFebBusiness } = await import('@/mock/hubeiFebBusiness');
  const world = buildSeed();
  addHubeiFebBusiness(world, '2026-12-01');
  addHubeiFebBusiness(world, '2026-12-01');
  const drafts = world.schemes.filter(s => s.id.startsWith('S-HB-2602-'));
  assert.equal(drafts.length, 7);
  assert.ok(drafts.every(s => s.status === 'draft'));
  const s = drafts.find(s => s.id.endsWith('-LONG'))!;
  const r = s.rewards[0];
  const ctx = {scheme:s, measures:s.measures, reward:r};
  const calculate = (feb:number, orgId?:string) => runTrial(r, {'m:BASE':10000000,'m:FEB':feb}, ctx, {orgId}).final;
  for (const [actual, expected] of [[5631999,0],[5632000,80000],[6688000,95000],[7039999,100000],[7040000,120000],[8000000,120000]]) {
    assert.equal(calculate(actual,'HB-01'),expected);
  }
  assert.equal(calculate(3800000,'HB-02'),120000);
  assert.equal(calculate(6688000),null);
  assert.equal(calculate(6688000,'HQ'),null);
  assert.match(rewardNarrative(r,s).find(section => section.title === '奖励标准')!.lines[0], /1% × 2月十年期保费达成系数/);
  const factor = r.controls[0];
  assert.ok(factor.type === 'coefficient' && factor.table);
  assert.deepEqual(r.rateSource,{mode:'multiply',tableId:factor.id});
  r.rateSource = {mode:'direct',tableId:factor.id};
  assert.equal(calculate(6688000,'HB-01'),9500000);
  r.rateSource.tableId='missing';
  assert.equal(calculate(6688000,'HB-01'),null);
  delete r.rateSource;
  assert.equal(calculate(6688000,'HB-01'),100000);
  r.rateSource = {mode:'multiply',tableId:factor.id};
  r.extraParts = [{id:'extra',label:'另加定额',standard:{mode:'fixed',output:{type:'amount',value:{kind:'single',value:100}}}}];
  assert.equal(calculate(6688000,'HB-01'),95100);
  delete r.extraParts;
  factor.table.splice(1,1);
  assert.equal(calculate(6688000,'HB-01'),null);
  factor.table = [];
  assert.equal(calculate(6688000,'HB-01'),null);
  assert.ok(checkScheme(s).some(issue => issue.text.includes('请填写系数表') && issue.focus === ISSUE_FOCUS.rewardControl));
});

test('河北银代持续奖励按自然季度逐月核对，年度有两条路径，IDA按年度核定等级', () => {
  const world = buildSeed();
  addHebeiBankDrafts(world, '2026-12-03 12:00');
  addHebeiBankDrafts(world, '2026-12-03 12:01');
  const master = world.lc.masters.find(m => m.id === 'M-HEBEI-BANK-2026')!;
  assert.deepEqual(master.rules?.carrier.productScope?.map(c => c.op), ['isTrue', 'isTrue']);
  const cases = world.schemes.filter(s => s.id.startsWith('S-HEBEI-BANK-'));
  assert.equal(cases.length, 3);
  assert.ok(cases.every(s => s.status === 'draft' && s.participants.population?.exampleMembers?.length === 3));
  for (const [s, monthly, yearly, quarterAward, yearAward] of [
    [cases[0], 100000, 5000000, 1000, 8000],
    [cases[1], 200000, 10000000, 2000, 20000],
  ] as const) {
    const [quarter, year] = s.rewards;
    const inputs = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['m:month-' + (i + 1), monthly]));
    inputs['m:annual'] = monthly * 12;
    const evaluate = (r: typeof quarter) => runTrial(r, inputs, schemeCtx(s, r), { assumeEligible: true }).final;
    assert.equal(evaluate(quarter), 4 * quarterAward);
    assert.equal(evaluate(year), yearAward);
    inputs['m:month-2'] -= 1;
    assert.equal(evaluate(quarter), 3 * quarterAward);
    assert.equal(evaluate(year), 0);
    inputs['m:annual'] = yearly;
    assert.equal(evaluate(year), yearAward);
    assert.equal(s.settlement.relations[0].relation, 'highest');
  }
  const ida = cases[2], award = ida.rewards[0];
  for (const [approvedLevel, expected] of [['铜龙', 6600], ['银龙', 8800], ['金龙及以上', 9900]] as const) {
    assert.equal(runTrial(award, {}, schemeCtx(ida, award), { assumeEligible: true, approvedLevel }).final, expected);
  }
});

test('河北一季度按机构原平台起算，个人目标与平台界线独立，跨两档只提取对应差额', () => {
  const w = buildSeed();
  addHebeiQuarterBank(w, '2026-12-03 15:00');
  const org = w.schemes.find(s => s.id === 'S-HEBEI-BANK-Q1-ORG')!;
  const r = org.rewards[0];
  const calc = (orgId: string, wan: number) => runTrial(r, { 'm:single-premium': wan * 1e4 }, schemeCtx(org,r), { orgId, assumeEligible: true }).final;
  assert.equal(calc('HE-HS',599.99),0);
  assert.equal(calc('HE-HS',600),36000);
  assert.equal(calc('HE-HS',1000),60000);
  assert.equal(calc('HE-HS',1200),76000);
  assert.equal(calc('HE-HS',2000),140000);
  assert.equal(calc('HE-HS',2200),160000);
  assert.equal(calc('HE-XT',1000),100000);
  assert.equal(calc('HE-BD',1050),0);
  assert.equal(calc('HE-BD',1100),88000);
  assert.equal(calc('HE-SJZ',2050),0);
  assert.equal(calc('HE-SJZ',2100),210000);
  assert.equal(calc('未列入机构',2200),null);
  const def = w.lc.indicators.find(ci=>ci.name==='百万期交网点数')!.def;
  const analyzed = analyzeFormula(def.source.formula!, name=>({name,id:'IDX-01',kind:'base',depth:0,unit:'元'}));
  assert.equal(analyzed.ok,true);
  const outletVals = { a:{'|首年期交保费':600000}, b:{'|首年期交保费':650000}, c:{'|首年期交保费':1000000} };
  assert.equal(evalFormula(analyzed,{top:{},persons:[],groupVals:{},outletVals},()=> '元')?.value,1);
  const manager = w.schemes.find(s=>s.id==='S-HEBEI-BANK-Q1-MANAGER')!;
  assert.equal(manager.rewards[0].recordProcessing?.steps[0].kind,'exclude');
  const outlet = w.schemes.find(s=>s.id==='S-HEBEI-BANK-Q1-OUTLET')!;
  assert.equal(outlet.settlement.crossSchemePolicy,'specified');
  assert.equal(outlet.settlement.crossScheme[0].schemeName,'月度期交大单件数奖励');
  assert.equal(outlet.settlement.crossScheme[0].relation,'both');
});

test('河北分机构参数的默认值、专属值、待填、零在试算与检查一致', async () => {
  const { missingOrgParameters, resolveOrgParameter } = await import('@/utils/orgParameter');
  const world = buildSeed();
  addHebeiQuarterBank(world, '2026-12-03 10:00');
  const s = world.schemes.find(item => item.id === 'S-HEBEI-BANK-Q1-ORG')!;
  const reward = s.rewards[0], standard = reward.standard;
  assert.equal(standard.mode, 'tier');
  if (standard.mode !== 'tier') return;
  const output = standard.rows[0].output;
  if (output.type !== 'rate' || output.value.kind !== 'byOrg') assert.fail('预置案例须按机构设率');
  const p = output.value, row = p.rows.find(x => x.orgId === 'HE-HS')!;
  const trial = () => runTrial(reward, { 'm:single-premium': 22000000 }, schemeCtx(s,reward), { orgId:'HE-HS', assumeEligible:true }).final;
  assert.deepEqual(resolveOrgParameter(p,'HE-HS'), {inherited:true,value:0.006});
  assert.equal(trial(),160000);
  delete row.mode;
  assert.equal(missingOrgParameters(p)?.includes('衡水'), true);
  assert.equal(trial(),null);
  assert.ok(checkScheme(s).some(i => i.level === 'error' && i.text.includes('衡水') && i.text.includes('专属值')));
  row.value = 0;
  assert.equal(trial(),100000);
  row.value = 0.007;
  assert.equal(trial(),170000);
  row.mode = 'default';
  p.defaultValue = 0.005;
  assert.equal(trial(),150000);
  delete p.defaultValue;
  assert.equal(trial(),null);
});

test('业绩认定按本期间并集计入，犹豫期采用公司日历，缺数留待核对', async () => {
  const { checkPolicyDateRecord, workdayCutoff } = await import('@/utils/policyDates');
  const { hebeiPolicy } = await import('@/mock/hebeiPolicyReview');
  const rule = hebeiPolicy();
  rule.coolingCutoff!.days = 2;
  const q = { start:'2026-01-01', end:'2026-03-31' };
  const calendar = new Map([['2026-04-01',true],['2026-04-02',false],['2026-04-03',false],['2026-04-04',true]]);
  assert.equal(workdayCutoff(q.end,2,calendar),'2026-04-04');
  const evaluate = (issued:string, effective:string, coolingEnd:string, object:'person'|'org'='person') =>
    checkPolicyDateRecord(rule,{dates:{'承保日':issued,'生效日':effective},coolingEnd},q,object,q.end,calendar);
  assert.equal(evaluate('2025-12-31','2026-01-03','2026-04-04').included,true);
  assert.match(evaluate('2026-01-02','2026-01-03','2026-04-04').reason,/同单计入一次/);
  assert.equal(evaluate('2025-12-31','2026-01-04','2026-04-04').included,false);
  assert.equal(evaluate('2026-02-01','2026-02-02','2026-04-05').included,false);
  assert.equal(evaluate('2026-02-01','2026-02-02','2026-04-05','org').included,true);
  assert.equal(checkPolicyDateRecord(rule,{dates:{'承保日':'2026-02-01','生效日':'2026-01-02'}},
    {start:q.start,end:'2026-01-31'},'org',q.end,calendar,undefined,q.start).included,null);
  calendar.delete('2026-04-02');
  assert.equal(evaluate('2026-01-02','2026-01-03','2026-04-01').included,null);
});

test('河北草稿升级限定预置案例、适用对象和预算，不覆盖手工改写与已报送配置', async () => {
  const { upgradeHebeiPolicyDrafts } = await import('@/mock/hebeiPolicyReview');
  const { syncWorld } = await import('@/utils/masterRules');
  const world = buildSeed();
  addHebeiQuarterBank(world,'2026-12-03 10:00');
  addHebeiBankDrafts(world,'2026-12-03 10:00');
  const m = world.lc.masters.find(item=>item.id === 'M-HEBEI-BANK-Q1-2026')!;
  const annual = world.lc.masters.find(item=>item.id === 'M-HEBEI-BANK-2026')!;
  m.rules!.carrier.policy = {basis:'承保日'};
  delete m.sharedBudgets;
  annual.rules!.carrier.policy = {basis:'承保日',dates:[{id:'operator',field:{kind:'dimension',dimensionId:'D04-21'},op:'lte',value:'2026-12-20'}]};
  const personalCopy = structuredClone(m);
  personalCopy.id = 'M-OPERATOR-OTHER';
  personalCopy.name += '（模拟配置）';
  world.lc.masters.push(personalCopy);
  const old = JSON.stringify(personalCopy);
  const oldAnnual = JSON.stringify(annual.rules);
  upgradeHebeiPolicyDrafts(world);
  assert.equal(JSON.stringify(annual.rules),oldAnnual);
  assert.equal(JSON.stringify(personalCopy),old);
  const once = JSON.stringify(world);
  upgradeHebeiPolicyDrafts(world);
  assert.equal(JSON.stringify(world),once);
  const next = syncWorld(world);
  const org = next.schemes.find(s=>s.id === 'S-HEBEI-BANK-Q1-ORG')!;
  const person = next.schemes.find(s=>s.id === 'S-HEBEI-BANK-Q1-MANAGER')!;
  assert.equal(person.policy?.additionalDateWindow?.end,'2026-01-03');
  assert.equal(person.policy?.coolingCutoff?.inheritedEnd,m.periodEnd);
  assert.equal(person.basic.sharedBudget?.amount,300000);
  assert.equal(org.basic.sharedBudget,undefined);
  assert.equal(org.basic.budgetAmount,1000000);
  assert.ok(dataAvailability(person).inputs.some(x=>x.key === 'policy-workday-calendar'));
  assert.ok(!dataAvailability(org).inputs.some(x=>x.key === 'policy-workday-calendar'));
  const submitted = structuredClone(world);
  const submittedMaster = submitted.lc.masters.find(a=>a.id===m.id)!;
  submittedMaster.rules!.carrier.policy = {basis:'承保日'};
  submitted.schemes.find(a=>a.id===person.id)!.status='reviewing';
  upgradeHebeiPolicyDrafts(submitted);
  assert.equal(submittedMaster.rules!.carrier.policy.additionalDateWindow,undefined);
});

test('财富可独立登记或作为银保业务条线，归口依据、用户权限与预算分别校验', async () => {
  const { channelRouting, planChannelLabel } = await import('@/utils/channelRouting');
  const { createMaster, attachScheme, submitInitiation, masterInfoBaseline, updateMasterInfo } = await import('@/utils/engine');
  const { canOperate, findPool } = await import('@/utils/lc');
  const { syncWorld } = await import('@/utils/masterRules');
  const { blankScheme } = await import('@/utils/blank');
  const { CHANNELS } = await import('@/utils/labels');
  const w = buildSeed(), bank = USERS.find(u => u.id === 'u-hebei-handler')!;
  const c = {w,user:bank,now:'2026-04-01 09:00'};
  const values = {name:'财富业务草稿', orgId:bank.orgId, periodStart:'2026-04-01', periodEnd:'2026-04-30',goal:''};
  assert.ok(CHANNELS.some(i=>i.value === '财富'));
  assert.throws(()=>createMaster(c,{...values,channel:'财富'}), /岗位/);
  const id = createMaster(c,{...values,channel:'银代',channelRouting:channelRouting('银代','财富')});
  const m = w.lc.masters.find(x=>x.id===id)!;
  const sub = blankScheme('TEST-WEALTH-LINE',bank,bank.orgId,'银代');
  w.schemes.push(sub);
  attachScheme(c,sub.id,id);
  assert.equal(planChannelLabel(m),'银保 / 财富');
  assert.throws(()=>submitInitiation(c,id,[{schemeId:sub.id,amount:1}],'核验'),/预算池/);
  assert.ok(syncWorld(w).schemes.find(x=>x.id === sub.id)?.basic.channelRouting);
  updateMasterInfo(c,id,{...m,channelRouting:channelRouting('银代','财富','机构确认记录 A01')},masterInfoBaseline(m));
  assert.equal(m.channelRouting?.confirmation,'机构确认记录 A01');
  assert.equal(canOperate(bank,bank.orgId,'财富'),false);
  assert.equal(canOperate(bank,bank.orgId,'银代'),true);
  const open = USERS.find(u=>u.id === 'u-zj-1')!;
  const independent = createMaster({...c,user:open},{...values,orgId:open.orgId,channel:'财富'});
  const m2 = w.lc.masters.find(x=>x.id===independent)!;
  assert.equal(planChannelLabel(m2),'财富');
  assert.equal(m2.channelRouting?.confirmation,undefined);
  const wealthChild = blankScheme('W-ONLY',open,open.orgId,'财富');
  wealthChild.basic.periodStart='2026-04-01';
  wealthChild.basic.budgetSubject='FY';
  const pools = {pools:[{id:'only-bank',orgId:open.orgId,subject:'FY',year:2026,channel:'银代' as const}]};
  assert.equal(findPool(pools,wealthChild),undefined);
  assert.equal(findPool(pools,{...wealthChild,basic:{...wealthChild.basic,channel:'银代'}})?.id,'only-bank');
  assert.equal(channelRouting('银代'),undefined);
});


test('审批重提保留历史实办人和办理月，未办理的历史候选不增加访问范围', () => {
  const world = buildSeed();
  const doc = structuredClone(world.lc.docs.find((item) => item.orgId === 'HB' && item.type === 'initiation')!);
  const reviewer = USERS.find((u) => u.id === 'u-zj-1')!;
  doc.steps = [];
  const step = { name: '审批', userId: reviewer.id, role: reviewer.role, orgId: reviewer.orgId, status: 'rejected' as const, time: '2026-11-26 11:03' };
  doc.history = [{ round: 1, outcome: '退回', steps: [step] }];
  assert.equal(handledDoc(reviewer, doc), true);
  assert.equal(handledDoc(reviewer, doc, '2026-11'), true);
  assert.equal(handledDoc(reviewer, doc, '2026-12'), false);
  assert.equal(seeDoc(world.lc, reviewer, doc), true);
  assert.equal(onDocChain(reviewer, doc), false);
  doc.history[0].steps[0].status = 'wait';
  assert.equal(handledDoc(reviewer, doc), false);
  assert.equal(onDocChain(reviewer, doc), false);
  assert.equal(seeDoc(world.lc, reviewer, doc), false);
});

test('从基础指标添加门槛：保存、引用锁版、多条件逐人试算与渠道标准值', () => {
  const w = buildSeed();
  const ctx = { w, user: USERS.find(u => u.id === 'u-hb-1')!, now: '2026-12-07 09:00' };
  const def = { ...blankDef(), source: { indicatorId: 'B-HR-01', slices: {},
    entryGates: [{ indicatorId: 'B-CM-01', op: '≥' as const, value: 3000 },
      { indicatorId: indicators.find(i => !i.retired && i.name === '保单继续率')!.id, op: '≥' as const, value: 80 }] }, aggregate: 'countDistinct' as const, unitLabel: '人' };
  const input = { name: '试算两项达标人力', level: 'mine' as const, def };
  const id = saveIndicator(ctx, input);
  const ci = w.lc.indicators.find(i => i.id === id)!;
  const scheme = w.schemes[0];
  const ref = referIndicator(scheme, ci, w.lc.indicators);
  const m = scheme.measures.find(item => item.id === ref)!;
  const analysis = analyzeGates(m.source.entryGates!, true);
  const persons = [[2999, 80], [3000, 80], [3001, 79]].map(([fyc, pct], i) => ({
    group:'A', name:String(i), vals:{'|FYC':fyc, '|保单继续率':pct},
  }));
  assert.equal(evalFormula(analysis, { top:{}, groupVals:{}, persons }, name => name === 'FYC' ? '元' : '%')?.value, 1);
  const reverse = structuredClone(def);
  reverse.source.entryGates.reverse();
  assert.equal(defKey(reverse), defKey(def));
  assert.throws(() => saveIndicator(ctx, { ...input, name:'空门槛', def:{ ...def, source:{ ...def.source, entryGates:[{indicatorId:'B-CM-01', op:'≥', value:null}] } } }));
  def.source.entryGates[0].value = 4000;
  saveIndicator(ctx, { ...input, id });
  assert.equal(m.source.entryGates![0].value, 3000);
  assert.equal(m.ref?.version, 1);
  assert.equal(ci.version, 2);
  assert.deepEqual(['个险','收展'].map(ch => gatePresets('B-HR-01','B-CM-01',ch).find(t => t.param === 'P005')?.min), [3500,800]);
  assert.ok(!gatePresets('B-HR-01','B-PR-02','个险').some(t => t.param === 'P004'));
});


test('自定义指标去重：保存、引用、修订和复合指标按引用版本查看去重规则', () => {
  const w = buildSeed();
  const ctx = { w, user: USERS.find(u => u.id === 'u-hb-1')!, now: '2026-12-07 09:10' };
  const rule = { key: '同一客户', scope: 'perObject' as const, keep: 'last' as const };
  const def = { ...blankDef(), source: { indicatorId: 'B-PR-02', slices: {} }, unitLabel: '元', dedupeRule: rule };
  const input = { name: '按客户取最晚保费', level: 'mine' as const, def };
  assert.throws(() => saveIndicator(ctx, { ...input, def: { ...def, dedupeRule: { ...rule, key: ' ' } } }), /去重对象/);
  const id = saveIndicator(ctx, input);
  const lib = w.lc.indicators;
  const ci = lib.find(item => item.id === id)!;
  const wording = '每个统计对象内，同一客户只计 1 次，保留最晚一条';
  assert.equal(ci.def.dedupe, wording);
  const scheme = w.schemes[0];
  const ref = referIndicator(scheme, ci, lib);
  const measure = scheme.measures.find(item => item.id === ref)!;
  assert.deepEqual(measure.dedupeRule, rule);
  const composite = blankComposite();
  composite.source.formula = `[${input.name}] × 2`;
  const comboId = saveIndicator(ctx, { name: '两倍客户保费', level: 'mine', def: composite });
  saveIndicator(ctx, { ...input, id, def: { ...def, dedupeRule: { ...rule, keep: 'max' } } });
  assert.equal(ci.version, 2);
  assert.equal(measure.dedupe, wording);
  assert.equal(measure.ref?.version, 1);
  const savedCombo = lib.find(item => item.id === comboId)!;
  assert.equal(defLines(savedCombo.def, lib).find(row => row.label === '组成指标去重')?.text, `${input.name}：${wording}`);
});

test('人员门槛先按保单条件折算 FYC 再计人数，引用保留版本和折算次序', () => {
  const w = buildSeed();
  const ctx = { w, user: USERS.find(u => u.id === 'u-hb-1')!, now: '2026-12-07 10:00' };
  const health = { id: 'health', field: { kind: 'dimension' as const, dimensionId: 'D04-06' }, op: 'in' as const, value: ['健康险'] };
  const main = { ...health, id: 'main', field: { ...health.field, dimensionId: 'D04-28' }, value: ['主险'] };
  const gate = { indicatorId: 'B-CM-01', op: '≥' as const, value: 3000, conversions: [{ condition: [health, main], factor: .7, label: '' }] };
  const def = { ...blankDef(), source: { indicatorId: 'B-HR-01', slices: {}, entryGates: [gate] }, aggregate: 'countDistinct' as const, unitLabel: '人' };
  const input = { name: '按折算后FYC达标人力', level: 'mine' as const, def };
  const id = saveIndicator(ctx, input);
  const ci = w.lc.indicators.find(i => i.id === id)!;
  const scheme = w.schemes[0];
  const ref = referIndicator(scheme, ci, w.lc.indicators);
  const measure = scheme.measures.find(x => x.id === ref)!;
  const a = analyzeGates(measure.source.entryGates!, true);
  assert.equal(a.ok, true);
  const [healthMain, other] = a.vars.person;
  const persons = [199, 200].map((amount, i) => ({ name: String(i), group: 'A', vals: { [healthMain.key]: 4000, [other.key]: amount } }));
  assert.equal(evalFormula(a, { top: {}, groupVals: {}, persons }, () => '元')?.value, 1);
  assert.match(defLines(ci.def).find(row => row.label === '计入门槛')!.text, /健康险.*主险.*70%.*其余按100%计入/);
  const altered = structuredClone(def);
  altered.source.entryGates[0].conversions[0].factor = .8;
  assert.notEqual(defKey(altered), defKey(def));
  saveIndicator(ctx, { ...input, id, def: altered });
  assert.equal(measure.source.entryGates![0].conversions![0].factor, .7);
  assert.equal(measure.ref!.version, 1);
  const broken = structuredClone(altered);
  broken.source.entryGates[0].conversions[0].condition[0].value = [];
  assert.throws(() => saveIndicator(ctx, { ...input, id, def: broken }), /折算条件/);
});


test('名额按选定维度独立排队，同一批明细可按中支、营业区、营业组或网点核定', () => {
  const members = [
    { objectId: '甲', groups: { 'level:中支': 'C', 'level:营业区': 'D', 'level:营业组': 'G1', 'field:outletId': 'A' }, order: 2 },
    { objectId: '乙', groups: { 'level:中支': 'C', 'level:营业区': 'D', 'level:营业组': 'G2', 'field:outletId': 'A' }, order: 1 },
    { objectId: '丙', groups: { 'level:中支': 'C', 'level:营业区': 'E', 'level:营业组': 'G1', 'field:outletId': 'B' }, order: 3 },
  ];
  const base: Quota = { id: 'q', type: 'quota', order: 'firstCome', total: 1 };
  assert.equal(groupedQuotaProblem(base), undefined);
  const rule = (dimension: string): Quota => ({ ...base, groupBy: { dimension, limit: 1 } });
  for (const dimension of Object.keys(members[0].groups)) {
    assert.ok(quotaDimensions().some(category => category.options.some(option => option.value === dimension)));
  }
  assert.deepEqual(trialGroupQuota(rule('level:中支'), members), ['超出名额', '入围', '超出名额']);
  assert.deepEqual(trialGroupQuota(rule('level:营业区'), members), ['超出名额', '入围', '入围']);
  assert.deepEqual(trialGroupQuota(rule('level:营业组'), members), ['入围', '入围', '超出名额']);
  assert.deepEqual(trialGroupQuota(rule('field:outletId'), members), ['超出名额', '入围', '入围']);
  const tied = members.map(row => ({ ...row, order: 1 }));
  assert.deepEqual(trialGroupQuota(rule('field:outletId'), tied), ['同序待核定', '同序待核定', '入围']);
  assert.throws(() => trialGroupQuota(rule('level:中支'), [{ ...members[0], groups: {} }]), /分组编号/);
  assert.throws(() => trialGroupQuota(rule('level:中支'), [members[0], members[0]]), /只填一次/);
  assert.match(groupedQuotaProblem(rule('不存在'))!, /统计维度/);
  const ranked: Quota = { ...rule('field:outletId'), order: 'rank' };
  assert.equal(quotaOrderBasis(ranked), '业绩排名');
  assert.deepEqual(trialGroupQuota(ranked, members), ['超出名额', '入围', '入围']);
  ranked.groupBy!.orderBasis = '按网点期交保费排名';
  ranked.verification = { orderBasis: '', listName: '网点入围名单', tieBreak: '' };
  assert.equal(quotaOrderBasis(ranked), '按网点期交保费排名');
  ranked.verification.orderBasis = '按网点价值保费排名';
  assert.equal(quotaOrderBasis(ranked), '按网点价值保费排名');
});
