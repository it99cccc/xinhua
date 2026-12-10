import { useState } from 'react';
import { Alert, Input, Tag } from 'antd';
import { groupedQuotaProblem, quotaDimension, quotaOrderBasis, trialGroupQuota, type Quota } from '@/utils/groupQuota';

export function GroupQuotaTrial({ quota }: { quota: Quota }) {
  const [text, setText] = useState('');
  const group = quota.groupBy!;
  const dimension = quotaDimension(group.dimension)?.label ?? '分组';
  const first = quota.order === 'firstCome';
  const lines = text.trim() ? text.trim().split(/\r?\n/).map(line => line.trim().split(/[,，\t]/).map(cell => cell.trim())) : [];
  let results: string[] = [], problem = '';
  if (lines.length) {
    try {
      const rows = lines.map(([objectId, groupId, sortValue, ...extra], i) => {
        if (extra.length || !sortValue || (first && !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(sortValue)))
          throw new Error('请检查第 ' + (i + 1) + ' 行的列数和排序值');
        const order = first ? Date.parse(sortValue.replace(' ', 'T')) : Number(sortValue);
        if (!first && (!Number.isSafeInteger(order) || order <= 0)) throw new Error('名次须为正整数');
        return { objectId, groups: { [group.dimension]: groupId }, order };
      });
      results = trialGroupQuota(quota, rows);
    } catch (error) { problem = (error as Error).message; }
  }
  if (groupedQuotaProblem(quota)) return null;
  return <details className="quota-trial">
    <summary>试算各组名额</summary>
    <p>每行填对象编号、{dimension}的唯一编号，以及按「{quotaOrderBasis(quota)}」取得的{first ? '时间' : '组内名次'}，用逗号或制表符分隔。试算数据仅在本页使用。</p>
    <Input.TextArea aria-label="分组名额试算明细" value={text} onChange={e => setText(e.target.value)}
      autoSize={{ minRows: 2, maxRows: 6 }} placeholder={first ? '对象编号,分组编号,2026-06-01 09:00' : '对象编号,分组编号,1'} />
    {problem && <Alert type="warning" title={problem} />}
    {results.map((result, i) => <div key={i}>{lines[i][1]} · {lines[i][0]}　<Tag color={result === '入围' ? 'green' : result === '同序待核定' ? 'orange' : 'default'}>{result}</Tag></div>)}
  </details>;
}
