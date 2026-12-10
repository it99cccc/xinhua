/** 预警闭环：预警事项清单与处置、处置记录、预警规则 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Descriptions, Divider, Drawer, Empty, Flex, Form, Input, InputNumber, Modal, Segmented, Select, Space, Table, Tag, Timeline, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DocLink, DocStatusTag } from '@/components/lc';
import { balanceOf, canOperate, costAt, dayNum, yuan } from '@/utils/lc';
import { busyDocs } from '@/utils/engine';
import { ackAlert, alertRules, canHandle, raiseBudget, timelineOf, toCsv, type AlertState, type AlertView } from '@/utils/monitor';
import { userOf } from '@/mock/users';
import { STATE_COLOR, download } from './SchemeBoard';

const LevelTag = ({ level }: { level: 'high' | 'mid' }) => <Tag color={level === 'high' ? 'red' : 'orange'} style={{ marginInlineEnd: 0 }}>{level === 'high' ? '高' : '中'}</Tag>;
const StateTag = ({ state }: { state: AlertState }) => <Tag color={STATE_COLOR[state]} style={{ marginInlineEnd: 0 }}>{state}</Tag>;
const manual = (v: AlertView) => v.rec.actions.length + v.docs.filter((d) => !v.rec.actions.some((a) => a.docId === d.id)).length;

/** 预警对象：子方案打开执行看板，预算池、单据进入各自页面 */
function ObjectLink({ v, onScheme }: { v: AlertView; onScheme: (id: string) => void }) {
  const nav = useNavigate();
  const r = v.rec;
  if (r.schemeId) return <a onClick={() => onScheme(r.schemeId!)}>{r.object}</a>;
  if (r.poolId) return <a onClick={() => nav(`/budget/pools/${r.poolId}`)}>{r.object}</a>;
  if (r.docId) return <a onClick={() => nav(`/docs/${r.docId}`)}>{r.object}</a>;
  return <span>{r.object}</span>;
}

/* ---------- 预警事项 ---------- */
export function AlertList({ views, onOpen, onScheme }: { views: AlertView[]; onOpen: (recId: string) => void; onScheme: (id: string) => void }) {
  const { today } = useLC();
  const [state, setState] = useState<'open' | AlertState>('open');
  const [kind, setKind] = useState<string>();
  const count = (s: AlertState) => views.filter((v) => v.state === s).length;
  const rows = views.filter((v) => (state === 'open' ? v.state !== '已解除' : v.state === state) && (!kind || v.rec.kind === kind));
  return (
    <>
      <Flex gap={12} align="center" wrap style={{ marginBottom: 12 }}>
        <Segmented value={state} onChange={(v) => setState(v as typeof state)} options={[{ value: 'open', label: `未解除（${count('待处置') + count('处置中')}）` }, { value: '待处置', label: `待处置（${count('待处置')}）` }, { value: '处置中', label: `处置中（${count('处置中')}）` }, { value: '已解除', label: `已解除（${count('已解除')}）` }]} />
        <Select aria-label="预警类别" allowClear placeholder="全部类别" style={{ width: 130 }} value={kind} onChange={setKind} options={[...new Set(views.map((v) => v.rec.kind))].map((k) => ({ value: k, label: k }))} />
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>预警触发后通知责任人与财务；已有处置说明或后续单据的记为处置中；条件不再满足时系统自动解除。</Typography.Text>
      </Flex>
      <Table<AlertView> size="middle" rowKey={(v) => v.rec.id} dataSource={rows} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: <Empty description="当前条件下没有预警" /> }}
        columns={[
          { title: '级别', width: 60, render: (_v, v) => <LevelTag level={v.rec.level} /> },
          { title: '预警事项', width: 200, render: (_v, v) => <div><b>{v.rec.title}</b><div className="muted">{v.rec.kind}类</div></div> },
          { title: '预警对象', render: (_v, v) => <ObjectLink v={v} onScheme={onScheme} /> },
          { title: '触发值 / 阈值', width: 270, render: (_v, v) => (v.live ? <div>{v.live.value}<div className="muted">阈值：{v.live.threshold}</div></div> : <span>{v.rec.desc}</span>) },
          { title: '首次触发', width: 112, render: (_v, v) => <div>{v.rec.firstAt.slice(0, 10)}<div className="muted">{v.rec.closedAt ? `${v.rec.closedAt.slice(0, 10)} 解除` : `已持续 ${Math.max(0, dayNum(today) - dayNum(v.rec.firstAt))} 天`}</div></div> },
          { title: '责任人', width: 78, render: (_v, v) => userOf(v.rec.owner)?.name ?? '未分派' },
          { title: '状态', width: 90, render: (_v, v) => <div><StateTag state={v.state} />{manual(v) > 0 && <div className="muted">处置 {manual(v)} 条</div>}</div> },
          { title: '操作', width: 64, render: (_v, v) => <a onClick={() => onOpen(v.rec.id)}>{v.state === '已解除' ? '查看' : '处置'}</a> },
        ]} />
    </>
  );
}

/* ---------- 预警处置 ---------- */
export function HandleDrawer({ view, onClose, onScheme }: { view?: AlertView; onClose: () => void; onScheme: (id: string) => void }) {
  const nav = useNavigate();
  const { lc, user, can, today } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const [note, setNote] = useState('');
  const [adjOpen, setAdjOpen] = useState(false);
  const [form] = Form.useForm<{ amount: number; reason: string }>();
  if (!view) return <Drawer open={false} onClose={onClose} />;
  const r = view.rec;
  const saved = !r.id.startsWith('tmp-');
  const able = saved && view.state !== '已解除' && canHandle(user, r);
  const s = schemes.find((x) => x.id === r.schemeId);
  const rt = lc.runtimes.find((x) => x.schemeId === r.schemeId);
  const own = !!s && canOperate(user, s.basic.orgId, s.basic.channel);
  const live = !!s && ['approved', 'running', 'settling'].includes(s.status);
  const full = s && rt && rt.kind === 'rule' && s.basic.periodEnd ? costAt(s, rt, s.basic.periodEnd) : 0;
  const gap = rt ? Math.max(0, full - rt.occupied) : 0;
  const pending = rt && rt.targetBudget != null && rt.estimate != null && rt.targetBudget > rt.estimate ? rt.targetBudget - rt.estimate : 0;
  const pool = rt?.poolId ? balanceOf(lc, rt.poolId) : undefined;
  const adjBusy = r.schemeId ? busyDocs(lc, r.schemeId, 'adjust')[0] : undefined;
  const items = timelineOf(lc, view);

  const ack = () => { if (act((c) => { ackAlert(c, r.id, note); return true; }, '已记录处置说明')) setNote(''); };
  const openAdjust = () => {
    form.setFieldsValue({ amount: pending || Math.ceil(gap / 10000) * 10000 || undefined, reason: pending ? `变更单已批准变更后预算 ${yuan(rt!.targetBudget)} 元，办理预算追加 ${yuan(pending)} 元。` : `按当前进度全期应兑预计 ${yuan(full)} 元，超出预算占用 ${yuan(gap)} 元，申请追加预算。` });
    setAdjOpen(true);
  };
  const doAdjust = async () => {
    const v = await form.validateFields();
    if (act((c) => raiseBudget(c, r.id, v.amount, v.reason), '预算调整单已提交，已记入处置记录')) setAdjOpen(false);
  };
  const follow: { key: string; label: string; show: boolean; danger?: boolean; primary?: boolean; go: () => void }[] = [
    { key: 'adjust', label: '发起预算追加', show: ['overBudget', 'costAhead'].includes(r.rule) && live && own && can('budget.adjust') && !adjBusy, primary: true, go: openAdjust },
    { key: 'change', label: '发起方案变更', show: ['overBudget', 'costAhead', 'targetLag'].includes(r.rule) && live && own && can('plan.change') && rt?.kind === 'rule' && !rt.terminate, go: () => nav(`/schemes/${r.schemeId}/review`) },
    { key: 'term', label: '发起方案终止', show: ['overBudget', 'costAhead', 'targetLag'].includes(r.rule) && live && own && can('plan.change') && !rt?.terminate, danger: true, go: () => nav(`/archive/${r.schemeId}`) },
    { key: 'eval', label: '发起方案评价', show: r.rule === 'evalDue' && own && can('eval.create'), primary: true, go: () => nav(`/archive/${r.schemeId}?tab=eval`) },
    { key: 'settle', label: '发起兑现', show: r.rule === 'settleDue' && own && can('settle.create'), primary: true, go: () => nav(`/archive/${r.schemeId}?tab=settle`) },
    { key: 'pool', label: '查看预算池', show: r.rule === 'poolLow', go: () => nav(`/budget/pools/${r.poolId}`) },
    { key: 'doc', label: '查看单据', show: r.rule === 'approvalSlow', go: () => nav(`/docs/${r.docId}`) },
  ].filter((x) => x.show);

  return (
    <Drawer open onClose={onClose} size="large" destroyOnHidden title={<Space size={8}><LevelTag level={r.level} /><span>{r.title}</span><StateTag state={view.state} /></Space>}>
      <Descriptions size="small" column={1} bordered style={{ marginBottom: 16 }} styles={{ label: { width: 110 } }} items={[
        { key: 'o', label: '预警对象', children: <ObjectLink v={view} onScheme={onScheme} /> },
        { key: 'v', label: view.live ? '当前触发值' : '触发值', children: view.live ? view.live.value : r.desc },
        ...(view.live ? [{ key: 't', label: '阈值', children: view.live.threshold }] : []),
        { key: 'f', label: '首次触发', children: `${r.firstAt}${r.closedAt ? `　${r.closedAt} 解除` : `　已持续 ${Math.max(0, dayNum(today) - dayNum(r.firstAt))} 天`}` },
        { key: 'u', label: '责任人', children: userOf(r.owner) ? `${userOf(r.owner)!.name}（${userOf(r.owner)!.dept}）` : '未分派' },
        { key: 'n', label: '已通知', children: r.notified.map((id) => userOf(id)?.name).filter(Boolean).join('、') || '未找到可接收通知的在岗人员' },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 0 }}>处置记录</Typography.Title>
      <Timeline style={{ marginTop: 12 }} items={items.map((x) => ({
        color: x.kind === '触发预警' ? 'red' : x.kind === '预警解除' ? 'green' : 'blue',
        content: <div><b>{x.kind}</b>　{x.who}{x.doc && <span>　<DocLink doc={x.doc} />　<DocStatusTag status={x.doc.status} /></span>}<div>{x.note}</div><div className="muted">{x.time}</div></div>,
      }))} />
      {able ? <>
        <Divider style={{ margin: '4px 0 12px' }} />
        <Typography.Title level={5} style={{ marginTop: 0 }}>处置</Typography.Title>
        <Input.TextArea aria-label="处置说明" rows={3} maxLength={300} showCount value={note} onChange={(e) => setNote(e.target.value)} placeholder="填写原因分析与处置安排，如：已核实原因、后续跟踪节点、拟采取的措施" />
        <Flex justify="space-between" align="center" wrap gap={8} style={{ marginTop: 28 }}>
          <Button type={follow.some((x) => x.primary) ? 'default' : 'primary'} onClick={ack} disabled={!note.trim()}>标记已知悉</Button>
          <Space wrap>{follow.map((x) => <Button key={x.key} type={x.primary ? 'primary' : 'default'} danger={x.danger} onClick={x.go}>{x.label}</Button>)}</Space>
        </Flex>
        {adjBusy && ['overBudget', 'costAhead'].includes(r.rule) && <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}>预算调整单 {adjBusy.no} 正在办理中，审批通过后按新的预算占用重新判断，预警条件不再满足时自动解除。</Typography.Paragraph>}
        {follow.some((x) => ['change', 'term', 'eval', 'settle'].includes(x.key)) && <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}>方案变更、终止、评价、兑现在方案配置与方案档案中办理；提交的单据自动关联到本预警的处置记录。</Typography.Paragraph>}
      </> : view.state !== '已解除' && <Alert type="info" showIcon title={saved ? '本预警由责任人及对应机构的办理岗位处置，当前登录身份仅可查看。' : '预警刚刚触发，登记完成后即可处置。'} action={follow.filter((x) => ['pool', 'doc'].includes(x.key)).map((x) => <Button key={x.key} size="small" onClick={x.go}>{x.label}</Button>)} />}

      <Modal open={adjOpen} title="发起预算追加" okText="提交预算调整单" cancelText="取消" onOk={doAdjust} onCancel={() => setAdjOpen(false)} destroyOnHidden>
        <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
          { key: 'a', label: '子方案', children: s?.basic.name },
          { key: 'b', label: '现行预算 / 预算占用', children: `${yuan(rt?.estimate)} 元 / ${yuan(rt?.occupied)} 元` },
          { key: 'c', label: '全期预计应兑', children: `${yuan(full)} 元${gap > 0 ? `，超出预算占用 ${yuan(gap)} 元` : ''}` },
          { key: 'd', label: '预算池可用余额', children: `${yuan(pool?.available)} 元` },
        ]} />
        <Form form={form} layout="vertical">
          <Form.Item name="amount" label="追加金额（元）" rules={[{ required: true, message: '请填写追加金额' }]}><InputNumber style={{ width: '100%' }} min={1} step={10000} /></Form.Item>
          <Form.Item name="reason" label="追加原因" rules={[{ required: true, whitespace: true, message: '请填写追加原因' }]}><Input.TextArea rows={3} maxLength={300} /></Form.Item>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>提交后生成预算调整单并进入审批，审批通过后增加方案的预算占用。</Typography.Text>
      </Modal>
    </Drawer>
  );
}

/* ---------- 处置记录 ---------- */
export function AlertLog({ views, onOpen }: { views: AlertView[]; onOpen: (recId: string) => void }) {
  const { lc } = useLC();
  const [scope, setScope] = useState<'all' | 'manual'>('manual');
  const rows = useMemo(() => views.flatMap((v) => timelineOf(lc, v).map((x, i) => ({ ...x, v, key: `${v.rec.id}-${i}` }))).sort((a, b) => b.time.localeCompare(a.time)), [views, lc]);
  const shown = rows.filter((x) => scope === 'all' || x.who !== '系统');
  const exportLog = () => download('预警处置记录.csv', toCsv(['时间', '预警事项', '预警对象', '动作', '说明', '办理人', '关联单据'], shown.map((x) => [x.time, x.v.rec.title, x.v.rec.object, x.kind, x.note, x.who, x.doc?.no ?? ''])));
  return (
    <>
      <Flex gap={12} align="center" justify="space-between" wrap style={{ marginBottom: 12 }}>
        <Segmented value={scope} onChange={(v) => setScope(v as typeof scope)} options={[{ value: 'manual', label: `处置动作（${rows.filter((x) => x.who !== '系统').length}）` }, { value: 'all', label: `全部留痕（${rows.length}）` }]} />
        <Button icon={<DownloadOutlined />} disabled={!shown.length} onClick={exportLog}>导出</Button>
      </Flex>
      <Table size="middle" rowKey="key" dataSource={shown} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '暂无处置记录' }}
        columns={[
          { title: '时间', width: 150, dataIndex: 'time' },
          { title: '预警事项', width: 230, render: (_v, x) => <div><a onClick={() => onOpen(x.v.rec.id)}>{x.v.rec.title}</a><div className="muted">{x.v.rec.object}</div></div> },
          { title: '动作', width: 130, render: (_v, x) => <Tag color={x.kind === '触发预警' ? 'red' : x.kind === '预警解除' ? 'green' : 'blue'} style={{ marginInlineEnd: 0 }}>{x.kind}</Tag> },
          { title: '说明', render: (_v, x) => x.note },
          { title: '办理人', width: 110, render: (_v, x) => x.who.split('（')[0] },
          { title: '关联单据', width: 140, render: (_v, x) => (x.doc ? <DocLink doc={x.doc} /> : '—') },
        ]} />
    </>
  );
}

/* ---------- 预警规则 ---------- */
export function RuleList({ views }: { views: AlertView[] }) {
  const nav = useNavigate();
  const { lc, can } = useLC();
  const rules = alertRules(lc.settings.alert);
  const n = (id: string) => views.filter((v) => v.rec.rule === id && v.state !== '已解除').length;
  return (
    <>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} title="预警随执行数据每日更新（T+1）自动判断。新触发的预警通知责任人与财务，并在处置前持续列示；带阈值的规则由系统管理员统一维护，对全部方案生效。"
        action={can('sys.manage') ? <Button size="small" type="primary" onClick={() => nav('/system?tab=ctrl')}>修改阈值</Button> : undefined} />
      <Table size="middle" rowKey="id" dataSource={rules} pagination={false}
        columns={[
          { title: '预警规则', width: 200, render: (_v, r) => <b>{r.name}</b> },
          { title: '类别', width: 60, dataIndex: 'kind' },
          { title: '级别', width: 64, render: (_v, r) => <LevelTag level={r.level} /> },
          { title: '监控对象', width: 86, dataIndex: 'object' },
          { title: '判断口径', dataIndex: 'cond' },
          { title: '阈值', width: 160, render: (_v, r) => <span>{r.threshold}{r.adjustable && <span className="muted">　可调</span>}</span> },
          { title: '通知对象', width: 170, dataIndex: 'notify' },
          { title: '状态', width: 80, render: (_v, r) => <Tag color={r.enabled ? 'success' : 'default'} style={{ marginInlineEnd: 0 }}>{r.enabled ? '启用' : '未启用'}</Tag> },
          { title: '未解除（项）', width: 100, align: 'right', render: (_v, r) => (r.enabled ? n(r.id) : '—') },
        ]} />
      {!can('sys.manage') && <Typography.Text type="secondary" style={{ fontSize: 12 }}>阈值在“系统管理—管控参数”中维护，由系统管理员修改。</Typography.Text>}
    </>
  );
}
