import type { Master, Runtime, SharedBudget } from '@/types/lifecycle';

const money = (value: number) => Math.round(value * 100) / 100;

export function sharedBudgetUsage(group: SharedBudget, runtimes: Runtime[]) {
  const members = runtimes.filter(rt => group.schemeIds.includes(rt.schemeId));
  const reserved = money(members.reduce((sum, rt) => sum + rt.reserved, 0));
  const occupied = money(members.reduce((sum, rt) => sum + rt.occupied, 0));
  return { reserved, occupied, available: money(group.amount - reserved - occupied) };
}

export function sharedBudgetShortage(master: Master, runtimes: Runtime[], requests: { schemeId: string; amount: number }[]) {
  for (const group of master.sharedBudgets ?? []) {
    const amount = money(requests.filter(r => group.schemeIds.includes(r.schemeId)).reduce((sum, r) => sum + r.amount, 0));
    const { available } = sharedBudgetUsage(group, runtimes);
    if (amount > 0 && amount > available) return `共享预算「${group.name}」可用 ${available.toLocaleString()} 元，本次申请 ${amount.toLocaleString()} 元，超过共享额度`;
  }
}

/** 已经报送的成员，其范围及批复额度须通过正式流程维护。 */
export function sharedBudgetProblem(groups: SharedBudget[], ids: Set<string>, runtimes: Runtime[], previous: SharedBudget[], fixed: Set<string>) {
  const seen = new Set<string>();
  const groupIds = new Set<string>();
  for (const g of groups) {
    if (!g.id || groupIds.has(g.id)) return '共享预算编号重复';
    groupIds.add(g.id);
    if (!g.name.trim() || !(g.amount > 0) || !Number.isFinite(g.amount)) return '请填写共享预算名称及有效金额';
    if (g.schemeIds.length < 2) return '每笔共享预算至少选择两个子方案';
    for (const id of g.schemeIds) {
      if (!ids.has(id) || seen.has(id)) return '每个子方案只能参加本主方案的一笔共享预算';
      seen.add(id);
    }
    if (sharedBudgetUsage(g, runtimes).available < 0) return '共享额度低于已预占及占用的金额';
  }
  for (const id of fixed) {
    const before = previous.find(g => g.schemeIds.includes(id));
    const after = groups.find(g => g.schemeIds.includes(id));
    if (before?.id !== after?.id || before?.amount !== after?.amount) return '已报送子方案的共享预算和额度不能在草稿中调整';
  }
}
