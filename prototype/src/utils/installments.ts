import type { Milestone, RewardItem } from '@/types/scheme';
import { milestoneKind, milestoneLabel } from './fixedRules';

export type Installment = NonNullable<RewardItem['installments']>[number];

export function installmentWhenText(part: Installment, milestones: readonly Milestone[]): string {
  if (!part.whenNodeId) return part.when;
  const node = milestones.find(({ id }) => id === part.whenNodeId);
  return node ? milestoneLabel(node) : '时间节点已移除';
}

function installmentWhenProblem(part: Installment, milestones?: readonly Milestone[]): string {
  if (!part.whenNodeId || !milestones) return part.when.trim() ? '' : '请填写兑现时间或触发安排';
  const node = milestones.find(({ id }) => id === part.whenNodeId);
  if (!node) return '引用的时间节点已移除，请重新选择或填写兑现安排';
  if (!node.name.trim()) return '引用的时间节点请填写名称';
  const kind = milestoneKind(node);
  if (kind === 'deadline') return node.end ? '' : '引用的时间节点请填写截止日期';
  if (kind === 'monthly') return node.rule ? '' : '引用的时间节点请填写滚动日期规则';
  return node.start && node.end && node.start <= node.end ? '' : '引用的时间节点请填写有效的起止日期';
}

export function recoveryTargetNames(parts: readonly Installment[], part: Installment): string {
  return part.recovery?.previousIds.map((id) => parts.find((item) => item.id === id)?.label.trim() || '待核对期次').join('、') || '待选期次';
}

const decimalMoney = new Intl.NumberFormat('en-US', {
  useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2,
});

export function installmentPlanProblems(parts: readonly Installment[], balance?: RewardItem['installmentBalance'], milestones?: readonly Milestone[]): string[] {
  if (!parts.length && !balance) return [];
  const problems = parts.flatMap((part, index) => {
    const name = `第${index + 1}期`;
    const recovery = part.recovery;
    const whenProblem = installmentWhenProblem(part, milestones);
    const validTargets = recovery?.previousIds.length
      && new Set(recovery.previousIds).size === recovery.previousIds.length
      && recovery.previousIds.every((id) => parts.slice(0, index).some((earlier) => earlier.id === id));
    return [
      ...(recovery && !validTargets ? [`${name}追回需选择仍有效的前序期次`] : []),
      ...(recovery && !recovery.condition?.items.length ? [`${name}请设置追回触发条件`] : []),
      ...(!part.label.trim() ? [`${name}请填写期次名称`] : []),
      ...(whenProblem ? [`${name}${whenProblem}`] : []),
      ...(!balance && (!Number.isFinite(part.pct) || part.pct <= 0 || part.pct > 100) ? [`${name}比例须大于 0% 且不超过 100%`] : []),
    ];
  });
  const sum = parts.reduce((total, part) => total + part.pct, 0);
  if (balance) {
    if (parts.length !== 2) problems.push('请分别登记预兑现期次与终核期次');
    if (!balance.advanceBasis.trim()) problems.push('请填写预兑现核定依据');
  } else if (Number.isFinite(sum) && Math.abs(sum - 100) > 0.001) {
    problems.push('各期比例合计须为 100%');
  }
  return problems;
}

export function advanceDifference(finalAmount: number, alreadyPaid: number): number | undefined {
  const asCents = (v: number) => Number(decimalMoney.format(v).replace('.', ''));
  const final = asCents(finalAmount), paid = asCents(alreadyPaid);
  if (!Number.isSafeInteger(final) || !Number.isSafeInteger(paid) || final < 0 || paid < 0) return undefined;
  return (final - paid) / 100;
}

/** 百分比按十进制读入，金额以整数分计算，避免半分边界受浮点乘积影响。 */
function shareInCents(total: number, pct: number): number {
  const [decimal, exponent = '0'] = pct.toString().split('e');
  const [integer, fraction = ''] = decimal.split('.');
  const denominator = 10n ** BigInt(fraction.length + 2 - Number(exponent));
  const numerator = BigInt(integer + fraction) * BigInt(Math.abs(total));
  const rounded = (numerator + denominator / 2n) / denominator;
  return Number(rounded) * Math.sign(total);
}

export function reconcileInstallmentMoney(parts: readonly Installment[], amount: number, strategy?: RewardItem['installmentRemainder']) {
  const total = Number(decimalMoney.format(amount).replace('.', ''));
  if (!Number.isSafeInteger(total)) return undefined;
  const amounts = parts.map((part) => shareInCents(total, part.pct));
  let subtotal = amounts.reduce((sum, cents) => sum + cents, 0);
  if (!Number.isSafeInteger(subtotal)) return undefined;

  let difference = total - subtotal;
  let adjustment = 0;
  let cannotAdjust = false;
  if (strategy === 'last' && amounts.length && difference !== 0) {
    const index = amounts.length - 1;
    const last = amounts[index] + difference;
    cannotAdjust = last !== 0 && Math.sign(last) !== Math.sign(total);
    if (!cannotAdjust) {
      amounts[index] = last;
      subtotal = total;
      adjustment = difference;
      difference = 0;
    }
  }

  return {
    amounts: amounts.map((cents) => cents / 100), total: total / 100, subtotal: subtotal / 100,
    difference: difference / 100, adjustment: adjustment / 100, cannotAdjust,
  };
}
