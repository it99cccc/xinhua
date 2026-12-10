import type { OrgNode, ParamValue, Scheme } from '@/types/scheme';
import { flatOrgs, orgName } from '@/mock/library';

export type OrgParameter = Extract<ParamValue, { kind: 'byOrg' }>;

export function parameterOrgIds(scheme?: Scheme): string[] {
  const roots = scheme?.participants.orgScope.length ? scheme.participants.orgScope : [scheme?.basic.orgId ?? 'HQ'];
  const branchIds = (org: OrgNode): string[] => org.children?.length && org.level !== '中支' ? org.children.flatMap(branchIds) : [org.id];
  return [...new Set(roots.flatMap(id => id === 'HQ' ? flatOrgs.filter(org => org.level === '中支').map(org => org.id)
    : flatOrgs.filter(org => org.id === id).flatMap(branchIds)))];
}

export function resolveOrgParameter(p: OrgParameter, orgId?: string) {
  const row = p.rows.find(item => item.orgId === orgId);
  const inherited = !row || row.mode === 'default';
  return { inherited, value: inherited ? p.defaultValue ?? null : row.value };
}

export function missingOrgParameters(p: ParamValue, scope: readonly string[] = []): string | undefined {
  if (p.kind === 'single') return;
  const missing = [...new Set([...scope, ...p.rows.map(row => row.orgId)])]
    .filter(id => resolveOrgParameter(p, id).value == null);
  if (missing.length) return missing.map(orgName).join('、') + '尚无有效取值，请设置专属值或沿用已填写的默认值';
  if (!p.rows.length && p.defaultValue == null) return '请设置分机构取值或默认值';
}
