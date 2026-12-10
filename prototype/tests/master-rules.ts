/** 主方案通用规则与子方案继承 */
import { buildSeed } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import type { Scheme } from '@/types/scheme';
import { objectFilters, objectThresholds } from '@/utils/fixedRules';
import {
  deviations, inheritedRules, masterCapUsage, masterClauseLines, masterConflicts, masterRuleList, overrideRule, restoreRule,
  ruleHeld, saveMasterRules, staleMasterRules, syncWorld,
} from '@/utils/masterRules';

let failed = 0;
const ok = (c: boolean, t: string) => { if (!c) failed++; console.log(c ? 'PASS' : 'FAIL', t); };
const MID = 'M-HB-2607A';
const fresh = () => structuredClone(buildSeed());
const master = (w: ReturnType<typeof buildSeed>) => w.lc.masters.find((x) => x.id === MID)!;
const sub = (w: { schemes: Scheme[] }, id: string) => w.schemes.find((x) => x.id === id)!;
const user = USERS.find((u) => u.id === master(buildSeed()).createdById) ?? USERS.find((u) => u.orgId === master(buildSeed()).orgId && u.channel === master(buildSeed()).channel)!;
const ctx = (w: ReturnType<typeof buildSeed>) => ({ w, user, now: '2026-07-01 10:00' });

/* 样例：湖北 7 月第九部分上收 */
{
  const w = fresh();
  const m = master(w);
  const list = masterRuleList(m.rules);
  ok(list.length >= 6 && list.some((r) => r.key === 'policy') && list.some((r) => r.section === 'threshold'), '主方案登记了出勤门槛、业绩认定、计税、追回、解释等通用规则');
  ok(list.find((r) => r.key === 'tax')?.strength === 'lock', '发文要求个人奖励统一合并佣金计税');
  const attendance = list.find((r) => r.section === 'threshold')!.text;
  ok(attendance.includes('新人（未产生13个月继续率） 且 出勤率 ≥ 60%') &&
    attendance.includes('非新人（已产生13个月继续率） 且 出勤率 ≥ 40%') &&
    !attendance.includes('补充筛选项'), '出勤门槛显示实际条件并准确区分新人和非新人');
  const person = sub(w, 'S-HB-43'); const org = sub(w, 'S-HB-44');
  ok(objectThresholds(person).some((x) => x.master?.startsWith('threshold:')) && !objectThresholds(org).some((x) => x.master), '人员子方案带入出勤门槛；机构子方案不带入');
  ok(org.masterRules?.na?.includes('tax') === true && inheritedRules(org, m).filter((r) => r.state === 'na').length === 3, '机构对象：人员类规则自动判为不适用');
  ok(person.settlement.clawbacks.filter((c) => c.master).length === 2 && org.settlement.clawbacks.filter((c) => c.master).length === 1, '追回规则带入；离职/解约只对人员适用');
  ok(person.settlement.interpretation === m.rules!.carrier.settlement.interpretation && !!person.policy && person.policy.basis === m.rules!.carrier.policy!.basis, '解释与修订、业绩认定按主方案');
  ok(syncWorld(w) === w, '同步是幂等的：没有变化时返回原对象');
  ok(masterClauseLines(person, m).length >= 5 && masterClauseLines(org, m).length === masterClauseLines(person, m).length - 3, '方案说明的通用条款：不适用的规则不列出');
}

/* 统一执行：子方案改不动 */
{
  const w = fresh();
  const s = sub(w, 'S-HB-43');
  s.settlement.interpretation = '子方案自行改写';
  s.settlement.clawbacks = s.settlement.clawbacks.filter((c) => !c.master);
  s.participants.eligibility.items = s.participants.eligibility.items.filter((x) => !x.master);
  const s2 = sub(syncWorld(w), 'S-HB-43');
  ok(s2.settlement.interpretation === master(w).rules!.carrier.settlement.interpretation && s2.settlement.clawbacks.filter((c) => c.master).length === 2 && objectThresholds(s2).some((x) => x.master), '统一执行的规则被改动或删除后，同步时恢复');
  ok(ruleHeld(inheritedRules(s2, master(w)), 'policy') && ruleHeld(inheritedRules(s2, master(w)), 'tax'), '统一执行与未调整的默认沿用规则，界面不可直接修改');
}

/* 默认沿用：调整须有原因，可恢复 */
{
  const w = fresh();
  const m = master(w);
  const s = sub(w, 'S-HB-43');
  m.rules!.strength.tax = 'default'; // 独立验证可调整规则的能力
  overrideRule(s, m, 'tax', '', { at: 't', by: 'u' });
  ok(!s.masterRules?.overrides.tax, '不填原因不能调整');
  overrideRule(s, m, 'policy', '想改', { at: 't', by: 'u' });
  ok(!s.masterRules?.overrides.policy, '统一执行的规则不能调整');
  overrideRule(s, m, 'tax', '本方案奖励为实物，按偶然所得', { at: '2026-07-01 10:00', by: '测试' });
  s.settlement.tax = '偶然所得';
  const w2 = syncWorld(w); const s2 = sub(w2, 'S-HB-43');
  ok(s2.settlement.tax === '偶然所得' && inheritedRules(s2, m).find((r) => r.key === 'tax')?.state === 'adjusted', '调整后按本方案设置执行，同步不覆盖');
  const d = deviations(s2, m);
  ok(d.length === 1 && d[0].now === '偶然所得' && /合并佣金计税/.test(d[0].from) && !!d[0].reason, '与主方案不一致的规则单独列出（原规定、现设置、原因）');
  ok(masterClauseLines(s2, m).some((x) => /本方案已调整/.test(x)), '方案说明标注已调整');
  const s3 = structuredClone(s2); restoreRule(s3, m, 'tax');
  const s4 = sub(syncWorld({ ...w2, schemes: w2.schemes.map((x) => (x.id === s3.id ? s3 : x)) }), 'S-HB-43');
  ok(s4.settlement.tax === '合并佣金计税' && !deviations(s4, m).length, '恢复沿用后回到主方案规定');
}

/* 主方案改规则：草稿跟随，已提交的锁定版本 */
{
  const w = fresh();
  const locked = sub(w, 'S-HB-42'); locked.status = 'reviewing';
  const rules = structuredClone(master(w).rules!);
  rules.carrier.settlement.interpretation = '以分公司正式发文为准';
  rules.carrier.settlement.clawbacks.push({ id: 'cb9', trigger: '退保', action: '全额追回' });
  rules.strength['clawback:cb9'] = 'default';
  rules.strength['clawback:gone'] = 'default';
  ok(saveMasterRules(ctx(w), MID, rules) === true && master(w).rules!.version === 2 && !('clawback:gone' in master(w).rules!.strength), '保存规则：版本递增，清理无对应规则的强度登记');
  ok(saveMasterRules(ctx(w), MID, structuredClone(master(w).rules!)) === false && master(w).rules!.version === 2, '内容未变时不产生新版本');
  const w2 = syncWorld(w);
  const draft = sub(w2, 'S-HB-43'); const kept = sub(w2, 'S-HB-42');
  ok(draft.settlement.interpretation === '以分公司正式发文为准' && draft.settlement.clawbacks.some((c) => c.master === 'clawback:cb9') && draft.masterRules?.version === 2, '草稿子方案随主方案更新');
  ok(kept.settlement.interpretation !== '以分公司正式发文为准' && kept.masterRules?.version === 1, '已提交的子方案停在原规则版本');
  ok(staleMasterRules(kept, master(w2))?.to === 2 && !staleMasterRules(draft, master(w2)), '已提交的子方案提示主方案规则有更新');

  // 取消规则：带入的条目移除；此前调整过的留作本方案设置
  const adj = sub(w2, 'S-HB-41');
  overrideRule(adj, master(w2), 'clawback:cb9', '本方案不涉及退保', { at: 't', by: 'u' });
  const row = adj.settlement.clawbacks.find((c) => c.master === 'clawback:cb9')!; row.action = '按比例追回';
  const next = structuredClone(master(w2).rules!);
  next.carrier.settlement.clawbacks = next.carrier.settlement.clawbacks.filter((c) => c.id !== 'cb9');
  saveMasterRules(ctx(w2), MID, next);
  const w3 = syncWorld(w2);
  ok(!sub(w3, 'S-HB-43').settlement.clawbacks.some((c) => c.trigger === '退保'), '主方案取消规则：未调整的子方案随之移除');
  const left = sub(w3, 'S-HB-41').settlement.clawbacks.find((c) => c.trigger === '退保');
  ok(!!left && !left.master && left.action === '按比例追回' && !sub(w3, 'S-HB-41').masterRules?.overrides['clawback:cb9'], '主方案取消规则：调整过的保留为本方案自己的设置');
}

/* 人员筛选、保单范围、门槛指标 */
{
  const w = fresh();
  const rules = structuredClone(master(w).rules!);
  rules.carrier.participants.eligibility.items.unshift({ id: 'f1', field: { kind: 'dimension', dimensionId: 'D05-08' }, op: 'eq', value: '在职' });
  rules.carrier.productScope = [{ id: 'p1', field: { kind: 'dimension', dimensionId: 'D04-13' }, op: 'isFalse' }];
  saveMasterRules(ctx(w), MID, rules);
  const own = sub(w, 'S-HB-43');
  const hadOwnActive = objectFilters(own).filter((c) => c.field.kind === 'dimension' && c.field.dimensionId === 'D05-08').length;
  const w2 = syncWorld(w);
  const p = sub(w2, 'S-HB-43'); const o = sub(w2, 'S-HB-44');
  const actives = objectFilters(p).filter((c) => c.field.kind === 'dimension' && c.field.dimensionId === 'D05-08');
  ok(actives.length === 1 && actives[0].master === 'filter:f1', `人员筛选带入；子方案原有相同条件不重复（原有 ${hadOwnActive} 条）`);
  ok(!objectFilters(o).some((c) => c.master) && o.masterRules?.na?.includes('filter:f1') === true, '人员属性筛选对机构子方案不适用');
  ok((p.productScope ?? []).some((c) => c.master === 'product:p1') && (o.productScope ?? []).some((c) => c.master === 'product:p1'), '保单范围对两类对象都带入');
  ok(p.measures.filter((x) => x.source.indicatorId === 'IDX-66').length === 1, '门槛引用的指标：同口径只保留一个取值');
  p.participants.eligibility.items.push({ id: 'x1', field: { kind: 'dimension', dimensionId: 'D05-08' }, op: 'eq', value: '离职' });
  ok(masterConflicts(p, master(w2)).some((c) => c.section === 'filter'), '本方案另设的筛选与主方案规则落在同一筛选项：给出冲突');
  // 改为机构对象后人员类规则退出
  const turned = structuredClone(p); turned.participants.objectType = 'org';
  turned.participants.eligibility.items = turned.participants.eligibility.items.filter((x) => x.id !== 'x1');
  const t = sub(syncWorld({ ...w2, schemes: w2.schemes.map((x) => (x.id === turned.id ? turned : x)) }), 'S-HB-43');
  ok(!t.participants.eligibility.items.some((x) => x.master) && !t.settlement.clawbacks.some((c) => c.master === 'clawback:cb1'), '奖励对象改为机构：人员类规则退出');
}

/* 子方案之间的关系、主方案总额上限 */
{
  const w = fresh();
  const rules = structuredClone(master(w).rules!);
  rules.relations = [{ id: 'r1', a: 'S-HB-41', b: 'S-HB-42', relation: 'highest', note: '同一新人只取较高一项' }, { id: 'r2', a: 'S-HB-41', b: 'S-NOT-EXIST', relation: 'exclusive' }];
  rules.cap = { amount: 200000, overflow: 'prorate' };
  saveMasterRules(ctx(w), MID, rules);
  ok(master(w).rules!.relations.length === 1, '指向不存在子方案的关系在保存时清理');
  const w2 = syncWorld(w);
  const a = sub(w2, 'S-HB-41'); const b = sub(w2, 'S-HB-42'); const c = sub(w2, 'S-HB-43');
  ok(a.settlement.crossScheme.some((x) => x.schemeId === 'S-HB-42' && x.relation === 'highest' && x.master === 'relation:r1') && b.settlement.crossScheme.some((x) => x.schemeId === 'S-HB-41' && x.master) && a.settlement.crossSchemePolicy === 'specified', '子方案关系写到双方的兼得设置');
  ok(!c.settlement.crossScheme.some((x) => x.master), '无关子方案不受影响');
  ok(masterClauseLines(a, master(w2), w2.schemes).some((x) => /择高享受/.test(x)) && masterClauseLines(a, master(w2), w2.schemes).some((x) => /总额上限/.test(x)), '方案说明列出子方案关系与总额上限');
  const kids = w2.lc.runtimes.filter((r) => r.masterId === MID).map((r) => sub(w2, r.schemeId));
  const use = masterCapUsage(master(w2), kids)!;
  ok(use.cap === 200000 && use.total === 210000 && use.over, '子方案预算合计超过主方案总额上限时给出提示');
  const next = structuredClone(master(w2).rules!); next.relations = [];
  saveMasterRules(ctx(w2), MID, next);
  const a2 = sub(syncWorld(w2), 'S-HB-41');
  const before = sub(buildSeed(), 'S-HB-41').settlement;
  ok(!a2.settlement.crossScheme.some((x) => x.master) && a2.settlement.crossSchemePolicy === before.crossSchemePolicy && a2.settlement.crossScheme.length === before.crossScheme.length, '取消关系后恢复子方案原兼得设置');
}

/* 权限 */
{
  const w = fresh();
  const outsider = USERS.find((u) => u.orgId.startsWith('ZJ'))!;
  let threw = false;
  try { saveMasterRules({ w, user: outsider, now: 't' }, MID, structuredClone(master(w).rules!)); } catch { threw = true; }
  ok(threw, '其他机构人员不能维护主方案通用规则');
}

console.log(failed ? `\n${failed} 项未通过` : '\n全部通过');
if (failed) process.exitCode = 1;
