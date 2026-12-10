/**
 * 页面权限与数据范围判断：路由守卫、菜单显示与各页面共用。
 * 机构层级、办理范围等基础规则取自 utils/lc.ts，本文件在其上补充“草稿仅办理范围内可见”等查询范围规则。
 */
import type { Scheme } from '@/types/scheme';
import type { Doc, LCState, Master, Pool, User } from '@/types/lifecycle';
import { canOperate, canSeeOrg, canSeeScheme, inOrg, poolsFor } from './lc';

type PermState = Pick<LCState, 'admin'> & { settings: Pick<LCState['settings'], 'perms'> };

/** 是否具备权限项；传入多个权限项时具备其一即可 */
export const hasPerm = (lc: PermState, u: User, perm: string | readonly string[]) => {
  const state = lc.admin?.users?.[u.id];
  if (state?.off) return false;
  const own = lc.settings.perms[state?.role ?? u.role] ?? [];
  return (typeof perm === 'string' ? [perm] : perm).some((p) => own.includes(p));
};

/** 各页面的准入权限项（具备其一即可进入） */
export const PAGE_PERMS = {
  budget: ['budget.view'],
  monitor: ['monitor.view'],
  /** 月度预提：预提发起岗位与审批岗位 */
  accrual: ['accrual.create', 'approve'],
  /** 兑现中心：兑现发起、发放推送岗位与审批岗位 */
  settlement: ['settle.create', 'settle.push', 'approve'],
  evaluation: ['eval.view'],
  system: ['sys.manage'],
  schemeNew: ['plan.edit'],
} as const;
export type PageKey = keyof typeof PAGE_PERMS;
export const canPage = (lc: PermState, u: User, page: PageKey) => hasPerm(lc, u, PAGE_PERMS[page]);

/**
 * 方案查询范围：在机构与渠道范围之内，且尚未提交立项的草稿只在本机构办理范围内可见
 * （上级机构只能查询下级已提交立项及以后状态的方案）。
 */
export function seeScheme(u: User, s: Scheme): boolean {
  if (!canSeeScheme(u, s)) return false;
  if (s.status === 'draft') return canOperate(u, s.basic.orgId, s.basic.channel);
  return true;
}

/** 曾在当前或历史报送中实际通过 / 退回过的单据。办理月按实际操作时间。 */
export function handledDoc(u: User, d: Doc, month?: string): boolean {
  const handled = (step: Doc['steps'][number]) => step.userId === u.id && (step.status === 'approved' || step.status === 'rejected') && (!month || step.time?.slice(0, 7) === month);
  return d.steps.some(handled) || !!d.history?.some((round) => round.steps.some(handled));
}

/** 单据发起人或本轮指定的办理人。 */
export const onDocChain = (u: User, d: Doc) => d.createdBy === u.id || d.steps.some((x) => x.userId === u.id);

/** 单据涉及的预算池（转出、转入、下拨接收） */
const docPools = (d: Doc) => [d.payload.poolId, d.payload.toPoolId, ...(d.payload.lines ?? []).map((l) => l.poolId)].filter((x): x is string => !!x);

/** 单据查询范围：机构与渠道范围内；发起人、审批链办理人放行；预算调整与下拨单对相关预算池的查询岗位放行 */
export function seeDoc(lc: Pick<LCState, 'pools'>, u: User, d: Doc): boolean {
  if (canSeeOrg(u, d.orgId, d.channel) || onDocChain(u, d) || handledDoc(u, d)) return true;
  if (d.type === 'adjust' || d.type === 'allocate') {
    const mine = poolsFor(lc, u);
    if (docPools(d).some((id) => mine.some((p) => p.id === id))) return true;
    return (d.payload.lines ?? []).some((l) => inOrg(u.orgId, l.orgId));
  }
  return false;
}

/** 方案档案、方案配置（查看）的范围：方案查询范围内；已提交方案对其单据的发起人与审批链办理人放行 */
export function seeSchemeDetail(lc: Pick<LCState, 'docs'>, u: User, s: Scheme): boolean {
  if (seeScheme(u, s)) return true;
  if (s.status === 'draft') return false;
  return lc.docs.some((d) => (d.schemeIds.includes(s.id) || d.payload.draftId === s.id) && onDocChain(u, d));
}

/** 普通草稿按现有查询范围开放复核。变更草稿仍限办理岗位。 */
export function enterConfig(lc: PermState & Pick<LCState, 'docs'>, u: User, s: Scheme): boolean {
  if (s.status === 'draft' && (s.change || s.version > 1)) {
    return canOperate(u, s.basic.orgId, s.basic.channel) && hasPerm(lc, u, 'plan.edit');
  }
  return seeSchemeDetail(lc, u, s);
}

/** 主方案查询范围：机构与渠道范围内，或其下有本人可查询的子方案（上级已发布方案对下级可见） */
export function seeMaster(lc: Pick<LCState, 'runtimes'>, schemes: Scheme[], u: User, m: Master): boolean {
  if (canSeeOrg(u, m.orgId, m.channel)) return true;
  return lc.runtimes.some((r) => r.masterId === m.id && schemes.some((s) => s.id === r.schemeId && s.status !== 'archived' && seeScheme(u, s)));
}

/** 预算池查询范围：本级及下辖机构的预算池，以及本机构实际使用的所属分公司预算池 */
export const seePool = (lc: Pick<LCState, 'pools'>, u: User, p: Pool) => poolsFor(lc, u).some((x) => x.id === p.id);
