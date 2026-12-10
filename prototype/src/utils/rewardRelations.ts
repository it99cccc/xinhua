import type { RewardItem, Scheme, Settlement } from '@/types/scheme';
import { grainOf, organizationPayoutText, periodText, periodicText, scopeText } from './describe';
import { rewardPeriodKey, scopeOf } from './fixedRules';

export type RewardRelation = Settlement['relations'][number];

/** 奖励项之间的关系与选择两项的顺序无关。 */
export const rewardPairKey = (a: string, b: string) => JSON.stringify([a, b].sort());

export function validPriority(row: RewardRelation) {
  return row.priorityRewardId === row.a || row.priorityRewardId === row.b;
}

/** 同一优先级的奖励之间没有优先边，可独立领取。循环设置没有可执行顺序。 */
function priorityOrder(rows: RewardRelation[]) {
  const edges = rows.filter(row => row.relation === 'exclusive' && validPriority(row));
  const remaining = new Set(edges.flatMap(row => [row.a, row.b]));
  const order: string[] = [];
  while (remaining.size) {
    const lower = new Set(edges.filter(row => remaining.has(row.priorityRewardId!))
      .map(row => row.a === row.priorityRewardId ? row.b : row.a));
    const first = [...remaining].filter(id => !lower.has(id));
    if (!first.length) return undefined;
    first.forEach(id => remaining.delete(id));
    order.push(...first);
  }
  return order;
}
export const priorityCycle = (rows: RewardRelation[]) => priorityOrder(rows) === undefined;

export function addRewardRelation(scheme: Scheme, relation: RewardRelation) {
  const { a, b } = relation;
  if (a === b || ![a, b].every((id) => scheme.rewards.some((reward) => reward.id === id))) return false;
  const key = rewardPairKey(a, b);
  if (scheme.settlement.relations.some((item) => rewardPairKey(item.a, item.b) === key)) return false;
  if (relation.relation === 'exclusive' && (!validPriority(relation) || priorityCycle([...scheme.settlement.relations, relation]))) return false;
  scheme.settlement.relations.push(relation);
  return true;
}

export function rewardPairRelation(scheme: Scheme, a: string, b: string) {
  const key = rewardPairKey(a, b);
  const settings = scheme.settlement.relations.filter((item) => rewardPairKey(item.a, item.b) === key);
  return { relation: settings.length > 1 ? undefined : settings[0]?.relation ?? 'both', recorded: settings.length === 1,
    ...(settings.length === 1 && settings[0].relation === 'exclusive' && validPriority(settings[0]) ? { priorityRewardId: settings[0].priorityRewardId } : {}) };
}

type PairTrialUnit = 'policy' | 'event' | 'subOrg' | 'unit' | null;

export function rewardPairUnitProblem(relation: RewardRelation['relation'], current: PairTrialUnit, other: PairTrialUnit): string | undefined {
  if (current !== other) return '两项计奖单位不同，请按实际兑现范围核对汇总金额。';
  if (relation === 'highestEach' && !current) return '按被统计单位择高需要同一明细单位的两项金额，请按明细核对。';
  if ((relation === 'highest' || relation === 'exclusive') && current) return '请先分别汇总到同一奖励对象，再按已设关系核对。';
  return undefined;
}

/** 合并单条试算时应核对的比较范围，也用于提示业务说明实际兑现口径。 */
export function rewardComparisonScope(scheme: Scheme, reward: RewardItem) {
  const grain = grainOf(reward, scheme.measures);
  const organizationScope = grain === 'subOrg' || grain === 'unit' ? scopeOf(scheme, reward.calculationScopeId) : undefined;
  const payout = reward.organizationPayout?.enabled ? reward.organizationPayout : undefined;
  return {
    period: rewardPeriodKey(scheme, reward),
    periodLabel: [periodText(reward.period, scheme), periodicText(reward)[0]].filter(Boolean).join(' · '),
    organizationScope: organizationScope ? scopeText(organizationScope, scheme) : undefined,
    payout: payout ? {
      scope: JSON.stringify(scopeOf(scheme, payout.scopeId) ?? payout.scopeId),
      period: payout.period,
    } : null,
    payoutLabel: organizationPayoutText(reward, scheme) ?? '由计奖对象领取',
    grain,
  };
}

type ComparisonScope = ReturnType<typeof rewardComparisonScope>;

export function rewardPairScopeProblems(a: ComparisonScope, b: ComparisonScope): string[] {
  const problems: string[] = [];
  if (a.period !== b.period) problems.push(`计奖期间或周期不同（${a.periodLabel} / ${b.periodLabel}），需确认比较期间，以及逐期比较还是累计后比较。`);
  if ((a.grain === 'subOrg' || a.grain === 'unit') && a.grain === b.grain && a.organizationScope !== b.organizationScope) {
    problems.push(`计奖单位范围不同（${a.organizationScope ?? '待选范围'} / ${b.organizationScope ?? '待选范围'}），请先核对可比较的机构。`);
  }
  if (a.payout?.scope !== b.payout?.scope || a.payout?.period !== b.payout?.period || !!a.payout !== !!b.payout) {
    problems.push(`领取对象、机构范围或汇总周期不同（${a.payoutLabel} / ${b.payoutLabel}），请核对归集前后采用的金额。`);
  }
  return problems;
}

export function rewardSelectedPairs(scheme: Scheme, ids: string[]) {
  return ids.flatMap((a, index) => ids.slice(index + 1).map((b) => ({ a, b, ...rewardPairRelation(scheme, a, b) })));
}

export function omittedTrialRewards(scheme: Scheme, ids: string[]) {
  const selected = new Set(ids);
  const linked = new Set(ids);
  const restrictions = scheme.settlement.relations.filter((item) => item.relation !== 'both');
  for (const id of linked) {
    for (const { a, b } of restrictions) {
      if (a === id) linked.add(b);
      if (b === id) linked.add(a);
    }
  }
  return scheme.rewards.filter((item) => linked.has(item.id) && !selected.has(item.id));
}

type TrialSelectionEntry = { id: string; amount: number };
type TrialSelectionGroup = {
  ids: string[];
  amount: number | null;
  keptIds: string[];
  status: 'included' | 'highest' | 'tie' | 'exclusive' | 'priority' | 'order';
};

/** 仅合并同一比较范围内的试算金额。交叉关系没有确定的计算顺序时交由业务确认。 */
export function combineRewardSelection(entries: TrialSelectionEntry[], pairs: ReturnType<typeof rewardSelectedPairs>) {
  const amounts = new Map(entries.map(({ id, amount }) => [id, amount]));
  const groups: TrialSelectionGroup[] = [];
  if (entries.some(({ amount }) => !Number.isFinite(amount) || amount < 0) || pairs.some(({ relation }) => !relation)) {
    return { amount: null, groups };
  }

  const remaining = new Set(entries.filter(({ amount }) => amount > 0).map(({ id }) => id));
  for (const id of remaining) {
    const group = new Set([id]);
    for (const member of group) {
      for (const { a, b, relation } of pairs) {
        if (relation === 'both') continue;
        if (a === member && remaining.has(b)) group.add(b);
        if (b === member && remaining.has(a)) group.add(a);
      }
    }
    const ids = [...group];
    ids.forEach((member) => remaining.delete(member));
    if (ids.length === 1) {
      groups.push({ ids, amount: amounts.get(id)!, keptIds: ids, status: 'included' });
      continue;
    }
    const groupPairs = pairs.filter(({ a, b }) => group.has(a) && group.has(b));
    const mode = groupPairs[0]?.relation;
    if (groupPairs.every(pair => pair.relation === 'exclusive' || pair.relation === 'both')) {
      const rules = groupPairs.filter(pair => pair.relation === 'exclusive').map(pair => ({ ...pair, relation: 'exclusive' as const }));
      if (rules.some(row => !validPriority(row))) {
        groups.push({ ids, amount: null, keptIds: [], status: 'exclusive' });
        continue;
      }
      const order = priorityOrder(rules);
      if (!order) {
        groups.push({ ids, amount: null, keptIds: [], status: 'order' });
        continue;
      }
      const excluded = new Set<string>();
      const keptIds = order.filter(id => {
        if (excluded.has(id)) return false;
        rules.filter(row => row.priorityRewardId === id).forEach(row => excluded.add(row.a === id ? row.b : row.a));
        return true;
      });
      groups.push({ ids, amount: keptIds.reduce((sum, id) => sum + amounts.get(id)!, 0), keptIds, status: 'priority' });
    } else if (!mode || groupPairs.some(({ relation }) => relation !== mode)) {
      groups.push({ ids, amount: null, keptIds: [], status: 'order' });
    } else {
      const highest = Math.max(...ids.map((member) => amounts.get(member)!));
      const keptIds = ids.filter((member) => amounts.get(member) === highest);
      groups.push({ ids, amount: highest, keptIds, status: keptIds.length > 1 ? 'tie' : 'highest' });
    }
  }
  const total = groups.reduce((sum, group) => sum + (group.amount ?? NaN), 0);
  return { amount: Number.isFinite(total) ? total : null, groups };
}

/** 批量配置只补全缺少的成对关系。遇到不同规则时整组停止，避免局部写入。 */
export function rewardRelationBatch(scheme: Scheme, ids: string[], relation: RewardRelation['relation'], priority: string[] = []) {
  const selected = [...new Set(ids)];
  const missing: RewardRelation[] = [];
  const conflicts: string[] = [];
  const names = new Map(scheme.rewards.map(r => [r.id, r.name]));
  if (selected.length < 2 || selected.some(id => !names.has(id))) return { missing, conflicts: ['请选择至少两项现有奖励'] };
  for (let a = 0; a < selected.length; a++) {
    for (let b = a + 1; b < selected.length; b++) {
      const first = selected[a], second = selected[b];
      const key = rewardPairKey(first, second);
      const links = scheme.settlement.relations.filter(row => rewardPairKey(row.a, row.b) === key);
      const ranked = relation === 'exclusive' && priority.includes(first) && priority.includes(second);
      const priorityRewardId = ranked ? (priority.indexOf(first) < priority.indexOf(second) ? first : second) : undefined;
      if (!links.length) missing.push({ a: first, b: second, relation, ...(priorityRewardId ? { priorityRewardId } : {}) });
      else if (links.length !== 1 || links[0].relation !== relation || (ranked && links[0].priorityRewardId !== priorityRewardId)) conflicts.push(`${names.get(first)} / ${names.get(second)}`);
    }
  }
  if (relation === 'exclusive' && !conflicts.length) {
    if (priority.length !== selected.length || !selected.every(id => priority.includes(id))) conflicts.push('请按兑现优先顺序选全组内奖励项');
    else if (priorityCycle([...scheme.settlement.relations, ...missing])) conflicts.push('优先顺序与现有关系形成循环');
  }
  return { missing, conflicts };
}
