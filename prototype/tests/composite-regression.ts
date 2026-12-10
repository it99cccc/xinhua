import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeed } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { analyzeFormula, evalFormula, normalizeFormula, FORMULA_FUNCS, type FormulaRef, type TrialEnv } from '@/utils/compositeFormula';
import { commonById } from '@/mock/library';
import { analyzeGates } from '@/utils/indicatorGates';
import * as L from '@/utils/indicatorLib';

const units: Record<string, string> = { FYC:'元', 保费:'元', 件数:'件', 收费率:'%', 是否达标:'' };
const resolve = (name: string): FormulaRef | undefined => name in units ? { name, id: name, kind:'base', unit:units[name], depth:0, result:name === '是否达标' ? 'bool' : 'num' } : undefined;
const env: TrialEnv = {
  top: { '|FYC': 5000, '|保费': 2500, '|件数': 2, '|收费率': 95.125, '|是否达标': 1, '上月|FYC': 4000, '上期|FYC': 2500, '前2期|FYC': 1500, '上年同期|FYC': 1000 },
  groupVals: { A:{'|FYC':7000}, B:{'|FYC':0}, C:{'|FYC':8000} },
  outletVals: { A:{'|FYC':6000}, B:{'|FYC':10} },
  detailVals: {policy:{P1:{'|保费':30000},P2:{'|保费':29999}}, customer:{C1:{},C2:{}}, event:{E1:{}},project:{T1:{},T2:{}}, org:{O1:{'|FYC':10},O2:{'|FYC':0}}},
  persons: [ {group:'A', name:'甲', vals:{'|FYC':4000}}, {group:'A', name:'乙', vals:{'|FYC':3000}}, {group:'B', name:'丙', vals:{'|FYC':100}} ],
};
const calc = (formula: string, data = env) => {
  const a = analyzeFormula(formula, resolve);
  assert.equal(a.ok, true, JSON.stringify({ formula, issues:a.issues }));
  return evalFormula(a, data, name => units[name]);
};

const samples: [string, number][] = [
  ['每满([FYC],3000)',1], ['向下取整([FYC] / 3000)',1], ['向上取整([FYC]/3000)',2],
  ['四舍五入([FYC] / 3000, 2)',1.67], ['人数([FYC] >= 3000)',2],
  ['网点数([FYC] > 5000)',1], ['组数(人数([FYC]≥3000)≥2)',1], ['组数([FYC]≥7000)',2],
  ['取大([件数],1,2)',2], ['取小([件数],1,2)',1], ['如果([FYC]>3000，1，0)',1],
  ['件数([保费]≥30000)',1], ['件数()',2], ['人数()',3], ['组数()',3], ['组数(人数()≥2)',1], ['客户数()',2], ['场次数()',1], ['项目数()',2], ['机构数([FYC]>0)',1],
  ['合计([FYC],[保费])',7500], ['平均([FYC],上月([FYC]))',4500],
  ['上年同期([FYC])',1000], ['上月([FYC])',4000], ['上期([FYC])',2500], ['连续达标([FYC]≥1500,3)',1], ['近N期合计([FYC],3)',9000], ['近N期平均([FYC],3)',3000],
  ['[FYC]+[保费]-(上月([FYC])*2)/2',3500],
  ['[FYC] < 6000 且 [件数] ≠ 3 或 [收费率] <= 10%',1],
  ['[是否达标] 且 [件数] = 2',1], ['[FYC]>=4,999',1], ['取大([件数],(3,000),2)',3000],
];
test('每个注册的函数、所有运算及其规范化重开均可计算', () => {
  for (const { name } of FORMULA_FUNCS) assert.ok(samples.some(([text]) => text.includes(name + '(')), name);
  for (const [formula, expected] of samples) {
    assert.equal(calc(formula)?.value, expected, formula);
    assert.equal(calc(normalizeFormula(formula))?.value, expected, formula);
  }
});
test('每满的倍数、精确档边界、步长和取整语义', () => {
  for (const [input, expected] of [[0,0],[2999.99,0],[3000,1],[5000,1],[6000,2]]) {
    const out = calc('每满([FYC],3000)', {...env, top:{'|FYC':input}});
    assert.equal(out?.text, expected + ' 倍');
  }
  assert.equal(calc('每满([FYC],0.1)', {...env, top:{'|FYC':0.3}})?.value, 3);
  assert.equal(calc('四舍五入([FYC],2)', {...env, top:{'|FYC':-1.005}})?.value, -1.01);
  assert.equal(calc('向下取整([收费率])')?.text, '95%');
  assert.equal(calc('四舍五入([收费率],2)')?.text, '95.13%');
  assert.equal(calc('四舍五入([FYC],4)', {...env, top:{'|FYC':1.23456}})?.text, '1.2346 元');
  assert.equal(analyzeFormula('向下取整([FYC])', resolve).unit, '元');
  for (const formula of ['每满([FYC],0)','每满([FYC],-1)','每满([FYC],[件数])','四舍五入([FYC],9)','四舍五入([FYC],1.5)','每满([FYC])'])
    assert.equal(analyzeFormula(formula, resolve).ok, false, formula);
  assert.ok(calc('每满([FYC],[保费])', {...env,top:{'|FYC':5000,'|保费':0}})?.error);
});
test('金额、比率与是否达标的单位约束，缺值、零分母与真实零可区分', () => {
  for (const formula of ['[FYC]+20%','[FYC]>50%','取大([FYC],10%)','如果([件数]>0,[FYC],10%)','[是否达标]+1','[FYC]/0'])
    assert.equal(analyzeFormula(formula, resolve).ok, false, formula);
  assert.equal(calc('如果([件数]>1,10%,0)')?.text,'10%');
  assert.equal(calc('如果([件数]>1,[FYC],0)')?.text,'5,000 元');
  const rate = '[FYC]/[保费]';
  assert.ok(calc(rate,{...env,top:{'|FYC':50,'|保费':0}})?.error);
  assert.equal(calc(rate,{...env,top:{'|FYC':50}}), undefined);
  assert.equal(calc(rate,{...env,top:{'|FYC':0,'|保费':50}})?.text, '0%');
  assert.equal(calc('如果([保费]=0,0,[FYC]/[保费])',{...env,top:{'|FYC':50,'|保费':0}})?.text,'0%');
});

function fixture() {
  const w = buildSeed();
  const c = { w, user:USERS.find(u=>u.id === 'u-hb-1')!, now:'2026-12-03 10:00' };
  const get = (id:string) => w.lc.indicators.find(i=>i.id === id)!;
  const create = (name:string, formula:string, id?:string) => {
    const def = id ? structuredClone(get(id).def) : L.blankComposite();
    def.source.formula = formula;
    return L.saveIndicator(c, {id, name, level:'org', def});
  };
  return {w,c,get,create};
}
test('常用指标与已发布指标可组合，同名基础项可单独选择，引用保存原口径', () => {
  const {w,c,get,create} = fixture();
  const other = create('可引用的已发布布尔指标','[FYC]≥3000');
  const refs = L.compositionCandidates(w.lc.indicators,c.user);
  const common = refs.find(r => r.id === 'A-03')!;
  assert.equal(common.kind,'common');
  assert.equal(new Set(refs.map(r => r.name)).size,refs.length);
  const parent = create('引用常用与发布指标','如果([可引用的已发布布尔指标],['+common.name+'],0)');
  const source = get(parent).def.source;
  assert.equal(source.formulaRefs?.[common.name],'A-03');
  assert.equal(source.formulaCommonDefs?.[common.name].source.common?.id,'A-03');
  assert.equal(source.formulaRefs?.['可引用的已发布布尔指标'],other);
  assert.equal(source.formulaRefVersions?.['可引用的已发布布尔指标'],1);
  assert.ok(L.defLines(get(parent).def,w.lc.indicators).some(l => l.text.includes('A-03')));
});

test('门槛可引用常用和已发布指标，保留版本、区分同名，校验可见范围与依赖', () => {
  const { w, c, get, create } = fixture();
  const published = create('人员是否达标', '[FYC] ≥ 3000');
  const catalog = L.indicatorCatalog(w.lc.indicators, c.user);
  const custom = catalog.find(r => r.id === published)!;
  const common = catalog.find(r => r.id === 'A-03')!;
  const sameName = catalog.filter(r => r.displayName === '价值保费');
  assert.ok(sameName.some(r => r.kind === 'common') && sameName.some(r => r.kind === 'base'));
  assert.equal(new Set(sameName.map(r => r.name)).size, sameName.length);
  assert.ok(catalog.find(r => r.id === 'A-35')?.unavailable);
  const def = L.commonDef(commonById('B-37')!);
  def.source.entryGates = [
    { indicatorId: common.id, reference: L.gateReference(common), op: '≥', value: 500 },
    { indicatorId: published, reference: L.gateReference(custom), op: '=', value: 0 },
  ];
  const id = L.saveIndicator(c, {name:'含常用与发布门槛的人力', level:'org', def});
  const snap = get(id).def.source.entryGates!;
  assert.equal(snap[0].reference?.commonDef?.source.common?.id, common.id);
  assert.equal(snap[1].reference?.version, 1);
  const trial = analyzeGates(snap);
  const vars = { ...env, top: { '|主险首年期交保费':500, '|人员是否达标':0 } };
  assert.equal(evalFormula(trial, vars, () => '')?.value, 1);
  vars.top['|人员是否达标'] = 1;
  assert.equal(evalFormula(trial, vars, () => '')?.value, 0);
  assert.throws(() => create('人员是否达标','['+get(id).name+'] ≥ 1',published), /循环/);
  create('人员是否达标新版','[FYC] ≥ 4000',published);
  assert.equal(get(id).def.source.entryGates![1].reference?.version, 1);
  assert.throws(() => L.removeIndicator(c, published), /门槛/);
  const hidden = get(published);
  hidden.level = 'mine';
  hidden.owner = 'another-user';
  assert.ok(!L.indicatorCatalog(w.lc.indicators, c.user).some(r => r.id === published));
  assert.throws(() => L.saveIndicator(c, {name:'无权限引用',level:'org',def}), /不可引用/);
});
test('保存、改名、停用及手工更新口径后，方案与组成指标分别锁定版本', () => {
  const {w,c,get,create} = fixture();
  const base = create('单人达标口径测试','[FYC]>=3000');
  const dependent = create('符合条件人员测试','人数([单人达标口径测试])');
  const child = get(dependent);
  assert.equal(get(base).def.source.formulaResult,'bool');
  assert.equal(child.def.source.formulaRefVersions?.['单人达标口径测试'],1);
  const scheme = w.schemes.find(s=>s.id==='S-HB-47')!;
  const mid = L.referIndicator(scheme,child,w.lc.indicators);
  const m = scheme.measures.find(m=>m.id===mid)!;
  create('单人达标口径已修订','[FYC]>=5000',base);
  assert.equal(get(base).version,2);
  const res = L.formulaInputResolver(w.lc.indicators,L.formulaCandidates(w.lc.indicators,c.user,dependent),child.def.source,child.def.source);
  assert.equal(res('单人达标口径测试')?.result,'bool');
  assert.equal(res('单人达标口径测试')?.version,1);
  assert.equal(analyzeFormula('人数([单人达标口径测试])',res).ok,true);
  L.saveIndicator(c,{id:dependent,name:child.name,level:'org',def:child.def,desc:'补充说明'});
  assert.equal(child.version,1);
  const upgraded = structuredClone(child.def);
  upgraded.source.formulaRefVersions!['单人达标口径测试'] = 2;
  L.saveIndicator(c,{id:dependent,name:child.name,level:'org',def:upgraded});
  assert.equal(child.version,2);
  assert.equal(m.source.formulaRefVersions?.['单人达标口径测试'],1);
  assert.equal(child.def.source.formulaRefVersions?.['单人达标口径测试'],2);

  L.toggleIndicator(c,base,false);
  const choices = L.formulaCandidates(w.lc.indicators,c.user,dependent);
  assert.equal(choices.some(r=>r.id===base),false);
  assert.equal(L.formulaInputResolver(w.lc.indicators,choices,child.def.source,child.def.source)('单人达标口径测试')?.version,2);
  assert.equal(L.formulaInputResolver(w.lc.indicators,choices,child.def.source)('单人达标口径测试'),undefined);
  assert.throws(()=>create('新引用停用指标','人数([单人达标口径已修订])'),/未找到/);
  L.saveIndicator(c,{id:dependent,name:child.name,level:'org',def:child.def,desc:'沿用已锁定口径'});
  assert.throws(()=>L.removeIndicator(c,base),/公式引用/);
  assert.equal(L.defLines(child.def,w.lc.indicators).find(line=>line.label==='组成指标')?.text.includes('v2'),true);
});
test('禁止循环和过深引用，旧公式未记录来源版本时可识别', () => {
  const {w,c,get,create} = fixture();
  const a = create('第一层试验','每满([FYC],3000)');
  const b = create('第二层试验','[第一层试验]*2');
  assert.throws(()=>create('第一层试验','[第二层试验]+1',a),/循环|嵌套/);
  assert.throws(()=>create('第三层试验','[第二层试验]+1'),/嵌套/);
  // 参数型指标相互依赖的场景也使用同一个循环检查。
  assert.throws(()=>L.saveIndicator(c,{id:a,name:get(a).name,level:'org',def:get(a).def,paramRefs:{p:b}}),/循环/);
  const old = get(b);
  delete old.def.source.formulaRefVersions;
  assert.equal(L.defLines(old.def,w.lc.indicators).find(line=>line.label==='组成指标')?.text.includes('历史版本未登记'),true);
  const scheme = w.schemes.find(s=>s.id==='S-HB-47')!;
  const mid = L.referIndicator(scheme,old,w.lc.indicators);
  assert.equal(scheme.measures.find(m=>m.id===mid)?.source.formulaRefVersions?.['第一层试验'],1);
});

test('历史失效依赖不会被下一级新公式或方案当作有效数值', () => {
  const {w,c,get,create} = fixture();
  const a = create('历史口径', '[FYC]+20');
  const b = create('历史下游', '[历史口径]+50');
  const base = get(a);
  base.def.source.formula = '[已移除的来源]+20';
  assert.equal(L.formulaCandidates(w.lc.indicators,c.user).some(x=>x.id===b || x.id===a),false);
  assert.ok(L.defLines(get(b).def,w.lc.indicators).some(line=>line.label === '口径待核'));
  const scheme = w.schemes.find(s=>s.id==='S-HB-47')!;
  const count = scheme.measures.length;
  assert.throws(()=>L.referIndicator(scheme,get(b),w.lc.indicators),/无效/);
  assert.equal(scheme.measures.length,count);
});

test('明细按对象核对，区分未供数、空清单与不适用的嵌套', () => {
  assert.equal(calc('件数()', {...env, detailVals: undefined}), undefined);
  assert.equal(calc('件数()', {...env, detailVals: {policy:{}}})?.value, 0);
  assert.equal(calc('件数([保费]>0)', {...env, detailVals:{policy:{P1:{}}}}), undefined);
  assert.equal(analyzeFormula('客户数(人数([FYC]>0)>1)',resolve).ok,false);
  assert.equal(analyzeFormula('平均([保费],[件数])',resolve).ok,false);
  assert.equal(analyzeFormula('件数([保费])',resolve).ok,false);
});

test('连续期间缺数与无效嵌套不能冒充达标', () => {
  assert.equal(calc('连续达标([FYC]>=3000,3)')?.value,0);
  assert.equal(calc('近N期平均([FYC],4)'),undefined);
  for (const f of ['近N期合计([FYC],0)','近N期合计([FYC],37)','上月(连续达标([FYC]>0,2))','近N期平均(上月([FYC]),3)']) assert.equal(analyzeFormula(f,resolve).ok,false,f);
});
