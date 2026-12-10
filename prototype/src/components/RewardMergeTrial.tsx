import { useState } from 'react';
import { Alert, Button, Checkbox, Flex, InputNumber, Select, Typography } from 'antd';
import type { RewardItem, Scheme } from '@/types/scheme';
import { schemeCapActive } from '@/utils/checks';
import { rewardRelationText } from '@/utils/labels';
import { combineRewardSelection, omittedTrialRewards, rewardComparisonScope, rewardPairScopeProblems, rewardPairUnitProblem, rewardSelectedPairs } from '@/utils/rewardRelations';

const amountText = (value: number) => `${value.toLocaleString('zh-CN', { maximumFractionDigits: 8 })} 元`;

export function RewardMergeTrial({ scheme, reward, amount, deferred, contextKey }: {
  scheme: Scheme; reward: RewardItem; amount: number | null; deferred?: boolean; contextKey: string;
}) {
  const [peerIds, setPeerIds] = useState<string[]>([]);
  const [peerAmounts, setPeerAmounts] = useState<Record<string, number | null>>({});
  const [confirmation, setConfirmation] = useState<string>();
  const others = scheme.rewards.filter((item) => item.id !== reward.id);
  const peers = others.filter((item) => peerIds.includes(item.id));
  if (!others.length) return null;

  const selected = [reward, ...peers];
  const selectedIds = selected.map((item) => item.id);
  const names = new Map(selected.map((item) => [item.id, item.name]));
  const comparisonScopes = new Map(selected.map((item) => [item.id, rewardComparisonScope(scheme, item)]));
  const pairs = rewardSelectedPairs(scheme, selectedIds);
  const omitted = omittedTrialRewards(scheme, selectedIds);
  const titledPairs = pairs.filter((pair) => pair.recorded);
  const defaultPairCount = pairs.filter((pair) => !pair.recorded && pair.relation).length;
  const problems = pairs.flatMap(({ a, b, relation }) => {
    const left = comparisonScopes.get(a)!;
    const right = comparisonScopes.get(b)!;
    const unitProblem = relation ? rewardPairUnitProblem(relation, left.grain, right.grain)
      : '登记了多条兑现关系，请核对设置。';
    const rangeProblems = rewardPairScopeProblems(left, right);
    if (unitProblem) rangeProblems.unshift(unitProblem);
    return rangeProblems.map((problem) => `「${names.get(a)}」与「${names.get(b)}」 · ${problem}`);
  });
  const grain = comparisonScopes.get(reward.id)?.grain;
  const needsPayout = selected.some((item) => item.organizationPayout?.enabled);
  const sameUnit = grain === 'policy' ? '同一张保单' : grain === 'event' ? '同一场活动' : grain === 'unit' ? '同一计奖单位' : grain === 'subOrg' ? '同一家下辖机构' : undefined;
  const comparisonKey = JSON.stringify([contextKey, amount, selectedIds, peerAmounts, pairs, [...comparisonScopes]]);
  const confirmed = confirmation === comparisonKey;
  const entries = [{ id: reward.id, amount }, ...peers.map(({ id }) => ({ id, amount: peerAmounts[id] }))];
  const ready = peers.length > 0 && !problems.length && !omitted.length && !deferred && !needsPayout
    && entries.every((entry): entry is { id: string; amount: number } => entry.amount != null && Number.isFinite(entry.amount) && entry.amount >= 0);
  const result = ready && confirmed ? combineRewardSelection(entries, pairs) : undefined;
  const selectPeers = (ids: string[]) => {
    setPeerIds(ids);
    setPeerAmounts((previous) => Object.fromEntries(ids.map((id) => [id, previous[id] ?? null])));
    setConfirmation(undefined);
  };
  const options = others.map((item) => ({ value: item.id, label: item.name }));
  const selectStyle = { width: '100%', marginBlock: 8 };

  return (
    <details className="trial-pair">
      <summary>奖励项合并试算</summary>
      {others.length === 1
        ? <Select aria-label="另一奖励项" placeholder="选择另一奖励项" value={peers[0]?.id} allowClear
          style={selectStyle} options={options} onChange={(id) => selectPeers(id ? [id] : [])} />
        : <Select mode="multiple" aria-label="一同试算的奖励项" placeholder="选择一同试算的奖励项"
          value={peers.map(({ id }) => id)} allowClear style={selectStyle} options={options}
          showSearch optionFilterProp="label" onChange={selectPeers} />}
      {peers.length > 0 && <>
        {titledPairs.map(({ a, b, relation, priorityRewardId }) => relation && <div key={JSON.stringify([a, b])}>
          <Typography.Text type="secondary">「{names.get(a)}」与「{names.get(b)}」 · {rewardRelationText({a,b,relation,priorityRewardId}, id => names.get(id)!)}</Typography.Text>
        </div>)}
        {defaultPairCount > 0 && <div><Typography.Text type="secondary">
          {defaultPairCount} 对未单独设置关系，按当前默认可重复享受。
        </Typography.Text></div>}
        {omitted.length > 0 && <Flex align="center" gap={6} wrap>
          <Typography.Text type="warning">待纳入关联奖励项：{omitted.map((item) => item.name).join('、')}</Typography.Text>
          <Button type="link" size="small" onClick={() => selectPeers([...peerIds, ...omitted.map(({ id }) => id)])}>纳入试算</Button>
        </Flex>}
        {problems.length > 0 ? <Alert type="warning" title="请先核对比较范围或兑现关系"
          description={<ul>{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul>} />
          : deferred || needsPayout ? <Typography.Text type="warning">所选奖励项涉及机构归集或汇总控制，请按同一领取对象、批次及汇总阶段核对。</Typography.Text>
          : amount == null ? <Typography.Text type="secondary">请先完成本项计奖试算。</Typography.Text>
          : <>
            <Flex justify="space-between" align="center" gap={8} wrap style={{ marginBottom: 6 }}>
              <span>本项计奖金额（分期前）</span><b>{amountText(amount)}</b>
            </Flex>
            {peers.length > 1 && <Typography.Paragraph type="secondary" style={{ marginBottom: 6 }}>
              填写其他奖励项已核对的分期前金额，未获奖填 0。
            </Typography.Paragraph>}
            {peers.map((peer) => {
              const label = peers.length === 1 ? '另一项已核对金额（分期前）' : peer.name;
              return <label className="trial-pair-amount" key={peer.id}>
                <span>{label}</span>
                <InputNumber aria-label={label} size="small" min={0} suffix="元" value={peerAmounts[peer.id]}
                  onChange={(value) => { setPeerAmounts((previous) => ({ ...previous, [peer.id]: value })); setConfirmation(undefined); }} />
              </label>;
            })}
            {ready && <Checkbox checked={confirmed} onChange={(e) => setConfirmation(e.target.checked ? comparisonKey : undefined)}>
              已核对同一奖励对象、计算周期和比较范围{sameUnit && `，且对应${sameUnit}`}
            </Checkbox>}
            {result && <div className="trial-pair-result" role="status">
              <Typography.Text strong>合并试算{schemeCapActive(scheme) ? '（方案总额控制前）' : ''} · {result.amount != null ? amountText(result.amount) : '待核对'}</Typography.Text>
              {result.groups.map(({ ids, keptIds, status }) => status === 'included' ? null : (
                <div key={JSON.stringify(ids)}>
                  {status === 'priority' ? '按优先顺序发放' + keptIds.map(id => '「' + names.get(id) + '」').join('、')
                    : status === 'highest' ? `保留「${names.get(keptIds[0])}」`
                    : `${(status === 'tie' ? keptIds : ids).map((id) => `「${names.get(id)}」`).join('、')} ${{
                      tie: '同额，保留项待确认',
                      exclusive: '不可兼得，保留项待确认',
                      order: '关系交叉，请确认适用顺序',
                    }[status]}`}
                </div>
              ))}
            </div>}
          </>}
        <Typography.Paragraph type="secondary" style={{ fontSize: 11.5, marginBlock: '8px 0' }}>
          兑现条件、分期、跨方案关系及总额控制按批次复核。
        </Typography.Paragraph>
      </>}
    </details>
  );
}
