/**
 * 一屏版方案配置：六个栏目与分步版页面、区块锚点的对应关系。
 *
 * 一屏版复用分步版的各配置区块。区块内部仍按分步版地址跳转（/schemes/:id/participants?focus=…），
 * 由 oneRewrite 统一改写为一屏版地址（/schemes/:id/one?from=participants&focus=…），页面据此展开并定位到对应栏目。
 */
import type { Scheme } from '@/types/scheme';
import type { Issue } from './checks';
import { ISSUE_FOCUS, focusOfPath } from './labels';

/** 当前构建是否为一屏版（vite --mode one） */
export const ONE_PAGE = typeof __ONE_PAGE__ !== 'undefined' && __ONE_PAGE__;

export type OneSec = 'base' | 'reward' | 'cond' | 'pay' | 'cost' | 'check';
export const ONE_SECTIONS: { key: OneSec; label: string }[] = [
  { key: 'base', label: '基础信息' },
  { key: 'reward', label: '奖励管理' },
  { key: 'cond', label: '条件限制' },
  { key: 'pay', label: '兑现方式' },
  { key: 'cost', label: '费用投入' },
  { key: 'check', label: '方案检查' },
];

const STEP = /^\/schemes\/([^/]+)\/(basic|participants|measures|rewards|settlement|review)(?:\/([^/]+))?$/;
const COND_FOCUS: string[] = [ISSUE_FOCUS.participantsEligibility, 'participants-thresholds', 'participants-product', 'participants-product-fields', 'product-conversions', ISSUE_FOCUS.participantsPolicy, ISSUE_FOCUS.settlementCross];

/** 分步版页面 + 区块锚点 → 一屏版栏目；stat 表示在“指标取值设置”抽屉中 */
export function onePlace(from: string | null, focus?: string | null): { sec: OneSec; stat?: 'measures' | 'scopes' } {
  const f = focus ?? '';
  if (from === 'basic') return { sec: f === ISSUE_FOCUS.basicBudget || f.startsWith('budget-') ? 'cost' : 'base' };
  if (from === 'participants') {
    if (COND_FOCUS.includes(f)) return { sec: 'cond' };
    if (!f || f === ISSUE_FOCUS.participantsObject || f === ISSUE_FOCUS.participantsRoster) return { sec: 'base' };
    return { sec: 'check', stat: 'scopes' };
  }
  if (from === 'measures') return { sec: 'check', stat: 'measures' };
  if (from === 'rewards') return { sec: 'reward' };
  if (from === 'settlement') return { sec: f === ISSUE_FOCUS.settlementRelations ? 'reward' : f === ISSUE_FOCUS.schemeCap ? 'cost' : COND_FOCUS.includes(f) ? 'cond' : 'pay' };
  if (from === 'review') return { sec: 'check' };
  return { sec: 'base' };
}

type PathLike = string | { pathname?: string; search?: string; hash?: string };

/** 把分步版地址改写为一屏版地址；其他地址原样返回 */
export function oneRewrite<T extends PathLike>(to: T): T {
  const pathname = typeof to === 'string' ? to.split(/[?#]/)[0] : to.pathname ?? '';
  const search = typeof to === 'string' ? (to.match(/\?[^#]*/)?.[0] ?? '') : to.search ?? '';
  const hit = STEP.exec(pathname);
  if (!hit) return to;
  const params = new URLSearchParams(search);
  const next = new URLSearchParams({ from: hit[2], ...(hit[3] ? { rid: hit[3] } : {}) });
  params.forEach((value, key) => { if (key !== 'from' && key !== 'rid') next.set(key, value); });
  const target = { pathname: `/schemes/${hit[1]}/one`, search: `?${next}` };
  return (typeof to === 'string' ? target.pathname + target.search : Object.assign({}, to, target)) as T;
}

/** 检查问题所在位置（分步版地址；一屏版中再经 oneRewrite 改写） */
export function issuePath(scheme: Scheme, i: Pick<Issue, 'section' | 'path' | 'focus' | 'formulaFocus' | 'controlFocus' | 'rewardId' | 'rewardIds'>): string {
  const base = `/schemes/${scheme.id}/`;
  const focus = i.focus ?? focusOfPath(i.path);
  const query = (f?: string) => f ? '?' + new URLSearchParams({ focus: f,
    ...(i.formulaFocus ? { formula: i.formulaFocus } : {}), ...(i.controlFocus ? { control: i.controlFocus } : {}) }) : '';
  if (focus === ISSUE_FOCUS.dataPreparation) return base + 'review?tab=data';
  if (focus?.startsWith('measure-')) return base + 'measures' + query(focus);
  if (i.section === 'rewards') {
    const pid = i.path?.split('.')[1];
    const rid = i.rewardId ?? i.rewardIds?.[0] ?? (pid && scheme.rewards.some((r) => r.id === pid) ? pid : undefined);
    return base + (rid ? `rewards/${rid}` : 'rewards') + query(rid || focus === ISSUE_FOCUS.rewardAdd ? focus : undefined);
  }
  return base + i.section + query(focus);
}

/** 检查问题归属的一屏版栏目 */
export function oneSecOfIssue(scheme: Scheme, i: Issue): OneSec {
  const [path, search = ''] = issuePath(scheme, i).split('?');
  const from = path.split('/')[3];
  if (i.section === 'measures') return 'reward';
  return onePlace(from, new URLSearchParams(search).get('focus')).sec;
}

/** 规则版本标记：试算登记后规则是否又有改动 */
export function ruleKeyOf(scheme: Scheme): string {
  const text = JSON.stringify([scheme.participants, scheme.rewards, scheme.measures, scheme.settlement, scheme.statPeriods, scheme.policy, scheme.productScope, scheme.basic.milestones]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16) + '-' + text.length;
}
