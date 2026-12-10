/**
 * 兑现与控制 · 各奖励项的兑现设置
 * 每个奖励项一行：兑现安排（默认一次兑现，可设置分期）｜兑现结果计入（D06-32）｜计税方式（沿用方案设置或单独设置）。
 * 分期的兑现时间直接填写说明，也可选用已登记的期间；各期可附加兑现条件。
 */
import { useMemo, useState } from 'react';
import { Alert, App, AutoComplete, Button, Card, Flex, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Table, Tag, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { InstallmentPlan, RewardItem, Scheme } from '@/types/scheme';
import { confirmCopyDate, copyDatePending, installmentCopyReviewKeys } from '@/utils/checks';
import { groupText, schemeCtx } from '@/utils/describe';
import { milestoneLabel } from '@/utils/fixedRules';
import { installmentPlanProblems, installmentWhenText, recoveryTargetNames, type Installment } from '@/utils/installments';
import { ISSUE_FOCUS, TAX_MODES, labelOf } from '@/utils/labels';
import { ConditionModal } from './StandardEditor';
import { MeasureUseCtx } from './MeasureHub';
import { CopyReviewCtx, newId } from './ConditionBuilder';
import { refreshSavedWorld } from '@/store/boot';

/** 兑现结果计入（D06-32 句式） */
export const FLAG_DEFS = [
  ['basicLawBenefit', '计提基本法附加利益'],
  ['promotionAssessment', '计入维持、晋升考核'],
  ['achievementRate', '计入达成率'],
  ['costBase', '计入费用基数'],
] as const;

const installmentText = (reward: RewardItem, scheme: Scheme) => reward.installments?.length ? reward.installments.map((part) => {
  const when = installmentWhenText(part, scheme.basic.milestones);
  return `${part.label}${reward.installmentBalance ? '' : ` ${part.pct}%`}${when ? `（${when}）` : ''}`;
}).join('，') : '一次兑现';

const installmentKey = (r: RewardItem, alternate?: InstallmentPlan) =>
  JSON.stringify([r.installments ?? [], r.installmentRemainder, r.installmentBalance, alternate]);

const reviewSignature = ({ basic }: Scheme, part: Installment) =>
  JSON.stringify([basic.orgId, basic.channel, basic.periodStart, basic.periodEnd, part, installmentWhenText(part, basic.milestones)]);

function InstallmentModal({ scheme, reward, open, onClose, onSave }: {
  scheme: Scheme; reward: RewardItem; open: boolean; onClose: () => void;
  onSave: (plan: InstallmentPlan, alternate: InstallmentPlan | undefined, confirmed: string[]) => void;
}) {
  const { message } = App.useApp();
  const savedAlternate = scheme.rewardInstallmentDrafts?.[reward.id];
  const savedKey = installmentKey(reward, savedAlternate);
  const [balance, setBalance] = useState(reward.installmentBalance);
  const [list, setList] = useState<Installment[]>([]);
  const [lastOpen, setLastOpen] = useState(false);
  const [remainder, setRemainder] = useState(reward.installmentRemainder);
  const [baseKey, setBaseKey] = useState(savedKey);
  const [alternate, setAlternate] = useState(savedAlternate);
  const [reviewedParts, setReviewedParts] = useState<Record<string, string>>({});
  const [conditionEditor, setConditionEditor] = useState<{ id: string; purpose: 'eligibility' | 'recovery' }>();
  const loadPlan = (plan: InstallmentPlan) => {
    setList(structuredClone(plan.installments ?? []));
    setRemainder(plan.installmentRemainder);
    setBalance(plan.installmentBalance);
    setConditionEditor(undefined);
  };
  const loadSaved = () => {
    loadPlan(reward);
    setBaseKey(savedKey);
    setAlternate(savedAlternate);
    setReviewedParts({});
  };
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) loadSaved();
  }
  const ctx = useMemo(() => ({ ...schemeCtx(scheme, reward), reviewUse: 'installment' as const }), [scheme, reward]);
  const milestones = scheme.basic.milestones;
  const whenOptions = milestones.map((m) => ({ value: m.id, label: milestoneLabel(m) }));
  const displayedOptions = whenOptions.map((option, index) => whenOptions.some((other) =>
    other.value !== option.value && other.label === option.label)
    ? { ...option, label: `${option.label}（登记 ${index + 1}）` } : option);
  const sum = list.reduce((a, x) => a + (x.pct || 0), 0);
  const problems = installmentPlanProblems(list, balance, milestones);
  const changed = savedKey !== baseKey;
  const currentPlan: InstallmentPlan = {
    installments: list.length ? list : undefined,
    installmentBalance: balance,
    installmentRemainder: !balance && list.length > 1 ? remainder : undefined,
  };
  const save = () => {
    if (changed || problems.length) return;
    const latestScheme = refreshSavedWorld().schemes.find(({ id }) => id === scheme.id);
    const latestReward = latestScheme?.rewards.find(({ id }) => id === reward.id);
    if (latestScheme?.status !== 'draft' || !latestReward) {
      message.warning('该奖励项已无法编辑，请核对方案状态。');
      return;
    }
    if (installmentKey(latestReward, latestScheme.rewardInstallmentDrafts?.[reward.id]) !== baseKey) return;
    if (installmentPlanProblems(list, balance, latestScheme.basic.milestones).length) return;
    const confirmed = list
      .filter((part) => reviewedParts[part.id] === reviewSignature(latestScheme, part))
      .flatMap((part) => installmentCopyReviewKeys(reward.id, part));
    onSave(currentPlan, alternate, confirmed);
  };
  const changeMode = (next: 'proportion' | 'advance') => {
    const advance = next === 'advance';
    if (advance === !!balance) return;
    setAlternate(list.length || balance ? currentPlan : undefined);
    loadPlan(alternate ?? (advance ? {
      installmentBalance: { advanceBasis: '', difference: 'review' },
      installments: ['预兑现', '最终核定'].map((label) => ({ id: newId('ins'), label, pct: 0, when: '' })),
    } : {}));
  };
  const patch = (i: number, p: Partial<Installment>) => setList((current) => current.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const editing = list.find((part) => part.id === conditionEditor?.id);
  const editsRecovery = conditionEditor?.purpose === 'recovery';
  return (
    <Modal open={open} width={820} title={`分期兑现 · ${reward.name}`} onCancel={onClose} destroyOnHidden okText="确定" cancelText="取消"
      okButtonProps={{ disabled: changed || problems.length > 0 }} onOk={save}>
      {changed && <Alert type="warning" showIcon title="分期安排已有更新" style={{ marginBottom: 12 }}
        description={<>
          <div>本窗口的填写仍保留。请核对已保存安排，载入后继续编辑。</div>
          <details>
            <summary>查看已保存的分期安排</summary>
            <div>{installmentText(reward, scheme)}</div>
            {reward.installmentBalance && <div>预兑现依据　{reward.installmentBalance.advanceBasis || '待补充'}。{reward.installmentBalance.difference === 'deduct' ? '终核扣除实际已兑现额。' : '冲抵口径待确认。'}</div>}
            {reward.installmentRemainder === 'last' && <div>分币尾差调整末期金额</div>}
            {reward.installments?.map((part) => (
              <div key={part.id}>
                {!!part.condition?.items.length && <div>{part.label}附加条件　{groupText(part.condition, ctx)}</div>}
                {part.recovery && <div>{part.label}追回「{recoveryTargetNames(reward.installments ?? [], part)}」　{part.recovery.condition?.items.length ? groupText(part.recovery.condition, ctx) : '条件待补充'}</div>}
              </div>
            ))}
          </details>
        </>}
        action={<Popconfirm title="载入已保存安排？" description="本窗口尚未保存的填写将被替换。" okText="载入" cancelText="取消" onConfirm={loadSaved}>
          <Button size="small">载入已保存安排</Button>
        </Popconfirm>} />}
      <Segmented aria-label="分期方式" value={balance ? 'advance' : 'proportion'}
        options={[{ value: 'proportion', label: '按比例分期' }, { value: 'advance', label: '先预兑后核定' }]} onChange={changeMode} />
      {alternate && <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginTop: 6 }}>
        已暂存{alternate.installmentBalance ? '先预兑后核定' : '按比例分期'}，切回可恢复。
      </Typography.Text>}
      {balance ? <div style={{ display: 'grid', gap: 8, marginBlock: 12 }}>
        <Input aria-label="预兑现核定依据" addonBefore="预兑现依据" placeholder="填写批准的预兑清单或核定依据"
          value={balance.advanceBasis} onChange={(event) => setBalance({ ...balance, advanceBasis: event.target.value })} />
        <Flex align="center" gap={8} wrap>
          <Typography.Text>终核冲抵</Typography.Text>
          <Select aria-label="终核冲抵" value={balance.difference} onChange={(difference) => setBalance({ ...balance, difference })}
            options={[{ value: 'review', label: '待确认' }, { value: 'deduct', label: '终核金额扣除实际已兑现额' }]} />
        </Flex>
      </div> : <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>各期比例合计须为 100%。期次条件仅用于对应期次。</Typography.Paragraph>}
      <Table size="small" rowKey="id" pagination={false} dataSource={list} scroll={{ x: 710 }} locale={{ emptyText: '一次兑现' }} columns={[
        { title: '期次', width: 110, render: (_v, x, i) => <Input size="small" aria-label="期次名称" value={x.label} onChange={(e) => patch(i, { label: e.target.value })} /> },
        { title: '比例', hidden: !!balance, width: 100, render: (_v, x, i) => <InputNumber size="small" aria-label="本期比例" style={{ width: 88 }} min={0} max={100} suffix="%" value={x.pct} onChange={(v) => patch(i, { pct: v ?? 0 })} /> },
        { title: '兑现安排', width: 240, render: (_v, part, i) => {
          const copied = installmentCopyReviewKeys(reward.id, part).some((key) => copyDatePending(scheme, key));
          const signature = reviewSignature(scheme, part);
          const reviewed = reviewedParts[part.id] === signature;
          return <Flex vertical gap={4}>
            <AutoComplete size="small" aria-label="兑现安排" style={{ width: 224 }}
              value={installmentWhenText(part, milestones)} options={displayedOptions}
              filterOption={(input, option) => String(option?.label ?? '').includes(input)}
              placeholder="选择时间节点或填写触发情形" onChange={(when) => patch(i, { when, whenNodeId: undefined })}
              onSelect={(id) => {
                const node = milestones.find((item) => item.id === id);
                if (node) patch(i, { when: milestoneLabel(node), whenNodeId: id });
              }} />
            {part.whenNodeId && <Typography.Text type="secondary" style={{ fontSize: 12 }}>已引用时间节点</Typography.Text>}
            {copied && <Flex align="center" gap={4} wrap>
              <Tag color={reviewed ? 'green' : 'gold'} style={{ marginInlineEnd: 0 }}>{reviewed ? '已核对，保存后生效' : '本期安排与条件待核对'}</Tag>
              {!reviewed && <Button size="small" type="link" style={{ paddingInline: 0 }}
                onClick={() => setReviewedParts((current) => ({ ...current, [part.id]: signature }))}>已核对本期</Button>}
            </Flex>}
          </Flex>;
        } },
        { title: '本期附加条件', render: (_v, x) => <Flex gap={6} align="center"><Typography.Text type="secondary" style={{ fontSize: 12, flex: 1, overflowWrap: 'anywhere' }}>{x.condition?.items.length ? groupText(x.condition, ctx) : '无附加条件'}</Typography.Text><Button size="small" onClick={() => setConditionEditor({ id: x.id, purpose: 'eligibility' })}>设置</Button></Flex> },
        { title: '', hidden: !!balance, width: 40, render: (_v, x) => <Button size="small" type="text" aria-label="移除期次" icon={<DeleteOutlined />} onClick={() => setList(list.filter((y) => y.id !== x.id))} /> },
      ]} />
      {!balance && <Flex justify="space-between" align="center" style={{ marginTop: 8 }}>
        <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setList([...list, { id: newId('ins'), label: `第${list.length + 1}期`, pct: list.length ? Math.max(0, 100 - sum) : 100, when: '' }])}>添加期次</Button>
        {list.length > 0 && <Typography.Text type={Math.abs(sum - 100) > 0.001 ? 'warning' : 'secondary'} style={{ fontSize: 12.5 }}>各期比例合计 {sum}%{Math.abs(sum - 100) > 0.001 ? '，须为 100%' : ''}</Typography.Text>}
      </Flex>}
      {list.some((part, index) => index > 0 || part.recovery) && (
        <section aria-label="前序期次追回" style={{ marginTop: 16 }}>
          <Typography.Text strong>前序期次追回</Typography.Text>
          {list.map((part, index) => {
            const name = part.label.trim() || `第${index + 1}期`;
            const recovery = part.recovery;
            if (!recovery) return index > 0 ? <div key={part.id} style={{ marginTop: 8 }}>
              <Button size="small" type="dashed" onClick={() => patch(index, { recovery: { previousIds: [] } })}>
                为{name}添加追回
              </Button>
            </div> : null;
            return <div className="trial-installment" key={part.id} style={{ marginTop: 8 }}>
              <Flex align="center" justify="space-between" gap={8} wrap>
                <Typography.Text>{name}核对追回条件</Typography.Text>
                <Button size="small" type="text" onClick={() => patch(index, { recovery: undefined })}>移除追回</Button>
              </Flex>
              <Flex gap={8} align="center" wrap>
                <Select mode="multiple" size="small" aria-label={`${name}追回已兑期次`} placeholder="选择需追回的已兑期次"
                  style={{ minWidth: 240, maxWidth: '100%' }} value={recovery.previousIds}
                  options={list.slice(0, index).map((earlier, position) => ({ value: earlier.id, label: earlier.label.trim() || `第${position + 1}期` }))}
                  labelRender={({ value, label }) => list.slice(0, index).some((earlier) => earlier.id === value) ? label : '待核对期次'}
                  onChange={(previousIds) => patch(index, { recovery: { ...recovery, previousIds } })} />
                <Button size="small" onClick={() => setConditionEditor({ id: part.id, purpose: 'recovery' })}>设置追回条件</Button>
              </Flex>
              {recovery.condition?.items.length ? <Typography.Text type="secondary">{groupText(recovery.condition, ctx)}</Typography.Text> : null}
            </div>;
          })}
        </section>
      )}
      {problems.length > 0 && <ul className="installment-plan-issues" aria-live="polite">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {!balance && list.length > 1 && <Flex gap={8} wrap align="center" style={{ marginTop: 12 }}>
        <Typography.Text>分币尾差</Typography.Text>
        <Select aria-label="分币尾差" size="small" value={remainder ?? 'review'}
          options={[{ value: 'review', label: '待确认' }, { value: 'last', label: '调整末期金额' }]}
          onChange={(value) => setRemainder(value === 'last' ? 'last' : undefined)} />
      </Flex>}
      <MeasureUseCtx.Provider value={{ kind: 'reward', rewardId: reward.id, installmentCondition: true }}>
        <CopyReviewCtx.Provider value={null}>
          <ConditionModal open={!!editing} title={editsRecovery ? '追回触发条件' : '分期兑现条件'}
            value={editsRecovery ? editing?.recovery?.condition : editing?.condition} ctx={ctx} onClose={() => setConditionEditor(undefined)}
            onSave={(condition) => {
              setList(list.map((part) => {
                if (part.id !== conditionEditor?.id) return part;
                if (editsRecovery && part.recovery) return { ...part, recovery: { ...part.recovery, condition } };
                return { ...part, condition };
              }));
              setConditionEditor(undefined);
            }} />
        </CopyReviewCtx.Provider>
      </MeasureUseCtx.Provider>
    </Modal>
  );
}

export function RewardReleaseCard({ scheme, readonly, update, issueOf }: { scheme: Scheme; readonly: boolean; update: (m: (d: Scheme) => void) => void; issueOf: (rewardId: string) => { level: string; text: string }[] }) {
  const [editId, setEditId] = useState<string | null>(null);
  const editing = scheme.rewards.find((r) => r.id === editId);
  const setR = (id: string, m: (r: RewardItem) => void) => update((d) => { const r = d.rewards.find((x) => x.id === id); if (r) m(r); });
  return (
    <Card id={ISSUE_FOCUS.rewardRelease} size="small" style={{ marginBottom: 12 }}
      title={<span>各奖励项的兑现设置<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>分期兑现与计税方式；默认一次兑现</Typography.Text></span>}>
      <Table size="small" scroll={{ x: 840 }} rowKey="id" pagination={false} dataSource={scheme.rewards} locale={{ emptyText: '新增奖励项后在此设置' }}
        onRow={(reward) => ({ id: ISSUE_FOCUS.rewardInstallments(reward.id) })} columns={[
        { title: '奖励项', width: 180, render: (_v, r) => <Typography.Text strong>{r.name}</Typography.Text> },
        { title: '兑现安排', render: (_v, r) => {
          const iss = issueOf(r.id);
          return <div>
            <Flex gap={6} align="center" wrap><span style={{ fontSize: 13 }}>{installmentText(r, scheme)}</span>{!readonly && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => setEditId(r.id)}>{r.installments?.length ? '修改分期' : '设置分期'}</Button>}</Flex>
            {r.installmentBalance && <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
              {r.installmentBalance.difference === 'deduct' ? '终核金额扣除实际已兑现额' : '先预兑后核定 · 冲抵口径待确认'}
            </Typography.Text>}
            {!r.installmentBalance && r.installments && r.installments.length > 1 && r.installmentRemainder === 'last' && <Typography.Text type="secondary" style={{ fontSize: 12 }}>分币尾差调整末期金额</Typography.Text>}
            {r.installments?.filter((part) => part.recovery).map((part) => (
              <Typography.Text key={part.id} type="secondary" style={{ display: 'block', fontSize: 12 }}>
                {part.label}核对是否追回「{recoveryTargetNames(r.installments ?? [], part)}」已兑金额
              </Typography.Text>
            ))}
            {iss.map((x, i) => <Typography.Text key={i} type={x.level === 'error' ? 'danger' : 'warning'} style={{ display: 'block', fontSize: 12 }}>{x.text.replace(/^「[^」]*」/, '')}</Typography.Text>)}
          </div>;
        } },
        { title: '计税方式', width: 220, render: (_v, r) => <Select aria-label="计税方式" size="small" style={{ width: 204 }} disabled={readonly} value={r.tax ?? 'inherit'}
          options={[{ value: 'inherit', label: `沿用方案设置（${labelOf(TAX_MODES, scheme.settlement.tax)}）` }, ...TAX_MODES.map((x) => ({ value: x.value, label: x.label }))]}
          onChange={(v: string) => setR(r.id, (x) => { x.tax = v === 'inherit' ? undefined : v as RewardItem['tax']; })} /> },
      ]} />
      {editing && <InstallmentModal scheme={scheme} reward={editing} open={!readonly} onClose={() => setEditId(null)}
        onSave={(plan, alternate, confirmed) => {
          update((draft) => {
            const item = draft.rewards.find(({ id }) => id === editing.id);
            if (!item) return;
            if (draft.copyReview?.length) {
              const previous = [...(item.installments ?? []), ...(draft.rewardInstallmentDrafts?.[item.id]?.installments ?? [])];
              const retained = new Set([...(plan.installments ?? []), ...(alternate?.installments ?? [])]
                .flatMap((part) => installmentCopyReviewKeys(item.id, part)));
              const removed = previous.flatMap((part) => installmentCopyReviewKeys(item.id, part))
                .filter((key) => !retained.has(key));
              [...confirmed, ...removed].forEach((key) => confirmCopyDate(draft, key));
            }
            Object.assign(item, plan);
            if (alternate) (draft.rewardInstallmentDrafts ??= {})[item.id] = alternate;
            else if (draft.rewardInstallmentDrafts) delete draft.rewardInstallmentDrafts[item.id];
          });
          setEditId(null);
        }} />}
    </Card>
  );
}
