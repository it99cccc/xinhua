import { buildSeed } from '@/mock/lifecycle';
import { carriedLimits, condKey } from '@/utils/indicatorLib';
import { setScopeMembers } from '@/utils/fixedRules';
import { applyPerson, caliberKey, ensureVariant, sameCaliber, setPolicy, objectFilters, objectThresholds, removeScope, scopeOf, policyText, takeOf, setProductScope, productLimits, productApplies, timeLimits, fixedDimsOf } from '@/utils/fixedRules';
import { checkScheme } from '@/utils/checks';
import { policyDeadlines, setDeadlineFor, liftPeriods, periodUsers, removeStatPeriod, setStatPeriod, sinkMembers } from '@/utils/fixedRules';
const w = buildSeed();
const s = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
const ok = (c: boolean, t: string) => console.log(c ? 'PASS' : 'FAIL', t);
const n0 = s.measures.length;
const v1 = ensureVariant(s, 'ZFYC', { scopeId: 'self', period: null });
const v2 = ensureVariant(s, 'ZFYC', { scopeId: 'self', period: null });
ok(v1 === v2 && s.measures.length === n0 + 1, '改选取值（直接增员 → 本人）：新建一种取值，重复选择不重复新建');
ok(caliberKey(s.measures.find((m) => m.id === v1)!) === caliberKey(s.measures.find((m) => m.id === 'ZFYC')!), '新取值与原指标同口径');
ok(ensureVariant(s, 'ZFYC', {}) === 'ZFYC', '取值不变时返回原指标');
setPolicy(s, { ...s.policy!, conversions: [{ id: 'a', scope: ['健康险主险'], pct: 80, applyTo: ['FYC', '保费'] }], excludeMonthSurrender: true });
const sib = sameCaliber(s, s.measures.find((m) => m.id === 'ZFYC')!);
ok(sib.length === 2 && sib.every((m) => m.conversions?.some((x) => x.factor === 0.8) && m.filters.some((f) => !f.fixed && (f.field as any).dimensionId === 'D04-13')), '旧结构的折算与剔除项并入指标口径：同口径各取值同步');
ok(s.measures.find((m) => m.id === 'TRAIN')!.filters.every((f) => !f.fixed), '非业绩类指标（结训人数）不受业绩认定口径影响');
ok(s.measures.find((m) => m.id === 'TRAIN')!.scopeId === 'directRecruit' && !scopeOf(s, 'directRecruit')!.members && s.measures.find((m) => m.id === 'TRAIN')!.filters.some((f) => !f.fixed && (f.field as any).dimensionId === 'D05-09'), '被统计人的条件（首次入司）是指标的人员维度，统计范围只登记归集关系');
ok(!s.measures.find((m) => m.id === 'ZCNT')!.conversions, '件数类指标不套用健康险折算');
s.participants.eligibility.items.push({ id: 'o1', field: { kind: 'dimension', dimensionId: 'D05-06' }, op: 'in', value: ['本科及以上'] });
applyPerson(s, { activeOnly: true, firstSignOnly: true, attendance: { newPct: 70, oldPct: null } });
ok(objectFilters(s).some((c) => c.id === 'o1') && objectFilters(s).length === 3 && objectThresholds(s).filter((x) => !x.master).length === 1 && JSON.stringify(s.participants.eligibility).includes('"value":70') && !JSON.stringify(s.participants.eligibility).includes('NEW-03'), '按简写重建对象条件：属性为人员筛选、出勤率为参加门槛，另行添加的筛选项保留');
ok(!checkScheme(s).some((i) => i.level === 'error' && i.section !== 'basic'), '修改后检查无新增必须处理项');

/* 选用另一个统计范围：先在方案对象登记，再新建取值，不改口径 */
{
  const t = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
  const base = t.measures.find((m) => m.id === 'ZFYC')!;
  const n = t.participants.scopes.length;
  const id = ensureVariant(t, 'ZFYC', { newScope: { relation: 'allRecruit' } });
  const v = t.measures.find((m) => m.id === id)!;
  ok(id !== 'ZFYC' && caliberKey(v) === caliberKey(base) && v.scopeId === 'allRecruit' && t.participants.scopes.length === n + 1, '选用未登记的归集关系：登记到方案对象并新建取值，口径不变');
  ok(ensureVariant(t, 'ZFYC', { newScope: { relation: 'allRecruit' } }) === id && t.participants.scopes.length === n + 1, '同一范围不重复登记、不重复新建取值');
  ok(JSON.stringify(takeOf(v)) !== JSON.stringify(takeOf(base)), '统计范围计入取值方式');
  ok(ensureVariant(t, id, { scopeId: 'self' }) !== id && t.measures.find((m) => m.id === ensureVariant(t, id, { scopeId: 'self' }))!.scopeId === 'self', '改为本人：另一种取值');
  removeScope(t, 'allRecruit');
  ok(t.measures.find((m) => m.id === id)!.scopeId === 'self' && !scopeOf(t, 'allRecruit'), '删除统计范围：选用它的指标退回本人');
  t.measures.find((m) => m.id === id)!.scopeId = 'directRecruit';
  setPolicy(t, { ...t.policy!, conversions: [
    { id: 'a', scope: ['健康险主险'], pct: 70, applyTo: ['FYC'] },
    { id: 'b', scope: ['意外险', '医疗险'], pct: 50, applyTo: ['保费'] },
  ] });
  const z = t.measures.find((m) => m.id === 'ZFYC')!;
  ok(z.conversions?.length === 1 && z.conversions[0].factor === 0.7 && t.measures.find((m) => m.id === id)!.scopeId === 'directRecruit', '折算多行：FYC 只套用适用 FYC 的行；统计范围保留');
  ok(!t.measures.find((m) => m.id === 'ZCNT')!.conversions, '折算不作用于件数');
  const sign = z.filters.find((f) => f.fixed === 'signBy');
  ok(sign?.value === '统计月次月5日' && policyText(t.policy, t).replace(/\s/g, '').includes('统计月次月5日前客户签收'), '签收截止引用滚动节点并展开为条件');
  t.basic.milestones.find((m) => m.id === 'ms-sign')!.rule = { kind: 'monthly', monthOffset: 1, day: 6 };
  setPolicy(t, t.policy);
  ok(t.measures.find((m) => m.id === 'ZFYC')!.filters.find((f) => f.fixed === 'signBy')?.value === '统计月次月6日', '修改节点后重新展开');
  ok(t.measures.find((m) => m.id === 'TRAIN')!.period?.mode === 'milestone' && !t.measures.find((m) => m.id === 'ZZ')!.period, '指标统计期间引用时间节点；与奖励项期间相同的单独期间已去掉');
}
/* 旧样例（无保单筛选、旧节点结构）正常 */
{
  const legacy = w.schemes.filter((x) => !x.id.startsWith('S-HB-4'));
  ok(legacy.every((x) => { try { checkScheme(x); return true; } catch { return false; } }), `旧样例检查正常（${legacy.length} 个）`);
  const old = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
  old.policy = { basis: '承保日', signBy: '2026-08-05', healthPct: 80 } as never;
  setPolicy(old, old.policy);
  ok(!!old.policy!.signNode && old.policy!.conversions === undefined && old.policy!.healthPct === undefined && old.measures.some((m) => m.conversions?.some((x) => x.factor === 0.8)), '旧结构（签收日期、健康险比例）迁移为节点引用和指标折算');
}

/* ---------- 产品范围：维度在方案里选，口径在指标里定 ---------- */
{
  const p = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
  const perf = p.measures.filter((m) => productApplies(m.source.indicatorId));
  const other = p.measures.filter((m) => !productApplies(m.source.indicatorId));
  const keys = p.measures.map((m) => caliberKey(m));
  setProductScope(p, [{ id: 'x1', field: { kind: 'dimension', dimensionId: 'D04-30' }, op: 'in', value: ['3年交'] }]);
  ok(perf.length > 0 && perf.every((m) => productLimits(p.measures.find((x) => x.id === m.id)!).length === 1), '方案设置产品范围后，业绩类指标全部带上');
  ok(other.every((m) => productLimits(p.measures.find((x) => x.id === m.id)!).length === 0), '非业绩类指标不受产品范围影响');
  ok(p.measures.every((m, i) => caliberKey(m) === keys[i]), '产品范围不改变指标口径');
  const own = ensureVariant(p, perf[0].id, { product: [] });
  ok(own !== perf[0].id && p.measures.find((m) => m.id === own)!.ownProduct === true && productLimits(p.measures.find((m) => m.id === own)!).length === 0, '引用处单独设置为不限：新建一种取值');
  setProductScope(p, [{ id: 'x2', field: { kind: 'dimension', dimensionId: 'D04-30' }, op: 'in', value: ['5年交'] }]);
  ok(productLimits(p.measures.find((m) => m.id === own)!).length === 0 && JSON.stringify(productLimits(p.measures.find((m) => m.id === perf[0].id)!)[0].value) === '["5年交"]', '修改方案产品范围：跟随的指标同步，单独设置的不变');
  ok(ensureVariant(p, own, { product: null }) === perf[0].id, '改回按方案：回到原取值，不重复新建');
}

/* ---------- 日期要求并入业绩认定；人员维度并入统计范围 ---------- */
{
  const p = structuredClone(w.schemes.find((x) => x.id === 'S-HB-31')!);
  const fyp = p.measures.find((m) => m.id === 'FYP')!;
  ok((p.policy?.dates ?? []).length === 1 && !fyp.ownTime && timeLimits(fyp).length === 1, '各指标相同的日期要求上收为业绩认定（与回单录入截止相同的不重复保留）');
  const own = ensureVariant(p, 'FYP', { times: [] });
  ok(own !== 'FYP' && p.measures.find((m) => m.id === own)!.ownTime === true && timeLimits(p.measures.find((m) => m.id === own)!).length === 0, '旧数据兼容：指标另设日期要求为不设');
  setPolicy(p, { ...p.policy!, dates: [] });
  ok(timeLimits(p.measures.find((m) => m.id === 'FYP')!).length === 0, '修改业绩认定的日期要求：跟随的指标同步');
  ok(ensureVariant(p, own, { times: null }) === 'FYP', '改回按业绩认定：回到原取值');
  const q = w.schemes.find((x) => x.id === 'S-HB-47')!; const zz = q.measures.find((m) => m.id === 'ZZ')!;
  ok(zz.ref?.name === '试用营销员转正人力' && Object.keys(zz.source.slices ?? {}).length === 1, '人力类指标可在指标里限定维度（职级），作为常用指标保留');
  const r = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!); const pm = r.measures.find((m) => productApplies(m.source.indicatorId))!;
  pm.filters.push({ id: 'own1', field: { kind: 'dimension', dimensionId: 'D04-30' }, op: 'in', value: ['3年交'] });
  setProductScope(r, [{ id: 'x1', field: { kind: 'dimension', dimensionId: 'D04-30' }, op: 'in', value: ['5年交'] }, { id: 'x2', field: { kind: 'dimension', dimensionId: 'D04-06' }, op: 'in', value: ['分红险'] }]);
  ok(fixedDimsOf(pm).includes('D04-30') && !fixedDimsOf(pm).includes('D04-06') && productLimits(pm).length === 1 && JSON.stringify(productLimits(pm)[0].value) === '["分红险"]', '指标已限定的维度以指标为准，方案保单范围只对其余维度生效');
}

/* 统计期间在方案登记（对象与范围页），奖励项、指标只选用 */
{
  ok(w.schemes.every((x) => x.participants.scopes.every((sc) => !sc.members?.length)), '样例：统计范围不再带被统计人条件');
  ok(w.schemes.every((x) => [...x.rewards.map((r) => r.period), ...x.measures.map((m) => m.period)].every((p) => !p || p.mode === 'scheme' || (x.statPeriods ?? []).some((sp) => JSON.stringify(sp.spec) === JSON.stringify(p)))), '样例：奖励项、指标用到的非方案期间都已登记为方案的统计期间');
  const t = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
  const sp = t.statPeriods!.find((x) => periodUsers(t, x.spec).measures.length > 0)!;
  const users = periodUsers(t, sp.spec).measures.map((m) => m.id);
  setStatPeriod(t, sp.id, { mode: 'fixed', start: '2026-07-05', end: '2026-07-25' });
  ok(users.every((id) => JSON.stringify(t.measures.find((m) => m.id === id)!.period) === JSON.stringify({ mode: 'fixed', start: '2026-07-05', end: '2026-07-25' })), '修改登记的统计期间：选用它的指标同步');
  removeStatPeriod(t, sp.id);
  ok(!t.statPeriods?.some((x) => x.id === sp.id) && users.every((id) => !t.measures.find((m) => m.id === id)!.period), '删除登记的统计期间：指标回到按使用位置取值');
  const u = structuredClone(w.schemes.find((x) => x.id === 'S-HB-23')!);
  u.rewards[0].period = { mode: 'fixed', start: '2026-01-01', end: '2026-01-31' };
  liftPeriods(u); liftPeriods(u);
  ok(u.statPeriods?.length === 1, '旧数据归并：奖励项上的单独期间登记为方案统计期间，重复执行不重复登记');
  u.participants.scopes.push({ id: 'team', relation: 'team', level: '部', members: [{ id: 'm1', field: { kind: 'dimension', dimensionId: 'D05-09' }, op: 'in', value: ['首次入司'] }] } as never);
  const pm = u.measures[0]; pm.scopeId = 'team';
  sinkMembers(u);
  ok(pm.scopeId === 'team' && !scopeOf(u, 'team')!.members && pm.filters.some((f) => f.id === `mb-${pm.id}-D05-09`), '旧数据归并：范围内人员条件并入指标的人员维度，范围保留');
  ok(checkScheme(t).every((i) => !/被统计对象条件/.test(i.text)), '检查项不再出现被统计对象条件');
}

/* 业绩认定可配置：任意业绩日期都可设截止要求，不限于客户签收、回单录入 */
{
  const t = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
  const before = policyDeadlines(t.policy).length; const ms0 = t.basic.milestones.length;
  setDeadlineFor(t, 'D04-22', { kind: 'monthly', monthOffset: 1, day: 10 });
  const z = t.measures.find((m) => m.id === 'ZFYC')!;
  ok(policyDeadlines(t.policy).length === before + 1 && z.filters.some((f) => f.fixed === 'dl-D04-22' && (f.field as any).dimensionId === 'D04-22' && f.op === 'lte' && f.value === '统计月次月10日'), '回访成功日期可设按统计月滚动的截止，并展开到业绩类指标');
  ok(/统计月次月10日前回访成功/.test(policyText(t.policy, t)), '摘要文字包含新增的截止要求');
  ok(!t.measures.find((m) => m.id === 'TRAIN')!.filters.some((f) => f.fixed === 'dl-D04-22'), '非业绩类指标不受影响');
  setDeadlineFor(t, 'D04-22', { kind: 'deadline', end: '2026-08-15' });
  ok(policyDeadlines(t.policy).length === before + 1 && t.basic.milestones.length === ms0 + 1 && z.filters.find((f) => f.fixed === 'dl-D04-22')?.value === '2026-08-15', '同一日期只保留一条截止，改为固定日期后同步');
  setDeadlineFor(t, 'D04-22', null);
  ok(policyDeadlines(t.policy).length === before && t.basic.milestones.length === ms0 && !z.filters.some((f) => f.fixed === 'dl-D04-22'), '取消截止后节点与指标上的条件一并移除');
  const u = structuredClone(w.schemes.find((x) => x.id === 'S-HB-23')!); delete u.policy;
  setDeadlineFor(u, 'NEW-04', { kind: 'deadline', end: null });
  ok(!!u.policy?.signNode && checkScheme(u).some((i) => i.level === 'error' && /客户签收截止请填写日期/.test(i.text) && i.section === 'participants'), '固定日期截止未填日期时在对象与范围提示');
  setDeadlineFor(u, 'NEW-04', null);
  ok(!u.policy, '全部取消后不保留空的业绩认定');
}

/* 保单状态、剔除保单并入保单范围：方案设一次，对未自带的业绩指标生效；指标自带的以指标为准，并在方案页自动列出 */
{
  const t = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
  const C = (id: string, op: any, value?: unknown) => ({ id: `t-${id}`, field: { kind: 'dimension' as const, dimensionId: id }, op, value });
  const perf = t.measures.filter((m) => productApplies(m.source.indicatorId));
  const own = (m: any, id: string) => m.filters.some((f: any) => !f.fixed && f.field.dimensionId === id);
  setProductScope(t, [C('D04-11', 'in', ['回访成功']), C('D04-14', 'isTrue')]);
  ok(perf.length > 0 && perf.every((m) => own(m, 'D04-11') !== m.filters.some((f) => f.fixed === 'prod' && (f.field as any).dimensionId === 'D04-11')), '方案设“须回访成功”：指标未自带的加上，已自带的不重复');
  ok(perf.every((m) => own(m, 'D04-14') || m.filters.some((f) => f.fixed === 'prod' && (f.field as any).dimensionId === 'D04-14')) && !t.measures.find((m) => m.id === 'TRAIN')!.filters.some((f) => f.fixed === 'prod'), '方案设“剔除自保件”对业绩类指标生效，非业绩类不受影响');
  const cl = carriedLimits(t);
  ok(cl.policy.some((x) => x.name === '保单状态' && /回访成功/.test(x.rest) && x.dim === 'D04-11' && x.names.length > 0), '指标自带的“须回访成功”自动汇总，标明来自哪些指标');
  ok((cl.person.directRecruit ?? []).some((x) => x.names.length > 0), '指标对被统计人员的限定按统计范围归集');
  {
    const u = structuredClone(w.schemes.find((x) => x.id === 'S-HB-43')!);
    const part = carriedLimits(u).policy.find((x) => !x.all);
    const cnt = (s2: typeof u, k: string) => s2.measures.filter((m) => productApplies(m.source.indicatorId) && m.filters.some((f) => condKey(f) === k)).length;
    if (part) { const n0 = cnt(u, part.key); setProductScope(u, [...(u.productScope ?? []), { ...structuredClone(part.cond), id: 'ap1', fixed: undefined }]);
      ok(cnt(u, part.key) === u.measures.filter((m) => productApplies(m.source.indicatorId)).length && cnt(u, part.key) > n0 && carriedLimits(u).policy.find((x) => x.key === part.key)!.names.length === part.names.length, '部分指标自带的条件“应用到全部指标”：其余业绩指标补上，自带的不重复'); }
    else ok(true, '（样例中没有部分覆盖的保单条件）');
    const tr = u.measures.find((m) => m.id === 'TRAIN')!; const peer = u.measures.filter((m) => m.scopeId === tr.scopeId);
    setScopeMembers(u, tr.scopeId, [C('D05-08', 'eq', '在职'), C('D05-09', 'in', ['首次入司'])]);
    ok(peer.every((m) => m.filters.some((f) => f.fixed === 'scope' && (f.field as any).dimensionId === 'D05-08')) && u.measures.filter((m) => m.scopeId === 'self').every((m) => !m.filters.some((f) => f.fixed === 'scope')), '统计范围的人员筛选展开到选用该范围的指标，本人范围的指标不受影响');
    ok(peer.every((m) => m.filters.filter((f) => (f.field as any).dimensionId === 'D05-09').length <= 1) && !tr.filters.some((f) => f.fixed === 'scope' && (f.field as any).dimensionId === 'D05-09'), '指标自带的同一字段以指标为准，不重复展开');
    ok(caliberKey(tr) === caliberKey(w.schemes.find((x) => x.id === 'S-HB-43')!.measures.find((m) => m.id === 'TRAIN')!), '范围的人员筛选不改变指标口径');
    setScopeMembers(u, tr.scopeId, []);
    ok(u.measures.every((m) => !m.filters.some((f) => f.fixed === 'scope')) && !scopeOf(u, tr.scopeId)!.members, '清空后展开的条件一并移除');
  }
  const before = JSON.stringify(t.productScope);
  carriedLimits(t);
  ok(JSON.stringify(t.productScope) === before && !JSON.stringify(t.productScope).includes('指标自带'), '汇总只读：不写入方案的保单范围');
  setProductScope(t, []);
  ok(t.measures.every((m) => !m.filters.some((f) => f.fixed === 'prod')), '清空保单范围后展开的条件一并移除');
}
