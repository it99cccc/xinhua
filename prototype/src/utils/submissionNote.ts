import type { Scheme } from '@/types/scheme';
import type { Issue } from './checks';

/** 审批说明对应当时须说明的事项及配置口径。 */
export function warningCheckKey(issues: Issue[]): string | undefined {
  const warnings = issues.filter((issue) => issue.level === 'warn')
    .map((issue) => JSON.stringify([issue.section, issue.path, issue.rewardId, issue.text,
      ...(issue.explanationScope !== undefined ? [issue.explanationScope] : []),
    ]))
    .sort();
  return warnings.length ? JSON.stringify(warnings) : undefined;
}

export function currentSubmitNote(scheme: Pick<Scheme, 'submitNote' | 'submitNoteCheckKey'>, issues: Issue[]): string | undefined {
  return scheme.submitNoteCheckKey === warningCheckKey(issues) ? scheme.submitNote?.trim() || undefined : undefined;
}
