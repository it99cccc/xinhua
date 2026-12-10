import { useId } from 'react';
import { App, Button, Card, Checkbox, Flex, Input, Select, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { Scheme } from '@/types/scheme';
import { newId } from './ConditionBuilder';

type Arrangement = NonNullable<Scheme['settlement']['recipientArrangements']>[number];

function ArrangementFields({ rule, rewards, otherRules, readonly, onPatch }: {
  rule: Arrangement;
  rewards: Scheme['rewards'];
  otherRules: Arrangement[];
  readonly: boolean;
  onPatch: (patch: Partial<Arrangement>) => void;
}) {
  const { modal } = App.useApp();
  const rewardId = useId();
  const fallback = rule.fallback;
  const otherRewards = new Set(otherRules.flatMap(({ rewardIds }) => rewardIds));
  const setFallback = (checked: boolean) => {
    if (checked) {
      onPatch({ fallback: { when: '', recipient: '' } });
    } else if (fallback?.when.trim() || fallback?.recipient.trim()) {
      modal.confirm({
        title: '移除代领设置？', okText: '移除', cancelText: '保留',
        focusable: { autoFocusButton: 'cancel' },
        onOk: () => onPatch({ fallback: undefined }),
      });
    } else {
      onPatch({ fallback: undefined });
    }
  };
  if (readonly) return <Flex vertical gap={4}>
    <Typography.Text>适用奖励项 · {rewards.filter(({ id }) => rule.rewardIds.includes(id)).map(({ name }) => name).join('、')}</Typography.Text>
    <Typography.Text>正常领取人 · {rule.primary}</Typography.Text>
    {fallback && <>
      <Typography.Text>代领条件 · {fallback.when}</Typography.Text>
      <Typography.Text>代领人 · {fallback.recipient}</Typography.Text>
    </>}
    <Typography.Text>领取核定清单 · {rule.listName}</Typography.Text>
  </Flex>;

  return <Flex vertical gap={10}>
    <div>
      <label htmlFor={rewardId}>适用奖励项</label>
      <Select id={rewardId} mode="multiple" style={{ width: '100%' }} value={rule.rewardIds}
        options={rewards.map(({ id, name }) => ({
          value: id, label: name, disabled: otherRewards.has(id) && !rule.rewardIds.includes(id),
        }))} onChange={(rewardIds) => onPatch({ rewardIds })} />
    </div>
    <Flex wrap gap={12}>
      <label style={{ flex: '1 1 230px' }}>正常领取人
        <Input value={rule.primary} onChange={(event) => onPatch({ primary: event.target.value })} />
      </label>
      <label style={{ flex: '1 1 230px' }}>领取核定清单
        <Input value={rule.listName} onChange={(event) => onPatch({ listName: event.target.value })} />
      </label>
    </Flex>
    <Checkbox checked={!!fallback} onChange={(event) => setFallback(event.target.checked)}>存在代领情形</Checkbox>
    {fallback && <Flex wrap gap={12}>
      <label style={{ flex: '1 1 230px' }}>代领条件
        <Input value={fallback.when} onChange={(event) => onPatch({ fallback: { ...fallback, when: event.target.value } })} />
      </label>
      <label style={{ flex: '1 1 230px' }}>代领人
        <Input value={fallback.recipient} onChange={(event) => onPatch({ fallback: { ...fallback, recipient: event.target.value } })} />
      </label>
    </Flex>}
  </Flex>;
}

export function RecipientArrangements({ scheme, readonly, update }: {
  scheme: Scheme;
  readonly: boolean;
  update: (mutate: (draft: Scheme) => void) => void;
}) {
  const { modal } = App.useApp();
  const arrangements = scheme.settlement.recipientArrangements ?? [];
  if (!arrangements.length && (readonly || !scheme.rewards.length)) return null;

  const add = () => update((draft) => {
    const rules = draft.settlement.recipientArrangements ??= [];
    const onlyReward = draft.rewards.length === 1 && rules.length === 0 ? [draft.rewards[0].id] : [];
    rules.push({ id: newId('recipient'), rewardIds: onlyReward, primary: '', listName: '' });
  });
  const patch = (id: string, values: Partial<Arrangement>) => update((draft) => {
    const rule = draft.settlement.recipientArrangements?.find((item) => item.id === id);
    if (rule) Object.assign(rule, values);
  });
  const remove = (id: string) => modal.confirm({
    title: '移除此领取安排？', content: '这些奖励项将恢复按现有计奖或汇总对象领取。',
    okText: '移除', cancelText: '保留', okButtonProps: { danger: true },
    focusable: { autoFocusButton: 'cancel' },
    onOk: () => update((draft) => {
      draft.settlement.recipientArrangements = draft.settlement.recipientArrangements?.filter((item) => item.id !== id);
    }),
  });

  const assigned = new Set(arrangements.flatMap(({ rewardIds }) => rewardIds));
  return <Flex vertical gap={10} style={{ marginTop: 12 }}>
    {arrangements.map((rule, index) => <Card size="small" tabIndex={-1} id={`recipient-arrangement-${rule.id}`} key={rule.id}
      title={arrangements.length > 1 ? `领取安排 ${index + 1}` : '领取安排'}
      extra={!readonly && <Button size="small" type="text" danger icon={<DeleteOutlined />}
        aria-label={`移除第 ${index + 1} 项领取安排`} onClick={() => remove(rule.id)} />}>
      <ArrangementFields rule={rule} rewards={scheme.rewards} otherRules={arrangements.filter((item) => item.id !== rule.id)}
        readonly={readonly} onPatch={(values) => patch(rule.id, values)} />
    </Card>)}
    {!readonly && scheme.rewards.some(({ id }) => !assigned.has(id)) && <Button type="dashed" size="small"
      style={{ alignSelf: 'flex-start' }} icon={<PlusOutlined />} onClick={add}>添加领取安排</Button>}
  </Flex>;
}
