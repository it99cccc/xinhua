import { appliesCutoff } from './policyDates';
import { usesResultList } from './recordProcessing';
import { dimensions } from '@/mock/library';
import { isGroup, type Condition, type ConditionGroup, type DataStatus, type FieldRef, type Measure, type Output, type Scheme, type Standard } from '@/types/scheme';
import { DATA_STATUS, ISSUE_FOCUS, dimDisplayName } from './labels';
import { objectFilters, objectThresholds, scopeName } from './fixedRules';
import { isObjectTotalControl, isOrganizationPayoutControl, measureName, periodText, quotaListLabel } from './describe';
import { calculationMeasures, measureIdsIn, measuresWithDependencies, targetMeasures } from './measureUsage';
import { formulaFields, usesBase } from './formula';

interface ExternalInput {
  key: string;
  kind: string;
  name: string;
  section: 'participants' | 'rewards' | 'settlement';
  location: string;
  focus: string;
  rewardId?: string;
  scopeId?: string;
  copiedPending?: boolean;
  copiedRecheck?: boolean;
  copySignature?: string;
  recordProcessing?: boolean;
  scopeDetails?: { label: string; text: string }[];
  scopeUses?: string[];
  settlementArrangementId?: string;
  rankListScope?: unknown;
}

export const copiedListKey = (input: Pick<ExternalInput, 'section' | 'focus' | 'key'>) =>
  `copiedList.${input.section}.${input.focus}.${input.key}`;

export const recipientListInput = (arrangementId: string) => ({
  section: 'settlement' as const, focus: `recipient-arrangement-${arrangementId}`,
  key: arrangementId, settlementArrangementId: arrangementId,
});

const populationListRef = { key: 'population', section: 'participants', focus: ISSUE_FOCUS.participantsRoster } as const;

const scopeListRef = (scopeId: string, kind: 'attribution' | 'coverage') => ({
  key: kind === 'attribution' ? `${scopeId}.attribution` : scopeId,
  section: 'participants' as const, focus: `scope-${kind}-${scopeId}`, scopeId,
});

export function forgetCopiedScopeLists(scheme: Scheme, scopeId: string) {
  const keys = [copiedListKey(scopeListRef(scopeId, 'coverage')), copiedListKey(scopeListRef(scopeId, 'attribution'))];
  if (scheme.copyReview) scheme.copyReview = scheme.copyReview.filter((key) => !keys.includes(key));
  for (const key of keys) {
    if (scheme.copiedListConfirmations) delete scheme.copiedListConfirmations[key];
  }
}

export function copiedListKeys(scheme: Scheme, rewardId?: string): string[] {
  const active = dataAvailability(scheme).inputs
    .filter((input) => input.name.trim() && (rewardId == null || input.rewardId === rewardId))
    .map(copiedListKey);
  if (rewardId != null) return active;

  // 共用范围会随方案保留，即使当前没有奖励项使用。检查只在名单实际启用时生效。
  const keys = new Set(active);
  const { population, scopes } = scheme.participants;
  if (population.mode === 'rule' && population.savedList?.listName.trim()) keys.add(copiedListKey(populationListRef));
  for (const scope of scopes) {
    if (scope.relation === 'subOrg' && scope.memberListName?.trim()) keys.add(copiedListKey(scopeListRef(scope.id, 'coverage')));
  }
  return [...keys];
}

function listScopeSignature(scheme: Scheme, input: ExternalInput, legacyAttribution = false): string {
  const { basic, participants } = scheme;
  const reward = input.rewardId ? scheme.rewards.find((item) => item.id === input.rewardId) : undefined;
  const scope = input.scopeId ? participants.scopes.find((item) => item.id === input.scopeId) : undefined;
  const recipientArrangement = input.settlementArrangementId && scheme.settlement.recipientArrangements?.find(({ id }) => id === input.settlementArrangementId);
  return JSON.stringify([
    input.kind, input.name.trim(),
    basic.orgId, basic.channel, basic.periodStart, basic.periodEnd, basic.orgBasis,
    participants.objectType, participants.orgLevel, [...(participants.orgScope ?? [])].sort(),
    participants.population, participants.eligibility,
    scope && [scope.relation, scope.level, scope.excludeSelf, scope.member, scope.members],
    reward && [periodText(reward.period, scheme), reward.periodic?.periods, reward.eligibility],
    ...(input.recordProcessing && reward ? [reward.recordProcessing, ...(reward.groupInclusions?.length ? [reward.groupInclusions] : []), scheme.measures.find((item) => item.id === reward.recordProcessing?.measureId),
      ...measuresWithDependencies(scheme, measureIdsIn([reward.recordProcessing, reward.groupInclusions])),
      participants.scopes, scheme.productScope, scheme.policy, scheme.statPeriods] : []),
    ...(legacyAttribution && scope?.attribution ? [scope.attribution] : []),
    ...(input.rankListScope ? [input.rankListScope] : []),
    ...(recipientArrangement ? [recipientArrangement, participants.scopes, scheme.settlement.method, scheme.settlement.channels,
      scheme.settlement.window, scheme.rewards.filter(({ id }) => recipientArrangement.rewardIds.includes(id))
        .map(({ id, organizationPayout, settlementMonthEligibility, installments }) => [id, organizationPayout, settlementMonthEligibility, installments])] : []),
  ]);
}

function scopeConfirmationCoversUses(confirmation: string, scope: string, uses: string[]): boolean {
  try {
    const saved: unknown = JSON.parse(confirmation);
    if (!Array.isArray(saved) || saved[0] !== scope || !Array.isArray(saved[1])) return false;
    const confirmedUses = new Set(saved[1]);
    return uses.every((use) => confirmedUses.has(use));
  } catch {
    return false;
  }
}

interface ConditionInput extends Pick<ExternalInput, 'key' | 'name' | 'location' | 'focus' | 'rewardId'> {
  section: ExternalInput['section'] | 'measures' | 'settlement';
  dimensionId: string;
  dataStatus: DataStatus;
}

type ConditionPlace = Omit<ConditionInput, 'key' | 'dimensionId' | 'name' | 'dataStatus'>;

function conditionCollector() {
  const inputs = new Map<string, ConditionInput>();
  const add = (field: FieldRef, place: ConditionPlace) => {
    if (field.kind !== 'dimension') return;
    const { dimensionId } = field;
    const key = JSON.stringify([place.section, place.rewardId, place.focus, place.location, dimensionId]);
    if (inputs.has(key)) return;
    const status = dimensions.find((dimension) => dimension.id === dimensionId)?.dataStatus;
    if (!status || status === 'mapped') return;
    inputs.set(key, { ...place, key, dimensionId, name: dimDisplayName(dimensionId), dataStatus: status });
  };
  const collect = (items: (Condition | ConditionGroup)[], place: ConditionPlace) => {
    for (const item of items) {
      if (isGroup(item)) collect(item.items, place);
      else add(item.field, place);
    }
  };
  return { inputs, add, collect };
}

function eligibilityInputs(scheme: Scheme) {
  const { inputs, collect } = conditionCollector();
  collect(objectFilters(scheme), {
    location: '参与条件', section: 'participants', focus: ISSUE_FOCUS.participantsEligibility,
  });
  collect(objectThresholds(scheme), {
    location: '参加门槛', section: 'participants', focus: 'participants-thresholds',
  });
  for (const reward of scheme.rewards) {
    const location = { section: 'rewards' as const, rewardId: reward.id, focus: ISSUE_FOCUS.rewardEligibility };
    collect(reward.eligibility, { ...location, location: `${reward.name} · 本项条件` });
    if (reward.settlementMonthEligibility) {
      collect([reward.settlementMonthEligibility], { ...location, location: `${reward.name} · 兑现月条件` });
    }
  }
  return [...inputs.values()];
}

function statisticInputs(scheme: Scheme, calc: Measure[], targetOnly: Measure[]) {
  const { inputs, collect } = conditionCollector();
  const activeScopeMeasures = new Set(calc.map((measure) => measure.id));
  for (const measure of [...calc, ...targetOnly]) {
    const scope = scheme.participants.scopes.find((item) => item.id === measure.scopeId && item.id !== 'self');
    const place = { location: `指标口径 · ${measureName(measure, scheme.measures)}`, section: 'measures' as const, focus: ISSUE_FOCUS.measure(measure.id) };
    for (const condition of measure.filters) {
      // 统计范围已展开为实际取值条件，指标覆盖的共用条件不会出现在这里。
      if (condition.fixed === 'scope') {
        if (scope && activeScopeMeasures.has(measure.id)) collect([condition], {
          location: `统计范围 · ${scopeName(scope, scheme.participants.objectType)}`,
          section: 'participants', focus: `person-box-${scope.id}`,
        });
      } else if (condition.fixed === 'prod' && !measure.ownProduct && scheme.productScope?.length) {
        collect([condition], { location: '方案保单范围', section: 'participants', focus: 'participants-product' });
      } else if (scheme.policy && ((condition.fixed === 'time' && !measure.ownTime)
        || condition.fixed === 'signBy' || condition.fixed === 'receiptBy' || condition.fixed?.startsWith('dl-'))) {
        collect([condition], { location: '方案业绩认定', section: 'participants', focus: ISSUE_FOCUS.participantsPolicy });
      } else {
        collect([condition], place);
      }
    }
    for (const conversion of measure.conversions ?? []) collect(conversion.condition, place);
  }
  return [...inputs.values()];
}

function rewardStandardInputs(scheme: Scheme) {
  const { inputs, add, collect } = conditionCollector();
  const standardAt = (standard: Standard, place: ConditionPlace) => {
    const output = (value: Output) => {
      if (value.type === 'rate') add(value.base, place);
      if (value.type === 'unitPrice') add(value.qty, place);
      if (value.type === 'topUp') add(value.actual, place);
    };
    switch (standard.mode) {
      case 'fixed':
        output(standard.output);
        break;
      case 'tier':
        standard.keys.forEach((field) => add(field, place));
        for (const row of standard.rows) {
          if (row.precondition) collect([row.precondition], place);
          output(row.output);
          row.fundingSplit?.forEach(({ part }) => output(part));
        }
        break;
      case 'conditional':
        for (const row of standard.rows) {
          collect([row.condition], place);
          output(row.output);
        }
        break;
      case 'rank':
        if (standard.rankSource !== 'verifiedList') {
          add(standard.sortBy, place);
          if (standard.groupBy) add({ kind: 'dimension', dimensionId: standard.groupBy }, place);
        }
        standard.rows.forEach((row) => output(row.output));
        break;
      case 'list':
        standard.outputByLevel.forEach((row) => output(row.output));
        break;
      case 'pool':
        add(standard.shareBy, place);
        break;
      case 'formula':
        formulaFields(standard.tree).forEach((field) => add(field, place));
        if (standard.baseStandard && usesBase(standard.tree)) standardAt(standard.baseStandard, place);
        break;
    }
  };
  for (const reward of scheme.rewards) {
    const place = { section: 'rewards' as const, rewardId: reward.id, focus: ISSUE_FOCUS.rewardStandard };
    standardAt(reward.standard, { ...place, location: `${reward.name} · 奖励标准` });
    reward.extraParts?.forEach((part, index) => standardAt(part.standard, {
      ...place, location: `${reward.name} · 追加计算 ${part.label.trim() || index + 1}`,
    }));
  }
  return [...inputs.values()];
}

function controlAndInstallmentInputs(scheme: Scheme) {
  const { inputs, add, collect } = conditionCollector();
  for (const reward of scheme.rewards) {
    const atReward = { section: 'rewards' as const, rewardId: reward.id };
    const controlPlace = { ...atReward, focus: ISSUE_FOCUS.rewardControl, location: `${reward.name} · 限制与调整` };
    for (const control of reward.controls) {
      if (control.type === 'coefficient' || control.type === 'deduct') {
        const place = isOrganizationPayoutControl(control) ? { ...controlPlace, location: `${reward.name} · 领取机构汇总后调整` }
          : isObjectTotalControl(control) ? { ...controlPlace, location: `${reward.name} · 汇总后调整` } : controlPlace;
        if (control.when) collect([control.when], place);
        else if (control.type === 'coefficient' && control.table?.length && control.keyRef) add(control.keyRef, place);
      }
    }
    if (reward.periodic) {
      const { periods, achievement, stopWhen } = reward.periodic;
      const place = { ...atReward, focus: ISSUE_FOCUS.rewardObject, location: `${reward.name} · 逐期计算` };
      if (periods.mode === 'relative') add({ kind: 'dimension', dimensionId: periods.anchorDimensionId }, place);
      if (achievement) collect([achievement], place);
      if (stopWhen) collect([stopWhen], place);
    }
    reward.installments?.forEach((phase, index) => {
      const place = {
        section: 'settlement' as const, focus: ISSUE_FOCUS.rewardInstallments(reward.id),
        location: `${reward.name} · 第 ${index + 1} 期${phase.label.trim() ? ` ${phase.label.trim()}` : ''}`,
      };
      if (phase.condition) collect([phase.condition], place);
      if (phase.recovery?.condition) collect([phase.recovery.condition], { ...place, location: `${place.location} · 追回条件` });
    });
  }
  return [...inputs.values()];
}

export function dataAvailability(scheme: Scheme) {
  const calc = calculationMeasures(scheme);
  const ids = new Set(calc.map((measure) => measure.id));
  const targetOnly = targetMeasures(scheme).filter((measure) => !ids.has(measure.id));
  const inputs: ExternalInput[] = [];
  const { population, scopes } = scheme.participants;
  if (scheme.policy?.additionalDateWindow)
    inputs.push({ section:'participants', focus:ISSUE_FOCUS.participantsPolicy, key:'policy-date-union', kind:'保单明细', name:`保单唯一编号、${scheme.policy.basis ?? '指标归属日'}与${scheme.policy.additionalDateWindow.basis}（逐日）`, location:'业绩认定' });
  if (appliesCutoff(scheme.policy, scheme.participants.objectType))
    inputs.push({ section:'participants', focus:ISSUE_FOCUS.participantsPolicy, key:'policy-workday-calendar', kind:'核验资料', name:'公司工作日历及保单犹豫期届满日', location:'业绩认定' });
  if (population.mode === 'list') {
    inputs.push({ ...populationListRef, kind: '参与名单', name: population.listName, location: '方案参与资格' });
  }
  for (const arrangement of scheme.settlement.recipientArrangements ?? []) {
    inputs.push({ ...recipientListInput(arrangement.id), kind: '领取核定清单', name: arrangement.listName,
      location: '领取与分配' });
  }
  for (const scope of scopes) {
    const measures = calc.filter(({ scopeId }) => scopeId === scope.id);
    const calculations = scheme.rewards.filter((reward) => reward.calculationGrain === 'subOrg' && reward.calculationScopeId === scope.id);
    const payouts = scheme.rewards.filter((reward) => reward.organizationPayout?.enabled && reward.organizationPayout.scopeId === scope.id);
    const scopeLabel = scopeName(scope, scheme.participants.objectType);
    const location = `统计范围 · ${scopeLabel}`;
    const scopeUses = [
      ...measures.map((measure) => ({ label: '指标取数', text: measureName({ ...measure, scopeId: 'self' }, scheme.measures) })),
      ...calculations.map(({ name }) => ({ label: '逐机构计奖', text: name })),
      ...payouts.map(({ name }) => ({ label: '领取机构归集', text: name })),
    ];
    const uses = [
      ...measures.map(({ id }) => `measure:${id}`),
      ...calculations.map(({ id }) => `calculation:${id}`),
      ...payouts.map(({ id }) => `payout:${id}`),
    ].sort();
    if (scope.relation !== 'subOrg' || !scope.memberListName?.trim() || (!measures.length && !calculations.length)) continue;
    inputs.push({ ...scopeListRef(scope.id, 'coverage'), kind: '下辖机构报送名单', name: scope.memberListName,
      location, scopeUses: uses, scopeDetails: [
        { label: '统计范围', text: scopeLabel },
        ...scopeUses,
      ] });
  }
  for (const reward of scheme.rewards) {
    const source = (standard: Standard, key: string, part?: string) => {
      const base = standard.mode === 'formula' && usesBase(standard.tree) ? standard.baseStandard : standard;
      const common = { key, section: 'rewards' as const, rewardId: reward.id,
        location: part ? `${reward.name} · ${part}` : reward.name, focus: ISSUE_FOCUS.rewardStandard };
      if (base?.mode === 'list') inputs.push({ ...common, kind: '批准名单', name: base.importName });
      if (base?.mode === 'rank' && base.rankSource === 'verifiedList') {
        const { reportUnit, tracks } = base.verifiedRank ?? {};
        const location = [common.location, reportUnit?.enabled && `对象标识：${reportUnit.identifier.trim() || '待填写'}`,
          tracks?.enabled && `赛道字段：${tracks.field.trim() || '待填写'}`].filter(Boolean).join(' · ');
        inputs.push({ ...common, kind: '核定排名清单', name: base.verifiedRank?.listName ?? '', location,
          rankListScope: reportUnit?.enabled || tracks?.enabled ? base.verifiedRank : undefined });
      }
      if (base?.mode === 'pool') {
        inputs.push({ ...common, kind: '奖金池分配清单', name: '全量入围对象及核定分配结果' });
      }
    };
    source(reward.standard, reward.id);
    reward.extraParts?.forEach((part) => source(part.standard, `${reward.id}.${part.id}`, part.label));
    if (reward.recordProcessing) {
      const place = { section: 'rewards' as const, rewardId: reward.id, focus: ISSUE_FOCUS.rewardStandard,
        location: `${reward.name} · 统计明细处理`, recordProcessing: true };
      if (usesResultList(reward.recordProcessing)) {
        inputs.push({ ...place, key: `${reward.id}.recordProcessing`, kind: '核定结果清单', name: reward.recordProcessing.listName });
      }
      reward.recordProcessing.steps.forEach((step) => {
        if (step.kind === 'exclude') inputs.push({
          ...place, key: `${reward.id}.recordProcessing.${step.id}`, kind: '排除清单', name: step.listName,
        });
      });
    }
    reward.controls.forEach((control) => {
      if (control.type !== 'quota' || !control.verification) return;
      const appliedTo = control.verification.stage === 'admission' ? scheme.rewards.filter((other) =>
        other.id !== reward.id && other.controls.some((item) =>
          item.type === 'admissionRef' && item.source?.rewardId === reward.id && item.source.quotaId === control.id),
      ).map((other) => other.name) : [];
      inputs.push({
        key: `${reward.id}.quota.${control.id}`, kind: quotaListLabel(control.verification.stage),
        name: control.verification.listName, section: 'rewards', rewardId: reward.id,
        location: `${reward.name} · 名额${appliedTo.length ? ` · 同时用于${appliedTo.join('、')}` : ''}`, focus: ISSUE_FOCUS.rewardControl,
      });
    });
  }
  const eligibility = eligibilityInputs(scheme);
  const statistics = statisticInputs(scheme, calc, targetOnly);
  const rewardFields = rewardStandardInputs(scheme);
  const controlFields = controlAndInstallmentInputs(scheme);
  const evidence = [...new Set(scheme.settlement.evidence.map((item) => item.trim()).filter(Boolean))];
  const evidenceNote = scheme.settlement.evidenceNote?.trim();
  const distinctFields = (rows: ConditionInput[]) => [...new Map(rows.map((input) => [input.dimensionId, input])).values()];
  const describe = (list: { dataStatus: DataStatus }[]) => DATA_STATUS.filter((item) => item.value !== 'mapped').flatMap((item) => {
    const count = list.filter((measure) => measure.dataStatus === item.value).length;
    return count ? [`${count} 项${item.label}`] : [];
  });
  const calcParts = describe(calc);
  const targetParts = describe(targetOnly);
  const eligibilityParts = describe(distinctFields(eligibility));
  const statisticsParts = describe(distinctFields(statistics));
  const rewardFieldParts = describe(distinctFields(rewardFields));
  const controlFieldParts = describe(distinctFields(controlFields));
  const text = [
    calc.length ? (calcParts.length ? `计奖指标 ${calcParts.join('、')}` : '计奖指标已标记接入') : '',
    inputs.length ? `${inputs.length} 项名单或清单待核验` : '',
    eligibilityParts.length ? `资格字段 ${eligibilityParts.join('、')}` : '',
    statisticsParts.length ? `统计字段 ${statisticsParts.join('、')}` : '',
    rewardFieldParts.length ? `计奖依据字段 ${rewardFieldParts.join('、')}` : '',
    controlFieldParts.length ? `控制与分期字段 ${controlFieldParts.join('、')}` : '',
    evidence.length ? `兑现凭证 ${evidence.length} 项` : evidenceNote ? '有兑现凭证要求' : '',
    targetParts.length ? `目标跟踪指标 ${targetParts.join('、')}` : '',
  ].filter(Boolean).join(' · ') || '暂无供数要求登记';
  const review = new Set(scheme.copyReview ?? []);
  const lists = inputs.map((input) => {
    const key = copiedListKey(input);
    const confirmation = scheme.copiedListConfirmations?.[key];
    if (!review.has(key) && confirmation == null) return input;
    const scopeSignature = listScopeSignature(scheme, input);
    const copySignature = input.scopeUses ? JSON.stringify([scopeSignature, input.scopeUses]) : scopeSignature;
    const confirmed = confirmation === copySignature || (confirmation != null && input.scopeUses != null
      && [scopeSignature, listScopeSignature(scheme, input, true)].some((signature) =>
        scopeConfirmationCoversUses(confirmation, signature, input.scopeUses!)
        || (scheme.status !== 'draft' && confirmation === signature)));
    return { ...input, copySignature, copiedPending: !confirmed, copiedRecheck: confirmation != null && !confirmed };
  });
  return {
    calc, targetOnly, inputs: lists, eligibility, statistics, rewardFields, controlFields, evidence, evidenceNote, text,
    pendingCount: [...calc, ...targetOnly].filter((measure) => measure.dataStatus === 'pending').length,
  };
}
