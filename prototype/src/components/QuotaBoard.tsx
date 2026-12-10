/**
 * 额度与名额（一屏版“费用投入”）
 *
 * 分项金额额度存于 reward.budgetLimit。本页和奖励项的“限制与调整”编辑同一条名额规则。
 */
import { Button, Card, ConfigProvider, Dropdown, Flex, Input, InputNumber, Select, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { RewardItem, Scheme } from '@/types/scheme';
import { controlText, schemeCtx } from '@/utils/describe';
import { replaceRewardControls, switchCoefficientMode } from '@/utils/coefficientMode';
import { ControlsEditor } from './ControlsEditor';
import { newId } from './ConditionBuilder';

const OVERFLOW = [
  { value: 'truncate', label: '先到先得，额满即止' },
  { value: 'prorate', label: '同比例下调' },
] as const;

const hasQuota = (reward: RewardItem) => reward.controls.some((c) => c.type === 'quota');

/** 方案预览、口径说明中的额度与名额文字 */
export function quotaLines(scheme: Scheme): string[] {
  return scheme.rewards.flatMap((reward) => {
    const limit = reward.budgetLimit;
    const overflow = OVERFLOW.find((item) => item.value === limit?.overflow)?.label;
    return [
      ...(limit ? [`${reward.name}：额度 ${limit.amount != null ? limit.amount.toLocaleString() + ' 元' : '未填写'}${overflow ? `，超出时${overflow}` : ''}${limit.overflow === 'truncate' && limit.orderBasis ? `（按${limit.orderBasis}排序）` : ''}`] : []),
      ...reward.controls.filter((c) => c.type === 'quota').map((c) => `${reward.name}：${controlText(c, schemeCtx(scheme, reward))}`),
    ];
  });
}

export function QuotaBoard({ scheme, readonly, update }: { scheme: Scheme; readonly: boolean; update: (mutate: (draft: Scheme) => void) => void }) {
  const rows = scheme.rewards.filter((reward) => reward.budgetLimit || hasQuota(reward));
  const addable = scheme.rewards.flatMap((reward) => [
    ...(reward.budgetLimit ? [] : [{ key: `amount:${reward.id}`, label: `${reward.name} · 金额额度` }]),
    ...(hasQuota(reward) ? [] : [{ key: `quota:${reward.id}`, label: `${reward.name} · 名额` }]),
  ]);
  const edit = (id: string, fn: (reward: RewardItem) => void) => update((draft) => { const reward = draft.rewards.find((item) => item.id === id); if (reward) fn(reward); });
  const add = (key: string) => {
    const [kind, id] = key.split(':');
    if (kind === 'amount') edit(id, (reward) => { reward.budgetLimit = { amount: null, overflow: null }; });
    else edit(id, (reward) => { reward.controls.push({ id: newId('x'), type: 'quota', total: null, order: 'firstCome' }); });
  };
  if (!rows.length && readonly) return null;
  return (
    <Card id="one-quota" size="small" style={{ marginBottom: 12 }}
      title={<span>分项额度与名额<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>可设置奖励项的金额额度、总名额或每组名额</Typography.Text></span>}
      extra={!readonly && addable.length > 0 && <Dropdown trigger={['click']} menu={{ items: addable, onClick: ({ key }) => add(key) }}>
        <Button size="small" icon={<PlusOutlined />}>添加</Button>
      </Dropdown>}>
      {!rows.length && <Typography.Text type="secondary">{scheme.rewards.length ? '未设置。单个对象最多拿多少，在奖励项的“上限、保底”中设置。' : '设置奖励项后可添加。'}</Typography.Text>}
      {rows.map((reward) => (
        <div key={reward.id} className="one-quota-row">
          <b>{reward.name}</b>
          {reward.budgetLimit && <Flex gap={8} wrap align="center" style={{ marginTop: 6 }}>
            <span>金额额度</span>
            <InputNumber aria-label={`${reward.name}的金额额度`} disabled={readonly} style={{ width: 150 }} min={0} suffix="元" value={reward.budgetLimit.amount}
              status={reward.budgetLimit.amount == null && !readonly ? 'error' : undefined}
              onChange={(value) => edit(reward.id, (item) => { item.budgetLimit!.amount = value; })} />
            <span>超出时</span>
            <Select aria-label={`${reward.name}的额度超出处理`} disabled={readonly} style={{ width: 180 }} placeholder="请选择" value={reward.budgetLimit.overflow ?? undefined}
              status={!reward.budgetLimit.overflow && !readonly ? 'error' : undefined} options={[...OVERFLOW]}
              onChange={(value) => edit(reward.id, (item) => { item.budgetLimit!.overflow = value; })} />
            {reward.budgetLimit.overflow === 'truncate' && <Input aria-label={`${reward.name}的先到先得排序依据`} disabled={readonly} style={{ width: 200 }} maxLength={50}
              placeholder="排序依据，如：承保日期" value={reward.budgetLimit.orderBasis ?? ''}
              onChange={(event) => edit(reward.id, (item) => { item.budgetLimit!.orderBasis = event.target.value; })} />}
            {!readonly && <Button size="small" type="text" aria-label={`删除${reward.name}的金额额度`} icon={<DeleteOutlined />} onClick={() => edit(reward.id, (item) => { delete item.budgetLimit; })} />}
          </Flex>}
          {hasQuota(reward) && <div style={{ marginTop: 6 }}>
            <ConfigProvider componentDisabled={readonly}>
              <ControlsEditor singleEditor only={['quota']} emptyText="" value={reward.controls} ctx={schemeCtx(scheme, reward)}
                coefficientDrafts={scheme.rewardCoefficientDrafts?.[reward.id]}
                onChange={(controls) => { if (!readonly) update((draft) => replaceRewardControls(draft, reward.id, controls)); }}
                onCoefficientModeChange={(id, mode) => { if (!readonly) update((draft) => switchCoefficientMode(draft, reward.id, id, mode, newId('g'))); }} />
            </ConfigProvider>
          </div>}
        </div>
      ))}
    </Card>
  );
}
