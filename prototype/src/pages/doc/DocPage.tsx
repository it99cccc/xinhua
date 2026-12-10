import { safeExecutionReturn } from '@/utils/executionNavigation';
/** 单据：九类单据共用一个页面。上部为单据正文，下部为审批轨迹、联动结果与办理操作 */
import { ApprovalMore } from '@/components/ApprovalMore';
import { BudgetDocExtra } from '@/components/budget/DocExtras';
import { AccrualDocExtra } from '@/components/accrual/AccrualParts';
import { ONE_PAGE, ruleKeyOf } from '@/utils/onePage';
import { trialResult } from '@/utils/trialDemo';
import { RefIndicatorList } from '@/components/IndicatorKit';
import { SubmissionFindings } from '@/components/SubmissionFindings';
import { caliberList } from '@/utils/fixedRules';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, App, Breadcrumb, Button, Collapse, Descriptions, Flex, Form, Input, InputNumber, Modal, Result, Select, Space, Table, Tag, Typography } from 'antd';
import { MobileOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DocLink, DocStatusTag, DocTypeTag, FlowTrack, Kpi, Money, SchemeLink, Section } from '@/components/lc';
import { act as approve, BizError, discardDoc, regenSettle, resubmit, setAccrualLine, submitDraft, terminateFloor, withdraw, type ResubmitPatch } from '@/utils/engine';
import { DOC_NAME, balanceOf, canOperate, pct, pendingInitiationItems, poolName, roiText, settleNet, versionAt, wan, yuan } from '@/utils/lc';
import { hasPerm } from '@/utils/guard';
import { schemeOneLine } from '@/utils/describe';
import { configurationIssues, initiationSchemeVersion, initiationTiming, returnedConfiguration } from '@/utils/submissionChecks';
import { orgName } from '@/mock/library';
import { userLabel, userOf } from '@/mock/users';
import type { Attachment, InitiationItem } from '@/types/lifecycle';

import { EvalOpinion, EvalReport } from '@/pages/evaluation/EvalReport';
import SettleBody from './SettleBody';
import SettlementPractice from './SettlementPractice';
import { paymentExample } from '@/mock/settlementExamples';
import ClawBody from './ClawBody';
import { ClawbackModal } from '@/components/settle/ClawbackModal';

export default function DocPage() {
  const { id } = useParams();
  return <DocumentDetail key={id} />;
}

function DocumentDetail() {
  const [query] = useSearchParams();
  const { id } = useParams();
  const nav = useNavigate();
  const { lc, user, today } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const { modal } = App.useApp();
  const [comment, setComment] = useState('');
  const [note, setNote] = useState('');
  const [mobile, setMobile] = useState(false);
  const [accLine, setAccLine] = useState<string | null>(null);
  const [rsOpen, setRsOpen] = useState(false);
  const [rsExplainedItems, setRsExplainedItems] = useState<string>();
  const [voidOpen, setVoidOpen] = useState(false);
  const [clawOpen, setClawOpen] = useState(false);
  const [accForm] = Form.useForm();
  const [rsForm] = Form.useForm(); const [voidForm] = Form.useForm();
  const rsKind = Form.useWatch('kind', rsForm); const rsDate = Form.useWatch('date', rsForm);
  const rsNote: string | undefined = Form.useWatch('note', rsForm);
  const doc = lc.docs.find((d) => d.id === id);
  if (!doc) return <Result status="404" title="单据不存在" extra={<Button onClick={() => nav('/approvals')}>返回审批中心</Button>} />;

  const p = doc.payload;
  const cur = doc.steps.find((s) => s.status === 'current');
  const myTurn = doc.status === 'approving' && cur?.userId === user.id;
  const mine = doc.createdBy === user.id;
  const editable = doc.status === 'draft' && mine;
  const sOf = (sid?: string) => schemes.find((x) => x.id === sid);
  const s0 = sOf(doc.schemeIds[0]);
  const rt0 = lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]);
  const pool = lc.pools.find((x) => x.id === (p.poolId ?? rt0?.poolId));
  const entries = lc.entries.filter((e) => e.docId === doc.id);
  const ifaces = lc.ifaces.filter((f) => f.docId === doc.id || (p.batchId && f.id === lc.batches.find((b) => b.id === p.batchId)?.ifaceId));
  const attachmentHistory = (doc.history ?? []).flatMap(({ round, attachments }) =>
    attachments?.length ? [{ round, attachments }] : []);
  const previousFiling = doc.type === 'initiation' && doc.steps.length ? doc.history?.at(-1) : undefined;
  const previousRejection = previousFiling?.steps.find(step => step.status === 'rejected')?.comment;
  const renderAttachments = (attachments: Attachment[]) => (
    <Table size="small" rowKey="rowId" dataSource={attachments.map((attachment, rowId) => ({ ...attachment, rowId }))} pagination={false}
      columns={[
        { title: '文件名', dataIndex: 'name' },
        { title: '类别', dataIndex: 'kind', width: 120 },
        { title: doc.type === 'initiation' ? '登记人' : '上传人', dataIndex: 'by', width: 220 },
        { title: doc.type === 'initiation' ? '登记时间' : '上传时间', dataIndex: 'at', width: 160 },
        ...(attachments.some(a => a.sourceDocId) ? [{ title: '来源单号', width: 140, render: (_v: unknown, a: Attachment) => {
          const source = lc.docs.find(item => item.id === a.sourceDocId);
          return source ? <DocLink doc={source} /> : '—';
        } }] : []),
      ]} />
  );

  const decide = (d: 'approve' | 'reject') => { if (act((c) => { approve(c, doc.id, d, comment); return true; }, d === 'approve' ? '已通过' : '已退回')) { setComment(''); setMobile(false); } };
  const returned = doc.status === 'rejected' || doc.status === 'withdrawn';
  const pendingItems = pendingInitiationItems(doc);
  const initiationScopeChanged = doc.type === 'initiation' && pendingItems.length < (p.items?.length ?? 0);
  const canResubmitOriginal = returned && (doc.type !== 'initiation' || pendingItems.length > 0 && !initiationScopeChanged);
  const canRefileRemaining = returned && initiationScopeChanged && pendingItems.length > 0;
  const checkBeforeResubmit = doc.type === 'initiation' || doc.type === 'change';
  const resubmitCheck = rsOpen && checkBeforeResubmit ? returnedConfiguration(doc, schemes, lc.runtimes, lc.masters) : undefined;
  const currentExplanationKey = resubmitCheck?.explanationKey;
  const explanationMissing = !!currentExplanationKey && !rsNote?.trim();
  const explanationNeedsReview = !!currentExplanationKey && !explanationMissing && rsExplainedItems !== currentExplanationKey;
  const resubmitBlocked = resubmitCheck?.blocked || explanationMissing || explanationNeedsReview;
  const timing = doc.type === 'initiation' && resubmitCheck
    ? initiationTiming(resubmitCheck.rows.flatMap(({ scheme }) => scheme ? [scheme] : []), today) : undefined;
  const canEditPlan = hasPerm(lc, user, 'plan.edit') && canOperate(user, doc.orgId, doc.channel);
  const never = doc.status === 'draft' && !doc.submittedAt;
  const canDrop = mine && (doc.status === 'draft' || canResubmitOriginal || canRefileRemaining);
  const returnHint = canRefileRemaining ? '可从“重报剩余子方案”另行发起。原报送记录可在本单查询。'
    : initiationScopeChanged ? '原立项单已无待重报的子方案。'
      : '可在原单修改后沿用单号重报。无需继续办理时可作废。';
  const backTo = s0 && doc.type !== 'initiation' ? `/archive/${s0.id}?tab=docs` : doc.masterId ? `/plans/${doc.masterId}` : '/approvals';
  const needVer = doc.type === 'settle' && rt0 && s0 ? versionAt(rt0, p.periodEnd ?? today)?.version ?? s0.version : undefined;
  const canClaw = doc.type === 'settle' && doc.status === 'approved' && p.pay !== 'pending' && settleNet(doc) > 0 && hasPerm(lc, user, 'settle.create') && canOperate(user, doc.orgId, doc.channel);
  const doSubmit = (confirmZero?: boolean) => { act((c) => { submitDraft(c, doc.id, note.trim() || doc.note, { confirmZero }); return true; }, '已提交审批'); };
  const submit = () => {
    if (doc.type === 'settle' && settleNet(doc) === 0 && p.final) {
      modal.confirm({ title: '确认按零兑现结清', content: '本期应兑金额为 0 元且为末期。提交并审批通过后，方案将按零兑现结清，全部未兑现占用释放回预算池。', okText: '确认并提交', cancelText: '取消', onOk: () => doSubmit(true) });
      return;
    }
    doSubmit();
  };
  const regen = () => modal.confirm({ title: '按当前版本重新生成', content: `将按方案规则为该期次重新生成兑现清单，适用版本${needVer ? `为 v${needVer}` : '按统计期确定'}，计算所用的人员数据与业绩数据按重新生成的时点留存。原逐行调整与导入的清单将清除。`, okText: '重新生成', cancelText: '取消', onOk: () => { act((c) => { regenSettle(c, doc.id); return true; }, '已重新生成兑现清单'); } });
  const dropDraft = () => modal.confirm({ title: '删除草稿', content: `${DOC_NAME[doc.type]} ${doc.no} 尚未提交，删除后不保留记录${doc.type === 'settle' ? '，该期次可重新生成兑现单' : ''}。`, okText: '删除', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { if (act((c) => discardDoc(c, doc.id), '草稿已删除')) nav(backTo); } });
  const openResubmit = () => {
    if (!canResubmitOriginal) return;
    if (['accrual', 'settle', 'evaluate'].includes(doc.type)) { act((c) => resubmit(c, doc.id), '已转为待提交，可修改后重新提交'); return; }
    if (checkBeforeResubmit && !canEditPlan) return;
    rsForm.resetFields();
    const requiresCurrentNote = checkBeforeResubmit && returnedConfiguration(doc, schemes, lc.runtimes, lc.masters).explanationKey;
    setRsExplainedItems(undefined);
    const v: Record<string, unknown> = { note: requiresCurrentNote ? '' : doc.note, reason: p.reason ?? doc.note, amount: doc.amount, effective: p.effective, method: p.method, kind: p.terminateKind, date: p.date, keep: p.keep };
    if (doc.type === 'initiation') { v.crossYear = p.crossYear; v.supplement = p.supplement; }
    (p.items ?? []).forEach((it, i) => { v[`item_${i}`] = it.amount; });
    (p.lines ?? []).forEach((l, i) => { v[`line_${i}`] = l.amount; });
    (p.clawRows ?? []).forEach((r, i) => { v[`claw_${i}`] = r.amount; });
    rsForm.setFieldsValue(v); setRsOpen(true);
  };
  const doResubmit = async () => {
    if (!canResubmitOriginal || resubmitBlocked || (checkBeforeResubmit && (!resubmitCheck || !canEditPlan))) return;
    const v = await rsForm.validateFields().catch(() => undefined);
    if (!v) return;
    const patch: ResubmitPatch = { note: v.note, reason: v.reason };
    if (doc.type === 'initiation') {
      patch.items = p.items!.map((it, i) => ({ schemeId: it.schemeId, amount: v[`item_${i}`] }));
      patch.crossYear = v.crossYear; patch.supplement = v.supplement;
    }
    if (doc.type === 'change') patch.effective = v.effective;
    if (doc.type === 'adjust') patch.amount = v.amount;
    if (doc.type === 'allocate') patch.lines = p.lines!.map((l, i) => ({ orgId: l.orgId, amount: v[`line_${i}`] }));
    if (doc.type === 'clawback') { patch.method = v.method; patch.rows = p.clawRows!.map((r, i) => ({ ...r, amount: v[`claw_${i}`] ?? 0 })); }
    if (doc.type === 'terminate') { patch.kind = v.kind; patch.date = v.date; patch.keep = v.kind === '部分终止' ? v.keep ?? 0 : 0; }
    const docId = act((c) => {
      if (checkBeforeResubmit) {
        const latest = returnedConfiguration(doc, c.w.schemes, c.w.lc.runtimes, c.w.lc.masters);
        if (latest.blocked) throw new BizError('方案配置有未通过的检查，请先修改配置。');
        const currentNote = typeof v.note === 'string' ? v.note.trim() : '';
        if (latest.explanationKey && (!currentNote || rsExplainedItems !== latest.explanationKey)) {
          throw new BizError('请复核当前检查事项并更新提交说明。');
        }
        const matchingNotes = latest.rows.flatMap(({ scheme, coveredNote }) => {
          if (!scheme || !coveredNote) return [];
          const line = `${scheme.basic.name}：${coveredNote}`;
          return currentNote.includes(line) ? [] : [line];
        });
        patch.note = [currentNote, ...matchingNotes].filter(Boolean).join('\n\n');
      }
      return resubmit(c, doc.id, patch);
    }, '已重新提交审批');
    if (docId) setRsOpen(false);
  };
  const DATE_RULE = { pattern: /^\d{4}-\d{2}-\d{2}$/, message: '请按 2026-12-01 格式填写日期' };

  /* ---------- 各类单据正文 ---------- */
  let body: React.ReactNode = null;
  let brief: { label: string; value: React.ReactNode }[] = [];
  if (doc.type === 'initiation') {
    const reviewed = new Map((p.items ?? []).map(({ schemeId }) => {
      const runtime = lc.runtimes.find((item) => item.schemeId === schemeId);
      return [schemeId, { runtime, scheme: initiationSchemeVersion(doc, sOf(schemeId), runtime, schemes) }];
    }));
    const reviewRows = [...reviewed].filter(([, { runtime }]) => runtime?.kind === 'rule');
    const ledgerRows = doc.status === 'approving' ? [...reviewed].filter(([, { runtime }]) => runtime?.kind === 'ledger') : [];
    const measureRows = [...reviewed].filter(([, { scheme }]) => scheme?.measures.length);
    const trialRows = [...reviewed].filter(([, { scheme }]) => scheme?.trialBasis);
    const sourceDocs = (p.resubmittedFrom ?? []).flatMap(id => lc.docs.find(item => item.id === id) ?? []);
    brief = [{ label: '子方案', value: `${p.items!.length} 个` }, { label: '立项预算合计', value: `${yuan(doc.amount)} 元` }];
    body = (
      <>
        {sourceDocs.length > 0 && <Section title="原报送单据"><Space wrap>
          {sourceDocs.map(source => <DocLink key={source.id} doc={source} />)}
        </Space></Section>}
        <Section title="立项子方案与预算占用">
          <Table size="small" rowKey="schemeId" dataSource={p.items} pagination={false}
            columns={[
              { title: '子方案', render: (_v, it) => {
                const scheme = reviewed.get(it.schemeId)?.scheme;
                const name = it.schemeName ?? scheme?.basic.name ?? sOf(it.schemeId)?.basic.name;
                return <div>{!it.draftDeleted && name ? <a onClick={() => nav(`/archive/${it.schemeId}`)}>{name}</a> : name ?? '—'}
                  <div className="muted">{scheme ? schemeOneLine(scheme, it.amount) : ''}</div>
                </div>;
              } },
              { title: '预算池', width: 280, render: (_v, it) => <a onClick={() => nav(`/budget/pools/${it.poolId}`)} style={{ fontSize: 12.5 }}>{poolName(lc.pools.find((x) => x.id === it.poolId))}</a> },
              { title: '立项预算（元）', width: 140, align: 'right', render: (_v, it) => <Money v={it.amount} strong /> },
              { title: '预算池当前可用（元）', width: 160, align: 'right', render: (_v, it) => <Money v={balanceOf(lc, it.poolId).available} /> },
              ...(initiationScopeChanged ? [{ title: '后续报送', render: (_v: unknown, item: InitiationItem) => {
                const target = lc.docs.find(d => d.id === item.resubmittedDocId);
                if (target) return <Space wrap><Tag color="blue">已另单重报</Tag><DocLink doc={target} /></Space>;
                if (item.draftDeleted) return <Tag>草稿已删除</Tag>;
                return <Tag color={returned ? 'gold' : 'default'}>{returned ? '待重报' : '已结束'}</Tag>;
              } }] : []),
              { title: '规则', width: 110, render: (_v, it) => {
                const row = reviewed.get(it.schemeId);
                if (row?.runtime?.kind !== 'rule') return null;
                const scheme = row.scheme;
                return scheme ? <Button size="small" type="link" onClick={() => nav(`/schemes/${scheme.id}/review`)}>查看 v{scheme.version}</Button> : '原版本缺失';
              } },
            ]} />
          <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12.5 }}>
            预算占用规则：立项单提交即预占预算池可用余额，审批通过后预占转为占用；退回或撤回时预占全额释放。
          </Typography.Paragraph>
        </Section>
        {ledgerRows.length > 0 && <section aria-label="台账登记内容">
          <Section title="台账登记内容">
            <Collapse size="small" defaultActiveKey={ledgerRows.length === 1 ? [ledgerRows[0][0]] : []} items={ledgerRows.map(([id, { scheme, runtime }]) => {
              const ledger = runtime?.ledger;
              const estimate = ledger?.quota != null && ledger.unitPrice != null ? ledger.quota * ledger.unitPrice : undefined;
              return {
                key: id,
                label: scheme?.basic.name ?? '台账登记型子方案',
                children: ledger ? <Descriptions size="small" column={{ xs: 1, sm: 2 }} items={[
                  ...(ledger.rule !== undefined ? [
                    { key: 'item', label: '规则说明', span: 2, children: <span style={{ whiteSpace: 'pre-wrap' }}>{ledger.rule || '—'}</span> },
                    { key: 'way', label: '兑现方式', children: '手工兑现（兑现时导入兑现清单）' },
                    { key: 'estimate', label: '预算金额（元）', children: yuan(estimate) },
                  ] : [
                    { key: 'item', label: '费用事项', children: ledger.item || '—' },
                    { key: 'quantity', label: '计划数量', children: ledger.quota ?? '—' },
                    { key: 'price', label: '单位标准（元）', children: yuan(ledger.unitPrice) },
                    { key: 'estimate', label: '登记测算金额（元）', children: yuan(estimate) },
                  ]),
                ]} /> : <Typography.Text type="secondary">该子方案缺少台账登记记录。</Typography.Text>,
              };
            })} />
          </Section>
        </section>}
        {trialRows.length > 0 && <Section title="试算依据">
          {trialRows.map(([id, { scheme }]) => scheme?.trialBasis && <div key={id} style={{ marginBottom: 10 }}>
            <Flex gap={8} wrap align="center">
              <b>{scheme.basic.name}</b>
              <span>历史业绩区间 {scheme.trialBasis.start} 至 {scheme.trialBasis.end}</span>
              <Typography.Text type="secondary">登记于 {scheme.trialBasis.at}</Typography.Text>
              {scheme.trialBasis.ruleKey !== ruleKeyOf(scheme) ? <Tag color="orange">试算后规则有改动</Tag> : <Tag>与提交的规则一致</Tag>}
              <span>预计投入 <b>{yuan(trialResult(scheme, scheme.trialBasis).total)}</b> 元</span>{scheme.basic.budgetAmount != null && <Typography.Text type="secondary">申请预算 {yuan(scheme.basic.budgetAmount)} 元</Typography.Text>}
              {ONE_PAGE && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => nav(`/schemes/${scheme.id}/one/trial`)}>{user.role === 'finance' ? '试算工具' : '查看试算'}</Button>}
            </Flex>
            {scheme.trialBasis.adjustments?.map((item) => <div key={item.id} className="muted">试算调整 · {item.field}：「{item.current}」按历史期间的「{item.history}」取数</div>)}
          </div>)}
        </Section>}
        {reviewRows.length > 0 && <Section title="方案规则与待核对事项">
          <Collapse size="small" defaultActiveKey={reviewRows.length === 1 ? [reviewRows[0][0]] : []} items={reviewRows.map(([id, { scheme, runtime }]) => ({
            key: id,
            label: `${scheme?.basic.name ?? sOf(id)?.basic.name ?? '子方案'}${scheme ? ` · v${scheme.version}` : ''}`,
            children: scheme ? <SubmissionFindings scheme={scheme} warningTitle="配置复核提示" master={lc.masters.find((x) => x.id === doc.masterId)}
              warnings={configurationIssues(scheme, runtime, undefined, schemes).filter((issue) => issue.level === 'warn')} />
              : <Typography.Text type="secondary">原立项版本缺失，无法复核该版本的规则。</Typography.Text>,
          }))} />
        </Section>}
        {measureRows.length > 0 && <Section title="引用指标及口径">
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>各子方案计奖与考核引用的指标口径。机构自建指标随方案一并复核。</Typography.Paragraph>
          <Collapse size="small" defaultActiveKey={measureRows.length === 1 ? [measureRows[0][0]] : []} items={measureRows.flatMap(([id, { scheme }]) => scheme ? [{
            key: id, label: `${scheme.basic.name}（${caliberList(scheme).length} 项指标）`, children: <RefIndicatorList scheme={scheme} />,
          }] : [])} />
        </Section>}
        {(p.crossYear || p.supplement) && <Section title="特殊事项说明">
          <Descriptions size="small" column={1} items={[...(p.crossYear ? [{ key: 'c', label: '跨年度占用授权', children: p.crossYear }] : []), ...(p.supplement ? [{ key: 's', label: '事后补录原因', children: p.supplement }] : [])]} />
        </Section>}
      </>
    );
  } else if (doc.type === 'change') {
    const draft = sOf(p.draftId);
    brief = [{ label: '变更方案', value: s0?.basic.name }, { label: '生效日期', value: p.effective }];
    body = (
      <Section title="变更内容">
        <Descriptions size="small" column={2} bordered items={[
          { key: 's', label: '方案', children: <SchemeLink s={s0} /> },
          { key: 'e', label: '变更生效日期', children: `${p.effective}（只向后生效）` },
          { key: 'r', label: '变更原因', span: 2, children: p.reason },
          { key: 'b', label: '变更前现行预算', children: `${yuan(p.amountBefore)} 元` },
          { key: 'a', label: '变更后预算', children: p.amountAfter == null ? '不设预算上限' : `${yuan(p.amountAfter)} 元` },
          { key: 'c', label: '变更项', span: 2, children: <ul style={{ margin: 0, paddingLeft: 18 }}>{p.changes!.map((x, i) => <li key={i}>{x}</li>)}</ul> },
          { key: 'v', label: '配置对照', span: 2, children: <Space size={16}>{doc.status === 'approved' ? <><a onClick={() => nav(`/schemes/${doc.schemeIds[0]}/review`)}>变更后版本（当前生效）</a><a onClick={() => nav(`/schemes/${p.draftId}/review`)}>变更前版本</a></> : <><a onClick={() => nav(`/schemes/${doc.schemeIds[0]}/review`)}>当前生效版本</a>{draft && <a onClick={() => nav(`/schemes/${p.draftId}/review`)}>变更后版本</a>}</>}</Space> },
        ]} />
        {p.amountAfter != null && p.amountAfter !== p.amountBefore && <Alert style={{ marginTop: 8 }} type="warning" showIcon title="变更涉及预算金额调整。变更单审批通过后须另行办理预算追加或调减，现行预算与预算占用以预算调整单审批通过为准。" />}
      </Section>
    );
  } else if (doc.type === 'adjust') {
    const to = lc.pools.find((x) => x.id === p.toPoolId);
    brief = [{ label: '调整类型', value: p.adjustKind }, { label: '调整金额', value: `${yuan(doc.amount)} 元` }];
    body = (<>
      <Section title="预算调整内容">
        <Descriptions size="small" column={2} bordered items={[
          { key: 'k', label: '调整类型', children: p.adjustKind },
          { key: 'a', label: '调整金额', children: <b>{yuan(doc.amount)} 元</b> },
          ...(p.adjustKind === '调剂'
            ? [{ key: 'f', label: '转出预算池', children: <a onClick={() => nav(`/budget/pools/${pool?.id}`)}>{poolName(pool)}</a> }, { key: 'fa', label: '转出池当前可用', children: `${yuan(pool ? balanceOf(lc, pool.id).available : null)} 元` },
              { key: 't', label: '转入预算池', children: <a onClick={() => nav(`/budget/pools/${to?.id}`)}>{poolName(to)}</a> }, { key: 'ta', label: '转入池当前可用', children: `${yuan(to ? balanceOf(lc, to.id).available : null)} 元` }]
            : [{ key: 's', label: '方案', children: <SchemeLink s={s0} tab="budget" /> }, { key: 'o', label: '方案当前占用 / 已兑现', children: `${yuan(rt0?.occupied)} 元 / ${yuan(rt0?.settled)} 元` },
              { key: 'p', label: '预算池', children: <a onClick={() => nav(`/budget/pools/${pool?.id}`)}>{poolName(pool)}</a> }, { key: 'pa', label: '预算池当前可用', children: `${yuan(pool ? balanceOf(lc, pool.id).available : null)} 元` }]),
          { key: 'r', label: '调整原因', span: 2, children: p.reason },
        ]} />
      </Section>
      <BudgetDocExtra doc={doc} />
    </>);
  } else if (doc.type === 'allocate') {
    brief = [{ label: '下拨机构', value: `${p.lines!.length} 家` }, { label: '下拨金额', value: `${yuan(doc.amount)} 元` }];
    body = (<>
      <Section title="额度下拨明细">
        <Descriptions size="small" column={1} style={{ marginBottom: 8 }} items={[{ key: 'p', label: '下拨预算池', children: <a onClick={() => nav(`/budget/pools/${pool?.id}`)}>{poolName(pool)}</a> }, { key: 'r', label: '下拨说明', children: p.reason }]} />
        <Table size="small" rowKey="orgId" dataSource={p.lines} pagination={false}
          columns={[{ title: '接收机构', render: (_v, l) => orgName(l.orgId) }, { title: '下拨金额（元）', align: 'right', render: (_v, l) => <Money v={l.amount} strong /> }, { title: '接收预算池', render: (_v, l) => (l.poolId ? <a onClick={() => nav(`/budget/pools/${l.poolId}`)}>查看</a> : '审批通过后入账') }]} />
      </Section>
      <BudgetDocExtra doc={doc} />
    </>);
  } else if (doc.type === 'accrual') {
    brief = [{ label: '预提月份', value: p.month }, { label: '预提金额', value: `${yuan(doc.amount)} 元` }];
    body = (<>
      <Section title={`预提明细（${p.accrual!.length} 个在期子方案）`} extra={p.voucher && <Tag color="success">SAP 凭证 {p.voucher}</Tag>}>
        <Table size="small" rowKey="schemeId" dataSource={p.accrual} pagination={false}
          summary={() => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={3}><b>合计</b></Table.Summary.Cell><Table.Summary.Cell index={3} align="right"><Money v={p.accrual!.reduce((a, l) => a + l.calc, 0)} /></Table.Summary.Cell><Table.Summary.Cell index={4} align="right"><Money v={p.accrual!.reduce((a, l) => a + l.prev, 0)} /></Table.Summary.Cell><Table.Summary.Cell index={5} /><Table.Summary.Cell index={6} align="right"><Money v={doc.amount} strong /></Table.Summary.Cell><Table.Summary.Cell index={7} colSpan={2} /></Table.Summary.Row>}
          columns={[
            { title: '子方案', render: (_v, l) => <SchemeLink s={sOf(l.schemeId)} tab="settle" /> },
            { title: '预算科目', width: 190, render: (_v, l) => lc.pools.find((x) => x.id === l.poolId)?.subject },
            { title: '依据', width: 80, render: (_v, l) => <Tag color={l.basis === '实际数' ? 'green' : 'gold'} style={{ marginInlineEnd: 0 }}>{l.basis}</Tag> },
            { title: '系统计算（元）', width: 130, align: 'right', render: (_v, l) => <Money v={l.calc} /> },
            { title: '上期预提余额（元）', width: 140, align: 'right', render: (_v, l) => <Money v={l.prev} /> },
            { title: '预提上限（元）', width: 130, align: 'right', render: (_v, l) => <Money v={l.cap} /> },
            { title: '本期预提（元）', width: 130, align: 'right', render: (_v, l) => <Money v={l.final} strong color={l.final !== l.calc ? '#d97706' : undefined} /> },
            { title: '调整原因', render: (_v, l) => <>{l.reason ?? ''}{l.recheck && <div className="muted">{l.recheck}，提交金额 {yuan(l.submitted)} 元</div>}</> },
            { title: '操作', width: 70, render: (_v, l) => editable && <a onClick={() => { accForm.setFieldsValue({ final: l.final, reason: l.reason }); setAccLine(l.schemeId); }}>调整</a> },
          ]} />
        <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12.5 }}>预提按权责发生制执行，采用全冲全提：本期预提金额覆盖上期预提余额。统计期已结束的方案按实际数预提，未结束的按预估数预提；单个方案预提金额不超过预提上限（预算占用 − 已兑现）。审批通过时按当时已兑现金额重新核定，审批期间已兑现的部分不再预提；方案结清或终止时预提余额即时冲回。审批通过后按机构、渠道、预算科目、成本中心汇总推送 SAP 生成凭证。</Typography.Paragraph>
      </Section>
      <AccrualDocExtra doc={doc} />
    </>);
  } else if (doc.type === 'settle') {
    const net = settleNet(doc);
    brief = [{ label: '兑现期次', value: p.period }, { label: '应兑金额', value: `${yuan(net)} 元` }, { label: s0?.participants.objectType === 'org' ? '兑现对象' : '兑现人数', value: `${(p.people ?? 0).toLocaleString()} ${s0?.participants.objectType === 'org' ? '个单位' : '人'}` }];
    const sample = paymentExample(doc);
    const practice = query.get('demo');
    if (s0 && sample && hasPerm(lc, user, 'settle.create') && canOperate(user, doc.orgId, doc.channel)) {
      if (practice === '1' || (sample === 'single' && practice === 'import')) {
        return <SettlementPractice key={doc.id + user.id + practice} source={doc} scheme={s0} importDemo={practice === 'import'} />;
      }
      body = <><Space wrap style={{ marginBottom: 12 }}><Link to={'?demo=1'}>打开模拟调整草稿</Link>
        {sample === 'single' && <Link to="?demo=import">打开模拟导入草稿</Link>}</Space><SettleBody doc={doc} onRegen={regen} /></>;
    } else body = <SettleBody doc={doc} onRegen={regen} />;
  } else if (doc.type === 'clawback') {
    brief = [{ label: '追回方式', value: p.method }, { label: '追回金额', value: `${yuan(doc.amount)} 元` }];
    body = <ClawBody doc={doc} />;
  } else if (doc.type === 'terminate') {
    brief = [{ label: '终止类型', value: p.terminateKind }, { label: '释放预算', value: `${yuan(doc.amount)} 元` }];
    body = (
      <Section title="终止内容">
        <Descriptions size="small" column={2} bordered items={[
          { key: 's', label: '方案', children: <SchemeLink s={s0} /> }, { key: 'k', label: '终止类型', children: p.terminateKind },
          { key: 'd', label: '终止日期', children: p.date }, { key: 'rel', label: '释放预算占用', children: `${yuan(doc.amount)} 元` },
          ...(p.terminateKind === '部分终止' ? [{ key: 'keep', label: '保留金额（终止结算）', span: 2, children: `${yuan(p.keep)} 元` }] : []),
          { key: 'r', label: '终止原因', span: 2, children: p.reason },
        ]} />
      </Section>
    );
  } else if (doc.type === 'evaluate') {
    const mt = p.metrics!;
    const rx = roiText(mt);
    brief = [{ label: '评价等级', value: p.rating }, { label: rx.label, value: rx.value }];
    body = (
      <>
        <Section title="效益指标（系统计算）">
          <div className="kpi-grid">
            <Kpi label="预算执行率" value={pct(mt.budgetRate)} hint={`实际投入（已兑现净额）${wan(mt.cost)} / 现行预算 ${wan(mt.estimate)}`} />
            <Kpi label={`${mt.targetLabel}达成率`} value={pct(mt.targetRate)} />
            <Kpi label={mt.outputLabel} value={mt.outputUnit === '元' ? wan(mt.output) : mt.output.toLocaleString()} unit={mt.outputUnit === '元' ? undefined : mt.outputUnit} />
            <Kpi label={rx.label} value={rx.value} hint={rx.bench} />
            <Kpi label="达标 / 参与人数" value={`${mt.reach.toLocaleString()} / ${mt.people.toLocaleString()}`} />
          </div>
        </Section>
        <EvalReport schemeId={doc.schemeIds[0]} m={mt} asOf={doc.createdAt} />
        <EvalOpinion doc={doc} editable={editable} />
      </>
    );
  }

  const mobileView = (
    <div className="mobile-frame" style={{ display: 'flex', flexDirection: 'column', maxHeight: 'min(640px, calc(100vh - 230px))', overflow: 'hidden' }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 10 }}>
        <Space size={6}><DocTypeTag type={doc.type} /><DocStatusTag status={doc.status} /></Space>
        <div style={{ fontWeight: 600, margin: '6px 0 2px' }}>{doc.title}</div>
        <div className="muted">{doc.no}　{userOf(doc.createdBy)?.name}　{doc.submittedAt?.slice(5, 16)}</div>
        {brief.map((b) => <Flex key={b.label} justify="space-between" style={{ marginTop: 6, fontSize: 13 }}><span style={{ color: '#6b7280' }}>{b.label}</span><b>{b.value}</b></Flex>)}
        {doc.note && <div style={{ marginTop: 8, fontSize: 13, color: '#4b5563' }}>{doc.note}</div>}
      </div>
      <div style={{ background: '#fff', borderRadius: 10, padding: '4px 12px', marginBottom: 10 }}><FlowTrack doc={doc} /></div>
      </div>
      {myTurn && <div style={{ flex: 'none', background: '#fff', borderRadius: 10, padding: 12 }}>
        <Input.TextArea aria-label="审批意见" rows={2} placeholder="审批意见（退回时必填）" value={comment} onChange={(e) => setComment(e.target.value)} />
        <Flex gap={8} style={{ marginTop: 8 }}><Button block danger onClick={() => decide('reject')}>退回</Button><Button block type="primary" onClick={() => decide('approve')}>通过</Button></Flex>
      </div>}
    </div>
  );

  return (
    <div className="page">
      {query.get('returnTo') && <Button style={{ marginBottom: 12 }} onClick={() => nav(safeExecutionReturn(query.get('returnTo')))}>返回来源工作区</Button>}
      <Breadcrumb style={{ marginBottom: 8 }} items={[{ title: <a onClick={() => nav('/approvals')}>审批中心</a> }, { title: `${DOC_NAME[doc.type]} ${doc.no}` }]} />
      <Flex justify="space-between" align="flex-start" gap={16} style={{ marginBottom: 12 }}>
        <div>
          <Space size={8}><DocTypeTag type={doc.type} /><Typography.Title level={4} style={{ margin: 0 }}>{doc.title}</Typography.Title><DocStatusTag status={doc.status} /></Space>
          <div className="muted" style={{ marginTop: 4 }}>{doc.no}　{orgName(doc.orgId)}｜{doc.channel}　发起人 {userLabel(doc.createdBy)}　{doc.submittedAt ?? doc.createdAt}{cur ? `　当前环节：${cur.name}（${userOf(cur.userId)?.name ?? ''}）` : ''}</div>
        </div>
        <Space>
          {doc.steps.length > 0 && doc.status !== 'voided' && <Button icon={<MobileOutlined />} onClick={() => setMobile(true)}>移动端审批视图</Button>}
          {doc.masterId && <Button onClick={() => nav(`/plans/${doc.masterId}`)}>查看主方案</Button>}
          {mine && doc.status === 'approving' && <Button onClick={() => modal.confirm({ title: '撤回单据', content: '撤回将结束本次审批。可在原单上修改并重新提交，或作废单据。预算变动以预算流水为准。', okText: '撤回', cancelText: '取消', onOk: () => { act((c) => { withdraw(c, doc.id); return true; }, '已撤回'); } })}>撤回</Button>}
          {editable && doc.type === 'settle' && rt0?.kind !== 'ledger' && <Button onClick={regen}>按当前版本重新生成</Button>}
          {canClaw && <Button onClick={() => setClawOpen(true)}>发起追回冲销</Button>}
          {mine && returned && doc.type === 'change' && p.draftId && <Button onClick={() => nav(`/schemes/${p.draftId}/review`)}>修改变更内容</Button>}
          {mine && returned && doc.type === 'initiation' && <Button onClick={() => nav(`/plans/${doc.masterId}`)}>返回主方案修改</Button>}
          {mine && canResubmitOriginal && <Button type="primary" disabled={checkBeforeResubmit && !canEditPlan} onClick={openResubmit}>修改后重新提交</Button>}
          {mine && canRefileRemaining && <Button type="primary" disabled={!canEditPlan} onClick={() => nav(`/plans/${doc.masterId}?refile=${doc.id}`)}>重报剩余子方案</Button>}
          {canDrop && (never ? <Button danger onClick={dropDraft}>删除草稿</Button> : <Button danger onClick={() => { voidForm.resetFields(); setVoidOpen(true); }}>作废</Button>)}
        </Space>
      </Flex>

      {doc.status === 'rejected' && <Alert style={{ marginBottom: 12 }} type="error" showIcon
        title={`已退回：${doc.steps.find((s) => s.status === 'rejected')?.name}`}
        description={<>{doc.steps.find((s) => s.status === 'rejected')?.comment}{mine && <div className="muted" style={{ marginTop: 4 }}>{returnHint}</div>}</>} />}
      {doc.status === 'withdrawn' && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title="单据已撤回" description={mine ? returnHint : undefined} />}
      {doc.status === 'voided' && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title="单据已作废" description={[...doc.log].reverse().find((l) => l.action.includes('作废'))?.comment} />}
      {doc.status === 'draft' && !!doc.history?.length && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`单据修改中，待重新提交（已报送 ${doc.history.length} 次）`} description="修改完成后点击页面底部“提交审批”，沿用原单号从第一环节重新审批，历次审批轨迹保留。" />}
      {(doc.note || previousFiling) && doc.type !== 'adjust' && doc.type !== 'allocate' && <Section
        title={previousFiling ? '本次报送说明' : '发起说明'}
        extra={previousFiling && <Tag>第 {doc.round ?? previousFiling.round + 1} 次报送</Tag>}>
        <div style={{ whiteSpace: 'pre-wrap' }}>{doc.note?.trim() || '未填写说明'}</div>
        {previousRejection && <div className="submission-saved-note" style={{ marginTop: 8 }}>
          <Typography.Text strong>上次退回意见</Typography.Text>
          <div style={{ whiteSpace: 'pre-wrap' }}>{previousRejection}</div>
        </div>}
        {previousFiling && <Collapse size="small" style={{ marginTop: 8 }} items={[{
          key: String(previousFiling.round),
          label: `第 ${previousFiling.round} 次报送说明（${previousFiling.outcome}）`,
          children: <div style={{ whiteSpace: 'pre-wrap' }}>{previousFiling.note?.trim() || '无说明记录'}</div>,
        }]} />}
      </Section>}
      {body}
      {(doc.attachments.length > 0 || attachmentHistory.length > 0) && <Section
        title={doc.type === 'initiation' ? `本次报送附件（${doc.attachments.length}）` : `附件（${doc.attachments.length}）`}>
        {doc.attachments.length > 0 && renderAttachments(doc.attachments)}
        {attachmentHistory.length > 0 && <Collapse size="small" style={{ marginTop: 8 }} items={attachmentHistory.map(round => ({
          key: String(round.round),
          label: `第 ${round.round} 次报送附件（${round.attachments.length}）`,
          children: renderAttachments(round.attachments),
        }))} />}
      </Section>}

      <div className="half-col">
        <Section title="审批轨迹">{doc.steps.length || doc.history?.length ? <FlowTrack doc={doc} /> : <Typography.Text type="secondary">单据待提交，提交后按审批流程流转</Typography.Text>}</Section>
        <div>
          {(entries.length > 0 || ifaces.length > 0) && <Section title="联动结果">
            {entries.length > 0 && <Table size="small" style={{ marginBottom: ifaces.length ? 10 : 0 }} rowKey="id" dataSource={entries} pagination={false}
              columns={[{ title: '预算流水', render: (_v, e) => <div>{e.kind}<div className="muted">{e.time}</div></div> }, { title: '预算池', render: (_v, e) => <a style={{ fontSize: 12.5 }} onClick={() => nav(`/budget/pools/${e.poolId}`)}>{lc.pools.find((x) => x.id === e.poolId)?.subject}｜{orgName(lc.pools.find((x) => x.id === e.poolId)?.orgId ?? '')}</a> }, { title: '变动（元）', align: 'right', render: (_v, e) => <span style={{ fontSize: 12.5 }}>{(Object.entries(e.d) as [string, number][]).map(([k, v]) => `${{ total: '额度', reserved: '预占', occupied: '占用', accrued: '预提', settled: '兑现', released: '释放' }[k]} ${v > 0 ? '+' : '−'}${yuan(Math.abs(v))}`).join('；')}</span> }]} />}
            {ifaces.length > 0 && <Table size="small" rowKey="id" dataSource={ifaces} pagination={false}
              columns={[{ title: '系统接口', render: (_v, f) => <div>{f.system}｜{f.biz}<div className="muted">{f.time}</div></div> }, { title: '摘要', render: (_v, f) => <span style={{ fontSize: 12.5 }}>{f.summary}{f.receipt ? `；${f.receipt}` : ''}</span> }, { title: '状态', width: 80, render: (_v, f) => <Tag color={f.status === '成功' ? 'success' : f.status === '待回执' ? 'warning' : 'error'} style={{ marginInlineEnd: 0 }}>{f.status}</Tag> }]} />}
          </Section>}
          <Section title="办理记录">
            {doc.log.map((l, i) => <div key={i} style={{ fontSize: 13, padding: '4px 0', borderBottom: '1px solid #f5f5f5' }}><span className="muted">{l.time}</span>　{l.user}　<b>{l.action}</b>{l.comment ? `　${l.comment}` : ''}</div>)}
          </Section>
        </div>
      </div>

      {(myTurn || editable) && <div className="action-bar in-page">
        {myTurn ? <>
          <Input aria-label="审批意见" style={{ flex: 1, maxWidth: 640 }} placeholder={`${cur!.name}：填写审批意见（退回时必填）`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} />
          <Space><ApprovalMore doc={doc} /><Button danger onClick={() => decide('reject')}>退回发起人</Button><Button type="primary" onClick={() => decide('approve')}>通过</Button></Space>
        </> : <>
          <Input aria-label="提交说明" style={{ flex: 1, maxWidth: 640 }} placeholder="提交说明（选填）" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          <Space><Typography.Text type="secondary" style={{ fontSize: 13 }}>业务日期 {today}</Typography.Text><Button type="primary" onClick={submit}>提交审批</Button></Space>
        </>}
      </div>}

      <Modal title="移动端审批视图" open={mobile} footer={null} onCancel={() => setMobile(false)} width={420}>{mobileView}</Modal>

      <Modal title="调整预提金额" open={!!accLine} okText="确定" cancelText="取消" onCancel={() => setAccLine(null)}
        onOk={async () => { const v = await accForm.validateFields(); if (act((c) => { setAccrualLine(c, doc.id, accLine!, v.final, v.reason ?? ''); return true; }, '已调整')) setAccLine(null); }}>
        <Form form={accForm} layout="vertical">
          <Form.Item label="子方案"><Input disabled value={sOf(accLine ?? '')?.basic.name} /></Form.Item>
          <Form.Item name="final" label="本期预提金额（元）" rules={[{ required: true, message: '请填写预提金额' }]}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>
          <Form.Item name="reason" label="调整原因" rules={[{ required: true, whitespace: true, message: '与系统计算结果不一致时须填写调整原因' }]}><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item>
        </Form>
      </Modal>
      <Modal title={`作废${DOC_NAME[doc.type]} ${doc.no}`} open={voidOpen} okText="作废" okButtonProps={{ danger: true }} cancelText="取消" onCancel={() => setVoidOpen(false)}
        onOk={async () => { const v = await voidForm.validateFields(); if (act((c) => discardDoc(c, doc.id, v.reason), '单据已作废')) setVoidOpen(false); }}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>作废后单据不可恢复，单号与历次审批轨迹保留备查；{doc.type === 'settle' ? '该期次可重新生成兑现单。' : doc.type === 'change' ? '变更草稿同时删除，方案保持当前生效版本。' : '如需办理须重新发起。'}</Typography.Paragraph>
        <Form form={voidForm} layout="vertical"><Form.Item name="reason" label="作废原因" rules={[{ required: true, whitespace: true, message: '请填写作废原因' }]}><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item></Form>
      </Modal>

      <Modal title={`修改后重新提交：${DOC_NAME[doc.type]} ${doc.no}`} open={rsOpen} okText="重新提交审批" cancelText="取消" width={600}
        okButtonProps={{ disabled: resubmitBlocked }} onCancel={() => setRsOpen(false)} onOk={doResubmit}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>重新提交沿用原单号，保留历次审批轨迹，并从首个环节重新审批。</Typography.Paragraph>
        {doc.type === 'initiation' && doc.attachments.length > 0 && <Typography.Text type="secondary">本次沿用原单登记的 {doc.attachments.length} 项附件。</Typography.Text>}
        {resubmitCheck && <div className="submission-rule-list">
          {resubmitCheck.rows.length === 0 && <Typography.Text type="danger">原单未找到关联子方案，请先核对原单。</Typography.Text>}
          {resubmitCheck.rows.map(({ id: sid, scheme, errors, warnings, coveredNote, ledger }) => <details key={sid} open={resubmitCheck.rows.length === 1 || errors.length > 0 || (warnings.length > 0 && !coveredNote) || undefined}>
            <summary>{scheme?.basic.name ?? '关联子方案'} · 配置检查</summary>
            {errors.length > 0 && <ul>{errors.map((error, index) => <li key={index}><Typography.Text type="danger">{error}</Typography.Text></li>)}</ul>}
            {scheme?.status === 'draft' && <>
              {ledger ? null : <SubmissionFindings scheme={scheme} warnings={warnings} master={lc.masters.find((x) => x.id === doc.masterId)} />}
              {coveredNote && <div className="submission-saved-note"><Typography.Text strong>已填写的提交说明</Typography.Text><div>{coveredNote}</div></div>}
              {canEditPlan && (ledger
                ? doc.masterId && <Link to={`/plans/${doc.masterId}?ledger=${encodeURIComponent(sid)}`} target="_blank" rel="noopener noreferrer">
                  修改台账登记（新页签）
                </Link>
                : <Link to={`/schemes/${sid}/review`} target="_blank" rel="noopener noreferrer">查看配置（新页签）</Link>)}
            </>}
          </details>)}
          {currentExplanationKey && doc.note?.trim() && <div className="submission-saved-note">
            <Typography.Text strong>原单说明（待复核）</Typography.Text><div>{doc.note}</div>
          </div>}
        </div>}
        <Form form={rsForm} layout="vertical">
          {doc.type === 'initiation' && (p.items ?? []).map((it, i) => <Form.Item key={it.schemeId} name={`item_${i}`} label={`${sOf(it.schemeId)?.basic.name ?? it.schemeId}｜立项预算（元）`} rules={[{ required: true, message: '请填写立项预算' }]}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>)}
          {timing?.crossYear && <Form.Item name="crossYear" label="跨年度占用授权说明" rules={[{ required: true, whitespace: true, message: '请填写跨年度授权依据' }]}><Input.TextArea rows={2} /></Form.Item>}
          {timing?.supplement && <Form.Item name="supplement" label="补录原因" rules={[{ required: true, whitespace: true, message: '请填写补录原因' }]}><Input.TextArea rows={2} /></Form.Item>}
          {doc.type === 'change' && <Form.Item name="effective" label="变更生效日期（不得早于提交日期）" rules={[{ required: true, message: '请填写生效日期' }, DATE_RULE]} extra="变更内容请点击页面右上角“修改变更内容”调整后，再重新提交。"><Input placeholder={today} /></Form.Item>}
          {doc.type === 'adjust' && <Form.Item name="amount" label={`${p.adjustKind}金额（元）`} rules={[{ required: true, message: '请填写金额' }]}><InputNumber style={{ width: '100%' }} min={0.01} precision={2} /></Form.Item>}
          {doc.type === 'allocate' && (p.lines ?? []).map((l, i) => <Form.Item key={l.orgId} name={`line_${i}`} label={`${orgName(l.orgId)}｜下拨金额（元）`} rules={[{ required: true, message: '请填写下拨金额' }]}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>)}
          {doc.type === 'clawback' && <>
            <Form.Item name="method" label="追回方式" rules={[{ required: true }]}><Select options={['扣佣', '追款', '下期抵扣'].map((x) => ({ value: x, label: x }))} /></Form.Item>
            {(p.clawRows ?? []).map((r, i) => <Form.Item key={i} name={`claw_${i}`} label={`${r.name}（${r.agentCode}）｜追回金额（元，填 0 表示不再追回）`} rules={[{ required: true, message: '请填写追回金额' }]}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>)}
          </>}
          {doc.type === 'terminate' && <>
            <Flex gap={16}>
              <Form.Item name="kind" label="终止类型" style={{ flex: 1 }} rules={[{ required: true }]}><Select options={['全部终止', '部分终止'].map((x) => ({ value: x, label: x }))} /></Form.Item>
              <Form.Item name="date" label="终止日期" style={{ flex: 1 }} rules={[{ required: true, message: '请填写终止日期' }, DATE_RULE]} extra={`须在方案期间内且不早于 ${today}`}><Input placeholder={today} /></Form.Item>
            </Flex>
            {rsKind === '部分终止' && <Form.Item name="keep" label="保留金额（元，用于终止结算）" rules={[{ required: true, message: '请填写保留金额' }]} extra={s0 && rt0 && /^\d{4}-\d{2}-\d{2}$/.test(rsDate ?? '') ? `下限 ${yuan(terminateFloor(lc, s0, rt0, rsDate))} 元（截至终止日应兑未兑），上限 ${yuan(rt0.occupied - rt0.settled)} 元（未兑现占用）` : undefined}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>}
          </>}
          {['adjust', 'allocate', 'clawback', 'terminate'].includes(doc.type)
            ? <Form.Item name="reason" label={doc.type === 'terminate' ? '终止原因' : doc.type === 'clawback' ? '情况说明' : doc.type === 'allocate' ? '下拨说明' : '调整原因'} rules={[{ required: true, whitespace: true, message: '请填写说明' }]}><Input.TextArea rows={3} maxLength={300} showCount /></Form.Item>
            : <Form.Item name="note" label="提交说明" rules={currentExplanationKey ? [{ required: true, whitespace: true, message: '请对当前须说明的检查事项填写提交说明' }] : []}
              extra={explanationMissing
                ? <Typography.Text type="warning">请对当前须说明的检查事项填写提交说明</Typography.Text>
                : explanationNeedsReview && <div role="status">
                  <Typography.Text type="warning">检查事项或对应配置已变化，请复核已填说明。</Typography.Text>
                  <Button type="link" size="small" onClick={() => setRsExplainedItems(currentExplanationKey)}>确认说明适用于当前检查</Button>
                </div>}>
              <Input.TextArea aria-label="提交说明" rows={3} maxLength={checkBeforeResubmit ? 1000 : 300} showCount onChange={() => setRsExplainedItems(currentExplanationKey)} />
            </Form.Item>}
        </Form>
      </Modal>

      {doc.type === 'settle' && <ClawbackModal open={clawOpen} onClose={() => setClawOpen(false)} settleDocId={doc.id} />}
    </div>
  );
}
