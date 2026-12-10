import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeed, TODAY } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { commonIndicators } from '@/mock/library';
import { activeUsers } from '@/utils/effectiveUsers';
import { candidates, canExtract, submitTemplate, reviewTemplate, reviseTemplate, setTemplateEnabled, recordTemplateRef, recommendTemplate, refRows } from '@/utils/schemeLibrary';
import { commonDef, formulaResolver, referCommon, saveIndicator, reviewIndicator, submitIndicator } from '@/utils/indicatorLib';
import { analyzeFormula } from '@/utils/compositeFormula';
import { suggestFollowUp, suggestRating } from '@/utils/evaluation';
import { addParam, cancelPendingParam, currentVersion, ownAdmin, paramVersions, reviseParam } from '@/utils/libadmin';
import { genEvaluate, submitDraft } from '@/utils/engine';

function fixture() {
  const w = buildSeed();
  const ctx = (id: string) => ({ w, user: USERS.find(u => u.id === id)!, now: TODAY + ' 12:01' });
  return { w, ctx };
}

test('评价无量化目标可人工评级，不能自动判差；真实零与正常评价保留原规则', () => {
  const { w, ctx } = fixture();
  const s = w.schemes.find(s => s.basic.orgId === 'HB' && s.basic.channel === '个险' && s.status === 'settled' && !w.lc.docs.some(d => d.type === 'evaluate' && d.schemeIds.includes(s.id)))!;
  const c = ctx('u-hb-1');
  const id = genEvaluate(c,s.id);
  const d = w.lc.docs.find(d => d.id === id)!;
  const m = d.payload.metrics!;
  assert.equal(suggestRating({...m,targetRate:null}).rating, undefined);
  assert.equal(suggestRating({...m,targetRate:0}).rating,'较差');
  assert.equal(suggestFollowUp(undefined),undefined);
  d.payload.metrics = { ...m,targetRate:null };
  d.payload.rating = undefined; d.payload.sysRating = undefined; d.payload.conclusion = '按实际成效评价';
  assert.throws(() => submitDraft(c,id), /评价等级/);
  d.payload.rating = '良好'; submitDraft(c,id); assert.equal(d.status,'approving');
});

test('模板候选、退回重审、引用版本和旧记录的边界', () => {
  const { w,ctx }=fixture();
  const owner=ctx('u-hb-1'),head=ctx('u-hb-2');
  const cs=candidates(w.lc,w.schemes).filter(c=>c.s.basic.orgId==='HB' && c.s.basic.channel==='个险');
  const good=cs.find(canExtract)!;
  const x={name:'分档测试',scene:'销售专项',highlights:'分档奖励'};
  const bad=cs.find(c=>!canExtract(c));
  if(bad) assert.throws(()=>submitTemplate(owner,bad.s.id,x), /方案须|台账/);
  const id=submitTemplate(owner,good.s.id,x);
  const t=w.lc.templates.find(t=>t.id===id)!;
  assert.throws(()=>reviewTemplate(owner,id,true),/负责人/);
  reviewTemplate(head,id,false,'补充条件');
  assert.throws(()=>setTemplateEnabled(head,id,true),/审核/);
  reviseTemplate(head,id,x,'已补充');assert.equal(t.status,'待审核');
  reviewTemplate(head,id,true);
  recordTemplateRef(owner,id,'test-copy');
  recordTemplateRef(owner,id,'test-copy');
  t.refs!.push({schemeId:'old-copy',orgId:'HB',by:'经办',at:TODAY});
  reviseTemplate(head,id,{...x,highlights:'新的说明'},'补充说明');
  assert.equal(t.version,3);
  const rows=refRows(w.lc,w.schemes,t);
  assert.deepEqual(rows.map(r=>r.version),[2,undefined]);
});

test('模板无人可审时保留原状态、版本和候选资格', () => {
  const { w, ctx } = fixture();
  const owner = ctx('u-hb-1'), head = ctx('u-hb-2');
  const source = candidates(w.lc, w.schemes).find(c => c.s.basic.orgId === 'HB' && canExtract(c))!.s;
  const x = {name:'专项',scene:'分档',highlights:'按业绩奖励'};
  const users = ownAdmin(owner).users;
  const off = {off:true,by:'验收',at:TODAY};
  users[head.user.id] = off;
  const seq = w.lc.seq;
  assert.throws(() => submitTemplate(owner,source.id,x),/缺少在岗/);
  assert.equal(w.lc.seq,seq);
  delete users[head.user.id];
  const id = submitTemplate(owner,source.id,x);
  reviewTemplate(head,id,true);
  const t = w.lc.templates.find(t=>t.id===id)!;
  users[head.user.id] = off;
  assert.throws(()=>reviseTemplate(owner,id,{...x,name:'新名称'},'更新'),/缺少在岗/);
  assert.equal(t.version,1);assert.equal(t.name,x.name);
  users['u-hq-2']=off;
  assert.throws(()=>recommendTemplate(owner,id,'跨机构复用'),/总公司.*渠道部门负责人/);
  assert.equal(t.promotions?.length??0,0);
});

test('指标退回复核记录可追溯，跨人复核保持有效', () => {
  const {w,ctx}=fixture();
  const submitter = 'u-hq-1';
  const common = commonIndicators.find(c => c.mode === 'ontology')!;
  const def = commonDef(common);
  delete def.source.common;
  const id = saveIndicator(ctx(submitter), { name:'分层复核验收', level:'hq', def: { ...def, aggregate: 'max' } });
  const ci = w.lc.indicators.find(i => i.id === id)!;
  submitIndicator(ctx(submitter),id);
  const head=activeUsers(w.lc).find(u=>u.id!==(submitter) && u.orgId==='HQ' && w.lc.settings.perms[u.role]?.includes('ind.review'))!;
  assert.throws(()=>reviewIndicator(ctx(submitter),ci.id,true));
  reviewIndicator(ctx(head.id),ci.id,false,'请写清统计对象');
  assert.equal(ci.reviewHistory?.[0].comment,'请写清统计对象');
  submitIndicator(ctx(submitter),ci.id,'补充统计对象'); reviewIndicator(ctx(head.id),ci.id,true);
  assert.equal(ci.status,'active');assert.deepEqual(ci.reviewHistory!.map(r=>r.passed),[false,true]);assert.equal(ci.reviewHistory![1].submitNote,'补充统计对象');
});

test('未来参数撤销首版、版本可追溯，恢复后可继续安排生效', () => {
  const {w,ctx}=fixture();const c=ctx('u-admin');
  const id=addParam(c,{name:'待生效参数验收',level:'公司级',category:'阈值',value:'0',from:'2026-12-03',to:'2026-12-31'});
  const p=w.lc.settings.params.find(p=>p.id===id)!;
  assert.equal(currentVersion(w.lc,p,TODAY).state,'待生效');
  cancelPendingParam(c,id);assert.equal(currentVersion(w.lc,p,'2026-12-06').state,'已撤销');
  reviseParam(c,id,{value:'12',from:TODAY,to:'2026-12-31',note:'重新登记'});
  assert.equal(currentVersion(w.lc,p,TODAY).value,'12');
  reviseParam(c,id,{value:'20',from:'2026-12-05',to:'2027-01-31',note:'下一期'});
  cancelPendingParam(c,id);
  assert.equal(currentVersion(w.lc,p,'2026-12-15').to,'2026-12-31');
  assert.equal(paramVersions(w.lc,p).length,3);
});

test('逐条验证常用指标引用与组合公式，复杂口径须经公式配置', () => {
 const {w}=fixture();
 for (const common of commonIndicators) {
   const s=structuredClone(w.schemes[0]);
   const id=referCommon(s,common.id);
   if(common.mode==='complex'){ assert.equal(id,'',common.id);continue; }
   assert.ok(id,common.id);
   if(common.mode==='ratio'){
     const def=commonDef(common);const a=analyzeFormula(def.source.formula!,formulaResolver(w.lc.indicators,def.source.formulaRefs));
     assert.ok(a.ok,common.id+' '+JSON.stringify(a.issues));
   }
 }
});
