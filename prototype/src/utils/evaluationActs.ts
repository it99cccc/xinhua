/** 评价单的填写动作：结构化评价内容的保存、带入系统生成的评估底稿文字 */
import type { DocPayload } from '@/types/lifecycle';
import { BizError, type Ctx } from './engine';
import { draftText, evalAnalysis, suggestFollowUp, suggestRating } from './evaluation';
import { candidateCheck } from './schemeLibrary';

const fail: (m: string) => never = (m) => { throw new BizError(m); };
function draftOf(c: Ctx, docId: string) {
  const doc = c.w.lc.docs.find((d) => d.id === docId) ?? fail('单据不存在');
  if (doc.type !== 'evaluate') fail('不是评价单');
  if (doc.status !== 'draft') fail('单据已提交，不能修改');
  if (doc.createdBy !== c.user.id) fail('仅发起人可修改');
  return doc;
}
export type EvalPatch = Pick<DocPayload, 'rating' | 'ratingReason' | 'conclusion' | 'problems' | 'suggestion' | 'followUp' | 'recommend' | 'recommendNote'>;
export function setEvalExtra(c: Ctx, docId: string, patch: EvalPatch) {
  const doc = draftOf(c, docId);
  Object.assign(doc.payload, patch);
  if (patch.rating && patch.rating === doc.payload.sysRating) doc.payload.ratingReason = undefined;
}
/** 带入系统底稿：成效、问题、改进建议中尚未填写的栏目按系统分析结果填入；overwrite 为真时全部重填 */
export function fillEvalDraft(c: Ctx, docId: string, overwrite = false) {
  const doc = draftOf(c, docId);
  const p = doc.payload; const m = p.metrics!;
  const s = c.w.schemes.find((x) => x.id === doc.schemeIds[0]) ?? fail('方案不存在');
  const rt = c.w.lc.runtimes.find((r) => r.schemeId === s.id) ?? fail('方案不存在');
  const t = draftText(evalAnalysis(c.w.lc, c.w.schemes, s, rt, m, c.now.slice(0, 10)), m);
  if (overwrite || !p.conclusion?.trim()) p.conclusion = t.conclusion;
  if (overwrite || !p.problems?.trim()) p.problems = t.problems;
  if (overwrite || !p.suggestion?.trim()) p.suggestion = t.suggestion;
  p.sysRating ??= suggestRating(m).rating;
  p.followUp ??= suggestFollowUp(p.rating);
  p.recommend ??= candidateCheck(rt, { ...doc, status: 'approved' }).ok;
}
