/**
 * P06 方案 · 奖励项列表
 * 一个方案可包含多个奖励项；同一津贴按条件分档仍为一个奖励项，计算基数或兑现方式不同时拆分。
 * 卡片按配置主干展示摘要（统计谁的什么业绩、达到多少奖励多少、限制与调整）；支持新增、复制、删除、进入配置（只读时只能查看）。
 */
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Empty, Flex, Popconfirm, Space, Tag, Typography } from 'antd';
import { PlusOutlined, CopyOutlined, DeleteOutlined, EditOutlined, EyeOutlined } from '@ant-design/icons';
import type { RewardItem } from '@/types/scheme';
import { useScheme } from './SchemeShell';
import { PageHeader } from '@/components/common';
import { newId } from '@/components/ConditionBuilder';
import { standardText, controlText, controlsInOrder, periodText, ruleSentence, ruleSlots, schemeCtx } from '@/utils/describe';
import { confirmCopyDate, copyDateKey, copyRewardItem, issueOfReward } from '@/utils/checks';
import { objectName } from '@/utils/fixedRules';
import { ISSUE_FOCUS } from '@/utils/labels';

/** inline：一屏版中就地展开奖励项配置（openId 为当前展开的奖励项） */
export default function Rewards({ inline }: { inline?: { openId?: string; editor: (rid: string) => ReactNode } } = {}) {
  const { scheme, update, issues, readonly } = useScheme();
  const nav = useNavigate();

  const add = () => {
    const id = newId('r');
    const r: RewardItem = {
      id, name: `奖励项 ${scheme.rewards.length + 1}`,
      flags: { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false },
      period: { mode: 'scheme' },
      eligibility: [], standard: { mode: 'fixed', output: { type: 'amount', value: { kind: 'single', value: null } } },
      controls: [],
    };
    update((x) => { x.rewards.push(r); });
    nav(`/schemes/${scheme.id}/rewards/${id}`);
  };

  return (
    <div>
      {!inline && <PageHeader title="奖励项" desc={`奖励对象 · ${objectName(scheme)}`}
        extra={!readonly && <Button id={ISSUE_FOCUS.rewardAdd} type="primary" icon={<PlusOutlined />} onClick={add}>新增奖励项</Button>} />}
      {!scheme.rewards.length && <Card><Empty description={readonly ? '本方案暂无奖励项。' : '暂无奖励项。新增后默认统计对象本人的业务、沿用方案期间。'} /></Card>}
      {scheme.rewards.map((r, i) => {
        const itemIssues = issues.filter((issue) => issueOfReward(issue, r.id));
        const errs = itemIssues.filter(({ level }) => level === 'error').length;
        const ctx = schemeCtx(scheme, r);
        const slot = ruleSlots(r, scheme).find((x) => x.key === 'measure')!;
        const usedByAnother = scheme.rewards.some((other) => other.id !== r.id
          && JSON.stringify(other).includes('"rewardId":' + JSON.stringify(r.id)));
        return (
          <Card key={r.id} id={inline ? `one-reward-${r.id}` : undefined} size="small" style={{ marginBottom: 12 }} hoverable={inline?.openId !== r.id}
            className={inline ? `one-reward-card${inline.openId === r.id ? ' one-reward-open' : ''}` : undefined}
            onClick={inline?.openId === r.id ? undefined : () => nav(`/schemes/${scheme.id}/rewards/${r.id}`)}
            title={<Space wrap={!!inline}><Tag color="blue">{i + 1}</Tag><b>{r.name}</b>
              {!readonly && errs > 0 && <Tag color="red">{errs} 项必须处理</Tag>}
              {!readonly && errs === 0 && <Tag color="green">必填项已完成</Tag>}
              {r.periodic && <Tag variant="filled">逐期计算</Tag>}</Space>}
            extra={<Space onClick={(e) => e.stopPropagation()}>
              {readonly
                ? <Button size="small" icon={<EyeOutlined />} onClick={() => nav(`/schemes/${scheme.id}/rewards/${r.id}`)}>查看</Button>
                : <>
                  {inline?.openId === r.id
                    ? <Button size="small" onClick={() => nav(`/schemes/${scheme.id}/rewards`)}>收起</Button>
                    : <Button size="small" icon={<EditOutlined />} onClick={() => nav(`/schemes/${scheme.id}/rewards/${r.id}`)}>配置</Button>}
                  <Button size="small" icon={<CopyOutlined />} onClick={() => {
                    const id = newId('r');
                    update((x) => copyRewardItem(x, r.id, id));
                    nav(`/schemes/${scheme.id}/rewards/${id}?focus=${ISSUE_FOCUS.rewardCopy}`);
                  }}>复制</Button>
                  <Popconfirm title={usedByAnother ? '此奖励项被其他规则引用，确认删除？' : '确认删除该奖励项？'}
                    description={usedByAnother ? '删除后请替换其他规则的引用，再查看检查结果。'
                      : scheme.settlement.recipientArrangements?.some(({ rewardIds }) => rewardIds.includes(r.id)) ? '该奖励项将同时从领取安排移除。' : undefined}
                    okText="删除" cancelText="保留"
                    onConfirm={() => update((x) => {
                      x.rewards = x.rewards.filter((y) => y.id !== r.id);
                      if (x.settlement.recipientArrangements) {
                        x.settlement.recipientArrangements = x.settlement.recipientArrangements.flatMap((rule) => {
                          if (!rule.rewardIds.includes(r.id)) return [rule];
                          const rewardIds = rule.rewardIds.filter((id) => id !== r.id);
                          return rewardIds.length ? [{ ...rule, rewardIds }] : [];
                        });
                      }
                      if (x.rewardStandardDrafts) delete x.rewardStandardDrafts[r.id];
                      if (x.rewardPeriodicDrafts) delete x.rewardPeriodicDrafts[r.id];
                      if (x.rewardPeriodModeDrafts) delete x.rewardPeriodModeDrafts[r.id];
                      if (x.rewardCoefficientDrafts) delete x.rewardCoefficientDrafts[r.id];
                      if (x.rewardInstallmentDrafts) delete x.rewardInstallmentDrafts[r.id];
                      if (x.copyReview) confirmCopyDate(x, copyDateKey.rewardItem(r.id));
                    })}>
                    <Button aria-label={`删除${r.name}`} size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </>}
            </Space>}>
            {inline ? (inline.openId === r.id ? inline.editor(r.id) : <div className="one-reward-sentence">{ruleSentence(r, scheme)}</div>) : <Flex gap={24} wrap style={{ fontSize: 13 }}>
              <div style={{ width: 300 }}><Typography.Text type="secondary">统计谁的、什么业绩</Typography.Text>{slot.text.split('；').map((l, k) => <div key={k}>{l}</div>)}
                <div style={{ color: '#6b7280' }}>{r.period.mode === 'scheme' ? '方案期间' : periodText(r.period, scheme)}{r.periodic ? '，逐期计算' : ''}</div></div>
              <div style={{ flex: 1, minWidth: 260 }}><Typography.Text type="secondary">达到多少、奖励多少</Typography.Text>{standardText(r.standard, ctx).slice(0, 5).map((l, k) => <div key={k} style={{ whiteSpace: 'pre-wrap' }}>{l}</div>)}</div>
              <div style={{ width: 220 }}><Typography.Text type="secondary">限制与调整</Typography.Text><div>{controlsInOrder(r.controls).map((c) => controlText(c, ctx)).join('；') || '—'}</div></div>
            </Flex>}
          </Card>
        );
      })}
      {inline && !readonly && <Button id={ISSUE_FOCUS.rewardAdd} type="dashed" block icon={<PlusOutlined />} onClick={add}>新增奖励项</Button>}
    </div>
  );
}
