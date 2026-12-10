import type { Scheme, SchemeBasic } from '@/types/scheme';
import type { Runtime, User } from '@/types/lifecycle';
import { ruleCategories } from '@/mock/library';
import { CHANNELS } from './labels';
import { branchOf, budgetYear, inOrg } from './lc';

export type CopyScopePart = 'budget' | 'audience';
type PlanScope = Pick<SchemeBasic, 'orgId' | 'channel'>;

export function isCopySource(scheme: Scheme, kind?: Runtime['kind']): boolean {
  return kind === 'rule' && scheme.status !== 'archived'
    && !(scheme.change && (scheme.status === 'draft' || scheme.status === 'reviewing'))
    && !(scheme.status === 'draft' && scheme.version > 1)
    && ruleCategories.some((category) => category.value === scheme.basic.category);
}

export function newMasterScope(user: Pick<User, 'orgId' | 'channel'>, selected?: PlanScope['channel'], source?: PlanScope['channel']): PlanScope {
  const preferred = user.channel ?? selected ?? source;
  const channel = CHANNELS.find(({ value }) => value === preferred)?.value ?? '个险';
  return { orgId: user.orgId, channel };
}

export function scopeChanged(source: PlanScope, target: PlanScope): boolean {
  return source.orgId !== target.orgId || source.channel !== target.channel;
}

export function copyScopeReview(scheme: Scheme) {
  const copy = scheme.copyScope;
  if (!copy || !scopeChanged(copy.source, scheme.basic)) return undefined;
  const { basic, participants } = scheme;
  const affiliation = [basic.orgId, basic.channel];
  const legacy = JSON.stringify(affiliation);
  const signatures = {
    budget: JSON.stringify([affiliation, budgetYear(scheme), basic.budgetSubject]),
    audience: JSON.stringify([
      affiliation, basic.orgBasis ?? 'latest', participants.objectType, participants.orgLevel ?? null,
      [...(participants.orgScope ?? [])].sort(), participants.population, participants.eligibility,
      [...(participants.scopes ?? [])].sort((left, right) => left.id.localeCompare(right.id)),
    ]),
  };
  const pending = (part: CopyScopePart) => {
    const recorded = copy.confirmed?.[part];
    if (recorded === signatures[part]) return false;
    return scheme.status === 'draft' || recorded !== legacy;
  };
  const budget = pending('budget');
  const audience = pending('audience');
  return {
    source: copy.source,
    signatures,
    budget,
    audience,
    recheck: {
      budget: budget && !!copy.confirmed?.budget,
      audience: audience && !!copy.confirmed?.audience,
    },
  };
}

export function confirmCopyScope(scheme: Scheme, part: CopyScopePart, expected?: string): boolean {
  const review = copyScopeReview(scheme);
  if (!scheme.copyScope || !review?.[part] || (expected !== undefined && expected !== review.signatures[part])) return false;
  scheme.copyScope.confirmed = { ...scheme.copyScope.confirmed, [part]: review.signatures[part] };
  return true;
}

/**
 * 复制来源的机构范围（“沿用已有方案的共用设置”“完整复制已有方案”共用）：
 *   own      本机构及下辖的方案：方案制定机构在当前用户所属分公司（总公司人员为全辖）的管辖范围内；
 *   hqIssued 总公司下发给本机构执行的方案：总公司制定、已立项生效（非草稿、非立项审批中），
 *            且适用机构（participants.orgScope）未限定（即全辖）或与本分公司及下辖有交集。
 * 其他机构的方案一律不能作为来源，返回 undefined。
 */
export type CopyOrigin = 'own' | 'hqIssued';
export function copyOrigin(user: Pick<User, 'orgId'>, scheme: Scheme): CopyOrigin | undefined {
  const home = branchOf(user.orgId);
  const from = scheme.basic.orgId;
  if (inOrg(home, from)) return 'own';
  if (branchOf(from) !== 'HQ' || scheme.status === 'draft' || scheme.status === 'reviewing') return undefined;
  const scope = scheme.participants.orgScope ?? [];
  return !scope.length || scope.some((id) => inOrg(id, home) || inOrg(home, id)) ? 'hqIssued' : undefined;
}
export const COPY_ORIGIN_TEXT: Record<CopyOrigin, string> = { own: '本机构', hqIssued: '总公司下发' };
/** 不能作为来源时的提示 */
export const COPY_ORIGIN_DENIED = '该方案属于其他机构，不能作为来源。可选本机构及下辖的方案，以及总公司下发给本机构执行的方案。';
