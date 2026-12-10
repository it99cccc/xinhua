/**
 * 参数中心：折比、费率、阈值等业务参数按公司级、机构级、方案级三级管理并配有效期；
 * 修改即生成新版本，可查历史、可登记未来生效；数据中台同步的通用费率参数只读。
 * 预算科目与财务科目、成本中心的对照由财务维护、财务审核，审核通过后生效。
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { Alert, App, Badge, Button, DatePicker, Descriptions, Drawer, Empty, Flex, Form, Input, Modal, Segmented, Select, Space, Table, Tabs, Tag, Timeline, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { PageHeader, SchemeStatusTag } from '@/components/common';
import { SchemeLink } from '@/components/lc';
import { flatOrgs, indicatorDimensions, libParams, orgName } from '@/mock/library';
import { LibParamTable } from '@/components/LibParamTable';
import { CHANNELS } from '@/utils/labels';
import { branchOf } from '@/utils/lc';
import { hasPerm } from '@/utils/guard';
import {
  PARAM_CATEGORIES, addParam, adminOf, canAddParam, canEditParam, canMaintainSubject, canReviewSubject, cancelPendingParam, currentVersion, missingSubjects, paramCategory, paramMatchRule,
  paramSchemes, paramVersions, pendingVersion, reviewSubjectChange, reviseParam, schemeParams, submitSubjectChange, syncTime, syncedDetail, userText, versionState, type VersionState,
} from '@/utils/libadmin';
import type { SubjectChange, SubjectRow } from '@/types/admin';
import type { ParamItem } from '@/types/lifecycle';

const LEVEL_COLOR: Record<string, string> = { 公司级: 'blue', 机构级: 'cyan', 方案级: 'purple' };
const STATE_COLOR: Record<VersionState, string> = { 当前生效: 'success', 待生效: 'processing', 已失效: 'default', 已撤销: 'default' };
const CAT_COLOR: Record<string, string> = { 折比: 'geekblue', 费率: 'gold', 阈值: 'volcano', 其他: 'default' };
const LEVEL_ORDER = ['公司级', '机构级', '方案级'];
const fmt = (d: dayjs.Dayjs) => d.format('YYYY-MM-DD');

export default function Params() {
  const [sp, setSp] = useSearchParams();
  const { lc, user, today, visible } = useLC();
  const act = useAct();
  const { modal } = App.useApp();
  const [level, setLevel] = useState('全部');
  const [cat, setCat] = useState<string>();
  const [source, setSource] = useState<string>();
  const [kw, setKw] = useState('');
  const [sel, setSel] = useState<string>();
  const [revise, setRevise] = useState<ParamItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [subjectEdit, setSubjectEdit] = useState<{ kind: SubjectChange['kind']; row?: SubjectRow; subject?: string } | null>(null);
  const [review, setReview] = useState<SubjectChange | null>(null);
  const [form] = Form.useForm(); const [addForm] = Form.useForm(); const [subForm] = Form.useForm(); const [revForm] = Form.useForm();

  const admin = adminOf(lc);
  const params = lc.settings.params;
  const usage = useMemo(() => new Map(params.map((p) => [p.id, paramSchemes(p, visible)])), [params, visible]);
  const inScheme = useMemo(() => schemeParams(visible), [visible]);
  const list = params.filter((p) => (level === '全部' || p.level === level) && (!cat || paramCategory(p) === cat) && (!source || p.source === source) && (!kw || `${p.id}${p.name}${p.scope}${p.owner}`.includes(kw.trim())))
    .sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) || PARAM_CATEGORIES.indexOf(paramCategory(a)) - PARAM_CATEGORIES.indexOf(paramCategory(b)) || a.id.localeCompare(b.id));
  const schemeList = inScheme.filter((x) => (!cat || x.category === cat) && (!kw || `${x.scheme.basic.name}${x.indicator}${x.label}`.includes(kw.trim())));
  const p = params.find((x) => x.id === sel);
  const expiring = params.filter((x) => { const c = currentVersion(lc, x, today); return x.source === '本系统维护' && c.state === '当前生效' && !pendingVersion(lc, x, today) && dayjs(c.to).diff(dayjs(today), 'day') <= 45; });
  const missing = missingSubjects(lc);
  const pendingSubject = admin.subjectChanges.filter((x) => x.status === '待审核');
  const maintain = canMaintainSubject(lc, user);
  const tab = sp.get('tab') ?? 'p';
  const products = indicatorDimensions.find((d) => d.code === 'P-06')?.values ?? [];
  const admin_ = hasPerm(lc, user, 'lib.manage');

  const openRevise = (x: ParamItem) => { const c = currentVersion(lc, x, today); form.setFieldsValue({ value: c.value, range: [dayjs(today), dayjs(c.to < today ? today : c.to)], note: '' }); setRevise(x); };
  const saveRevise = async () => {
    const v = await form.validateFields();
    const from = fmt(v.range[0]);
    if (act((c) => reviseParam(c, revise!.id, { value: v.value, from, to: fmt(v.range[1]), note: v.note }), from === today ? '新版本已生效，此后发起的测算与兑现按新值取数' : `新版本已登记，${from} 起生效`) != null) setRevise(null);
  };
  const saveAdd = async () => {
    const v = await addForm.validateFields();
    if (act((c) => addParam(c, { name: v.name, category: v.category, level: v.level, orgId: v.orgId, channel: v.channel, value: v.value, from: fmt(v.range[0]), to: fmt(v.range[1]), note: v.note }), '参数已新增')) { setAdding(false); addForm.resetFields(); }
  };
  const openSubject = (kind: SubjectChange['kind'], row?: SubjectRow, subject?: string) => { subForm.setFieldsValue({ subject: row?.subject ?? subject ?? '', account: row?.account ?? '', costCenter: row?.costCenter ?? '', note: '' }); setSubjectEdit({ kind, row, subject }); };
  const saveSubject = async () => {
    const v = await subForm.validateFields();
    if (act((c) => submitSubjectChange(c, { kind: subjectEdit!.kind, subject: v.subject, account: v.account, costCenter: v.costCenter, note: v.note }), '变更已提交，待财务审核后生效')) setSubjectEdit(null);
  };
  const doReview = async (pass: boolean) => {
    const v = await revForm.validateFields();
    if (!pass && !v.reply?.trim()) { revForm.setFields([{ name: 'reply', errors: ['退回须填写审核意见'] }]); return; }
    act((c) => reviewSubjectChange(c, review!.id, pass, v.reply ?? ''), pass ? '审核通过，对照已生效' : '已退回');
    setReview(null);
  };
  const changeText = (x: SubjectChange) => (x.kind === '删除' ? `删除对照：${x.before?.account} / ${x.before?.costCenter}` : x.kind === '新增' ? `${x.after?.account} / ${x.after?.costCenter}` : `${x.before?.account} / ${x.before?.costCenter} → ${x.after?.account} / ${x.after?.costCenter}`);

  return (
    <div className="page">
      <PageHeader title="参数中心" desc="折比、费率、阈值等业务参数按公司级、机构级、方案级三级管理并配有效期，方案按适用范围取值；报备费用率、佣金率、考核价值率等通用费率从数据中台同步，本系统只读。"
        extra={tab === 'p' ? canAddParam(lc, user) && <Button type="primary" onClick={() => { addForm.setFieldsValue({ level: user.orgId === 'HQ' ? '公司级' : '机构级', orgId: user.orgId === 'HQ' ? undefined : branchOf(user.orgId), channel: user.channel, category: '阈值', range: [dayjs(today), dayjs(`${today.slice(0, 4)}-12-31`)] }); setAdding(true); }}>新增参数</Button>
          : tab === 's' && maintain && <Button type="primary" onClick={() => openSubject('新增')}>新增对照</Button>} />
      <Tabs activeKey={tab} onChange={(k) => setSp(k === 'p' ? {} : { tab: k }, { replace: true })} items={[
        { key: 'p', label: `业务参数（${params.length}）`, children: <>
          {expiring.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`${expiring.length} 个参数将在 45 天内到期且未登记后续版本：${expiring.map((x) => `${x.name}（${x.scope}，${currentVersion(lc, x, today).to} 到期）`).slice(0, 3).join('；')}${expiring.length > 3 ? ' 等' : ''}`} description="到期后在期方案将取不到参数值，请维护部门在到期前修订并登记下一期版本。" />}
          <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
            <Segmented value={level} onChange={(v) => setLevel(String(v))} options={['全部', ...LEVEL_ORDER].map((x) => ({ value: x, label: x === '全部' ? `全部（${params.length}）` : x === '方案级' ? `方案级（${inScheme.length}）` : `${x}（${params.filter((y) => y.level === x).length}）` }))} />
            <Select allowClear placeholder="全部类别" style={{ width: 120 }} value={cat} onChange={setCat} options={PARAM_CATEGORIES.map((x) => ({ value: x, label: x }))} />
            {level !== '方案级' && <Select allowClear placeholder="全部来源" style={{ width: 150 }} value={source} onChange={setSource} options={['本系统维护', '数据中台同步'].map((x) => ({ value: x, label: x }))} />}
            <Input prefix={<SearchOutlined />} allowClear placeholder={level === '方案级' ? '方案、指标、参数' : '编码、名称、适用范围、维护部门'} style={{ width: 260 }} value={kw} onChange={(e) => setKw(e.target.value)} />
          </Flex>
          {level === '方案级' ? <>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>方案级参数是某一方案特有的阈值与折算比例，在方案配置的指标中设置，随方案审批生效；调整须办理方案变更，不在本页修改。</Typography.Paragraph>
            <Table size="middle" rowKey="key" dataSource={schemeList} pagination={{ pageSize: 12, showSizeChanger: false }} locale={{ emptyText: '您的数据范围内暂无方案级参数' }}
              columns={[
                { title: '子方案', render: (_v, x) => <SchemeLink s={x.scheme} /> },
                { title: '机构', width: 120, render: (_v, x) => orgName(x.scheme.basic.orgId) },
                { title: '指标', dataIndex: 'indicator', width: 200 },
                { title: '参数', dataIndex: 'label', width: 260 },
                { title: '类别', width: 70, render: (_v, x) => <Tag color={CAT_COLOR[x.category]} style={{ marginInlineEnd: 0 }}>{x.category}</Tag> },
                { title: '参数值', width: 110, render: (_v, x) => <b>{x.value}</b> },
                { title: '方案状态', width: 90, render: (_v, x) => <SchemeStatusTag status={x.scheme.status} /> },
              ]} />
          </> : <Table<ParamItem> size="middle" rowKey="id" dataSource={list} pagination={false} locale={{ emptyText: '没有符合条件的参数' }} onRow={(r) => ({ onClick: () => setSel(r.id), style: { cursor: 'pointer' } })}
            columns={[
              { title: '参数编码', dataIndex: 'id', width: 84 },
              { title: '参数名称', dataIndex: 'name', render: (v, r) => <a style={{ display: 'inline-block', minWidth: 168 }} onClick={() => setSel(r.id)}>{v}</a> },
              { title: '类别', width: 70, render: (_v, r) => <Tag color={CAT_COLOR[paramCategory(r)]} style={{ marginInlineEnd: 0 }}>{paramCategory(r)}</Tag> },
              { title: '层级', width: 80, render: (_v, r) => <Tag color={LEVEL_COLOR[r.level]} style={{ marginInlineEnd: 0 }}>{r.level}</Tag> },
              { title: '当前值', width: 130, render: (_v, r) => { const c = currentVersion(lc, r, today); return <span><b>{c.state === '当前生效' ? c.value : '—'}</b><span className="muted">　v{c.v}</span></span>; } },
              { title: '适用范围', dataIndex: 'scope', width: 140 },
              { title: '有效期', width: 196, render: (_v, r) => { const c = currentVersion(lc, r, today); const n = pendingVersion(lc, r, today); return <div><span>{c.from} 至 {c.to}</span>{c.state !== '当前生效' && <Tag color={STATE_COLOR[c.state]} style={{ marginInlineStart: 6, marginInlineEnd: 0 }}>{c.state === '已失效' ? '已过期' : c.state}</Tag>}{n && <div className="muted">{n.from} 起改为 {n.value}</div>}</div>; } },
              { title: '维护部门 / 来源', width: 176, render: (_v, r) => (r.source === '数据中台同步' ? <div><Tag style={{ marginInlineEnd: 0 }}>数据中台同步</Tag><div className="muted">同步于 {syncTime(today)}</div></div> : r.owner) },
              { title: '适用方案', width: 84, align: 'right', render: (_v, r) => usage.get(r.id)?.length || <span className="muted">—</span> },
              { title: '操作', width: 96, render: (_v, r) => <Space size={10} onClick={(e) => e.stopPropagation()}>{canEditParam(lc, user, r) && <a onClick={() => openRevise(r)}>修订</a>}<a onClick={() => setSel(r.id)}>版本</a></Space> },
            ]} />}
        </> },
        { key: 'lib', label: `指标库参数（${libParams.length}）`, children: <LibParamTable /> },
        { key: 's', label: <Badge count={pendingSubject.length} size="small" offset={[8, 0]}>预算科目对照（{lc.settings.subjectMap.length}）</Badge>, children: <>
          {missing.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`${missing.length} 个在用预算科目尚未建立对照`} description={<div>未建立对照的科目，月度预提推送财务系统时带不出核算科目与成本中心。
            <div style={{ marginTop: 6 }}>{missing.map((m) => <div key={m.subject}>{m.subject}<span className="muted">　{m.usedBy}</span>{maintain && !pendingSubject.some((x) => x.subject === m.subject) && <a style={{ marginLeft: 10 }} onClick={() => openSubject('新增', undefined, m.subject)}>建立对照</a>}{pendingSubject.some((x) => x.subject === m.subject) && <Tag color="processing" style={{ marginLeft: 10 }}>待审核</Tag>}</div>)}</div></div>} />}
          <Table size="middle" rowKey="subject" dataSource={lc.settings.subjectMap} pagination={false}
            columns={[
              { title: '预算科目', dataIndex: 'subject' },
              { title: '财务科目（SAP 核算科目）', dataIndex: 'account' },
              { title: '成本中心', dataIndex: 'costCenter' },
              { title: '在用预算池', width: 110, align: 'right', render: (_v, r) => lc.pools.filter((x) => x.subject === r.subject).length || <span className="muted">—</span> },
              ...(maintain ? [{ title: '操作', width: 110, render: (_v: unknown, r: SubjectRow) => (pendingSubject.some((x) => x.subject === r.subject) ? <Tag color="processing" style={{ marginInlineEnd: 0 }}>变更待审核</Tag> : <Space size={10}><a onClick={() => openSubject('修改', r)}>修改</a><a onClick={() => openSubject('删除', r)}>删除</a></Space>) }] : []),
            ]} />
          <Typography.Title level={5} style={{ marginTop: 20 }}>变更记录</Typography.Title>
          <Table<SubjectChange> size="small" rowKey="id" dataSource={admin.subjectChanges} pagination={admin.subjectChanges.length > 8 ? { pageSize: 8, showSizeChanger: false } : false} locale={{ emptyText: '暂无变更' }}
            columns={[
              { title: '提交时间', dataIndex: 'at', width: 140 },
              { title: '变更', width: 60, dataIndex: 'kind' },
              { title: '预算科目', dataIndex: 'subject', width: 220 },
              { title: '内容', render: (_v, x) => <div>{changeText(x)}<div className="muted">{x.note}</div></div> },
              { title: '提交人', width: 170, render: (_v, x) => userText(x.by) },
              { title: '审核', width: 210, render: (_v, x) => (x.reviewer ? <div>{userText(x.reviewer)}<div className="muted">{x.reviewedAt}{x.reply ? `　${x.reply}` : ''}</div></div> : '—') },
              { title: '状态', width: 100, render: (_v, x) => (x.status === '待审核' && canReviewSubject(user, x) ? <a onClick={() => { revForm.resetFields(); setReview(x); }}>审核</a> : <Tag color={x.status === '已生效' ? 'success' : x.status === '待审核' ? 'processing' : 'default'} style={{ marginInlineEnd: 0 }}>{x.status}</Tag>) },
            ]} />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>对照表由总公司财务岗位维护，变更须经另一名财务岗位审核后生效；生效后的预提推送按新对照带出核算科目与成本中心，已推送的凭证不受影响。</Typography.Paragraph>
        </> },
      ]} />

      <Drawer open={!!p} onClose={() => setSel(undefined)} size="large" destroyOnHidden title={p && <span>{p.name}　<Typography.Text type="secondary" style={{ fontWeight: 400 }}>{p.id}</Typography.Text></span>}
        extra={p && canEditParam(lc, user, p) && <Button type="primary" onClick={() => openRevise(p)}>修订</Button>}>
        {p && (() => {
          const cur = currentVersion(lc, p, today); const vs = [...paramVersions(lc, p)].sort((a, b) => b.v - a.v); const used = usage.get(p.id) ?? [];
          return <>
            <Descriptions size="small" column={2} bordered items={[
              { label: '层级', children: <Tag color={LEVEL_COLOR[p.level]}>{p.level}</Tag> },
              { label: '类别', children: paramCategory(p) },
              { label: '当前值', children: <span><b>{cur.state === '当前生效' ? cur.value : '—'}</b>　v{cur.v}　<Tag color={STATE_COLOR[cur.state]} style={{ marginInlineEnd: 0 }}>{cur.state === '已失效' ? '已过期' : cur.state}</Tag></span> },
              { label: '有效期', children: `${cur.from} 至 ${cur.to}` },
              { label: '适用范围', children: p.scope },
              { label: '维护部门', children: p.owner },
              { label: '来源', span: 2, children: p.source === '数据中台同步' ? `数据中台同步，最近同步 ${syncTime(today)}；本系统只读，取值以数据中台为准` : '本系统维护；修改即生成新版本，已发生期间的取值不追溯调整' },
            ]} />
            {p.source === '数据中台同步' ? <>
              <Typography.Title level={5} style={{ marginTop: 16 }}>同步明细（按产品）</Typography.Title>
              <Table size="small" rowKey="product" pagination={false} dataSource={syncedDetail(p, products)} columns={[{ title: '产品', dataIndex: 'product' }, { title: p.name, dataIndex: 'value', width: 160, align: 'right' }, { title: '同步时间', width: 170, render: () => syncTime(today) }]} />
              <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>列示前 {Math.min(12, products.length - 1)} 个产品。同步情况见系统管理的接口监控。</Typography.Paragraph>
            </> : <>
              <Typography.Title level={5} style={{ marginTop: 16 }}>版本记录（{vs.length}）</Typography.Title>
              <Timeline style={{ marginTop: 8 }} items={vs.map((v) => { const st = versionState(v, today); return { color: st === '当前生效' ? 'green' : st === '待生效' ? 'blue' : 'gray', content: <div>
                <b>v{v.v}　{v.value}</b>　<Tag color={STATE_COLOR[st]}>{st}</Tag>{v.from} 至 {v.to}
                {st === '待生效' && canEditParam(lc, user, p) && <a style={{ marginLeft: 10 }} onClick={() => modal.confirm({ title: '撤销待生效版本', content: `撤销后 v${v.v}（${v.value}）不再生效。${v.prevTo ? '上一版本恢复原定的截止日期。' : '可在修订时登记新的生效版本。'}`, okText: '撤销', cancelText: '取消', onOk: () => { act((c) => cancelPendingParam(c, p.id), '已撤销'); } })}>撤销</a>}
                <div className="muted">{v.by}　{v.at}{v.note ? `　${v.note}` : ''}</div>
              </div> }; })} />
            </>}
            <Typography.Title level={5} style={{ marginTop: 8 }}>适用方案（{used.length}）</Typography.Title>
            {used.length ? <Table size="small" rowKey="id" dataSource={used} pagination={used.length > 6 ? { pageSize: 6, showSizeChanger: false } : false} columns={[
              { title: '子方案', render: (_v, s) => <SchemeLink s={s} /> },
              { title: '机构', width: 120, render: (_v, s) => orgName(s.basic.orgId) },
              { title: '方案期间', width: 190, render: (_v, s) => `${s.basic.periodStart ?? '—'} 至 ${s.basic.periodEnd ?? '—'}` },
              { title: '状态', width: 90, render: (_v, s) => <SchemeStatusTag status={s.status} /> },
            ]} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="您的数据范围内暂无适用的方案" />}
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>列示{paramMatchRule(p)}（按您的数据范围）。</Typography.Paragraph>
          </>;
        })()}
      </Drawer>

      <Modal title="修订参数" open={!!revise} okText="保存为新版本" cancelText="取消" onCancel={() => setRevise(null)} onOk={saveRevise} destroyOnHidden>
        <Form form={form} layout="vertical">
          <Form.Item label="参数"><Input disabled value={revise ? `${revise.name}（${revise.level}，${revise.scope}）` : ''} /></Form.Item>
          <Form.Item name="value" label="参数值" rules={[{ required: true, whitespace: true, message: '请填写参数值' }]}><Input /></Form.Item>
          <Form.Item name="range" label="有效期" rules={[{ required: true, message: '请选择有效期' }]} extra="生效日期为当日的立即生效；晚于当日的登记为待生效版本，到期自动接替现行版本。生效日期不得早于当日。"><DatePicker.RangePicker style={{ width: '100%' }} disabledDate={(d) => fmt(d) < today} /></Form.Item>
          <Form.Item name="note" label="调整原因" rules={[{ required: true, whitespace: true, message: '请填写调整原因' }]}><Input.TextArea rows={2} maxLength={200} showCount placeholder="依据的发文、考核要求或业务原因" /></Form.Item>
        </Form>
      </Modal>
      <Modal title="新增参数" open={adding} okText="保存" cancelText="取消" onCancel={() => setAdding(false)} onOk={saveAdd} destroyOnHidden width={560}>
        <Form form={addForm} layout="vertical">
          <Form.Item name="name" label="参数名称" rules={[{ required: true, whitespace: true, message: '请填写参数名称' }]}><Input maxLength={40} placeholder="如：月度出勤率达标阈值" /></Form.Item>
          <Flex gap={12}>
            <Form.Item name="category" label="类别" rules={[{ required: true }]} style={{ flex: 1 }}><Select options={PARAM_CATEGORIES.map((x) => ({ value: x, label: x }))} /></Form.Item>
            <Form.Item name="level" label="层级" rules={[{ required: true }]} style={{ flex: 1 }}><Select disabled={!admin_} options={['公司级', '机构级'].map((x) => ({ value: x, label: x }))} /></Form.Item>
          </Flex>
          <Flex gap={12}>
            <Form.Item noStyle shouldUpdate={(a, b) => a.level !== b.level}>{({ getFieldValue }) => getFieldValue('level') === '机构级' && <Form.Item name="orgId" label="适用机构" rules={[{ required: true, message: '请选择分公司' }]} style={{ flex: 1 }}><Select showSearch optionFilterProp="label" disabled={!admin_} options={flatOrgs.filter((o) => o.level === '分公司').map((o) => ({ value: o.id, label: o.name }))} /></Form.Item>}</Form.Item>
            <Form.Item name="channel" label="适用渠道" style={{ flex: 1 }}><Select allowClear placeholder="全渠道" disabled={!admin_ && !!user.channel} options={CHANNELS.map((x) => ({ value: x.value, label: x.label }))} /></Form.Item>
          </Flex>
          <Flex gap={12}>
            <Form.Item name="value" label="参数值" rules={[{ required: true, whitespace: true, message: '请填写参数值' }]} style={{ flex: 1 }}><Input placeholder="如 85%、0.5" /></Form.Item>
            <Form.Item name="range" label="有效期" rules={[{ required: true, message: '请选择有效期' }]} style={{ flex: 1.4 }}><DatePicker.RangePicker style={{ width: '100%' }} /></Form.Item>
          </Flex>
          <Form.Item name="note" label="说明"><Input maxLength={100} placeholder="依据的发文或考核要求（选填）" /></Form.Item>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>公司级参数由总公司渠道部门维护，机构级参数由分公司渠道部门维护本机构的版本；方案特有的阈值与折算比例在方案配置中设置。</Typography.Text>
        </Form>
      </Modal>
      <Modal title={`${subjectEdit?.kind ?? ''}预算科目对照`} open={!!subjectEdit} okText="提交审核" cancelText="取消" onCancel={() => setSubjectEdit(null)} onOk={saveSubject} destroyOnHidden>
        <Form form={subForm} layout="vertical">
          <Form.Item name="subject" label="预算科目" rules={[{ required: true, whitespace: true, message: '请填写预算科目' }]} extra={subjectEdit?.kind === '新增' && !subjectEdit.subject ? '填写“科目代码 科目名称”，与预算管理系统一致。' : undefined}><Input disabled={subjectEdit?.kind !== '新增' || !!subjectEdit?.subject} placeholder="如 12600020 外部引进组织发展" /></Form.Item>
          <Form.Item name="account" label="财务科目（SAP 核算科目）" rules={[{ required: subjectEdit?.kind !== '删除', whitespace: true, message: '请填写财务科目' }]}><Input disabled={subjectEdit?.kind === '删除'} placeholder="如 6601260020 组织发展费-外部引进" /></Form.Item>
          <Form.Item name="costCenter" label="成本中心" rules={[{ required: subjectEdit?.kind !== '删除', whitespace: true, message: '请填写成本中心' }]}><Input disabled={subjectEdit?.kind === '删除'} /></Form.Item>
          <Form.Item name="note" label="变更说明" rules={[{ required: true, whitespace: true, message: '请填写变更说明' }]}><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item>
        </Form>
      </Modal>
      <Modal title="审核预算科目对照变更" open={!!review} onCancel={() => setReview(null)} destroyOnHidden footer={<Space><Button onClick={() => setReview(null)}>取消</Button><Button danger onClick={() => doReview(false)}>退回</Button><Button type="primary" onClick={() => doReview(true)}>审核通过</Button></Space>}>
        {review && <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
          { label: '变更', children: `${review.kind}　${review.subject}` },
          { label: '内容', children: changeText(review) },
          { label: '说明', children: review.note },
          { label: '提交人', children: `${userText(review.by)}　${review.at}` },
        ]} />}
        <Form form={revForm} layout="vertical"><Form.Item name="reply" label="审核意见"><Input.TextArea rows={2} maxLength={200} placeholder="退回时必填" /></Form.Item></Form>
      </Modal>
    </div>
  );
}
