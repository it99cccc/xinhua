import type { Scheme } from '@/types/scheme';
import type { Doc, Master, Runtime } from '@/types/lifecycle';
import { checkScheme, type Issue } from './checks';
import { budgetYear, dayNum } from './lc';
import { currentSubmitNote, warningCheckKey } from './submissionNote';
import { scopeChanged } from './copyScope';
import { SECTION_NAME, masterConflicts } from './masterRules';
import { ISSUE_FOCUS } from './labels';

export function configurationIssues(scheme: Scheme, runtime?: Runtime, master?: Master, schemes?: readonly Scheme[]): Issue[] {
  if (runtime?.kind !== 'ledger') {
    const issues = checkScheme(scheme, schemes);
    if (scheme.status === 'draft' && master && scopeChanged(scheme.basic, master)) {
      issues.unshift({ level: 'error', section: 'basic', focus: 'basic-affiliation', text: '制定机构或主渠道与所属主方案不一致，请核对归属' });
    }
    if (scheme.status === 'draft') masterConflicts(scheme, master).forEach(({ section, name }) => issues.push({
      level: 'error', section: 'participants', focus: section === 'filter' ? ISSUE_FOCUS.participantsEligibility : 'participants-product',
      text: `${SECTION_NAME[section]}「${name}」主方案已有统一规定，本方案又另设了一条，请删除本方案的设置${master ? `（主方案：${master.name}）` : ''}`,
    }));
    return issues;
  }
  const missing = [
    !runtime.ledger?.item?.trim() && (runtime.ledger?.rule !== undefined ? '规则说明' : '事项'),
    !(runtime.ledger?.quota ?? 0) && runtime.ledger?.rule === undefined && '计划数量',
    !(runtime.ledger?.unitPrice ?? 0) && (runtime.ledger?.rule !== undefined ? '预算金额' : '单位标准'),
    !scheme.basic.budgetSubject && '预算科目',
  ];
  return missing.flatMap((field) => field ? [{ level: 'error', section: 'basic', text: `请填写${field}` }] : []);
}

/** 提交确认与业务配置及当前归属对应，排除草稿暂存内容和保存元数据。 */
export function submissionReviewKey(scheme: Scheme, master?: Master): string {
  const { updatedAt, updatedBy, submitNote, submitNoteCheckKey, rewardStandardDrafts, rewardPeriodicDrafts,
    rewardPeriodModeDrafts, rewardCoefficientDrafts, rewardInstallmentDrafts, savedObjectScopes, savedSettlementChannels, ...configuration } = scheme;
  return JSON.stringify([configuration, master && [master.id, master.name, master.orgId, master.channel]]);
}

/** 已批立项以该单据的版本记录为准；变更后的当前配置不能代替原立项版本。 */
export function initiationSchemeVersion(doc: Pick<Doc, 'id' | 'status'>, current: Scheme | undefined, runtime: Runtime | undefined, schemes: Scheme[]) {
  if (!current || doc.status !== 'approved') return current;
  const original = runtime?.versions.find((version) => version.docId === doc.id);
  if (!original) return current.version === 1 ? current : undefined;
  if (current.version === original.version) return current;
  return schemes.find((scheme) => scheme.id === original.snapshotId && scheme.version === original.version);
}

export function initiationTimingScope(schemes: Scheme[], today: string) {
  const year = Number(today.slice(0, 4));
  const crossYear = schemes.filter((scheme) => budgetYear(scheme) !== year);
  if (crossYear.length) return { kind: 'crossYear', schemes: crossYear } as const;
  const supplement = schemes.filter(({ basic }) => basic.periodStart && dayNum(today) - dayNum(basic.periodStart) > 3);
  return { kind: 'supplement', schemes: supplement } as const;
}

export function initiationTiming(schemes: Scheme[], today: string) {
  const scope = initiationTimingScope(schemes, today);
  return { crossYear: scope.kind === 'crossYear', supplement: scope.kind === 'supplement' && scope.schemes.length > 0 };
}

export function returnedConfiguration(doc: Doc, schemes: Scheme[], runtimes: Runtime[], masters: Master[] = []) {
  const ids = doc.type === 'initiation' ? doc.payload.items?.map((item) => item.schemeId) ?? []
    : doc.type === 'change' && doc.payload.draftId ? [doc.payload.draftId] : [];
  const rows = ids.map((id) => {
    const scheme = schemes.find((item) => item.id === id);
    const runtime = runtimes.find((item) => item.schemeId === id);
    if (!scheme || scheme.status !== 'draft' || (doc.type === 'initiation' && !runtime)) {
      return { id, scheme, errors: ['子方案草稿不可用，请核对原单。'], warnings: [], coveredNote: undefined, ledger: false };
    }
    const masterId = runtime?.masterId ?? runtimes.find((item) => item.schemeId === scheme.change?.fromId)?.masterId;
    const issues = configurationIssues(scheme, runtime, masters.find((item) => item.id === masterId), schemes);
    const errors = issues.filter((issue) => issue.level === 'error').map((issue) => issue.text);
    const warnings = issues.filter((issue) => issue.level === 'warn');
    return { id, scheme, errors, warnings, coveredNote: currentSubmitNote(scheme, warnings), ledger: runtime?.kind === 'ledger' };
  });
  const unexplained = rows.filter((row) => row.warnings.length > 0 && !row.coveredNote);
  return {
    rows,
    blocked: !rows.length || rows.some((row) => row.errors.length > 0),
    explanationKey: unexplained.length ? JSON.stringify(unexplained.map((row) => [row.id, warningCheckKey(row.warnings)])) : undefined,
  };
}
