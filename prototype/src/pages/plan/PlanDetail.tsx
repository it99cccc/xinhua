/** 主方案：总体目标、子方案清单与立项提交 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, App, Breadcrumb, Button, Cascader, Checkbox, DatePicker, Descriptions, Dropdown, Flex, Form, Input, InputNumber, Modal, Radio, Result, Space, Steps, Table, Tag, Typography, Upload } from 'antd';
import { DownOutlined, PlusOutlined, RightOutlined, SendOutlined, UploadOutlined } from '@ant-design/icons';
import { hasMasterRules } from '@/utils/masterRules';
import dayjs from 'dayjs';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader, SchemeStatusTag } from '@/components/common';
import { periodShort } from '@/utils/fit';
import { SubmissionFindings } from '@/components/SubmissionFindings';
import { DocLink, DocStatusTag, DocTypeTag, Kpi, Money, Section } from '@/components/lc';
import { attachScheme, completeMasterPeriod, BizError, buildSteps, deleteScheme, initiationResubmission, isReturned, setLedger, submitInitiation } from '@/utils/engine';
import { ROLE_NAME, branchOf, balanceOf, budgetYear, canOperate, findPool, overlap, pendingInitiationItems, poolName, schemeBudgetScopeText, wan, yuan } from '@/utils/lc';
import { planChannelLabel } from '@/utils/channelRouting';
import { configurationIssues, initiationTimingScope } from '@/utils/submissionChecks';
import { currentSubmitNote, warningCheckKey } from '@/utils/submissionNote';
import { blankScheme, newSchemeId } from '@/utils/blank';
import { categories, defaultBudgetSubject, orgName, subCategoryLabel } from '@/mock/library';
import { userOf } from '@/mock/users';
import { CopyHistory } from '@/components/plan/CopyHistory';
import { Lifeline } from '@/components/plan/Lifeline';
import { lifeline } from '@/utils/planCenter';
import SharedBudgetsPanel from './SharedBudgetsPanel';
import { sharedBudgetShortage } from '@/utils/sharedBudgets';
import MasterGoalEditor from './MasterGoalEditor';
import MasterRulesPanel from './MasterRulesPanel';
import { capText, masterCapUsage } from '@/utils/masterRules';
import type { Scheme } from '@/types/scheme';
import type { Attachment, Doc, InitiationItem, Runtime } from '@/types/lifecycle';

const ledgerCats = categories;

const validAmount = (amount: number | null | undefined): amount is number =>
  amount != null && Number.isFinite(amount) && amount > 0;

const budgetInputId = (schemeId: string) => `initiation-amount-${schemeId}`;

type DraftExplanation = { text: string; checkKey?: string };

const matchingExplanation = (draft: DraftExplanation | undefined, checkKey: string | undefined) =>
  draft && draft.checkKey === checkKey ? draft.text.trim() || undefined : undefined;

const sourceAttachmentChoices = (docs: Doc[]) => docs.flatMap(doc => doc.attachments.map((attachment, index) => ({
  doc, attachment,
  key: JSON.stringify([doc.id, index, attachment.name, attachment.kind, attachment.by, attachment.at, attachment.sourceDocId]),
})));

export default function PlanDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, today } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const m = lc.masters.find((x) => x.id === id);
  const [ledgerOpen, setLedgerOpen] = useState<string | null>(null); // 'new' 或子方案 id
  const [periodOpen, setPeriodOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  const [periodForm] = Form.useForm();
  const [ledgerForm] = Form.useForm();
  const [subOpen, setSubOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState('');
  const [noteScope, setNoteScope] = useState<string>();
  const [ruleNotes, setRuleNotes] = useState<Record<string, DraftExplanation>>({});
  const [timingNotes, setTimingNotes] = useState<Partial<Record<'crossYear' | 'supplement', { text: string; scope: string }>>>({});
  const [newAttachments, setNewAttachments] = useState<{ files: Attachment[]; scope?: string }>({ files: [] });
  const [inheritedKeys, setInheritedKeys] = useState<Record<string, string[]>>({});

  const kids = useMemo(() => lc.runtimes.filter((r) => r.masterId === id).map((rt) => ({ rt, s: schemes.find((x) => x.id === rt.schemeId) })).filter((x): x is { rt: Runtime; s: Scheme } => !!x.s && x.s.status !== 'archived'), [lc, schemes, id]);
  const mine = !!m && canOperate(user, m.orgId, m.channel) && can('plan.edit');
  const { modal } = App.useApp();
  const requiredIssues = (k: { rt: Runtime; s: Scheme }) => configurationIssues(k.s, k.rt, m, schemes).filter((i) => i.level === 'error');
  const ready = (k: { rt: Runtime; s: Scheme }) => requiredIssues(k).length;
  const defAmount = ({ rt, s }: { rt: Runtime; s: Scheme }) => {
    const amount = rt.kind === 'ledger'
      ? (rt.ledger?.quota ?? 0) * (rt.ledger?.unitPrice ?? 0)
      : s.basic.budgetUnlimited || s.basic.sharedBudget ? null : s.basic.budgetAmount;
    return validAmount(amount) ? amount : null;
  };
  const drafts = kids.filter((k) => k.s.status === 'draft');

  const openLedger = (k?: { rt: Runtime; s: Scheme }) => {
    if (!m || !mine) return;
    ledgerForm.resetFields();
    if (k) ledgerForm.setFieldsValue({ name: k.s.basic.name, cat: [k.s.basic.category, k.s.basic.subCategory], period: k.s.basic.periodStart && k.s.basic.periodEnd ? [dayjs(k.s.basic.periodStart), dayjs(k.s.basic.periodEnd)] : undefined, rule: k.rt.ledger?.rule ?? k.rt.ledger?.item, budget: k.s.basic.budgetAmount ?? ((k.rt.ledger?.quota ?? 0) * (k.rt.ledger?.unitPrice ?? 0) || undefined), object: k.s.participants.objectType });
    else if (m.periodStart && m.periodEnd) ledgerForm.setFieldsValue({ period: [dayjs(m.periodStart), dayjs(m.periodEnd)] });
    setLedgerOpen(k ? k.s.id : 'new');
  };
  const openSubmit = (pre?: string[], previousItems: InitiationItem[] = []) => {
    if (m && (!m.periodStart || !m.periodEnd)) { setPeriodOpen(true); return; }
    const ok = drafts.filter((k) => ready(k) === 0);
    setPicked(pre ? pre.filter((x) => ok.some((k) => k.s.id === x)) : ok.map((k) => k.s.id));
    setAmounts(Object.fromEntries(drafts.map((k) => [k.s.id, previousItems.find(item => item.schemeId === k.s.id)?.amount ?? defAmount(k)])));
    setNote(''); setNoteScope(undefined); setRuleNotes({}); setTimingNotes({});
    setNewAttachments({ files: [] }); setInheritedKeys({}); setSubOpen(true);
  };
  // 从子方案工作区或原立项单进入时，打开对应的办理窗口。
  useEffect(() => {
    const pre = sp.get('submit');
    const refile = sp.get('refile');
    const ledgerId = sp.get('ledger');
    if (!m || !mine || (!pre && !refile && !ledgerId)) return;
    if (ledgerId) {
      const ledger = drafts.find(({ rt, s }) => rt.kind === 'ledger' && s.id === ledgerId);
      if (ledger) openLedger(ledger);
    } else if (refile) {
      const previous = lc.docs.find(doc => doc.id === refile && doc.masterId === m.id && doc.type === 'initiation' && isReturned(doc));
      const pending = previous ? pendingInitiationItems(previous) : [];
      if (pending.length) openSubmit(pending.map(item => item.schemeId), pending);
    } else if (pre) openSubmit([pre]);
    const next = new URLSearchParams(sp);
    next.delete('submit');
    next.delete('refile');
    next.delete('ledger');
    setSp(next, { replace: true });
  }, [id, mine, sp.get('submit'), sp.get('refile'), sp.get('ledger')]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!m) return <Result status="404" title="主方案不存在" extra={<Button onClick={() => nav('/plans')}>返回方案中心</Button>} />;

  const sel = drafts.filter((k) => picked.includes(k.s.id));
  const { previous: previousInitiations, original: reusedInitiation } = initiationResubmission(lc, m.id, sel.map(({ s }) => s.id), user.id);
  const selectedRules = sel.filter((k) => k.rt.kind === 'rule').map(({ s, rt }) => {
    const warnings = configurationIssues(s, rt, m, schemes).filter((issue) => issue.level === 'warn');
    const checkKey = warningCheckKey(warnings);
    const coveredNote = currentSubmitNote(s, warnings);
    const draft = ruleNotes[s.id];
    return { scheme: s, warnings, checkKey, coveredNote, draft, missing: !!checkKey && !coveredNote && !matchingExplanation(draft, checkKey) };
  });
  const explanationsMissing = selectedRules.filter(({ missing }) => missing).length;
  const selectionScope = JSON.stringify(sel.map(({ s }) => s.id).sort());
  const generalNoteNeedsReview = !!note.trim() && noteScope !== selectionScope;
  const sourceAttachments = sourceAttachmentChoices(previousInitiations);
  const selectedAttachmentKeys = inheritedKeys[selectionScope] ?? sourceAttachments
    .filter(({ doc }) => doc.id === reusedInitiation?.id).map(({ key }) => key);
  const newAttachmentsNeedReview = newAttachments.files.length > 0 && newAttachments.scope !== selectionScope;
  const setAttachmentChecked = (key: string, checked: boolean) => setInheritedKeys(choices => ({
    ...choices,
    [selectionScope]: checked ? [...selectedAttachmentKeys, key] : selectedAttachmentKeys.filter(item => item !== key),
  }));
  const registerAttachment = (name: string) => setNewAttachments(draft => ({
    scope: draft.files.length ? draft.scope : selectionScope,
    files: [...draft.files, {
      name,
      kind: /套利/.test(name) ? '套利测算' : /测算/.test(name) ? '测算底稿' : /签报|通知/.test(name) ? '签报' : '其他附件',
      by: `${user.name}（${user.dept}）`, at: `${today} ${new Date().toTimeString().slice(0, 5)}`,
    }],
  }));
  const amountMissing = sel.some(({ s }) => !validAmount(amounts[s.id]));
  const byPool = new Map<string, { amount: number; missingCount: number; schemes: Scheme[] }>();
  sel.forEach(({ s }) => {
    const pool = findPool(lc, s);
    if (!pool) return;
    const summary = byPool.get(pool.id) ?? { amount: 0, missingCount: 0, schemes: [] };
    const amount = amounts[s.id];
    if (validAmount(amount)) summary.amount += amount;
    else summary.missingCount++;
    summary.schemes.push(s);
    byPool.set(pool.id, summary);
  });
  const poolChecks = [...byPool].map(([id, summary]) => {
    const available = balanceOf(lc, id).available;
    return { id, ...summary, available, gap: summary.amount - available };
  });
  const total = sel.reduce((sum, { s }) => {
    const amount = amounts[s.id];
    return validAmount(amount) ? sum + amount : sum;
  }, 0);
  const timing = initiationTimingScope(sel.map(({ s }) => s), today);
  const needCross = timing.kind === 'crossYear';
  const timingLabel = timing.schemes.length ? (needCross ? '跨年度占用授权说明' : '补录原因') : undefined;
  const timingScope = JSON.stringify(
    [...timing.schemes].sort((left, right) => left.id.localeCompare(right.id))
      .map(({ id, basic }) => [id, basic.periodStart, basic.periodEnd])
  );
  const timingNote = timingNotes[timing.kind];
  const timingText = timingNote?.text ?? '';
  const timingMissing = !!timingLabel && !timingText.trim();
  const timingNeedsReview = !!timingLabel && !!timingText.trim() && timingNote?.scope !== timingScope;
  const setTimingNote = (text: string) => setTimingNotes((notes) => ({
    ...notes,
    [timing.kind]: { text, scope: timingScope },
  }));
  const shortPools = poolChecks.filter(({ gap }) => gap > 0);
  const shortPoolIds = new Set(shortPools.map(({ id }) => id));
  const noPool = sel.filter((k) => !findPool(lc, k.s));
  const groupShortage = sharedBudgetShortage(m, lc.runtimes, sel.map(({ s }) => ({ schemeId: s.id, amount: amounts[s.id] ?? 0 })));
  const submitBlocked = !!groupShortage || !mine || !sel.length || amountMissing || shortPools.length > 0 || noPool.length > 0
    || explanationsMissing > 0 || generalNoteNeedsReview || newAttachmentsNeedReview || timingMissing || timingNeedsReview || sel.some((k) => ready(k) > 0);
  const steps = sel.length && !amountMissing
    ? buildSteps({ w: { lc, schemes }, user, now: today }, 'initiation', m.orgId, m.channel, total)
    : [];
  const peers = schemes.filter((x) => !kids.some((k) => k.s.id === x.id) && ['approved', 'running', 'reviewing'].includes(x.status) && x.basic.channel === m.channel && branchOf(x.basic.orgId) === branchOf(m.orgId)
    && sel.some((k) => k.s.participants.objectType === x.participants.objectType && overlap(k.s.basic.periodStart, k.s.basic.periodEnd, x.basic.periodStart, x.basic.periodEnd)));

  const submit = () => {
    if (submitBlocked) return;
    const docId = act((c) => {
      const master = c.w.lc.masters.find(({ id }) => id === m.id);
      if (!master) throw new BizError('主方案已不存在，请刷新后核对。');
      const currentFiling = initiationResubmission(c.w.lc, master.id, sel.map(({ s }) => s.id), c.user.id);
      if (currentFiling.original?.id !== reusedInitiation?.id ||
        currentFiling.previous.map(doc => doc.id).join(',') !== previousInitiations.map(doc => doc.id).join(',')) {
        throw new BizError('关联立项单已变化，请核对本次报送范围后再提交。');
      }
      const currentAttachmentOptions = sourceAttachmentChoices(currentFiling.previous);
      if (currentAttachmentOptions.map(({ key }) => key).join('\n') !== sourceAttachments.map(({ key }) => key).join('\n')) {
        throw new BizError('原单附件已变化，请重新核对。');
      }
      const inherited = currentAttachmentOptions.filter(({ key }) => selectedAttachmentKeys.includes(key)).map(({ doc, attachment }) =>
        doc.id === currentFiling.original?.id ? attachment : { ...attachment, sourceDocId: doc.id });
      const schemeNotes = sel.flatMap(({ s }) => {
        const scheme = c.w.schemes.find(({ id }) => id === s.id);
        const runtime = c.w.lc.runtimes.find(({ schemeId, masterId }) => schemeId === s.id && masterId === master.id);
        if (!scheme || scheme.status !== 'draft' || !runtime) throw new BizError(`「${s.basic.name}」的状态或归属已变更，请核对后重新选择。`);
        const issues = configurationIssues(scheme, runtime, master, c.w.schemes);
        if (issues.some(({ level }) => level === 'error')) throw new BizError(`「${scheme.basic.name}」有必须处理的配置检查项。`);
        if (runtime.kind !== 'rule') return [];
        const checkKey = warningCheckKey(issues);
        const entered = matchingExplanation(ruleNotes[scheme.id], checkKey);
        const explanation = entered ?? currentSubmitNote(scheme, issues);
        if (checkKey && !explanation) throw new BizError(`请按「${scheme.basic.name}」的当前配置填写说明。`);
        if (entered) {
          scheme.submitNote = entered;
          scheme.submitNoteCheckKey = checkKey;
        }
        return explanation ? [`${scheme.basic.name}：${explanation}`] : [];
      });
      const common = note.trim();
      const submissionNote = [common && `通用说明\n${common}`, ...schemeNotes].filter(Boolean).join('\n\n');
      return submitInitiation(c, master.id, sel.map(({ s }) => ({ schemeId: s.id, amount: amounts[s.id] ?? 0 })), submissionNote, {
        [timing.kind]: timingLabel ? timingText.trim() : undefined,
        attachments: [...inherited, ...newAttachments.files],
      });
    }, '立项单已提交');
    if (docId) { setSubOpen(false); nav(`/docs/${docId}`); }
  };

  const saveLedger = async () => {
    const editingId = ledgerOpen;
    if (!editingId || !mine) return;
    const v = await ledgerForm.validateFields();
    const calculatedBudget: number = v.budget;
    const ok = act((c) => {
      let sid = editingId;
      if (editingId === 'new') {
        sid = newSchemeId();
        const s = blankScheme(sid, c.user, m.orgId, m.channel);
        c.w.schemes.unshift(s); attachScheme(c, sid, m.id);
      }
      const s = c.w.schemes.find((x) => x.id === sid);
      const rt = c.w.lc.runtimes.find((r) => r.schemeId === sid && r.masterId === m.id);
      if (!s || s.status !== 'draft' || !rt || (editingId !== 'new' && rt.kind !== 'ledger')) {
        throw new BizError('子方案的状态或归属已变更，请关闭后重新核对。');
      }
      const [cat, sub] = v.cat as string[];
      Object.assign(s.basic, { name: v.name.trim(), category: cat, subCategory: sub, periodStart: v.period[0].format('YYYY-MM-DD'), periodEnd: v.period[1].format('YYYY-MM-DD'), budgetSubject: defaultBudgetSubject[sub] ?? s.basic.budgetSubject, budgetAmount: calculatedBudget, noTarget: true });
      s.participants.objectType = v.object;
      s.settlement.method = 'manual'; s.settlement.channels = [v.object === 'org' ? '预算划拨' : '佣金加款'];
      s.updatedAt = c.now; s.updatedBy = `${c.user.name}（${c.user.dept}）`;
      rt.kind = 'ledger';
      setLedger(c, sid, { rule: v.rule.trim(), item: v.rule.trim(), quota: 1, unitPrice: calculatedBudget });
      return true;
    }, '台账型子方案已保存');
    if (ok) {
      if (subOpen && editingId !== 'new' && validAmount(calculatedBudget)) {
        setAmounts(previous => previous[editingId] == null ? { ...previous, [editingId]: calculatedBudget } : previous);
      }
      setLedgerOpen(null);
    }
  };
  const capUsage = masterCapUsage(m, kids.map((k) => k.s));
  const docs = lc.docs.filter((d) => d.masterId === m.id);
  const backDocs = docs.filter((d) => d.type === 'initiation' && isReturned(d) && pendingInitiationItems(d).length);
  const sumRt = (f: (r: Runtime) => number) => kids.reduce((a, k) => a + f(k.rt), 0);
  // 各子方案的立项、变更、预算调整、预提、兑现、追回、终止、评价记录按时间归并；多个子方案时在事项前标出子方案名称
  const lifeItems = kids.flatMap((k) => lifeline(lc, k.s, k.rt).map((x) => ({ ...x, key: `${k.s.id}-${x.key}`, text: kids.length > 1 ? `【${k.s.basic.name || '未命名'}】${x.text}` : x.text })))
    .map((x, i) => ({ x, i })).sort((a, b) => a.x.time.localeCompare(b.x.time) || a.i - b.i).map((o) => o.x);

  const addChildMenu = (
    <Dropdown menu={{ items: [{ key: 'rule', label: '规则配置（系统按规则计算兑现）' }, { key: 'ledger', label: '台账登记（兑现时导入兑现清单）' }, { key: 'copy', label: '复制历史方案（沿用已有方案的规则）' }], onClick: ({ key }) => (key === 'rule' ? nav(`/schemes/new?master=${m.id}`) : key === 'copy' ? setCopyOpen(true) : openLedger()) }}>
      <Button icon={<PlusOutlined />}>新增子方案</Button>
    </Dropdown>
  );
  return (
    <div className="page">
      <Breadcrumb style={{ marginBottom: 8 }} items={[{ title: <a onClick={() => nav('/plans')}>方案中心</a> }, { title: m.name }]} />
      <PageHeader title={m.name} desc={`${m.code}　${orgName(m.orgId)}｜${planChannelLabel(m)}｜${m.periodStart && m.periodEnd ? m.periodStart + ' 至 ' + m.periodEnd : '期间待确定'}`}
        extra={mine && <>
          {addChildMenu}
          <Button type="primary" icon={<SendOutlined />} disabled={!drafts.length} onClick={() => openSubmit()}>提交立项</Button>
        </>} />

      {mine && backDocs.map((d) => <Alert key={d.id} style={{ marginBottom: 12 }} type="warning" showIcon
        title={`立项单 ${d.no} ${d.status === 'rejected' ? '已退回' : '已撤回'}，${pendingInitiationItems(d).length} 个子方案待重报`}
        description="可整单重报，也可在提交立项时勾选部分子方案另单重报。"
        action={<Button size="small" onClick={() => nav(`/docs/${d.id}`)}>查看立项单</Button>} />)}
      <div className="kpi-grid">
        <Kpi label="子方案" value={kids.length} unit="个" hint={`草稿 ${drafts.length} 个`} />
        <Kpi label="现行预算" value={wan(sumRt((r) => r.estimate ?? 0))} hint={`已登记预占 ${wan(sumRt((r) => r.reserved))}`} />
        <Kpi label="预算占用" value={wan(sumRt((r) => r.occupied))} hint={`已释放 ${wan(sumRt((r) => r.released))}`} />
        <Kpi label="已预提未兑" value={wan(sumRt((r) => r.accrued))} />
        <Kpi label="已兑现" value={wan(sumRt((r) => r.settled))} />
      </div>

      <Modal title="补充主方案期间" open={periodOpen} okText="保存" cancelText="取消" onCancel={() => setPeriodOpen(false)}
        onOk={async () => {
          const { period } = await periodForm.validateFields();
          const done = act((c) => { completeMasterPeriod(c, m.id, period[0].format('YYYY-MM-DD'), period[1].format('YYYY-MM-DD')); return true; }, '主方案期间已保存');
          if (done) setPeriodOpen(false);
        }}>
        <Form form={periodForm} layout="vertical"><Form.Item name="period" label="方案期间" rules={[{ required: true, message: '请选择起止日期' }]}><DatePicker.RangePicker /></Form.Item></Form>
      </Modal>
      <Section title="主方案信息" extra={<Space>
        {mine && (!m.periodStart || !m.periodEnd) && <Button size="small" onClick={() => setPeriodOpen(true)}>补充方案期间</Button>}
        {mine && (lc.runtimes.filter(r => r.masterId === m.id).every(r => schemes.find(s => s.id === r.schemeId)?.status === 'draft')
          ? <MasterGoalEditor key={m.id} master={m} />
          : <Typography.Text type="secondary">已有子方案报送，主方案基本信息已锁定</Typography.Text>)}
      </Space>}>
        <Descriptions size="small" column={2} items={[
          { key: 'goal', label: '总体目标', span: 2, children: m.goal || '尚未填写' },
          { key: 'targets', label: '核心目标', children: m.targets.length ? m.targets.map((t) => `${t.label} ${t.value == null ? '目标值待定' : t.unit === '元' ? wan(t.value) : `${t.value.toLocaleString()} ${t.unit}`}`).join('；') : '尚未设置' },
          { key: 'parent', label: '承接上级方案', children: m.parentCode ?? '自主制定' },
          { key: 'att', label: '签报文件', children: m.attachments.length ? m.attachments.map((a) => a.name).join('、') : '—' },
          { key: 'by', label: '创建', children: `${m.createdBy}　${m.createdAt}` },
        ]} />
      </Section>

      <Section title={`子方案（${kids.length}）`}>
        <Table size="middle" rowKey={(k) => k.s.id} dataSource={kids} pagination={false} locale={{ emptyText: '尚未添加子方案' }}
          columns={[
            { title: '子方案', render: (_v, k) => <div><a onClick={() => nav(`/archive/${k.s.id}`)}><b>{k.s.basic.name || '（未命名）'}</b></a><div className="muted">{k.s.code && !k.s.code.startsWith('（') ? k.s.code : '编码在提交立项时生成'}　v{k.s.version}　{k.rt.kind === 'ledger' ? '台账登记型' : '规则配置型'}</div></div> },
            { title: '分类 / 预算科目', width: 224, render: (_v, k) => <div>{subCategoryLabel(k.s.basic.subCategory)}<div className="muted">{k.s.basic.budgetSubject ?? '—'}</div></div> },
            { title: '方案期间', width: 190, render: (_v, k) => <span style={{ whiteSpace: 'nowrap' }}>{periodShort(k.s.basic.periodStart, k.s.basic.periodEnd)}</span> },
            { title: '状态', width: 84, render: (_v, k) => <SchemeStatusTag status={k.s.status} /> },
            { title: '配置检查', width: 100, render: (_v, k) => (k.s.status !== 'draft' ? <Typography.Text type="secondary">—</Typography.Text> : ready(k) ? <Typography.Text type="danger">{ready(k)} 项待处理</Typography.Text> : <Typography.Text type="success">检查通过</Typography.Text>) },
            { title: '现行预算（元）', width: 120, align: 'right', render: (_v, k) => <Money v={k.rt.estimate ?? defAmount(k)} /> },
            { title: '已兑现（元）', width: 110, align: 'right', render: (_v, k) => <Money v={k.rt.settled || null} /> },
            { title: '操作', width: 132, render: (_v, k) => <Space>
              {k.s.status === 'draft' && mine ? <a onClick={() => (k.rt.kind === 'ledger' ? openLedger(k) : nav(`/schemes/${k.s.id}/basic`))}>配置</a> : k.rt.kind === 'rule' && <a onClick={() => nav(`/schemes/${k.s.id}/review`)}>规则</a>}
              <a onClick={() => nav(`/archive/${k.s.id}`)}>档案</a>
              {k.s.status === 'draft' && mine && <a style={{ color: '#dc2626' }} onClick={() => modal.confirm({ title: '删除子方案草稿', content: `删除「${k.s.basic.name || '未命名'}」草稿后不可恢复。已报送过的明细仍可在原立项单查询。`, okText: '删除', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { act((c) => { deleteScheme(c, k.s.id); return true; }, '子方案草稿已删除'); } })}>删除</a>}
            </Space> },
          ]} />
      </Section>

      {([['budget', '共享预算', m.sharedBudgets?.length ? `已设置 ${m.sharedBudgets.length} 笔共用额度` : '未设置', <SharedBudgetsPanel key={m.id} master={m} kids={kids} mine={mine} addChildMenu={addChildMenu} />],
        ['rules', '通用规则', hasMasterRules(m) ? '已设置；对子方案统一规定的规则' : '未设置；可对子方案统一规定规则', <MasterRulesPanel key="r" master={m} kids={kids} mine={mine} />],
        ['life', '全生命周期记录', lifeItems.length ? `共 ${lifeItems.length} 条；最近：${lifeItems[lifeItems.length - 1].time.slice(0, 10)} ${lifeItems[lifeItems.length - 1].text}` : '暂无记录', <Lifeline key="l" items={lifeItems} />],
        ['docs', `相关单据（${docs.length}）`, '', <Table key="docs" size="small" rowKey="id" dataSource={docs} pagination={{ pageSize: 8, hideOnSinglePage: true }} locale={{ emptyText: '暂无单据' }}
          columns={[
            { title: '单据编号', width: 150, render: (_v, d) => <DocLink doc={d} /> },
            { title: '类型', width: 110, render: (_v, d) => <DocTypeTag type={d.type} /> },
            { title: '标题', dataIndex: 'title' },
            { title: '金额（元）', width: 130, align: 'right', render: (_v, d) => <Money v={d.amount} /> },
            { title: '发起人', width: 90, render: (_v, d) => userOf(d.createdBy)?.name },
            { title: '发起时间', width: 150, render: (_v, d) => d.submittedAt ?? d.createdAt },
            { title: '状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
          ]} />]] as const).map(([key, title, summary, panel]) => (
        <div key={key} className="one-fold">
          <button type="button" className="one-fold-head" aria-expanded={!!unfolded[key]} onClick={() => setUnfolded((x) => ({ ...x, [key]: !x[key] }))}>
            {unfolded[key] ? <DownOutlined style={{ fontSize: 11 }} /> : <RightOutlined style={{ fontSize: 11 }} />}
            <b>{title}</b>
            {!unfolded[key] && summary && <Typography.Text type="secondary" ellipsis style={{ flex: 1, minWidth: 0 }}>{summary}</Typography.Text>}
            <span className="one-fold-action">{unfolded[key] ? '收起' : '展开'}</span>
          </button>
          {unfolded[key] && <div className="one-fold-body">{panel}</div>}
        </div>
      ))}

      <CopyHistory open={copyOpen} onClose={() => setCopyOpen(false)} masterId={m.id} />

      <Modal title="提交立项" open={subOpen} width={920} okText="提交立项" cancelText="取消" onCancel={() => setSubOpen(false)} onOk={submit}
        okButtonProps={{ disabled: submitBlocked }}>
        {!!previousInitiations.length && <Alert type="info" showIcon style={{ marginBottom: 10 }}
          title={reusedInitiation ? `本次沿用原立项单号 ${reusedInitiation.no}` : '本次另生成一张立项单'}
          description={reusedInitiation ? '原报送说明和审批轨迹随单留存。' : `原报送记录和未勾选的子方案保留在 ${previousInitiations.map(doc => doc.no).join('、')}。`} />}
        <Table size="small" rowKey={(k) => k.s.id} dataSource={drafts} pagination={false}
          scroll={{ x: 740 }}
          rowSelection={{
            selectedRowKeys: picked,
            onChange: (keys) => setPicked(keys as string[]),
            getCheckboxProps: (k) => ({
              'aria-label': `将${k.s.basic.name}纳入本次立项`,
              disabled: !picked.includes(k.s.id) && ready(k) > 0,
            }),
          }}
          columns={[
            { title: '子方案', render: (_v, k) => {
              const issues = requiredIssues(k);
              return <div>
                {k.s.basic.name}
                {issues.length > 0 && <>
                  <div><Typography.Text type="danger" style={{ fontSize: 12 }}>配置检查有 {issues.length} 项待处理，不能提交</Typography.Text></div>
                  {k.rt.kind === 'rule'
                    ? <Link to={`/schemes/${k.s.id}/review`} target="_blank" rel="noopener noreferrer">查看检查结果（新页签）</Link>
                    : <>
                      <div className="muted">{issues.map(({ text }) => text).join('。')}</div>
                      {mine && <Button type="link" size="small" style={{ paddingInline: 0 }} onClick={() => openLedger(k)}>修改台账登记</Button>}
                    </>}
                </>}
              </div>;
            } },
            { title: '预算池', width: 270, render: (_v, k) => { const p = findPool(lc, k.s); return p ? <span style={{ fontSize: 12.5 }}>{poolName(p)}</span> : <Typography.Text type="danger" style={{ fontSize: 12.5 }}>未找到对应预算池</Typography.Text>; } },
            { title: '可用余额（元）', width: 130, align: 'right', render: (_v, { s }) => {
              const pool = findPool(lc, s);
              const available = pool ? balanceOf(lc, pool.id).available : null;
              const amount = amounts[s.id];
              const shortfall = pool && shortPoolIds.has(pool.id) && picked.includes(s.id) && validAmount(amount);
              return <div>
                <Money v={available} />
                {shortfall && <div><Typography.Text type="danger" style={{ fontSize: 12 }}>
                  {available != null && amount > available ? '本项申报超出余额' : '同池申报合计超额'}
                </Typography.Text></div>}
              </div>;
            } },
            { title: '申报预算（元）', width: 165, render: (_v, k) => {
              const { s, rt } = k;
              const selected = picked.includes(s.id);
              const amount = amounts[s.id];
              const missing = selected && !validAmount(amount);
              const registered = rt.kind === 'ledger' ? defAmount(k) : null;
              const different = selected && validAmount(amount) && validAmount(registered) && yuan(registered) !== yuan(amount);
              const messageId = `initiation-budget-${s.id}`;
              return <div>
                <InputNumber id={budgetInputId(s.id)} aria-label={`${s.basic.name}的申报预算`} aria-describedby={missing ? messageId : undefined}
                  aria-invalid={missing || undefined} status={missing ? 'error' : undefined}
                  style={{ width: '100%' }} min={0} precision={2} value={amount} disabled={!selected}
                  onChange={(v) => setAmounts((a) => ({ ...a, [s.id]: v }))}
                  formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')} />
                {s.basic.sharedBudget && <div>{s.basic.sharedBudget.name}（共享）</div>}
                {missing && <Typography.Text id={messageId} type="danger" style={{ fontSize: 12 }}>请填写大于 0 的金额</Typography.Text>}
                {different && <div className="muted" style={{ fontSize: 12 }}>登记测算金额 {yuan(registered)} 元</div>}
              </div>;
            } },
          ]} />
        <div style={{ marginTop: 12 }}>
          <Typography.Text type="secondary">提交立项即按本次申报金额预占预算池可用余额，审批通过后预占转为占用，退回或撤回时全额释放。下方按本次申报金额校验预算额度。</Typography.Text>
          {groupShortage && <Alert type="error" showIcon title={groupShortage} style={{ marginBottom: 8 }} />}
          {poolChecks.map(({ id, amount, available, gap, missingCount, schemes }) => (
            <Alert key={id} style={{ marginBottom: 6 }} type={gap > 0 ? 'error' : 'info'} showIcon
              title={poolName(lc.pools.find((p) => p.id === id))}
              description={<>
                <div>可用余额 {yuan(available)} 元。{schemes.length > 1
                  ? missingCount ? '本池已填申报合计' : '本池申报合计'
                  : missingCount ? '已填' : '本次申报'} {yuan(amount)} 元{missingCount ? `，${missingCount} 个子方案待填写。` : '。'}
                {gap > 0
                  ? `${missingCount ? '至少还差' : '还差'} ${yuan(gap)} 元。`
                  : !missingCount ? `测算剩余 ${yuan(available - amount)} 元。` : ''}</div>
                {gap > 0 && <div>
                  <Typography.Text>请核对以下子方案的申报预算，或办理预算追加、调剂、下拨。</Typography.Text>
                  <div><Space wrap size={[12, 0]}>
                    {schemes.map((s) => <Button key={s.id} type="link" size="small" style={{ padding: 0 }}
                      aria-label={`核对${s.basic.name}的申报预算`}
                      onClick={() => document.getElementById(budgetInputId(s.id))?.focus()}>{s.basic.name}</Button>)}
                  </Space></div>
                </div>}
              </>}
            />
          ))}
          {noPool.length > 0 && <Alert type="error" showIcon style={{ marginBottom: 6 }} title="所选子方案未匹配到预算池"
            description={<>
              <div>请核对预算科目与方案期间，确认后可将以下信息交预算管理岗核查。</div>
              {noPool.map(({ s }) => {
                const scope = schemeBudgetScopeText(s);
                const amount = amounts[s.id];
                const request = [s.basic.name, scope, `申报预算 ${validAmount(amount) ? `${yuan(amount)} 元` : '待填写'}`].join('\n');
                return <div key={s.id} style={{ marginTop: 6 }}>
                  <Typography.Text strong>{s.basic.name}</Typography.Text>
                  <div><Typography.Text copyable={{ text: request, tooltips: ['复制预算核对信息', '已复制'] }}>{scope}</Typography.Text></div>
                </div>;
              })}
            </>}
          />}
        </div>
        {selectedRules.length > 0 && <div className="submission-rule-list">
          {selectedRules.map(({ scheme, warnings, coveredNote, draft, checkKey, missing }) => (
            <details key={scheme.id} open={selectedRules.length === 1 || (!!checkKey && !coveredNote) || undefined}>
              <summary>
                {scheme.basic.name} · 配置检查
                {missing && <Tag color="gold" style={{ marginInlineStart: 8 }}>待填说明</Tag>}
              </summary>
              <SubmissionFindings scheme={scheme} warnings={warnings} master={m} />
              {scheme.submitNote?.trim() && <div className="submission-saved-note"><Typography.Text strong>{coveredNote ? '已填写的提交说明' : '原提交说明（待复核）'}</Typography.Text><div>{scheme.submitNote}</div></div>}
              {checkKey && !coveredNote && <div style={{ margin: '8px 0 4px' }}>
                <label htmlFor={`initiation-note-${scheme.id}`}><Typography.Text strong>子方案说明（必填）</Typography.Text></label>
                <Input.TextArea id={`initiation-note-${scheme.id}`} aria-label={`${scheme.basic.name}的子方案说明`} aria-required
                  rows={2} maxLength={1000} showCount value={draft?.text ?? ''}
                  status={draft?.text.trim() && missing ? 'warning' : undefined}
                  onChange={(e) => setRuleNotes(notes => ({ ...notes, [scheme.id]: { text: e.target.value, checkKey } }))}
                  placeholder="请说明该子方案的检查事项" />
                {draft?.text.trim() && missing && <div>
                  <Typography.Text type="warning">该子方案的检查事项已变化。</Typography.Text>
                  <Button type="link" size="small" onClick={() => setRuleNotes(notes => ({ ...notes, [scheme.id]: { ...draft, checkKey } }))}>已核对当前事项</Button>
                </div>}
              </div>}
            </details>
          ))}
          {explanationsMissing > 0 && <Typography.Text type="secondary">还有 {explanationsMissing} 个子方案需填写说明。</Typography.Text>}
        </div>}
        {timingLabel && <div style={{ marginTop: 8 }}>
          <label htmlFor="initiation-timing-note"><Typography.Text strong><span aria-hidden="true" style={{ color: '#ff4d4f' }}>* </span>{timingLabel}</Typography.Text></label>
          <div id="initiation-timing-scope"><Typography.Text type="secondary" style={{ fontSize: 12 }}>
            适用子方案 {timing.schemes.map((s) => needCross ? `${s.basic.name}（${budgetYear(s)} 年度）` : s.basic.name).join('、')}
          </Typography.Text></div>
          <Input.TextArea id="initiation-timing-note" aria-required status={timingMissing ? 'error' : timingNeedsReview ? 'warning' : undefined}
            aria-invalid={timingMissing || undefined}
            aria-describedby={timingMissing || timingNeedsReview ? 'initiation-timing-scope initiation-timing-help' : 'initiation-timing-scope'}
            rows={2} style={{ marginTop: 4 }} value={timingText}
            onChange={(e) => setTimingNote(e.target.value)} />
          {timingMissing && <Typography.Text id="initiation-timing-help" type="danger" style={{ fontSize: 12 }}>
            {needCross ? '请填写跨年度预算的授权依据或文号。' : '请填写方案补录原因。'}
          </Typography.Text>}
          {timingNeedsReview && <div>
            <Typography.Text id="initiation-timing-help" type="warning" style={{ fontSize: 12 }}>适用子方案已变更，请核对原说明。</Typography.Text>
            <Button size="small" type="link" onClick={() => setTimingNote(timingText)}>确认适用于当前子方案</Button>
          </div>}
        </div>}
        {capUsage?.over && <Alert style={{ marginTop: 8 }} type="warning" showIcon title="子方案预算合计超过主方案总额上限"
          description={`主方案规定${capText(m.rules)}；现有子方案预算合计 ${yuan(capUsage.total)} 元，超出 ${yuan(capUsage.total - capUsage.cap)} 元。请核对各子方案预算或调整主方案总额上限。`} />}
        {peers.length > 0 && <Alert style={{ marginTop: 8 }} type="warning" showIcon title={`同期同对象的在办方案 ${peers.length} 个，请确认与本次立项方案的兼得关系`} description={peers.slice(0, 5).map((x) => `${x.basic.name}（${x.basic.periodStart} 至 ${x.basic.periodEnd}）`).join('；')} />}
        <Flex gap={16} style={{ marginTop: 12 }} align="flex-start">
          <div style={{ flex: 1 }}>
            <Typography.Text strong>通用说明</Typography.Text><Typography.Text type="secondary">（选填）</Typography.Text>
            <Input.TextArea aria-label="通用说明" rows={3} style={{ marginTop: 4 }} maxLength={500} showCount value={note}
              onChange={(e) => { setNote(e.target.value); setNoteScope(selectionScope); }}
              placeholder="填写适用于本次所选全部子方案的说明" />
            {generalNoteNeedsReview && <div style={{ marginTop: 4 }}>
              <Typography.Text type="warning">所选子方案已变更，请核对通用说明。</Typography.Text>
              <Button type="link" size="small" onClick={() => setNoteScope(selectionScope)}>确认通用说明适用</Button>
            </div>}
          </div>
          <div style={{ flex: 1 }}>
            <Typography.Text strong>审批路径</Typography.Text>
            {sel.length > 0 && !amountMissing ? <>
              <Steps size="small" orientation="vertical" style={{ marginTop: 8 }} current={-1} items={steps.map((s) => ({ title: s.name, content: `${userOf(s.userId)?.name ?? ''}（${orgName(s.orgId)} · ${ROLE_NAME[s.role]}）` }))} />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>本次立项合计 {yuan(total)} 元。</Typography.Text>
            </> : <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{sel.length ? '填齐所选子方案的申报预算后显示审批路径。' : '请选择本次提交的子方案。'}</Typography.Text></div>}
          </div>
        </Flex>
        <section aria-label="本次报送附件" style={{ marginTop: 12 }}>
          <Typography.Text strong>本次报送附件</Typography.Text>
          {sourceAttachments.length > 0 && <div style={{ margin: '6px 0 10px' }}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {reusedInitiation ? '已默认选中原单附件，可取消不随本次报送的附件。' : '勾选本次报送需要沿用的原单附件。'}
            </Typography.Text>
            {previousInitiations.filter(doc => doc.attachments.length > 0).map(doc => (
              <div key={doc.id} style={{ marginTop: 6, overflowWrap: 'anywhere' }}>
                <Typography.Text type="secondary">原立项单 {doc.no}</Typography.Text>
                <div style={{ display: 'grid', gap: 3 }}>
                  {sourceAttachments.filter(choice => choice.doc.id === doc.id).map(({ attachment, key }) => (
                    <Checkbox key={key} checked={selectedAttachmentKeys.includes(key)} onChange={e => setAttachmentChecked(key, e.target.checked)}>
                      {attachment.name}
                    </Checkbox>
                  ))}
                </div>
              </div>
            ))}
          </div>}
          <Space orientation="vertical" size={4} style={{ display: 'flex', marginTop: 4 }}>
            <Upload multiple disabled={!sel.length} beforeUpload={(file) => { registerAttachment(file.name); return false; }}
              fileList={newAttachments.files.map((file, index) => ({ uid: String(index), name: file.name }))}
              onRemove={(file) => setNewAttachments(draft => ({ ...draft, files: draft.files.filter((_entry, index) => String(index) !== file.uid) }))}>
              <Button icon={<UploadOutlined />} disabled={!sel.length}>登记新附件</Button>
            </Upload>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>当前原型仅登记附件信息。</Typography.Text>
            {newAttachmentsNeedReview && <div>
              <Typography.Text type="warning">所选子方案已变更，请核对新附件。</Typography.Text>
              <Button size="small" type="link" onClick={() => setNewAttachments(draft => ({ ...draft, scope: selectionScope }))}>确认新附件适用</Button>
            </div>}
          </Space>
        </section>
      </Modal>

      <Modal title={ledgerOpen === 'new' ? '新增子方案 · 台账登记' : '子方案 · 台账登记'} open={!!ledgerOpen} width={640} okText="保存" cancelText="取消" onCancel={() => setLedgerOpen(null)} onOk={saveLedger}>
        <Form form={ledgerForm} layout="vertical">
          <Form.Item name="name" label="子方案名称" rules={[{ required: true, whitespace: true, message: '请填写名称' }]}><Input maxLength={40} showCount /></Form.Item>
          <Flex gap={16}>
            <Form.Item name="cat" label="方案分类" style={{ flex: 1 }} rules={[{ required: true, message: '请选择分类' }]}><Cascader options={ledgerCats} placeholder="选择" /></Form.Item>
            <Form.Item name="period" label="方案期间" style={{ flex: 1 }} rules={[{ required: true, message: '请选择期间' }]}><DatePicker.RangePicker style={{ width: '100%' }} /></Form.Item>
          </Flex>
          <Flex gap={16}>
            <Form.Item name="object" label="方案对象" style={{ flex: 1 }} initialValue="person" rules={[{ required: true, message: '请选择方案对象' }]} extra="兑现通道按方案对象带出：人员为佣金加款，机构为预算划拨">
              <Radio.Group options={[{ value: 'person', label: '人员' }, { value: 'org', label: '机构' }]} />
            </Form.Item>
            <Form.Item name="budget" label="预算金额（元）" style={{ flex: 1 }} rules={[{ required: true, message: '请填写预算金额' }]}><InputNumber style={{ width: '100%' }} min={0.01} precision={2} /></Form.Item>
          </Flex>
          <Form.Item name="rule" label="规则说明" rules={[{ required: true, whitespace: true, message: '请填写规则说明' }]}>
            <Input.TextArea autoSize={{ minRows: 3, maxRows: 8 }} maxLength={1000} showCount placeholder="用文字说明奖励对象、达标条件与奖励标准" />
          </Form.Item>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>台账登记只登记方案的基础信息和规则说明，不配置指标与奖励项；兑现时导入兑现清单完成兑现，业务推动类方案的兑现清单须到保单。预算科目按方案分类自动带出。</Typography.Text>
        </Form>
      </Modal>
    </div>
  );
}
