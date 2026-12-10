import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ConditionGroup } from '@/types/scheme';
import { evalGroup } from '@/utils/trial';
import { memberInputPrefix } from '@/utils/conditionSubjects';
import { calendarWindows, multiPeriodOverlap } from '@/utils/periodSegments';
import { masterObjective } from '@/utils/masterObjective';
import { inOrg } from '@/utils/lc';

test('同一个直辖组成员须同时达标；缺失、零人、全员和人数门槛分别判断', () => {
  const group: ConditionGroup = {
    id: 'g', logic: 'and', people: { source: 'scope:directGroup', match: 'any' },
    items: [
      { id:'active', field:{kind:'dimension',dimensionId:'D05-08'}, op:'eq', value:'在职' },
      { id:'grade', field:{kind:'dimension',dimensionId:'D05-04'}, op:'eq', value:'主管' },
    ],
  };
  const p = memberInputPrefix('scope:directGroup');
  const data = {
    [p+'count']: 2,
    [p+'0:d:D05-08']: '在职', [p+'0:d:D05-04']: '营销员',
    [p+'1:d:D05-08']: '离职', [p+'1:d:D05-04']: '主管',
    'd:D05-08': '在职', 'd:D05-04': '主管',
  };
  assert.equal(evalGroup(group, data), false);
  const eligible = { ...data, [p+'1:d:D05-08']: '在职' };
  assert.equal(evalGroup(group, eligible), true);
  assert.equal(evalGroup(group, { [p+'count']:0 }), false);
  assert.equal(evalGroup(group, { [p+'count']:2 }), null);
  group.people!.match = 'all';
  assert.equal(evalGroup(group, eligible), false);
  group.people = { source:'scope:directGroup', match:'atLeast', minimum:2 };
  assert.equal(evalGroup(group, { ...eligible, [p+'0:d:D05-04']: '主管' }), true);
  assert.equal(evalGroup(group, { ...eligible, [p+'count']:1 }), false);
  group.people = { source:'role:mentor', match:'any' };
  assert.equal(evalGroup(group, eligible), null);
});

test('人员门槛可以只要求新人参训，未知的参训状态保留待核', () => {
  const group: ConditionGroup = {id:'g',logic:'or',items:[
    {id:'non-new',field:{kind:'dimension',dimensionId:'NEW-01'},op:'isFalse'},
    {id:'trained',field:{kind:'dimension',dimensionId:'D05-22'},op:'isTrue'},
  ]};
  assert.equal(evalGroup(group, {'d:NEW-01':false,'d:D05-22':false}), true);
  assert.equal(evalGroup(group, {'d:NEW-01':true,'d:D05-22':true}), true);
  assert.equal(evalGroup(group, {'d:NEW-01':true,'d:D05-22':false}), false);
  assert.equal(evalGroup(group, {'d:NEW-01':true}), null);
});

test('实际值等于机构目标也必须取得真实目标，显式0有效', () => {
  const g: ConditionGroup = { id:'g', logic:'and', items:[
    {id:'target',field:{kind:'measure',measureId:'premium'},op:'eq',targetId:'org-target'},
  ]};
  assert.equal(evalGroup(g, {'m:premium':0}), null);
  assert.equal(evalGroup(g, {'m:premium':0,'target:org-target':0}), true);
});

test('按自然月或季生成不重叠期间，截取方案首尾，支持跨年与闰年', () => {
  const periods = calendarWindows('2023-12-12', '2024-03-03', 'month');
  assert.equal(periods.length, 4);
  assert.equal(periods[0].start, '2023-12-12');
  assert.equal(periods[2].end, '2024-02-29');
  assert.equal(periods[3].end, '2024-03-03');
  assert.equal(multiPeriodOverlap({mode:'multi',periods}), undefined);
  const quarters = calendarWindows('2026-02-11','2026-07-03','quarter');
  assert.deepEqual(quarters.map(p=>p.end), ['2026-03-31','2026-06-30','2026-07-03']);
  assert.deepEqual(calendarWindows('2026-02-30','2026-07-03','quarter'), []);
});

test('整体目标独立展示，机构树按真实父级而非编码前缀识别', () => {
  const obj = masterObjective({id:'parent', goal:'全省一季度', targets:[{label:'期交',value:2,unit:'亿元'}]});
  assert.deepEqual(obj, {masterId:'parent',lines:['全省一季度','期交 2亿元']});
  assert.equal(masterObjective({id:'x', goal:'', targets:[]}), undefined);
  assert.equal(inOrg('BR-05','HE-HS'), true);
  assert.equal(inOrg('BR-05','HQ'), false);
});
