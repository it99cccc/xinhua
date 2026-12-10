import type { Control } from '@/types/scheme';
import { v2Dimensions } from '@/mock/libraryV2';
import { ORG_UNIT_LEVELS, TEAM_LEVELS } from './labels';
import { GROUP_FIELDS } from './recordProcessing';

export type Quota = Extract<Control, { type: 'quota' }>;
export const defaultQuotaOrderBasis = (order: Quota['order']) =>
  order === 'firstCome' ? '首次达标时间' : '业绩排名';

/** 旧方案把例外口径存在核定名单或分组内。 */
export function quotaOrderOverride(quota: Quota): string {
  return quota.orderBasis ?? (quota.verification?.orderBasis?.trim() ? quota.verification.orderBasis : quota.groupBy?.orderBasis ?? '');
}

export const quotaOrderBasis = (quota: Quota) =>
  quotaOrderOverride(quota).trim() || defaultQuotaOrderBasis(quota.order);

export const quotaDimensions = () => [
  { label: '机构层级', options: ORG_UNIT_LEVELS.map(level => ({ value: 'level:' + level.value, label: level.label })) },
  { label: '团队层级', options: TEAM_LEVELS.map(level => ({ value: 'level:' + level.value, label: level.label })) },
  { label: '业务明细', options: GROUP_FIELDS.map(field => ({ value: 'field:' + field.value, label: field.label })) },
  { label: '指标库业务维度', options: v2Dimensions
    .filter(dim => /^[PO]-/.test(dim.code) && ['枚举', '代码集', '外部表'].includes(dim.valueType ?? ''))
    .map(dim => ({ value: 'dim:' + dim.code, label: dim.name })) },
];
export const quotaDimension = (key: string) => quotaDimensions().flatMap(group => group.options).find(item => item.value === key);

export function groupedQuotaProblem(quota: Quota) {
  const group = quota.groupBy;
  if (!group) return;
  if (!quotaDimension(group.dimension)) return '请选择有效的名额统计维度';
  if (group.limit == null || !Number.isSafeInteger(group.limit) || group.limit <= 0) return '每组名额须填写为正整数';
}

export interface QuotaCandidate {
  objectId: string;
  groups: Record<string, string>;
  order: number;
}

/** 每行代表一个达标对象在该组的有效参评记录；边界并列的所有对象留给业务核定。 */
export function trialGroupQuota(quota: Quota, rows: QuotaCandidate[]): string[] {
  const group = quota.groupBy;
  const error = groupedQuotaProblem(quota);
  if (!group || error) throw new Error(error ?? '请选择名额统计维度');
  const limit = group.limit!;
  const groups = new Map<string, number[]>();
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const key = row.groups[group.dimension]?.trim();
    if (!key || !row.objectId.trim() || !Number.isFinite(row.order)) throw new Error('请补全第 ' + (i + 1) + ' 行的对象编号、分组编号和排序值');
    const entry = JSON.stringify([key, row.objectId.trim()]);
    if (seen.has(entry)) throw new Error('同组内的同一对象请只填一次');
    seen.add(entry);
    const members = groups.get(key) ?? [];
    members.push(i);
    groups.set(key, members);
  });
  const result = rows.map(() => '超出名额');
  for (const members of groups.values()) {
    members.sort((a, b) => rows[a].order - rows[b].order);
    const cutoff = rows[members[Math.min(members.length, limit) - 1]].order;
    const tied = members.length > limit && rows[members[limit]].order === cutoff;
    members.forEach(i => {
      if (rows[i].order < cutoff || (rows[i].order === cutoff && !tied)) result[i] = '入围';
      else if (rows[i].order === cutoff) result[i] = '同序待核定';
    });
  }
  return result;
}
