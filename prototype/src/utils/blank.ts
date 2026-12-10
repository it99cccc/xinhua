import { issuingLevel } from '@/mock/library';
/** 空白子方案：新建时的初始结构 */
import type { Scheme } from '@/types/scheme';
import type { User } from '@/types/lifecycle';

let n = 0;
export const newSchemeId = () => `S-${Date.now().toString(36)}${(n++).toString(36)}`;

export function blankScheme(id: string, user: User, orgId: string, channel: Scheme['basic']['channel']): Scheme {
  return {
    id, code: '（提交立项时生成）', status: 'draft', version: 1, updatedAt: '', updatedBy: `${user.name}（${user.dept}）`,
    basic: { name: '', category: 'BD', subCategory: '', channel, initiatorLevel: issuingLevel(orgId), orgId, undertake: '01', periodStart: null, periodEnd: null, milestones: [], budgetSubject: null, budgetAmount: null, targets: [], orgBasis: 'latest' },
    participants: { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: { id: `g-${id}`, logic: 'and', items: [] } },
    measures: [], rewards: [],
    settlement: { method: null, channels: [], tax: '合并佣金计税', taxConfirmed: false, evidence: [], schemeCap: { enabled: false, base: 'budget', overflow: null }, relations: [], crossSchemePolicy: null, crossScheme: [], clawbacks: [] },
    pending: [],
  };
}
