/**
 * P08 方案 · 兑现与控制（D06 兑现部分 + D09）
 * 分七组：兑现安排 / 各奖励项的兑现设置（分期、计入、计税）/ 方案总额控制 / 奖励项之间的关系 / 与同期其他方案的关系 / 退出、追回与补还 / 解释与修订
 * 派生而不存储：奖励形式（各档奖励值类型）、兑现频次（计算周期与分期兑现），见 utils/labels.ts。
 * 方案总额控制不设开关：填写预算金额即启用，上限依据固定为预算金额（utils/checks.ts schemeCapActive）。
 */
import { useNavigate } from 'react-router-dom';
import { scopeText } from '@/utils/describe';
import { addScope, objectName, scopeOf, subordinateScopeProblem } from '@/utils/fixedRules';
import { useState } from 'react';
import { App, Button, Card, Col, Dropdown, Flex, Form, Input, InputNumber, Modal, Radio, Row, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { PlusOutlined, DeleteOutlined, LockOutlined } from '@ant-design/icons';
import { useScheme } from './SchemeShell';
import { useStore } from '@/store';
import { useLC } from '@/store/lifecycle';
import { PageHeader } from '@/components/common';
import { newId } from '@/components/ConditionBuilder';
import { RewardReleaseCard } from '@/components/RewardRelease';
import { RewardRelations } from '@/components/RewardRelations';
import { RecipientArrangements } from '@/components/RecipientArrangements';
import { verifiedRanking } from '@/utils/verifiedRanking';
import type { PayChannel, Scheme } from '@/types/scheme';
import { HeldValue, InheritedRows, MasterRulesBanner, useInherited } from '@/components/MasterRules';
import { canLinkBudgetPredecessor, cappedTierTotal, schemeCapActive } from '@/utils/checks';
import { seeSchemeDetail } from '@/utils/guard';
import {
  CLAWBACK_ACTIONS, CLAWBACK_TRIGGERS, CROSS_SCHEME_POLICY, CROSS_SCHEME_RELATIONS, FIRST_COME_REMAINDER, ISSUE_FOCUS, OVERFLOW_OPTIONS,
  PAY_CHANNELS, PRESET_LEAVE_CLAWBACK, TAX_MODES, defaultPayChannels, effectivePayChannels, deriveFrequency, deriveRewardForms, type LabelItem,
} from '@/utils/labels';

type Clawback = Scheme['settlement']['clawbacks'][number];
type Carryover = NonNullable<Scheme['settlement']['schemeCap']['carryover']>;

/** 选项文字：悬浮说明 + 标注 */
const optionLabel = (x: LabelItem) => {
  const text = x.tip ? <Tooltip title={x.tip}><span>{x.label}</span></Tooltip> : <span>{x.label}</span>;
  return x.note
    ? <Space size={4}>{text}<Tag variant="filled" style={{ marginInlineEnd: 0, fontSize: 11 }}>{x.note}</Tag></Space>
    : text;
};
/** 当前取值不在预置选项中时保留为可选项（旧数据） */
const withCurrent = (list: LabelItem[], cur?: string | null) =>
  !cur || list.some((x) => x.value === cur) ? list : [...list, { value: cur, label: cur }];

export default function Settlement({ only }: { only?: string[] } = {}) {
  const show = (key: string) => !only || only.includes(key);
  const nav = useNavigate();
  const { modal } = App.useApp();
  const { scheme, update, readonly, issues } = useScheme();
  const { schemes } = useStore();
  const { lc, user } = useLC();
  const st = scheme.settlement;
  const inh = useInherited();
  const ownClawbacks = st.clawbacks.filter((c) => !inh.held(c.master));
  const setClawback = (id: string, fn: (row: Clawback) => void) => update((x) => { const row = x.settlement.clawbacks.find((y) => y.id === id); if (row) fn(row); });
  const b = scheme.basic;
  const forms = deriveRewardForms(scheme);
  const freq = deriveFrequency(scheme);
  const payChannels = effectivePayChannels(scheme);
  const channelText = payChannels.join('、') || '非现金奖励，无资金通道';
  const otherChannels = PAY_CHANNELS.filter(option => !payChannels.includes(option.value));
  const defaultChannelText = defaultPayChannels(scheme).join('、') || '无资金通道';
  const capActive = schemeCapActive(scheme);
  const carryover = st.schemeCap.carryover;
  const predecessors = carryover ? schemes.filter(item => seeSchemeDetail(lc, user, item) && canLinkBudgetPredecessor(scheme, item)) : [];
  const predecessor = predecessors.find(item => item.id === carryover?.sourceId);
  const receivingPlans = schemes.filter(item => item.status !== 'archived' && !item.change
    && item.settlement.schemeCap.carryover?.sourceId === scheme.id && seeSchemeDetail(lc, user, item));
  const setCarryover = (patch: Partial<Carryover>) => update(draft => {
    draft.settlement.schemeCap.carryover = { total: null, amountBasis: '', ...draft.settlement.schemeCap.carryover, ...patch };
  });
  const tierTotal = cappedTierTotal(scheme);
  const budgetCap = st.schemeCap.base === 'custom' ? st.schemeCap.value : b.budgetAmount;
  const boundedByTiers = tierTotal != null && budgetCap != null && tierTotal <= budgetCap;
  const firstCome = st.schemeCap.firstCome;
  const setFirstCome = (patch: Partial<NonNullable<typeof firstCome>>) => {
    update((x) => {
      x.settlement.schemeCap.firstCome = { orderBasis: '', tieBreak: '', remainder: null, ...x.settlement.schemeCap.firstCome, ...patch };
    });
  };
  const [removing, setRemoving] = useState<{ row: Clawback; reason: string } | null>(null);

  const setPolicy = (v: 'allBoth' | 'specified') => {
    const apply = () => update((x) => {
      x.settlement.crossSchemePolicy = v;
      if (v === 'allBoth') x.settlement.crossScheme = [];
      if (v === 'specified' && !x.settlement.crossScheme.length) x.settlement.crossScheme.push({ schemeName: '', relation: 'exclusive' });
    });
    if (v === 'allBoth' && st.crossScheme.length) {
      modal.confirm({ title: '改为与同期全部方案可重复享受', content: '已登记的指定方案关系将清除，是否继续？', okText: '确认', cancelText: '取消', onOk: apply });
      return;
    }
    apply();
  };

  const removeClawback = (c: Clawback) => {
    if (c.preset) { setRemoving({ row: c, reason: '' }); return; }
    update((x) => { x.settlement.clawbacks = x.settlement.clawbacks.filter((y) => y.id !== c.id); });
  };
  const confirmRemovePreset = () => {
    if (!removing || !removing.reason.trim()) return;
    const { row, reason } = removing;
    update((x) => {
      x.settlement.clawbacks = x.settlement.clawbacks.filter((y) => y.id !== row.id);
      x.settlement.removedPresets = [...(x.settlement.removedPresets ?? []).filter((y) => y.trigger !== row.trigger), { trigger: row.trigger, reason: reason.trim() }];
    });
    setRemoving(null);
  };
  const restorePreset = (trigger: string) => update((x) => {
    x.settlement.removedPresets = (x.settlement.removedPresets ?? []).filter((y) => y.trigger !== trigger);
    if (trigger === PRESET_LEAVE_CLAWBACK.trigger) x.settlement.clawbacks.unshift({ id: newId('cb'), ...PRESET_LEAVE_CLAWBACK, preset: true });
  });

  const isOrg = scheme.participants.objectType === 'org';
  const listedRewards = scheme.rewards.filter((reward) => verifiedRanking(reward.standard)?.reportUnit?.enabled);
  const listedRewardIds = new Set(listedRewards.map(({ id }) => id));
  const assignedRecipients = new Set((st.recipientArrangements ?? []).flatMap(({ rewardIds }) => rewardIds));
  const payoutScopes = scheme.participants.scopes.filter((scope) => scope.relation === 'ownOrg' && !!scope.level);
  const updatePayout = (rewardId: string, patch: Partial<NonNullable<Scheme['rewards'][number]['organizationPayout']>>) => update((draft) => {
    const reward = draft.rewards.find((item) => item.id === rewardId);
    if (reward) reward.organizationPayout = { enabled: false, ...reward.organizationPayout, ...patch };
  });

  return (
    <div>
      {!only && <PageHeader title="兑现与控制" />}
      {!only && <MasterRulesBanner inh={inh} sections={['method', 'channels', 'tax', 'evidence', 'clawback', 'interpretation']} />}
      {inh.dialog}
      <Form layout="vertical" disabled={readonly}>
        {!only && <div className="block-title"><b>发放设置</b></div>}
        {/* ---------------- 兑现安排 ---------------- */}
        {show('arrangement') && <Card id={ISSUE_FOCUS.settlementArrangement} size="small" title="兑现安排" style={{ marginBottom: 12 }}>
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item label="兑现通道">
                <HeldValue inh={inh} ruleKey="channels" text={channelText}>
                  {readonly || st.method === 'reimburse' ? <Typography.Text>{channelText}</Typography.Text> :
                    <Flex gap={6} align="center" wrap>
                      {(payChannels.length ? payChannels : [undefined]).map((channel, index) =>
                        <Select<PayChannel | 'default'> key={index} aria-label={index ? `兑现通道 ${index + 1}` : '兑现通道'}
                          style={{ width: 184 }} value={channel} placeholder="非现金奖励，无资金通道"
                          allowClear={payChannels.length > 1} popupMatchSelectWidth={false}
                          options={[
                            ...PAY_CHANNELS.filter(option => option.value === channel || !payChannels.includes(option.value)),
                            ...(st.channels.length && index === 0 ? [{ value: 'default', label: `恢复默认（${defaultChannelText}）` }] : []),
                          ]}
                          onChange={value => update(draft => {
                            const next = [...effectivePayChannels(draft)];
                            if (value === 'default') draft.settlement.channels = [];
                            else {
                              if (value) next[index] = value; else next.splice(index, 1);
                              draft.settlement.channels = next;
                            }
                          })} />
                      )}
                      {payChannels.length > 0 && otherChannels.length > 0 && <Dropdown trigger={['click']} menu={{
                        items: otherChannels.map(({ value, label }) => ({ key: value, label, onClick: () => update(draft => {
                          const current = effectivePayChannels(draft);
                          if (!current.includes(value)) draft.settlement.channels = [...current, value];
                        }) })),
                      }}>
                        <Button type="text" size="small" icon={<PlusOutlined />} aria-label="添加兑现通道" title="添加兑现通道" />
                      </Dropdown>}
                    </Flex>}
                </HeldValue>
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="奖励形式">
                {forms.length
                  ? <Space orientation="vertical" size={2}>{forms.map((f) => <Typography.Text key={f.form}><Tag variant="filled">{f.form}</Tag>{f.rewards.join('、')}</Typography.Text>)}</Space>
                  : <Typography.Text type="secondary">奖励项设置奖励值后显示</Typography.Text>}
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="兑现频次">
                {freq.length
                  ? <Space orientation="vertical" size={2}>{freq.map((f, i) => <Typography.Text key={i}>{f.reward}：{f.text}</Typography.Text>)}</Space>
                  : <Typography.Text type="secondary">新增奖励项后显示</Typography.Text>}
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label={<Space size={6}>计税方式{!readonly && !st.taxConfirmed && <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>默认值，请确认</Tag>}</Space>}
                extra={readonly ? undefined : '方案级默认值，奖励项可单独设置'}>
                <HeldValue inh={inh} ruleKey="tax" text={st.tax}>
                <Space.Compact>
                  <Select style={{ width: 160 }} value={st.tax} onChange={(v) => update((x) => { x.settlement.tax = v; x.settlement.taxConfirmed = true; })} options={TAX_MODES.map((x) => ({ value: x.value, label: x.label }))} />
                  {!readonly && !st.taxConfirmed && <Button onClick={() => update((x) => { x.settlement.taxConfirmed = true; })}>确认</Button>}
                </Space.Compact>
                </HeldValue>
              </Form.Item>
            </Col>
          </Row>
        </Card>}

        {!only && <div className="block-title"><b>奖励合并与预算上限</b></div>}
        {show('relations') && <RewardRelations scheme={scheme} readonly={readonly} update={update} />}

        {/* ---------------- 与同期其他方案的关系 ---------------- */}
        {show('cross') && <Card id={ISSUE_FOCUS.settlementCross} size="small" title="与同期其他方案的关系" style={{ marginBottom: 12 }}>
          <Form.Item label="兼得关系" required style={{ marginBottom: st.crossSchemePolicy === 'specified' ? 12 : 0 }}
            validateStatus={!st.crossSchemePolicy && !readonly ? 'error' : undefined} help={!st.crossSchemePolicy && !readonly ? '请选择与同期其他方案的关系' : undefined}>
            <Radio.Group value={st.crossSchemePolicy ?? undefined} disabled={readonly || st.crossScheme.some((c) => c.master)} onChange={(e) => setPolicy(e.target.value)} options={CROSS_SCHEME_POLICY.map((x) => ({ value: x.value, label: x.label }))} />
            {st.crossScheme.some((c) => c.master) && <div className="muted" style={{ fontSize: 12.5 }}>主方案规定了本方案与其他子方案的关系（带锁行），在主方案维护；可在下方继续添加与其他方案的关系。</div>}
          </Form.Item>
          {st.crossSchemePolicy === 'specified' && <>
            <Table size="small" rowKey={(r) => String(st.crossScheme.indexOf(r))} pagination={false} dataSource={st.crossScheme} locale={{ emptyText: '请添加指定方案' }} columns={[
              {
                title: '指定方案', render: (_v, c, i) => c.master
                  ? <Space size={6}><LockOutlined style={{ color: '#9ca3af' }} />{c.schemeName}<Tag variant="filled" color="blue" style={{ marginInlineEnd: 0 }}>主方案统一</Tag></Space>
                  : readonly
                  ? c.schemeName || '未填写'
                  : <Flex gap={6} vertical style={{ minWidth: 220 }}>
                    <Select aria-label="选择已收录方案" allowClear showSearch optionFilterProp="label" placeholder="选择已收录方案"
                      value={c.schemeId} onChange={(id?: string) => {
                        const linked = schemes.find((item) => item.id === id);
                        update((x) => {
                          x.settlement.crossScheme[i] = { ...c, schemeId: linked?.id, schemeName: linked?.basic.name ?? '' };
                        });
                      }} options={schemes.filter((s) => s.id !== scheme.id).map((s) => ({ value: s.id, label: s.basic.name }))} />
                    {!c.schemeId && <Input aria-label="外部方案名称" placeholder="未收录时，填写外部方案名称"
                      value={c.schemeName} onChange={(e) => update((x) => { x.settlement.crossScheme[i].schemeName = e.target.value; })} />}
                  </Flex>,
              },
              { title: '关系', width: 230, render: (_v, c, i) => <Select style={{ width: 210 }} value={c.relation} disabled={readonly || !!c.master} onChange={(v) => update((x) => { x.settlement.crossScheme[i].relation = v; })}
                options={CROSS_SCHEME_RELATIONS.map((x) => ({ value: x.value, label: optionLabel(x) }))} /> },
              { title: '说明', render: (_v, c, i) => (c.master ? c.note ?? '' : <Input size="small" value={c.note} onChange={(e) => update((x) => { x.settlement.crossScheme[i].note = e.target.value; })} />) },
              ...(readonly ? [] : [{ title: '', width: 40, render: (_v: unknown, c: Scheme['settlement']['crossScheme'][number], i: number) => !c.master && <Button size="small" type="text" aria-label="删除" icon={<DeleteOutlined />} onClick={() => update((x) => { x.settlement.crossScheme.splice(i, 1); })} /> }]),
            ]} />
            {!readonly && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 6 }} onClick={() => update((x) => { x.settlement.crossScheme.push({ schemeName: '', relation: 'exclusive' }); })}>添加指定方案</Button>}
          </>}
        </Card>}

        {/* ---------------- 方案总额控制 ---------------- */}
        {show('cap') && <Card id={ISSUE_FOCUS.schemeCap} size="small" title="方案总额控制" style={{ marginBottom: 12 }}>
          {b.sharedBudget ? <div><strong>{b.sharedBudget.name}</strong> · 多个子方案共用 {b.sharedBudget.amount.toLocaleString()} 元，立项预占及预算追加合计不得超出共享余额。</div> : b.budgetUnlimited ? (
            <Space orientation="vertical" size={4}>
              <Space><Tag variant="filled">不设上限</Tag><Typography.Text>基本信息中已勾选“不设预算上限”，不启用方案总额控制。</Typography.Text></Space>
              <Typography.Text type="secondary">原因：{b.budgetUnlimitedReason?.trim() || '未填写'}</Typography.Text>
            </Space>
          ) : capActive ? (
            <Space orientation="vertical" size={8} style={{ width: '100%' }}>
              <Typography.Text>{carryover ? `本方案预算金额 ${b.budgetAmount!.toLocaleString()} 元，可兑上限按共享预算核定。`
                : `全部奖励项应发合计不超过预算金额（${b.budgetAmount!.toLocaleString()} 元）。`}</Typography.Text>
              {boundedByTiers && !carryover && <Typography.Text>按各档数量上限测算，应发合计最多 {tierTotal!.toLocaleString()} 元。</Typography.Text>}
              {(!boundedByTiers || st.schemeCap.overflow || carryover) && <Space wrap>
                <span>超出时处理<span style={{ color: '#ff4d4f', marginLeft: 2 }}>*</span></span>
                <Select aria-label="超出时处理" style={{ width: 300 }} value={st.schemeCap.overflow ?? undefined} placeholder="请选择" status={!st.schemeCap.overflow && !readonly ? 'error' : undefined}
                  onChange={(v) => update((x) => { x.settlement.schemeCap.overflow = v; })} options={OVERFLOW_OPTIONS.map((x) => ({ value: x.value, label: x.label }))} />
                {st.schemeCap.overflow === 'priority' && <><span>全额兑付的奖励项</span><Select aria-label="全额兑付的奖励项" mode="multiple" style={{ minWidth: 240 }} value={st.schemeCap.priorityRewardIds ?? []} onChange={(v) => update((x) => { x.settlement.schemeCap.priorityRewardIds = v; })} options={scheme.rewards.map((r) => ({ value: r.id, label: r.name }))} /></>}
              </Space>}
              {st.schemeCap.overflow === 'truncate' && <>
                <Row gutter={[12, 8]} style={{ width: '100%' }}>
                  <Col xs={24} md={8}><Form.Item label="排序依据" style={{ marginBottom: 0 }}>
                    <Input aria-label="先到先得排序依据" value={firstCome?.orderBasis ?? ''} maxLength={100} onChange={(event) => setFirstCome({ orderBasis: event.target.value })} />
                  </Form.Item></Col>
                  <Col xs={24} md={8}><Form.Item label="同序处理" style={{ marginBottom: 0 }}>
                    <Input aria-label="先到先得同序处理" value={firstCome?.tieBreak ?? ''} maxLength={100} onChange={(event) => setFirstCome({ tieBreak: event.target.value })} />
                  </Form.Item></Col>
                  <Col xs={24} md={8}><Form.Item label="余额不足时" style={{ marginBottom: 0 }}>
                    <Select aria-label="先到先得余额不足时" placeholder="请选择" value={firstCome?.remainder ?? undefined} options={[...FIRST_COME_REMAINDER]} onChange={(remainder) => setFirstCome({ remainder })} />
                  </Form.Item></Col>
                </Row>
                <Typography.Text type="secondary">批量兑现前须按核定清单复核先后顺序和尾笔金额。</Typography.Text>
              </>}
              {!readonly && !boundedByTiers && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{scheme.masterRules?.defaults?.overflow ? '超出处理沿用主方案默认设置，可在本方案调整。' : '请选择适用于本方案的超出处理方式。'}</Typography.Text>}
            </Space>
          ) : (
            <Typography.Text type="secondary">基本信息填写预算金额后自动启用：全部奖励项应发合计不超过预算金额。</Typography.Text>
          )}
          {carryover ? <Flex vertical gap={8} style={{ marginTop: 16 }}>
            <Typography.Text strong>前序方案结余回补</Typography.Text>
            {readonly ? <Typography.Text>前序方案 {carryover.sourceName || '未选择'}。共享预算总额 {carryover.total?.toLocaleString() ?? '未填写'} 元。
              金额核定依据 {carryover.amountBasis || '未填写'}。</Typography.Text>
              : <>
                <Row gutter={12}>
                  <Col xs={24} md={15}><Form.Item label="前序方案" htmlFor="budget-predecessor" required style={{ marginBottom: 8 }}>
                    <Select id="budget-predecessor" aria-label="前序方案" placeholder={carryover.sourceId && !predecessor ? '原方案不可用，请重新选择' : '选择同预算归属的方案'}
                      showSearch optionFilterProp="label" value={predecessor?.id}
                      options={predecessors.map(item => ({ value: item.id, label: item.basic.name, disabled: !!item.settlement.schemeCap.carryover }))}
                      onChange={id => setCarryover({ sourceId: id, sourceName: predecessors.find(item => item.id === id)?.basic.name })} />
                  </Form.Item></Col>
                  <Col xs={24} md={9}><Form.Item label="共享预算总额" htmlFor="shared-budget-total" required style={{ marginBottom: 8 }}>
                    <InputNumber<string> id="shared-budget-total" aria-label="共享预算总额" suffix="元" precision={2} style={{ width: '100%' }}
                      value={carryover.total == null ? null : String(carryover.total)} onChange={value => setCarryover({ total: value ? Number(value) : null })}
                      formatter={(value, info) => info.userTyping ? info.input : value == null || value === '' ? '' : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
                      parser={value => (value ?? '').replace(/,/g, '')} />
                  </Form.Item></Col>
                </Row>
                <Form.Item label="前序方案扣减金额的核定依据" htmlFor="predecessor-amount-basis" required style={{ marginBottom: 0 }}>
                  <Input id="predecessor-amount-basis" aria-label="前序方案扣减金额的核定依据" value={carryover.amountBasis}
                    onChange={(event) => setCarryover({ amountBasis: event.target.value })} />
                </Form.Item>
              </>}
            <Typography.Text type="secondary">先核定前序方案用费，再从共享预算总额扣除该金额，确定本方案可兑上限。差额为负时按零处理，兑现前还须核对实际可用预算。</Typography.Text>
            {!readonly && <div><Button type="link" danger style={{ padding: 0 }} onClick={() => modal.confirm({
              title: '取消使用前序方案结余？', content: '确认后清除前序方案和共享预算设置，方案总额按本方案预算控制。',
              okText: '取消使用', cancelText: '保留', onOk: () => update(draft => { delete draft.settlement.schemeCap.carryover; }),
            })}>取消使用前序方案结余</Button></div>}
          </Flex> : capActive && !readonly && !receivingPlans.length && <div style={{ marginTop: 8 }}>
            <Button type="link" style={{ padding: 0 }} onClick={() => setCarryover({})}>使用前序方案结余</Button>
          </div>}
          {!!receivingPlans.length && <Flex vertical gap={4} style={{ marginTop: 12 }}>
            <Typography.Text strong>已登记接收本方案结余的方案</Typography.Text>
            {receivingPlans.map(item => <div key={item.id}>
              <Button type="link" style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }}
                onClick={() => nav(`/schemes/${item.id}/settlement?focus=${ISSUE_FOCUS.schemeCap}`)}>{item.basic.name}</Button>
            </div>)}
          </Flex>}
        </Card>}

        {show('release') && <RewardReleaseCard scheme={scheme} readonly={readonly} update={update}
          issueOf={(rid) => issues.filter((i) => /^rewards\.[^.]+\.(installments|flags|tax)/.test(i.path ?? '') && i.path!.startsWith(`rewards.${rid}.`))} />}

        {/* ---------------- 领取与分配 ---------------- */}
        {show('payee') && <Card id={ISSUE_FOCUS.settlementPayee} size="small" style={{ marginBottom: 12 }}
          title="领取与分配">
          {listedRewards.map((reward) => <Flex key={reward.id} gap={8} wrap align="center" style={{ marginBottom: 12 }}>
            <Typography.Text strong>{reward.name}</Typography.Text>
            <Typography.Text>{assignedRecipients.has(reward.id) ? '按领取安排确定实际领取人' : '按核定名次清单核对实际领取方'}</Typography.Text>
            {!!reward.organizationPayout?.enabled && !readonly && <Button type="link" size="small"
              onClick={() => updatePayout(reward.id, { enabled: false })}>取消按人员所属机构汇总</Button>}
          </Flex>)}
          {isOrg && scheme.rewards.filter((reward) => !listedRewardIds.has(reward.id) && !reward.organizationPayout?.enabled).map((reward) => {
            const scope = scopeOf(scheme, reward.calculationScopeId);
            const level = scheme.participants.orgLevel;
            const bySubOrg = reward.calculationGrain === 'subOrg';
            const validScope = scope?.relation === 'subOrg' && !subordinateScopeProblem(scope, level);
            const recipient = level ? objectName(scheme) : '';
            const assigned = assignedRecipients.has(reward.id);
            return <div key={reward.id} style={{ marginBottom: 12 }}>
              <Typography.Text strong>{reward.name}</Typography.Text>
              <div>
                {bySubOrg && (!validScope || !recipient)
                  ? <Typography.Text type="warning">请在奖励项中核对逐机构计奖范围及领取机构层级</Typography.Text>
                  : <Typography.Text>{bySubOrg ? `逐个下辖机构计奖，汇总至所属${recipient}${assigned ? '后按领取安排兑现' : ''}`
                    : assigned ? `按${recipient || '机构'}计奖，再按领取安排兑现` : `由计奖${recipient || '机构'}领取`}</Typography.Text>}
              </div>
            </div>;
          })}
          {scheme.rewards.filter((reward) => !listedRewardIds.has(reward.id) && (!isOrg || reward.organizationPayout?.enabled)).map((reward) => {
            const payout = reward.organizationPayout;
            const assigned = assignedRecipients.has(reward.id);
            /** 尚未登记的机构层级：选中即登记到“对象与范围 · 统计范围”并选用 */
            const freshLevels = (['支公司', '中支', '分公司'] as const).filter((level) => !payoutScopes.some((scope) => scope.level === level));
            const options = [
              ...payoutScopes.map((scope) => ({ value: scope.id, label: scopeText(scope, scheme) })),
              ...freshLevels.map((level) => ({ value: `new:${level}`, label: `所属${level}` })),
            ];
            const pickPayoutScope = (value: string) => {
              if (!value.startsWith('new:')) return updatePayout(reward.id, { scopeId: value });
              const level = value.slice(4) as (typeof freshLevels)[number];
              update((draft) => {
                const scopeId = addScope(draft, 'ownOrg', level);
                const item = draft.rewards.find((x) => x.id === reward.id);
                if (item) item.organizationPayout = { enabled: false, ...item.organizationPayout, scopeId };
              });
            };
            return <div key={reward.id} style={{ marginBottom: 16 }}>
              <Flex gap={8} align="center" wrap>
                <Typography.Text strong>{reward.name}</Typography.Text>
                <Select aria-label={`${reward.name}的${assigned ? '金额归集方式' : '领取方式'}`} style={{ width: 205, maxWidth: '100%' }} disabled={readonly}
                  value={payout?.enabled ? 'organization' : 'person'}
                  options={[{ value: 'person', label: assigned ? '沿用计奖对象' : isOrg ? '由计奖机构领取' : '由计奖人员领取' },
                    { value: 'organization', label: assigned ? '先按人员所属机构汇总' : '归集到人员所属机构', disabled: isOrg }]}
                  onChange={(value) => updatePayout(reward.id, { enabled: value === 'organization' })} />
                {assigned && <Typography.Text type="secondary">按领取安排兑现</Typography.Text>}
              </Flex>
              {payout?.enabled && <Flex gap={8} wrap style={{ marginTop: 8 }}>
                <Select aria-label={assigned ? '汇总机构范围' : '领取机构范围'} placeholder={assigned ? '选择汇总机构范围' : '选择领取机构范围'} optionLabelProp="label"
                  disabled={readonly} popupMatchSelectWidth={false} style={{ width: 250, maxWidth: '100%' }}
                  value={options.some((item) => item.value === payout.scopeId) ? payout.scopeId : undefined}
                  options={options} onChange={pickPayoutScope} />
                <Select<'scheme' | 'calculationPeriod'> aria-label="金额汇总周期" placeholder="选择金额汇总周期" disabled={readonly}
                  style={{ width: 208, maxWidth: '100%' }} value={payout.period}
                  options={[{ value: 'calculationPeriod', label: '按每个计算周期汇总' }, { value: 'scheme', label: '按方案期汇总各期' }]}
                  onChange={(period) => updatePayout(reward.id, { period })} />
              </Flex>}
            </div>;
          })}
          <Row gutter={16}>
            {isOrg && <Col xs={24} md={12}><Form.Item label="机构二次分配办法" required style={{ marginBottom: 0 }}
              extra={readonly ? undefined : '奖励到机构后如何分配给个人；不再分配的请注明“不再分配”。'}>
              <Input.TextArea aria-label="机构二次分配办法" autoSize={{ minRows: 2, maxRows: 4 }} value={st.redistribution} placeholder={readonly ? undefined : '如：由中支按各营业部达成贡献分配，分配方案报分公司备案'}
                onChange={(e) => update((x) => { x.settlement.redistribution = e.target.value || undefined; })} />
            </Form.Item></Col>}
            {st.proxyNote !== undefined && (!readonly || !!st.proxyNote.trim()) && <Col xs={24} md={isOrg ? 12 : 24}><Form.Item label="原方案级代领说明" style={{ marginBottom: 0 }}>
              <Input.TextArea aria-label="原方案级代领说明" autoSize={{ minRows: isOrg ? 2 : 1, maxRows: 4 }} value={st.proxyNote}
                onChange={(e) => update((x) => { x.settlement.proxyNote = e.target.value; })} />
            </Form.Item></Col>}
          </Row>
          <RecipientArrangements scheme={scheme} readonly={readonly} update={update} />
        </Card>}

        {/* ---------------- 退出、追回与补还 ---------------- */}
        {show('clawbacks') && <Card id={ISSUE_FOCUS.settlementClawbacks} size="small" title="退出、追回与补还" style={{ marginBottom: 12 }}>
          <div className="field-label" style={{ marginBottom: 8 }}>对全部奖励项生效。预发扣回、退保/失效追回、离职/解约处理、跨期补还等情形如何处理，统一在这里设置，奖励项中不再重复填写。</div>
          <InheritedRows inh={inh} sections={['clawback']} naText="奖励对象为机构，不适用" />
          {(ownClawbacks.length > 0 || !inh.rules.some((r) => r.section === 'clawback') || !readonly) && <div style={{ height: inh.rules.some((r) => r.section === 'clawback') ? 10 : 0 }} />}
          <Table size="small" rowKey="id" pagination={false} dataSource={ownClawbacks} locale={{ emptyText: inh.rules.some((r) => r.section === 'clawback') ? '本方案未另行设置' : '未设置' }} columns={[
            { title: '触发情形', width: 300, render: (_v, c) => <Space size={4}>
              <Select style={{ width: 240 }} value={c.trigger} onChange={(v) => setClawback(c.id, (row) => { row.trigger = v; })} options={withCurrent(CLAWBACK_TRIGGERS, c.trigger).map((x) => ({ value: x.value, label: x.label }))} />
              {c.preset && <Tooltip title={PRESET_LEAVE_CLAWBACK.note}><Tag variant="filled" color="blue" style={{ marginInlineEnd: 0 }}>预置</Tag></Tooltip>}
            </Space> },
            { title: '处理方式', width: 220, render: (_v, c) => <Select style={{ width: 200 }} value={c.action} onChange={(v) => setClawback(c.id, (row) => { row.action = v; })} options={withCurrent(CLAWBACK_ACTIONS, c.action).map((x) => ({ value: x.value, label: x.label }))} /> },
            { title: '说明', render: (_v, c) => <Input size="small" value={c.note} onChange={(e) => setClawback(c.id, (row) => { row.note = e.target.value; })} /> },
            ...(readonly ? [] : [{ title: '', width: 40, render: (_v: unknown, c: Clawback) => <Button size="small" type="text" aria-label="删除" icon={<DeleteOutlined />} onClick={() => removeClawback(c)} /> }]),
          ]} />
          {!readonly && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 6 }} onClick={() => update((x) => { x.settlement.clawbacks.push({ id: newId('cb'), trigger: '退保/失效', action: '按实际重算、追回差额' }); })}>添加</Button>}
          {!!st.removedPresets?.length && (
            <div style={{ marginTop: 10 }}>
              <div className="field-label">已删除的预置行</div>
              {st.removedPresets.map((x, i) => (
                <Flex key={x.trigger} gap={8} align="center" style={{ marginTop: 4 }}>
                  <Typography.Text style={{ flex: 'none' }}>{x.trigger}</Typography.Text>
                  <Input size="small" style={{ maxWidth: 420 }} value={x.reason} placeholder="删除原因（必填）" status={!x.reason.trim() ? 'error' : undefined}
                    onChange={(e) => update((d) => { d.settlement.removedPresets![i].reason = e.target.value; })} />
                  {!readonly && <Button size="small" type="link" onClick={() => restorePreset(x.trigger)}>恢复</Button>}
                </Flex>
              ))}
            </div>
          )}
        </Card>}

        {/* ---------------- 解释与修订 ---------------- */}
        {show('explain') && <Card size="small" title="解释与修订">
          <HeldValue inh={inh} ruleKey="interpretation" text={st.interpretation}>
            <Input value={st.interpretation} placeholder={readonly ? undefined : '如：由湖北分公司营销拓展部负责解释和修订，以 OA 正式文件为准'} onChange={(e) => update((x) => { x.settlement.interpretation = e.target.value; })} />
          </HeldValue>
        </Card>}
      </Form>

      <Modal title="删除预置的处理规则" open={!!removing} okText="删除" cancelText="取消" okButtonProps={{ danger: true, disabled: !removing?.reason.trim() }}
        onOk={confirmRemovePreset} onCancel={() => setRemoving(null)}>
        <Typography.Paragraph>“{removing?.row.trigger} → {removing?.row.action}”为按对象类型预置的处理规则（{PRESET_LEAVE_CLAWBACK.note}）。删除须填写原因，原因随方案送审。</Typography.Paragraph>
        <Input.TextArea rows={3} value={removing?.reason} placeholder="填写删除原因" onChange={(e) => setRemoving((r) => (r ? { ...r, reason: e.target.value } : r))} />
      </Modal>

    </div>
  );
}
