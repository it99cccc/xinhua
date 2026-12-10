/** 方案档案：子方案从立项到评价的完整视图，汇集规则、预算、执行、预提兑现、评价与全部单据，是各模块互相跳转的枢纽 */
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, App, Breadcrumb, Button, DatePicker, Descriptions, Empty, Flex, Form, Input, InputNumber, Modal, Radio, Result, Space, Table, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { SchemeStatusTag } from '@/components/common';
import { BudgetBar, BudgetLegend, DocLink, DocStatusTag, DocTypeTag, Kpi, LifeSteps, Money, RateBar, Section, TrendChart } from '@/components/lc';
import { adjustDownRoom, createAdjust, createTerminate, discardChange, duePeriods, genEvaluate, genSettle, holdSettle, isBusy, terminateFloor } from '@/utils/engine';
import { SETTLE_CYCLE_NAME, balanceOf, canOperate, costAt, dayNum, execOf, pct, periodsOf, poolName, roiText, settleCycle, settlePay, versionAt, versionState, wan, yuan, type Balance } from '@/utils/lc';
import { alertsOf } from '@/utils/insight';
import { enterConfig } from '@/utils/guard';
import { rewardNarrative, schemeOneLine } from '@/utils/describe';
import { channelDisplayName } from '@/utils/labels';
import { orgName, subCategoryLabel } from '@/mock/library';
import { userOf } from '@/mock/users';
import { Lifeline } from '@/components/plan/Lifeline';
import { VersionCompare } from '@/components/plan/VersionCompare';
import { lifeline, versionScheme } from '@/utils/planCenter';
import { isCopySource } from '@/utils/copyScope';

export default function Archive() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, today } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const { modal } = App.useApp();
  const [adjOpen, setAdjOpen] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  const [chgOpen, setChgOpen] = useState(false);
  const [cmp, setCmp] = useState<[number, number] | null>(null);
  const [adjForm] = Form.useForm(); const [termForm] = Form.useForm();
  const s = schemes.find((x) => x.id === id);
  const rt = lc.runtimes.find((r) => r.schemeId === id);
  if (!s || !rt) return <Result status="404" title="方案不存在或尚未归属主方案" extra={<Button onClick={() => nav('/plans')}>返回方案中心</Button>} />;

  const legacyHistory = sp.get('tab') === 'life';
  const tab = legacyHistory ? 'overview' : sp.get('tab') ?? 'overview';
  const fullHistory = legacyHistory || sp.get('history') === 'all';
  const m = lc.masters.find((x) => x.id === rt.masterId);
  const pool = lc.pools.find((p) => p.id === rt.poolId);
  const own = canOperate(user, s.basic.orgId, s.basic.channel);
  const canEditDraft = s.status === 'draft' && own && can('plan.edit');
  const orgAndChannel = `${orgName(s.basic.orgId)}｜${channelDisplayName(s.basic.channel)}`;
  const live = ['approved', 'running', 'settling'].includes(s.status);
  const docs = lc.docs.filter((d) => d.schemeIds.includes(s.id));
  const exec = execOf(s, rt, today);
  const started = ['running', 'settling', 'settled', 'evaluated', 'terminated'].includes(s.status);
  const due = duePeriods(lc, s, today);
  const alerts = alertsOf(lc, schemes, user, today).filter((a) => a.schemeId === s.id);
  const draftChange = schemes.find((x) => x.change?.fromId === s.id && ['draft', 'reviewing'].includes(x.status));
  const evalDoc = docs.find((d) => d.type === 'evaluate' && d.status !== 'voided');
  const ready = due.find((p) => !p.blocked);
  const hold = holdSettle(lc, s.id);
  const pendBudget = live && rt.targetBudget != null && rt.estimate != null && rt.targetBudget !== rt.estimate ? rt.targetBudget - rt.estimate : 0;
  const adjBusy = docs.find((d) => d.type === 'adjust' && isBusy(d));
  const canAdjust = live && (!rt.terminate || rt.terminate.kind === '部分终止');
  const termFrom = s.basic.periodStart && dayNum(s.basic.periodStart) > dayNum(today) ? s.basic.periodStart : today;
  const curVer = versionAt(rt, today)?.version ?? s.version;
  const full = rt.kind === 'rule' && s.basic.periodEnd ? costAt(s, rt, s.basic.periodEnd) : rt.estimate ?? 0;
  const life = lifeline(lc, s, rt);
  const versions = [...rt.versions].sort((a, b) => a.version - b.version);
  const canCopy = can('plan.edit') && isCopySource(s, rt.kind);
  const sb: Balance = { total: rt.occupied + rt.reserved, reserved: rt.reserved, occupied: rt.occupied, accrued: rt.accrued, settled: rt.settled, released: rt.released, available: 0 };

  const doAdjust = async () => {
    const v = await adjForm.validateFields();
    const d = act((c) => createAdjust(c, { adjustKind: v.kind, schemeId: s.id, poolId: rt.poolId!, amount: v.amount, reason: v.reason }), '预算调整单已提交');
    if (d) { setAdjOpen(false); nav(`/docs/${d}`); }
  };
  const doTerm = async () => {
    const v = await termForm.validateFields();
    const d = act((c) => createTerminate(c, { schemeId: s.id, kind: v.kind, date: v.date.format('YYYY-MM-DD'), keep: v.keep ?? 0, reason: v.reason }), '终止单已提交');
    if (d) { setTermOpen(false); nav(`/docs/${d}`); }
  };
  const doSettle = (period: string) => { const d = act((c) => genSettle(c, s.id, period), '兑现单已生成'); if (d) nav(`/docs/${d}`); };
  const dropChange = () => draftChange && modal.confirm({ title: '放弃变更', content: `放弃后变更草稿 v${draftChange.version} 删除，已退回或已撤回的变更单同时作废，方案保持当前生效版本 v${s.version}。`, okText: '放弃变更', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => { act((c) => { discardChange(c, draftChange.id); return true; }, '已放弃变更'); } });
  const doEval = () => { const d = act((c) => genEvaluate(c, s.id)); if (d) nav(`/docs/${d}`); };
  const docTable = (list: typeof docs, empty = '暂无单据') => (
    <Table size="small" rowKey="id" dataSource={list} pagination={{ pageSize: 8, hideOnSinglePage: true }} locale={{ emptyText: empty }}
      columns={[
        { title: '单据编号', width: 150, render: (_v, d) => <DocLink doc={d} /> },
        { title: '类型', width: 110, render: (_v, d) => <DocTypeTag type={d.type} /> },
        { title: '标题', render: (_v, d) => d.title },
        { title: '金额（元）', width: 130, align: 'right', render: (_v, d) => <Money v={d.amount} /> },
        { title: '发起', width: 190, render: (_v, d) => `${userOf(d.createdBy)?.name ?? ''}　${(d.submittedAt ?? d.createdAt).slice(0, 16)}` },
        { title: '状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
      ]} />
  );

  const overview = (
    <div className="two-col">
      <div>
        {alerts.length > 0 && alerts.map((a) => <Alert key={a.key} style={{ marginBottom: 8 }} type={a.level === 'high' ? 'error' : 'warning'} showIcon title={a.title} description={a.desc} />)}
        {pendBudget !== 0 && <Alert style={{ marginBottom: 8 }} type="warning" showIcon title="变更后预算尚未落实" description={`变更单批准的变更后预算 ${yuan(rt.targetBudget)} 元，现行预算 ${yuan(rt.estimate)} 元。${adjBusy ? `预算调整单 ${adjBusy.no} 正在办理，审批通过后现行预算随之调整。` : `需办理预算${pendBudget > 0 ? '追加' : '调减'} ${yuan(Math.abs(pendBudget))} 元；办理前兑现仍按现行预算占用控制。`}`} action={!adjBusy && own && can('budget.adjust') && <Button size="small" onClick={() => { adjForm.resetFields(); adjForm.setFieldsValue({ kind: pendBudget > 0 ? '追加' : '调减', amount: Math.abs(pendBudget), reason: `按变更后预算${pendBudget > 0 ? '追加' : '调减'}` }); setAdjOpen(true); }}>办理</Button>} />}
        <Section title="基本信息">
          <Descriptions size="small" column={2} items={[
            { key: 'code', label: '方案编码', children: s.code && !s.code.startsWith('（') ? s.code : '提交立项时生成' },
            { key: 'ver', label: '当前版本', children: `v${curVer}${curVer !== s.version ? `（v${s.version} 已批准，自 ${rt.versions.find((v) => v.version === s.version)?.effective ?? ''} 起生效）` : ''}${draftChange ? `（v${draftChange.version} ${draftChange.status === 'draft' ? '变更草稿' : '变更审批中'}）` : ''}` },
            { key: 'master', label: '所属主方案', children: m ? <a onClick={() => nav(`/plans/${m.id}`)}>{m.name}</a> : '—' },
            { key: 'kind', label: '方案类型', children: `${rt.kind === 'ledger' ? '台账登记型' : '规则配置型'}｜${subCategoryLabel(s.basic.subCategory)}` },
            { key: 'org', label: '机构与渠道', children: orgAndChannel },
            { key: 'period', label: '方案期间', children: `${s.basic.periodStart ?? '—'} 至 ${s.basic.periodEnd ?? '—'}` },
            { key: 'subject', label: '预算科目', children: s.basic.budgetSubject ?? '—' },
            { key: 'pool', label: '预算池', children: pool ? <a onClick={() => nav(`/budget/pools/${pool.id}`)}>{poolName(pool)}</a> : '提交立项时确定' },
            ...(rt.crossYear ? [{ key: 'cy', label: '跨年度占用授权', span: 2, children: rt.crossYear }] : []),
            ...(rt.supplement ? [{ key: 'sup', label: '补录原因', span: 2, children: rt.supplement }] : []),
            ...(rt.terminate ? [{ key: 'term', label: '终止', span: 2, children: `${rt.terminate.kind}，终止日期 ${rt.terminate.date}` }] : []),
          ]} />
        </Section>
        <Section title="预算与兑现" extra={<a onClick={() => setSp({ tab: 'budget' })}>预算明细</a>}>
          <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
            <Kpi label="现行预算" value={wan(rt.estimate)} hint={rt.origEstimate != null && rt.origEstimate !== rt.estimate ? `原立项预算 ${wan(rt.origEstimate)}` : undefined} />
            <Kpi label={!rt.occupied && rt.reserved ? '预占（审批中）' : '预算占用'} value={wan(!rt.occupied && rt.reserved ? rt.reserved : rt.occupied)} hint={rt.occupied && rt.reserved ? `另有追加预占 ${wan(rt.reserved)}` : undefined} />
            <Kpi label="已预提未兑" value={wan(rt.accrued)} />
            <Kpi label="已兑现（净额）" value={wan(rt.settled)} hint={[rt.clawed ? `已扣除追回 ${wan(rt.clawed)}` : '', hold ? `在办兑现 ${wan(hold)}` : ''].filter(Boolean).join('，') || undefined} />
            <Kpi label="已释放" value={wan(rt.released)} />
          </div>
          <BudgetBar b={sb} /><div style={{ marginTop: 6 }}><BudgetLegend /></div>
        </Section>
        {started && rt.kind === 'rule' && <Section title="执行进度" extra={<a onClick={() => setSp({ tab: 'exec' })}>执行明细</a>}>
          <Flex gap={24} wrap>
            {[{ k: '时间进度', v: exec.timeRate, c: '#9ca3af' }, { k: '投入进度（应兑/现行预算）', v: exec.costRate, c: exec.costRate - exec.timeRate > 0.1 ? '#dc2626' : '#1d4ed8' }, { k: `${exec.targetLabel}达成`, v: exec.targetRate ?? 0, c: exec.timeRate - (exec.targetRate ?? 0) > 0.15 ? '#d97706' : '#059669' }].map((x) => (
              <div key={x.k} style={{ flex: 1, minWidth: 200 }}><Flex justify="space-between"><span className="muted">{x.k}</span><b>{pct(x.v)}</b></Flex><RateBar value={x.v} mark={x.k === '时间进度' ? undefined : exec.timeRate} color={x.c} /></div>
            ))}
          </Flex>
        </Section>}
      </div>
      <Section title="全生命周期记录" extra={life.length > 5 && (
        <Button type="link" size="small" aria-expanded={fullHistory} onClick={() => setSp(fullHistory ? {} : { history: 'all' }, { replace: true })}>
          {fullHistory ? '收起' : `查看全部 ${life.length} 条`}
        </Button>
      )}>
        <Lifeline key={`${s.id}-${fullHistory}`} items={life} limit={fullHistory ? undefined : 5} compact />
      </Section>
    </div>
  );

  const rules = rt.kind === 'ledger' ? (
    <Section title="台账登记内容">
      <Descriptions size="small" column={2} bordered items={[
        ...(rt.ledger?.rule !== undefined ? [
          { key: 'item', label: '规则说明', span: 2, children: <span style={{ whiteSpace: 'pre-wrap' }}>{rt.ledger.rule || '—'}</span> },
          { key: 'way', label: '兑现方式', children: '手工兑现（兑现时导入兑现清单）' },
          { key: 'price', label: '预算金额（元）', children: yuan(s.basic.budgetAmount) },
        ] : [
          { key: 'item', label: '费用事项', children: rt.ledger?.item || '—' },
          { key: 'way', label: '结算方式', children: '费用报销（按实际发生金额结算）' },
          { key: 'quota', label: '计划数量', children: rt.ledger?.quota ?? '—' },
          { key: 'price', label: '单位标准（元）', children: yuan(rt.ledger?.unitPrice) },
        ]),
        { key: 'aq', label: '实际数量', children: rt.ledger?.actualQuota ?? '—' },
        { key: 'aa', label: '实际发生金额（元）', children: yuan(rt.ledger?.actualAmount) },
      ]} />
    </Section>
  ) : (
    <>
      <Section title="方案规则" extra={<a onClick={() => nav(`/schemes/${s.id}/review`)}>{s.status === 'draft' ? '进入配置' : '查看完整配置'}</a>}>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>{schemeOneLine(s, rt.estimate)}</Typography.Paragraph>
        {s.rewards.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未配置奖励项" />}
        {s.rewards.map((r) => (
          <div key={r.id} style={{ borderTop: '1px solid #f2f3f5', padding: '8px 0' }}>
            <b>{r.name}</b>
            {rewardNarrative(r, s).map((b) => <div key={b.title}><div className="narr-title">{b.title}</div>{b.lines.map((l, i) => <div key={i} className="narr-line">{l}</div>)}</div>)}
          </div>
        ))}
      </Section>
    </>
  );

  const entries = lc.entries.filter((e) => e.schemeId === s.id).slice().reverse();
  const budget = (
    <>
      <Section title="预算占用情况" extra={pool && <a onClick={() => nav(`/budget/pools/${pool.id}`)}>查看预算池</a>}>
        <Descriptions size="small" column={3} items={[
          { key: 'pool', label: '预算池', span: 3, children: pool ? poolName(pool) : '提交立项时按机构、渠道、预算科目、年度确定' },
          { key: 'orig', label: '原立项预算', children: `${yuan(rt.origEstimate ?? rt.estimate)} 元` },
          { key: 'est', label: '现行预算', children: `${yuan(rt.estimate)} 元${pendBudget ? `（变更后预算 ${yuan(rt.targetBudget)} 元，待办理预算${pendBudget > 0 ? '追加' : '调减'}）` : ''}` },
          { key: 'occ', label: '预算占用', children: `${yuan(rt.occupied)} 元` },
          { key: 'res', label: '预占（审批中）', children: `${yuan(rt.reserved)} 元` },
          { key: 'set', label: '已兑现', children: `${yuan(rt.settled)} 元` },
          { key: 'left', label: '未兑现占用', children: `${yuan(rt.occupied - rt.settled)} 元${hold ? `（其中在办兑现 ${yuan(hold)} 元）` : ''}` },
          { key: 'rel', label: '已释放', children: `${yuan(rt.released)} 元` },
          ...(rt.kind === 'rule' && started ? [{ key: 'full', label: '全期预计应兑', children: <span style={{ color: full > rt.occupied && live ? '#dc2626' : undefined }}>{yuan(full)} 元</span> }] : []),
          ...(pool ? [{ key: 'pa', label: '预算池可用余额', children: `${yuan(balanceOf(lc, pool.id).available)} 元` }] : []),
        ]} />
      </Section>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>现行预算 = 原立项预算 + 预算追加 − 预算调减，恒等于预算占用 + 已释放；已兑现为净额（已扣除追回）。方案变更批准的变更后预算须经预算调整单审批通过后才计入现行预算。</Typography.Paragraph>
      <Section title="预算流水">
        <Table size="small" rowKey="id" dataSource={entries} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: '暂无流水' }}
          columns={[
            { title: '时间', width: 150, dataIndex: 'time' },
            { title: '事项', width: 110, dataIndex: 'kind' },
            { title: '预占', width: 120, align: 'right', render: (_v, e) => <Delta v={e.d.reserved} /> },
            { title: '占用', width: 120, align: 'right', render: (_v, e) => <Delta v={e.d.occupied} /> },
            { title: '预提', width: 120, align: 'right', render: (_v, e) => <Delta v={e.d.accrued} /> },
            { title: '兑现', width: 120, align: 'right', render: (_v, e) => <Delta v={e.d.settled} /> },
            { title: '释放', width: 120, align: 'right', render: (_v, e) => <Delta v={e.d.released} /> },
            { title: '关联单据', width: 140, render: (_v, e) => <DocLink doc={lc.docs.find((d) => d.id === e.docId)} /> },
            { title: '说明', render: (_v, e) => e.note ?? '' },
          ]} />
      </Section>
      <Section title="预算调整单">{docTable(docs.filter((d) => d.type === 'adjust'), '未办理过预算调整')}</Section>
    </>
  );

  const execTab = !started ? <Empty style={{ padding: 40 }} description={s.status === 'approved' ? `方案将于 ${s.basic.periodStart} 开始执行` : '方案尚未发布，暂无执行数据'} /> : rt.kind === 'ledger' ? <Empty style={{ padding: 40 }} description="台账登记型子方案按实际发生金额结算，不做过程监控" /> : (
    <>
      <div className="kpi-grid">
        <Kpi label="时间进度" value={pct(exec.timeRate)} />
        <Kpi label="累计应兑" value={wan(exec.cost)} hint={`投入进度 ${pct(exec.costRate)}`} />
        <Kpi label="全期预计应兑" value={wan(full)} color={full > rt.occupied && live ? '#dc2626' : undefined} hint={`预算占用 ${wan(rt.occupied)}`} />
        <Kpi label={exec.targetLabel} value={exec.targetUnit === '元' ? wan(exec.actual) : exec.actual?.toLocaleString()} unit={exec.targetUnit === '元' ? undefined : exec.targetUnit} hint={`目标 ${exec.targetUnit === '元' ? wan(exec.target) : exec.target?.toLocaleString()}，达成 ${pct(exec.targetRate)}`} />
        <Kpi label="达标人数 / 参与人数" value={`${exec.reach.toLocaleString()} / ${exec.people.toLocaleString()}`} hint={`达标率 ${pct(exec.reach / exec.people)}`} />
      </div>
      <div className="half-col">
        <Section title="进度趋势"><TrendChart series={exec.series} lines={[{ key: 'time', name: '时间进度', color: '#9ca3af', dash: true }, { key: 'cost', name: '投入进度', color: '#1d4ed8' }, { key: 'target', name: '目标达成', color: '#059669' }]} /></Section>
        <Section title="机构达成">
          <Table size="small" rowKey="org" dataSource={exec.byOrg} pagination={{ pageSize: 6, hideOnSinglePage: true, size: 'small' }}
            columns={[
              { title: '机构', dataIndex: 'org' },
              { title: `目标${exec.targetUnit === '元' ? '（万元）' : ''}`, align: 'right', render: (_v, r) => (exec.targetUnit === '元' ? (r.target / 10000).toFixed(0) : r.target) },
              { title: `达成${exec.targetUnit === '元' ? '（万元）' : ''}`, align: 'right', render: (_v, r) => (exec.targetUnit === '元' ? (r.actual / 10000).toFixed(0) : r.actual) },
              { title: '达成率', width: 150, render: (_v, r) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={r.target ? r.actual / r.target : 0} mark={exec.timeRate} color="#059669" /></div><span style={{ width: 46, textAlign: 'right', fontSize: 12 }}>{pct(r.target ? r.actual / r.target : 0, 0)}</span></Flex> },
              { title: '应兑（元）', align: 'right', render: (_v, r) => <Money v={r.cost} /> },
            ]} />
        </Section>
      </div>
      {live && <Section title="临界人员（距下一档差距最小）">
        <Table size="small" rowKey="agentCode" dataSource={exec.nearMiss} pagination={false}
          columns={[
            { title: '工号', dataIndex: 'agentCode', width: 120 }, { title: '姓名', dataIndex: 'name', width: 100 }, { title: '机构', dataIndex: 'org' },
            { title: `当前${exec.targetLabel}`, align: 'right', render: (_v, r) => `${r.value.toLocaleString()} ${exec.targetUnit}` },
            { title: '距下一档', align: 'right', render: (_v, r) => <Typography.Text type="warning">{r.gap.toLocaleString()} {exec.targetUnit}</Typography.Text> },
            { title: '下一档', dataIndex: 'next', width: 90 },
          ]} />
      </Section>}
    </>
  );

  const periods = periodsOf(s, rt);
  const docOfPeriod = (label: string) => settleDocs.find((x) => x.payload.period === label && (isBusy(x) || x.status === 'approved'));
  const settleDocs = docs.filter((d) => d.type === 'settle');
  const settleTab = (
    <>
      <Section title={`兑现期次（${rt.kind === 'ledger' ? '按实际发生金额结算' : SETTLE_CYCLE_NAME[settleCycle(s)]}）`} extra={<span className="muted">兑现按期次顺序办理，前一期兑现单审批通过后方可生成后一期</span>}>
        <Table size="small" rowKey="label" dataSource={periods} pagination={false} locale={{ emptyText: rt.terminate ? '方案已终止，无待兑现期次' : '方案期间确定后生成兑现期次' }}
          columns={[
            { title: '期次', dataIndex: 'label', width: 140 },
            { title: '统计截止日', dataIndex: 'end', width: 130 },
            { title: '性质', width: 110, render: (_v, p) => (p.final ? '末期（结清）' : '分期') },
            { title: '状态', width: 150, render: (_v, p) => { const d = docOfPeriod(p.label); return rt.settledPeriods.includes(p.label) ? <Tag color="success">已兑现</Tag> : d ? <Tag color="processing">{d.status === 'draft' ? '兑现单待提交' : d.status === 'approved' ? '已审定待推送' : d.status === 'approving' ? '兑现审批中' : d.status === 'rejected' ? '兑现单已退回' : '兑现单已撤回'}</Tag> : due.some((x) => x.label === p.label) ? <Tag color="warning">待发起</Tag> : <Tag>未到期</Tag>; } },
            { title: '兑现单', width: 150, render: (_v, p) => <DocLink doc={docOfPeriod(p.label)} /> },
            { title: '应兑金额（元）', align: 'right', width: 130, render: (_v, p) => <Money v={docOfPeriod(p.label)?.amount} /> },
            { title: '实发金额（元）', align: 'right', width: 130, render: (_v, p) => { const d = docOfPeriod(p.label); return <Money v={d ? settlePay(d) : undefined} />; } },
            { title: '操作', render: (_v, p) => { const x = due.find((q) => q.label === p.label); return x ? (x.blocked ? <span className="muted">{x.blocked}</span> : own && can('settle.create') && <a onClick={() => doSettle(p.label)}>生成兑现单</a>) : null; } },
          ]} />
      </Section>
      <Section title="预提记录">
        <Table size="small" rowKey="id" dataSource={docs.filter((d) => d.type === 'accrual')} pagination={{ pageSize: 6, hideOnSinglePage: true }} locale={{ emptyText: '暂无预提记录' }}
          columns={[
            { title: '预提单', width: 150, render: (_v, d) => <DocLink doc={d} /> },
            { title: '预提月份', width: 110, render: (_v, d) => d.payload.month },
            { title: '依据', width: 90, render: (_v, d) => d.payload.accrual?.find((l) => l.schemeId === s.id)?.basis },
            { title: '系统计算（元）', align: 'right', render: (_v, d) => <Money v={d.payload.accrual?.find((l) => l.schemeId === s.id)?.calc} /> },
            { title: '预提金额（元）', align: 'right', render: (_v, d) => <Money v={d.payload.accrual?.find((l) => l.schemeId === s.id)?.final} /> },
            { title: 'SAP 凭证', width: 170, render: (_v, d) => d.payload.voucher ?? '—' },
            { title: '状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
          ]} />
      </Section>
      <Section title="追回冲销">{docTable(docs.filter((d) => d.type === 'clawback'), '暂无追回冲销')}</Section>
    </>
  );

  const em = evalDoc?.payload.metrics;
  const evalTab = !evalDoc ? (
    <Empty style={{ padding: 40 }} description={['settled', 'terminated'].includes(s.status) ? `方案已${s.status === 'settled' ? '结清' : '终止'}，尚未开展评价` : '方案结清或终止后开展评价'}>
      {['settled', 'terminated'].includes(s.status) && own && can('eval.create') && <Button type="primary" onClick={doEval}>发起方案评价</Button>}
    </Empty>
  ) : (
    <Section title={<Space>方案评价<DocStatusTag status={evalDoc.status} /></Space>} extra={<DocLink doc={evalDoc} />}>
      {em && <div className="kpi-grid">
        <Kpi label="评价等级" value={evalDoc.payload.rating ?? '—'} />
        <Kpi label="预算执行率" value={pct(em.budgetRate)} hint={`实际投入（已兑现净额）${wan(em.cost)} / 现行预算 ${wan(em.estimate)}`} />
        <Kpi label={`${em.targetLabel}达成率`} value={pct(em.targetRate)} />
        <Kpi label={roiText(em).label} value={roiText(em).value} hint={`${em.outputLabel} ${em.outputUnit === '元' ? wan(em.output) : `${em.output.toLocaleString()} ${em.outputUnit}`}；${roiText(em).bench}`} />
        <Kpi label="达标人数" value={em.reach.toLocaleString()} unit="人" hint={`参与 ${em.people.toLocaleString()} 人`} />
      </div>}
      <Descriptions size="small" column={1} items={[{ key: 'c', label: '评价结论', children: evalDoc.payload.conclusion || '—' }, { key: 's', label: '改进建议', children: evalDoc.payload.suggestion || '—' }]} />
    </Section>
  );

  const atts = [...(m?.attachments ?? []), ...docs.flatMap((d) => d.attachments), ...(s.source?.attachments ?? []).map((a) => ({ name: a.name, kind: '发文附件', by: '', at: '' }))];
  const docsTab = (
    <>
      <Section title="版本记录" extra={versions.length > 1 ? <Button size="small" onClick={() => setCmp([versions[versions.length - 2].version, versions[versions.length - 1].version])}>版本对比</Button> : <span className="muted">方案变更审批通过后生成新版本，可与旧版本逐项对比</span>}>
        <Table size="small" rowKey="version" dataSource={[...rt.versions].reverse()} pagination={false} locale={{ emptyText: '立项审批通过后生成版本记录' }}
          columns={[
            { title: '版本', width: 170, render: (_v, v) => { const st = versionState(rt, v.version, today); return <span>v{v.version}<Tag color={st === '当前生效' ? 'green' : st === '已批准待生效' ? 'gold' : 'default'} style={{ marginInlineStart: 6 }}>{st}</Tag></span>; } },
            { title: '生效日期', width: 130, dataIndex: 'effective' },
            { title: '说明', dataIndex: 'note' },
            { title: '审批单据', width: 150, render: (_v, v) => <DocLink doc={lc.docs.find((d) => d.id === v.docId)} /> },
            { title: '测算基数（元）', width: 130, align: 'right', render: (_v, v) => <Money v={v.base} /> },
            { title: '配置', width: 110, render: (_v, v) => { const snap = versionScheme(schemes, s, rt, v.version); return v.version === s.version ? <a onClick={() => nav(`/schemes/${s.id}/review`)}>查看</a> : snap ? <a onClick={() => nav(`/schemes/${snap.id}/review`)}>查看快照</a> : '—'; } },
            { title: '对比', width: 130, render: (_v, v) => { const prev = versions.filter((x) => x.version < v.version).pop(); return prev ? <a onClick={() => setCmp([prev.version, v.version])}>与 v{prev.version} 对比</a> : <span className="muted">首个版本</span>; } },
          ]} />
      </Section>
      <Section title={`全部单据（${docs.length}）`}>{docTable(docs)}</Section>
      <Section title={`附件档案（${atts.length}）`}>
        <Table size="small" rowKey={(a) => a.name + a.at} dataSource={atts} pagination={false} locale={{ emptyText: '暂无附件' }}
          columns={[{ title: '文件名', dataIndex: 'name' }, { title: '类别', dataIndex: 'kind', width: 120 }, { title: '上传人', dataIndex: 'by', width: 220 }, { title: '上传时间', dataIndex: 'at', width: 160 }]} />
      </Section>
    </>
  );

  return (
    <div>
      <div className="archive-top">
        <Flex align="center" gap={12} wrap style={{ marginBottom: 8 }}>
          {m && <Button size="small" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={() => nav(`/plans/${m.id}`)}>返回主方案</Button>}
          <Breadcrumb items={[{ title: <a onClick={() => nav('/plans')}>方案中心</a> }, ...(m ? [{ title: <a onClick={() => nav(`/plans/${m.id}`)}>{m.name}</a> }] : []), { title: s.basic.name }]} />
        </Flex>
        <Flex justify="space-between" align="flex-start" gap={16} wrap>
          <div>
            <Space size={10}><Typography.Title level={4} style={{ margin: 0 }}>{s.basic.name}</Typography.Title><SchemeStatusTag status={s.status} /></Space>
            <div className="muted" style={{ marginTop: 2 }}>{s.code && !s.code.startsWith('（') ? `${s.code}　` : ''}v{s.version}　{orgAndChannel}｜{s.basic.periodStart} 至 {s.basic.periodEnd}</div>
          </div>
          <Space wrap>
            {canEditDraft && rt.kind === 'rule' && <Button type="primary" onClick={() => nav(`/schemes/${s.id}/basic`)}>继续配置</Button>}
            {canEditDraft && m && <Button onClick={() => nav(`/plans/${m.id}?submit=${s.id}`)}>提交立项</Button>}
            {live && ready && own && can('settle.create') && <Button type="primary" onClick={() => doSettle(ready.label)}>发起兑现（{ready.label}）</Button>}
            {live && own && can('plan.change') && rt.kind === 'rule' && !rt.terminate && (draftChange ? <><Button onClick={() => nav(`/schemes/${draftChange.id}/basic`)}>{draftChange.status === 'draft' ? '打开变更草稿' : '查看变更审批版本'}</Button>{draftChange.status === 'draft' && <Button danger onClick={dropChange}>放弃变更</Button>}</> : <Button onClick={() => setChgOpen(true)}>方案变更</Button>)}
            {canAdjust && own && can('budget.adjust') && <Button onClick={() => { adjForm.resetFields(); setAdjOpen(true); }}>预算调整</Button>}
            {live && own && can('plan.change') && !rt.terminate && <Button danger onClick={() => { termForm.resetFields(); termForm.setFieldsValue({ kind: '全部终止', date: dayjs(termFrom), keep: terminateFloor(lc, s, rt, termFrom) }); setTermOpen(true); }}>方案终止</Button>}
            {['settled', 'terminated'].includes(s.status) && !evalDoc && own && can('eval.create') && <Button type="primary" onClick={doEval}>发起方案评价</Button>}
            {s.status === 'evaluated' && rt.kind === 'rule' && own && can('eval.create') && !lc.templates.some((t) => t.fromSchemeId === s.id) && <Button onClick={() => nav(`/scheme-library?tab=candidate&scheme=${encodeURIComponent(s.id)}`)}>查看入库资格</Button>}
            {rt.kind === 'rule' && !canEditDraft && enterConfig(lc, user, s) && <Button onClick={() => nav(`/schemes/${s.id}/review`)}>查看配置</Button>}
            {canCopy && s.status !== 'draft' && <Button onClick={() => nav(`/schemes/new?copy=${s.id}`)}>复制新建</Button>}
          </Space>
        </Flex>
        <div style={{ margin: '14px 0 4px', maxWidth: 980 }}><LifeSteps status={s.status} /></div>
        <Tabs activeKey={tab} onChange={(k) => setSp(k === 'overview' ? {} : { tab: k }, { replace: true })} style={{ marginBottom: -1 }} items={[
          { key: 'overview', label: '概览' }, { key: 'rules', label: rt.kind === 'ledger' ? '登记内容' : '方案规则' }, { key: 'budget', label: '预算' }, { key: 'exec', label: '执行监控' },
          { key: 'settle', label: '预提与兑现' }, { key: 'eval', label: '评价' }, { key: 'docs', label: `版本、单据与附件（${docs.length}）` },
        ]} />
      </div>
      <div className="page" style={{ paddingTop: 16 }}>
        {{ overview, rules, budget, exec: execTab, settle: settleTab, eval: evalTab, docs: docsTab }[tab] ?? overview}
      </div>

      <Modal title="预算调整" open={adjOpen} okText="提交审批" cancelText="取消" onCancel={() => setAdjOpen(false)} onOk={doAdjust} width={560}>
        <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
          { key: 'p', label: '预算池', children: poolName(pool) },
          { key: 'a', label: '预算池可用余额', children: `${yuan(pool ? balanceOf(lc, pool.id).available : null)} 元` },
          { key: 'e', label: '现行预算', children: `${yuan(rt.estimate)} 元${pendBudget ? `（变更后预算 ${yuan(rt.targetBudget)} 元）` : ''}` },
          { key: 'o', label: '当前占用 / 已兑现', children: `${yuan(rt.occupied)} 元 / ${yuan(rt.settled)} 元` },
          { key: 'd', label: '可调减上限', children: `${yuan(adjustDownRoom(lc, rt))} 元（未兑现占用${hold ? ` − 在办兑现 ${yuan(hold)} 元` : ''}）` },
        ]} />
        {adjBusy && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title={`该方案已有在办预算调整单 ${adjBusy.no}，同一方案只允许一张在办预算调整单，请先办结或作废。`} />}
        <Form form={adjForm} layout="vertical" initialValues={{ kind: '追加' }}>
          <Form.Item name="kind" label="调整类型" rules={[{ required: true }]}><Radio.Group options={[{ value: '追加', label: '追加（从预算池可用余额增加占用）' }, { value: '调减', label: '调减（释放未兑现占用）' }]} /></Form.Item>
          <Form.Item name="amount" label="调整金额（元）" rules={[{ required: true, message: '请填写调整金额' }]}><InputNumber style={{ width: '100%' }} min={0.01} precision={2} /></Form.Item>
          <Form.Item name="reason" label="调整原因" rules={[{ required: true, whitespace: true, message: '请填写调整原因' }]}><Input.TextArea rows={3} maxLength={300} showCount /></Form.Item>
        </Form>
      </Modal>

      <Modal title="方案终止" open={termOpen} okText="提交审批" cancelText="取消" onCancel={() => setTermOpen(false)} onOk={doTerm} width={560}>
        <Alert type="info" showIcon style={{ marginBottom: 12 }} title={`当前占用 ${yuan(rt.occupied)} 元，已兑现 ${yuan(rt.settled)} 元，未兑现占用 ${yuan(rt.occupied - rt.settled)} 元。终止审批通过后释放未兑现占用（部分终止保留终止结算金额），预提余额即时冲回；待提交、已退回的兑现单、变更单、预算调整单自动作废。审批中或已审定待推送的兑现单、审批中的变更单与预算调整单须先办结或撤回。`} />
        <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
          { key: 'a', label: '全部终止', children: '自终止日起不再兑现，未兑现的预算占用全额释放回预算池。' },
          { key: 'p', label: '部分终止', children: '终止日前已发生的业绩按“终止结算”兑现一次，保留金额用于终止结算，其余占用释放。' },
          { key: 'f', label: '办理流程', children: `终止单须上传终止说明，经${lc.settings.flows.terminate.map((n) => n.name).join('、')}通过后生效；终止后方案进入待评价。` },
        ]} />
        <Form form={termForm} layout="vertical">
          <Form.Item name="kind" label="终止类型" rules={[{ required: true }]}><Radio.Group options={[{ value: '全部终止', label: '全部终止（不再兑现）' }, { value: '部分终止', label: '部分终止（终止日前的业绩按终止结算兑现）' }]} /></Form.Item>
          <Form.Item name="date" label="终止日期" extra={`须在方案期间内且不早于发起日期：${termFrom} 至 ${s.basic.periodEnd ?? ''}`} rules={[{ required: true, message: '请选择终止日期' }]}><DatePicker style={{ width: '100%' }} allowClear={false} disabledDate={(d) => { const x = d.format('YYYY-MM-DD'); return x < termFrom || (!!s.basic.periodEnd && x > s.basic.periodEnd); }} onChange={(d) => d && termForm.setFieldValue('keep', terminateFloor(lc, s, rt, d.format('YYYY-MM-DD')))} /></Form.Item>
          <Form.Item noStyle shouldUpdate>{() => termForm.getFieldValue('kind') === '部分终止' && <Form.Item name="keep" label="保留金额（元）" extra={`用于终止结算的预算占用，其余释放回预算池。下限 ${yuan(terminateFloor(lc, s, rt, termForm.getFieldValue('date')?.format('YYYY-MM-DD') ?? termFrom))} 元（截至终止日应兑未兑），上限 ${yuan(rt.occupied - rt.settled)} 元（未兑现占用）`} rules={[{ required: true, message: '请填写保留金额' }]}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>}</Form.Item>
          <Form.Item name="reason" label="终止原因" rules={[{ required: true, whitespace: true, message: '请填写终止原因' }]}><Input.TextArea rows={3} maxLength={300} showCount /></Form.Item>
        </Form>
      </Modal>

      <Modal title="方案变更" open={chgOpen} okText="进入变更" cancelText="取消" onCancel={() => setChgOpen(false)} onOk={() => { setChgOpen(false); nav(`/schemes/${s.id}/review`); }} width={600}>
        <Descriptions size="small" column={1} items={[
          { key: 'v', label: '当前版本', children: `v${curVer}，自 ${versionAt(rt, today)?.effective ?? s.basic.periodStart ?? '—'} 起生效` },
          { key: 's', label: '适用情形', children: '投入方向、投入强度、兑现条件、奖励形式等规则内容调整。' },
          { key: 'f', label: '办理流程', children: `在配置页生成变更草稿 v${s.version + 1} 并修改规则，填写变更原因与生效日期后提交变更单；审批通过前仍按当前版本执行。` },
          { key: 'e', label: '生效规则', children: '变更只向后生效：统计期止日在生效日期之前的期次仍按旧版本计算，已兑现的期次不重算；旧版本完整保留，可逐项对比。' },
          { key: 'b', label: '预算', children: '变更单可登记变更后预算；现行预算须另行办理预算调整单（追加或调减）后才随之变化。只调整预算金额、不改规则的，直接办理预算调整。' },
          { key: 'a', label: '预提', children: '变更生效后，预提金额在下次月度预提时按新版本重估。' },
        ]} />
      </Modal>

      <VersionCompare open={!!cmp} onClose={() => setCmp(null)} scheme={s} rt={rt} pair={cmp ?? undefined} />

    </div>
  );
}

const Delta = ({ v }: { v?: number }) => (v ? <span style={{ fontVariantNumeric: 'tabular-nums', color: v > 0 ? '#111827' : '#dc2626' }}>{v > 0 ? '+' : '−'}{yuan(Math.abs(v))}</span> : <span style={{ color: '#c0c4cc' }}>—</span>);
