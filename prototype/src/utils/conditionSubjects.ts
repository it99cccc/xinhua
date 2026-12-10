import type { ConditionGroup, Scheme } from '@/types/scheme';
import { scopeName } from './fixedRules';

export const personScopeRelations = new Set(['directRecruit', 'allRecruit', 'directGroup', 'team', 'bredTeam']);

const roles = [
  { value: 'role:recommender', label: '推荐人', single: true },
  { value: 'role:supervisor', label: '直属主管', single: true },
  { value: 'role:mentor', label: '辅导人', single: true },
];

export function peopleSources(scheme?: Scheme) {
  if (!scheme) return [];
  const p = scheme.participants;
  const scopes = p.scopes.filter(s => personScopeRelations.has(s.relation));
  return [
    ...(p.objectType === 'person' ? roles : []),
    ...scopes.map(s => ({value: 'scope:' + s.id, label: scopeName(s, p.objectType) + (s.members?.length ? '（按已登记筛选）' : ''), single: false})),
  ];
}

export function peopleConditionText(p: NonNullable<ConditionGroup['people']>, scheme?: Scheme) {
  const src = peopleSources(scheme).find(x => x.value === p.source) ?? roles.find(x => x.value === p.source);
  const subject = src?.label ?? '待核对人员范围';
  if (src?.single) return subject;
  return subject + (p.match === 'all' ? '中所有人' : p.match === 'atLeast' ? '中至少' + (p.minimum ?? '…') + '人' : '中至少1人');
}

export const targetOps = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'];
export function memberInputPrefix(source: string) { return 'members:' + encodeURIComponent(source) + ':'; }

