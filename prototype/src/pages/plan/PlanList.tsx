/**
 * 方案中心：主方案与子方案清单、归档检索。
 * 主方案对应一份签报，汇总目标与预算，不带方案分类；子方案承载分类、规则、预算占用与兑现，必须归属主方案。
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Cascader, DatePicker, Flex, Form, Input, Modal, Segmented, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { CopyOutlined, PlusOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader, SchemeStatusTag, schemeStatusMeta } from '@/components/common';
import { Kpi, Money } from '@/components/lc';
import { CopyHistory } from '@/components/plan/CopyHistory';
import { createMaster } from '@/utils/engine';
import { ChannelRoutingFields } from '@/components/ChannelRoutingFields';
import { channelRouting, planChannelLabel } from '@/utils/channelRouting';
import { CHANNELS, toOptions } from '@/utils/labels';
import { canOperate, canSeeOrg, inOrg, overlap, pct, roiText, wan } from '@/utils/lc';
import { STATUS_TABS, archiveRows, draftConfigLink, masterRank, statusRank, statusTabOf } from '@/utils/planCenter';
import { periodShort } from '@/utils/fit';
import { isCopySource } from '@/utils/copyScope';
import { categories, orgName, subCategoryLabel } from '@/mock/library';
import type { Scheme } from '@/types/scheme';
import type { Master, Runtime } from '@/types/lifecycle';

type View = 'master' | 'sub' | 'archive';
type Kid = { rt: Runtime; s: Scheme };
const RATINGS = ['优秀', '良好', '一般', '较差'];

export default function PlanList() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, visible } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const view: View = sp.get('view') === 'sub' ? 'sub' : sp.get('view') === 'archive' ? 'archive' : 'master';
  const tab = statusTabOf(sp.get('status'));
  const statusOf = STATUS_TABS.find((t) => t.key === tab)?.of ?? [];
  const [kw, setKw] = useState('');
  const [org, setOrg] = useState<string>();
  const [channel, setChannel] = useState<string>();
  const [cat, setCat] = useState<string[]>();
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [rating, setRating] = useState<string>();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [form] = Form.useForm();
  const selectedChannel = Form.useWatch('channel', form);
  const set = (k: string, v?: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };

  // 工作台快捷入口：?new=1 打开新建主方案，?copy=1 打开复制历史方案
  useEffect(() => {
    if (!can('plan.edit')) return;
    if (sp.get('new')) { setOpen(true); set('new'); }
    if (sp.get('copy')) { setCopyOpen(true); set('copy'); }
  }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const from = range?.[0]?.startOf('month').format('YYYY-MM-DD'), to = range?.[1]?.endOf('month').format('YYYY-MM-DD');
  const inPeriod = (a?: string | null, b?: string | null) => !from || !to || overlap(a, b, from, to);
  const inCat = (s: Scheme) => !cat?.length || (s.basic.category === cat[0] && (!cat[1] || s.basic.subCategory === cat[1]));
  const rtOf = (id: string) => lc.runtimes.find((r) => r.schemeId === id);
  const masterOf = (id: string) => lc.masters.find((m) => m.id === rtOf(id)?.masterId);
  const hit = (s: Scheme, text: string) => !text || s.basic.name.includes(text) || s.code.includes(text) || planChannelLabel(s.basic).includes(text);

  /** 除状态外的筛选条件 */
  const base = (s: Scheme) => (!org || inOrg(org, s.basic.orgId)) && (!channel || s.basic.channel === channel) && inCat(s) && inPeriod(s.basic.periodStart, s.basic.periodEnd);
  const kids = (m: Master): Kid[] => lc.runtimes.filter((r) => r.masterId === m.id).map((r) => ({ rt: r, s: schemes.find((x) => x.id === r.schemeId) })).filter((x): x is Kid => !!x.s && x.s.status !== 'archived' && visible.some((v) => v.id === x.s!.id));
  const masterInScope = (m: Master) => canSeeOrg(user, m.orgId, m.channel) && (!org || inOrg(org, m.orgId)) && (!channel || m.channel === channel) && inPeriod(m.periodStart, m.periodEnd);

  const pool = useMemo(() => visible.filter((s) => base(s) && (hit(s, kw) || !!masterOf(s.id)?.name.includes(kw) || !!masterOf(s.id)?.code.includes(kw))), [visible, lc, kw, org, channel, cat, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  // 默认排序：在期方案在前，草稿在后；同一状态按方案期间由近到远
  const subs = pool.filter((s) => !statusOf.length || statusOf.includes(s.status))
    .map((s, i) => ({ s, i })).sort((a, b) => statusRank(a.s.status) - statusRank(b.s.status) || (b.s.basic.periodStart ?? '').localeCompare(a.s.basic.periodStart ?? '') || a.i - b.i).map((x) => x.s);
  const masters = useMemo(() => lc.masters.filter((m) => {
    const ks = kids(m);
    const seen = canSeeOrg(user, m.orgId, m.channel) || ks.length > 0;
    if (!seen) return false;
    const own = !kw || m.name.includes(kw) || m.code.includes(kw) || planChannelLabel(m).includes(kw);
    const match = ks.filter((k) => base(k.s) && (!statusOf.length || statusOf.includes(k.s.status)) && (own || hit(k.s, kw)));
    if (cat?.length || statusOf.length) return match.length > 0;
    return (own && masterInScope(m)) || match.length > 0;
  }).map((m, i) => ({ m, i, rank: masterRank(kids(m).map((k) => k.s.status)) }))
    // 默认排序：有在期子方案的主方案在前，只有草稿的在后；同一位次按方案期间由近到远
    .sort((a, b) => a.rank - b.rank || (b.m.periodStart ?? '').localeCompare(a.m.periodStart ?? '') || a.i - b.i).map((x) => x.m), [lc, schemes, visible, user, kw, org, channel, cat, from, to, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownKids = (m: Master) => { const own = !kw || m.name.includes(kw) || m.code.includes(kw) || planChannelLabel(m).includes(kw); return kids(m).filter((k) => base(k.s) && (!statusOf.length || statusOf.includes(k.s.status)) && (own || hit(k.s, kw))); };
  const archives = useMemo(() => archiveRows(lc, visible).filter((r) => base(r.s) && (!kw || r.hay.includes(kw)) && (!rating || (rating === '已终止' ? r.s.status === 'terminated' : r.evalDoc?.payload.rating === rating))), [lc, visible, kw, org, channel, cat, from, to, rating]); // eslint-disable-line react-hooks/exhaustive-deps

  const orgs = [...new Set([...lc.masters.map((m) => m.orgId), ...visible.map((s) => s.basic.orgId)])].filter((o) => canSeeOrg(user, o) || visible.some((v) => v.basic.orgId === o));
  const channels = CHANNELS.filter((c) => visible.some((s) => s.basic.channel === c.value) || (view === 'master' && lc.masters.some((m) => m.channel === c.value && canSeeOrg(user, m.orgId, m.channel))));
  const sum = (f: (r: Runtime) => number) => subs.reduce((a, s) => a + f(rtOf(s.id)!), 0);
  const live = subs.filter((s) => ['running', 'settling'].includes(s.status)).length;
  const copyable = (s: Scheme) => can('plan.edit') && isCopySource(s, rtOf(s.id)?.kind);

  const create = async () => {
    const v = await form.validateFields();
    const id = act((c) => createMaster(c, {
      name: v.name.trim(), orgId: user.orgId, channel: v.channel, channelRouting:channelRouting(v.channel,v.businessLine,v.channelConfirmation), periodStart: v.period[0].format('YYYY-MM-DD'), periodEnd: v.period[1].format('YYYY-MM-DD'), goal: v.goal ?? '',
    }), '主方案已创建');
    if (id) { setOpen(false); form.resetFields(); nav(`/plans/${id}`); }
  };

  const subColumns = (nested: boolean) => [
    { title: '子方案', render: (_v: unknown, s: Scheme) => <div><a onClick={() => nav(`/archive/${s.id}`)}><b>{s.basic.name || '（未命名）'}</b></a><div className="muted">{s.code && !s.code.startsWith('（') ? s.code : '编码在提交立项时生成'}　v{s.version}　{rtOf(s.id)?.kind === 'ledger' ? '台账登记型' : '规则配置型'}</div></div> },
    ...(nested ? [] : [{ title: '所属主方案 / 机构', width: 200, render: (_v: unknown, s: Scheme) => { const m = masterOf(s.id); return <div>{m ? <a onClick={() => nav(`/plans/${m.id}`)}>{m.name}</a> : '—'}<div className="muted">{orgName(s.basic.orgId)}</div></div>; } }]),
    { title: '方案分类', width: 150, render: (_v: unknown, s: Scheme) => subCategoryLabel(s.basic.subCategory) },
    { title: '方案期间', width: 190, render: (_v: unknown, s: Scheme) => <span style={{ whiteSpace: 'nowrap' }}>{periodShort(s.basic.periodStart, s.basic.periodEnd)}</span> },
    { title: '状态', width: 84, render: (_v: unknown, s: Scheme) => <SchemeStatusTag status={s.status} /> },
    { title: '现行预算（元）', width: 120, align: 'right' as const, render: (_v: unknown, s: Scheme) => { const rt = rtOf(s.id)!; return <Money v={rt.estimate ?? (rt.reserved || null)} />; } },
    { title: '已兑现（元）', width: 110, align: 'right' as const, render: (_v: unknown, s: Scheme) => <Money v={rtOf(s.id)!.settled || null} /> },
    { title: '操作', width: 142, render: (_v: unknown, s: Scheme) => <Space wrap>{s.status === 'draft' && can('plan.edit') && canOperate(user, s.basic.orgId, s.basic.channel) && <a onClick={() => nav(draftConfigLink(s.id, rtOf(s.id)))}>配置</a>}<a onClick={() => nav(`/archive/${s.id}`)}>档案</a>{copyable(s) && <a onClick={() => nav(`/schemes/new?copy=${s.id}`)}>复制新建</a>}</Space> },
  ];

  return (
    <div className="page">
      <PageHeader title="方案中心" desc="主方案对应一份签报，汇总目标与预算；子方案承载方案分类、规则、预算占用与兑现，是兑现与评价的最小单元。"
        extra={can('plan.edit') && <>
          <Button icon={<CopyOutlined />} onClick={() => setCopyOpen(true)}>复制历史方案</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>新建主方案</Button>
        </>} />

      <Flex gap={12} wrap style={{ marginBottom: 12 }} align="center">
        <Segmented value={view} onChange={(v) => set('view', v === 'master' ? undefined : String(v))} options={[{ value: 'master', label: '主方案—子方案' }, { value: 'sub', label: '子方案清单' }, { value: 'archive', label: '归档检索' }]} />
        <Input.Search allowClear placeholder={view === 'archive' ? '名称、编码、单据编号、附件名或评价结论' : '方案名称、编码或渠道'} style={{ width: view === 'archive' ? 320 : 230 }} onSearch={setKw} onChange={(e) => !e.target.value && setKw('')} />
        <Cascader allowClear changeOnSelect placeholder="方案大类 / 子类" style={{ width: 200 }} value={cat} onChange={(v) => setCat(v as string[] | undefined)} options={categories} />
        <DatePicker.RangePicker picker="month" allowClear placeholder={['期间起', '期间止']} style={{ width: 210 }} value={range} onChange={(v) => setRange(v)} />
        <Select allowClear placeholder="机构" style={{ width: 150 }} value={org} onChange={setOrg} options={orgs.map((o) => ({ value: o, label: orgName(o) }))} />
        <Select allowClear placeholder="渠道" style={{ width: 120 }} value={channel} onChange={setChannel} options={toOptions(channels)} />
        {view === 'archive' && <Select allowClear placeholder="评价等级" style={{ width: 120 }} value={rating} onChange={setRating} options={[...RATINGS, '已终止'].map((x) => ({ value: x, label: x }))} />}
      </Flex>

      {view !== 'archive' && <>
        <div className="kpi-grid">
          <Kpi label="主方案" value={masters.length} unit="个" />
          <Kpi label="子方案" value={subs.length} unit="个" hint={`在期 ${live} 个`} />
          <Kpi label="现行预算合计" value={wan(sum((r) => r.estimate ?? 0))} hint={`审批中预占 ${wan(sum((r) => r.reserved))}`} />
          <Kpi label="预算占用" value={wan(sum((r) => r.occupied))} hint={`已释放 ${wan(sum((r) => r.released))}`} />
          <Kpi label="已兑现（净额）" value={wan(sum((r) => r.settled))} hint={`已预提未兑 ${wan(sum((r) => r.accrued))}`} />
        </div>
        <Tabs activeKey={tab} onChange={(k) => set('status', k === 'all' ? undefined : k)} style={{ marginBottom: 4 }}
          items={STATUS_TABS.map((t) => ({ key: t.key, label: `${t.label}（${t.of.length ? pool.filter((s) => t.of.includes(s.status)).length : pool.length}）` }))} />
      </>}

      {view === 'master' && (
        <Table size="middle" rowKey="id" dataSource={masters} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的主方案' }}
          title={() => <Flex justify="space-between"><span className="muted">点击主方案行进入主方案页；展开可查看其下子方案。在期方案排在前面，仅有草稿的主方案排在后面。{(!!cat?.length || !!statusOf.length) && '仅列出含相应类别或状态子方案的主方案。'}</span><a onClick={() => setExpanded(expanded.length ? [] : masters.map((m) => m.id))}>{expanded.length ? '全部收起' : '全部展开'}</a></Flex>}
          onRow={(m) => ({ onClick: () => nav(`/plans/${m.id}`), style: { cursor: 'pointer' } })}
          expandable={{
            expandedRowKeys: expanded, onExpandedRowsChange: (k) => setExpanded(k as string[]), rowExpandable: (m) => shownKids(m).length > 0,
            expandedRowRender: (m) => <div onClick={(e) => e.stopPropagation()}><Table size="small" rowKey="id" dataSource={shownKids(m).map((k) => k.s)} pagination={false} columns={subColumns(true)} /></div>,
          }}
          columns={[
            { title: '主方案', render: (_v, m) => <div><b>{m.name}</b><div className="muted">{m.code}{m.parentCode ? `　承接 ${m.parentCode}` : ''}</div></div> },
            { title: '制定机构', width: 104, render: (_v, m) => orgName(m.orgId) },
            { title: '渠道', width: 84, render: (_v, m) => planChannelLabel(m) },
            { title: '方案期间', width: 190, render: (_v, m) => <span style={{ whiteSpace: 'nowrap' }}>{periodShort(m.periodStart, m.periodEnd)}</span> },
            { title: '子方案', width: 190, render: (_v, m) => {
              const ks = kids(m); const by = new Map<string, number>(); ks.forEach((k) => by.set(k.s.status, (by.get(k.s.status) ?? 0) + 1));
              return ks.length ? <Space size={4} wrap>{[...by].map(([k, n]) => <Tag key={k} color={schemeStatusMeta[k as Scheme['status']].color} style={{ marginInlineEnd: 0 }}>{schemeStatusMeta[k as Scheme['status']].text} {n}</Tag>)}</Space> : <Typography.Text type="secondary">尚未添加</Typography.Text>;
            } },
            { title: '现行预算（元）', width: 124, align: 'right', render: (_v, m) => <Money v={kids(m).reduce((a, k) => a + (k.rt.estimate ?? 0), 0) || null} /> },
            { title: '已兑现（元）', width: 116, align: 'right', render: (_v, m) => <Money v={kids(m).reduce((a, k) => a + k.rt.settled, 0) || null} /> },
          ]} />
      )}

      {view === 'sub' && <Table size="middle" rowKey="id" dataSource={subs} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的子方案' }} columns={subColumns(false)} />}

      {view === 'archive' && <>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>已评价或已终止的子方案连同立项、变更、兑现、评价等单据与附件一并归档，可按名称、编码、单据编号、附件名或评价结论检索；归档方案可复制新建。共 {archives.length} 个。</Typography.Paragraph>
        <Table size="middle" rowKey={(r) => r.s.id} dataSource={archives} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的归档方案' }}
          columns={[
            { title: '子方案', render: (_v, r) => <div><a onClick={() => nav(`/archive/${r.s.id}`)}><b>{r.s.basic.name}</b></a><div className="muted">{r.s.code}　v{r.s.version}　{masterOf(r.s.id)?.name}</div></div> },
            { title: '分类 / 机构与渠道', width: 160, render: (_v, r) => <div>{subCategoryLabel(r.s.basic.subCategory)}<div className="muted">{orgName(r.s.basic.orgId)}｜{planChannelLabel(r.s.basic)}</div></div> },
            { title: '方案期间 / 归档日期', width: 160, render: (_v, r) => <div>{periodShort(r.s.basic.periodStart, r.s.basic.periodEnd)}<div className="muted">归档 {r.closedAt || '—'}</div></div> },
            { title: '结果', width: 88, render: (_v, r) => (r.s.status === 'terminated' ? <Tag color="red" style={{ marginInlineEnd: 0 }}>{r.rt.terminate?.kind ?? '已终止'}</Tag> : <Tag color="green" style={{ marginInlineEnd: 0 }}>评价 {r.evalDoc?.payload.rating ?? '—'}</Tag>) },
            { title: '实际投入（元）', width: 116, align: 'right', render: (_v, r) => <Money v={r.rt.settled || null} /> },
            { title: '预算执行率', width: 92, align: 'right', render: (_v, r) => (r.evalDoc?.payload.metrics ? pct(r.evalDoc.payload.metrics.budgetRate) : '—') },
            { title: '投产', width: 156, render: (_v, r) => { const m = r.evalDoc?.payload.metrics; return m ? <span style={{ whiteSpace: 'nowrap' }}>{roiText(m).label} {roiText(m).value}</span> : '—'; } },
            { title: '单据 / 附件', width: 84, align: 'right', render: (_v, r) => <a onClick={() => nav(`/archive/${r.s.id}?tab=docs`)}>{r.docs} / {r.atts}</a> },
            { title: '操作', width: 112, render: (_v, r) => <Space><a onClick={() => nav(`/archive/${r.s.id}`)}>档案</a>{copyable(r.s) && <a onClick={() => nav(`/schemes/new?copy=${r.s.id}`)}>复制新建</a>}</Space> },
          ]} />
      </>}

      <CopyHistory open={copyOpen} onClose={() => setCopyOpen(false)} />

      <Modal title="新建主方案" className="plan-create-dialog" open={open} width={640} okText="创建" cancelText="取消" onCancel={() => setOpen(false)} onOk={create} destroyOnHidden>
        <Form form={form} layout="vertical" initialValues={{ channel: user.channel }}>
          <Form.Item name="name" label="主方案名称" rules={[{ required: true, whitespace: true, message: '请填写主方案名称' }]}><Input maxLength={50} showCount placeholder="填写本次方案名称" /></Form.Item>
          <Flex className="plan-create-fields" gap={16}>
            <Form.Item label="制定机构" style={{ flex: 1 }}><Input value={orgName(user.orgId)} disabled /></Form.Item>
            <Form.Item name="channel" label="渠道" style={{ flex: 1 }} rules={[{ required: true, message: '请选择业务渠道' }]}><Select disabled={!!user.channel} onChange={() => form.setFieldValue('channelConfirmation', undefined)} placeholder="选择渠道"  popupMatchSelectWidth={144} options={toOptions(CHANNELS)} /></Form.Item>
            <Form.Item name="period" label="方案期间" style={{ flex: 2 }} rules={[{ required: true, message: '请选择方案期间' }]}><DatePicker.RangePicker style={{ width: '100%' }} /></Form.Item>
          </Flex>
          <ChannelRoutingFields channel={selectedChannel ?? user.channel} />
          <Form.Item name="goal" label="总体目标（选填）"><Input.TextArea rows={2} maxLength={300} showCount /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
