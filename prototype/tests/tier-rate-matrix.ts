import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FieldRef, Measure, TierRow } from '@/types/scheme';
import { amountBasis, applyRateGrid, DEFAULT_RATE_ROW, editTierOutput, matrixOrgIds, pasteRateGrid, rateColumns, rateGrid, updateTierBasis } from '@/utils/tierRates';
import { missingOrgParameters, resolveOrgParameter } from '@/utils/orgParameter';

const ref = (id: string): FieldRef => ({kind:'measure',measureId:id});
const measure = (id: string, unitLabel: string) => ({id,unitLabel}) as Measure;
const units = [measure('money','元'), measure('other','元'), measure('pieces','件')];
test('金额基数随首个分档依据走，明确选用的不同指标与历史基数保留', () => {
  const blank: TierRow = {id:'r',ranges:[],output:{type:'amount',value:{kind:'single',value:null}}};
  const emptyRate = {type:'rate' as const,base:ref(''),value:{kind:'single' as const,value:null}};
  const followed = editTierOutput(blank, emptyRate, amountBasis(ref('money'),units));
  assert.equal(followed.followRateBasis,true);
  assert.deepEqual(followed.output,{...emptyRate,base:ref('money')});
  const newBasis = updateTierBasis(followed, amountBasis(ref('other'),units));
  assert.deepEqual(newBasis.output,{...emptyRate,base:ref('other')});
  const explicitlyDifferent = editTierOutput(followed, {...emptyRate,base:ref('other')},ref('money'));
  assert.equal(explicitlyDifferent.followRateBasis,false);
  assert.equal(updateTierBasis(explicitlyDifferent,ref('new')).output,explicitlyDifferent.output);
  const legacy = { ...blank,output:{...emptyRate,base:ref('other')} };
  assert.equal(updateTierBasis(legacy,ref('money')),legacy);
  assert.deepEqual(updateTierBasis(followed,amountBasis(ref('pieces'),units)).output,emptyRate);
  assert.deepEqual(updateTierBasis({...blank,output:emptyRate},amountBasis(ref('money'),units)).output,followed.output);
});

const orgs = [{id:'HE-HS',name:'衡水中支'},{id:'HE-BD',name:'保定中支'},{id:'saved',name:'原机构'}];
const rows: TierRow[] = [
  {id:'a',ranges:[],output:{type:'rate',base:ref('money'),value:{kind:'single',value:0.006}}},
  {id:'other',ranges:[],output:{type:'amount',value:{kind:'single',value:10}}},
  {id:'b',ranges:[],output:{type:'rate',base:ref('other'),value:{kind:'byOrg',defaultValue:0.008,rows:[{orgId:'saved',value:0.01}]}}},
];
const cols = rateColumns(rows);
const ids = matrixOrgIds(['HE-HS','HE-BD'],cols);
const grid = rateGrid(cols,ids);
test('Excel按机构和可用比例档位粘贴，0、沿用、待补及未粘贴单元格分别保留', () => {
  assert.deepEqual(ids,orgs.map(o=>o.id));
  const changes = pasteRateGrid('机构\t第1档\t第3档\n默认\t0.7%\t\n衡水\t0\t待补\nHE-BD\t沿用\t1.2%',grid,cols,orgs);
  assert.ok(grid['HE-HS'].a === '沿用');
  const out = applyRateGrid(rows,ids,changes);
  assert.equal(out[1],rows[1]);
  const a = out[0].output, b = out[2].output;
  assert.ok(a.type==='rate' && a.value.kind==='byOrg' && b.type==='rate' && b.value.kind==='byOrg');
  assert.deepEqual(resolveOrgParameter(a.value,'HE-HS'),{inherited:false,value:0});
  assert.deepEqual(resolveOrgParameter(a.value,'HE-BD'),{inherited:true,value:0.007});
  assert.deepEqual(resolveOrgParameter(b.value,'HE-HS'),{inherited:false,value:null});
  assert.deepEqual(resolveOrgParameter(b.value,'HE-BD'),{inherited:false,value:0.012});
  assert.equal(resolveOrgParameter(b.value,'saved').value,0.01);
  assert.ok(missingOrgParameters(b.value,ids)?.includes('衡水'));
  assert.deepEqual(b.base,ref('other'));
});
test('无效单元格、重复/未知机构、错位表头和缺列整批拦截；取消和无变更不改默认值', () => {
  const before = structuredClone(grid);
  for (const text of ['衡水\t1\t错字','衡水\t1\t0\nHE-HS\t1\t2','未知\t0\t1','机构\t第3档\t第1档\n保定\t1\t2','衡水\t0.8','默认\t沿用\t1'])
    assert.throws(()=>pasteRateGrid(text,grid,cols,orgs));
  assert.deepEqual(grid,before);
  assert.ok(applyRateGrid(rows,ids,grid).every((r,i)=>r===rows[i]));
  const singleDefault = pasteRateGrid('默认比例\t待补\t',grid,cols,orgs);
  const first = applyRateGrid(rows,ids,singleDefault)[0].output;
  assert.equal(singleDefault[DEFAULT_RATE_ROW].a,'待补');
  assert.ok(first.type==='rate' && first.value.kind==='single' && first.value.value===null);
});
