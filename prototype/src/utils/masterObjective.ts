import type { Master } from '@/types/lifecycle';

export function masterObjective(master: Pick<Master, 'id' | 'goal' | 'targets'>) {
  const lines = [master.goal.trim(), ...master.targets
    .filter(target => target.label.trim() && target.value != null)
    .map(target => `${target.label.trim()} ${target.value?.toLocaleString('zh-CN')}${target.unit}`)].filter(Boolean);
  return lines.length ? { masterId: master.id, lines } : undefined;
}
