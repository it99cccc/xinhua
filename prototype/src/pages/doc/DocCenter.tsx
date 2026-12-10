/**
 * 审批中心：九类单据统一的待办、已办与查询入口。
 *  - 待我审批：审批要点直接显示在列表中，可勾选后批量通过；展开一行可看审批轨迹
 *  - 我发起的：审批中的单据可催办
 *  - 转办、加签、退回至指定环节在单据页“更多办理”中
 */
import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { App, Button, Checkbox, DatePicker, Flex, Input, Modal, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useAct, useLC } from '@/store/lifecycle';
import { PageHeader } from '@/components/common';
import { DocStatusTag, DocTypeTag, FlowTrack, Kpi, Money } from '@/components/lc';
import { DOC_NAME, DOC_STATUS } from '@/utils/lc';
import { handledDoc, seeDoc } from '@/utils/guard';
import { batchApprove, keyPoints, urge, waitDays } from '@/utils/approval';
import { orgName } from '@/mock/library';
import { userOf } from '@/mock/users';
import type { Doc, DocType } from '@/types/lifecycle';

export default function DocCenter() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, today } = useLC();
  const act = useAct();
  const { modal } = App.useApp();
  const [type, setType] = useState<DocType>();
  const status = (sp.get('status') || undefined) as Doc['status'] | undefined;
  const handledMonth = sp.get('handledMonth') || undefined;
  const setFilter = (key: string, value?: string) => {
    const next = new URLSearchParams(sp);
    if (value) next.set(key, value); else next.delete(key);
    setSp(next, { replace: true });
  };
  const [org, setOrg] = useState<string>();
  const [kw, setKw] = useState('');
  const [lateOnly, setLateOnly] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [comment, setComment] = useState('');
  const limit = lc.settings.alert.approvalDays;
  const late = (d: Doc) => { const w = waitDays(d, today); return w != null && w > limit; };
  const todo = lc.docs.filter((d) => d.status === 'approving' && d.steps.find((s) => s.status === 'current')?.userId === user.id);
  const mine = lc.docs.filter((d) => d.createdBy === user.id);
  const done = lc.docs.filter((d) => handledDoc(user, d));
  const all = lc.docs.filter((d) => seeDoc(lc, user, d));
  const tab = sp.get('tab') ?? (todo.length || !mine.length ? 'todo' : 'mine');
  const src = { todo, mine, done, all }[tab] ?? todo;
  const list = src.filter((d) => (!type || d.type === type) && (tab === 'todo' || !status || d.status === status) && (tab !== 'done' || !handledMonth || handledDoc(user, d, handledMonth)) && (!org || d.orgId === org) && (!lateOnly || late(d)) && (!kw || d.title.includes(kw) || d.no.includes(kw)));
  const orgs = [...new Set(src.map((d) => d.orgId))];
  const mineOpen = mine.filter((d) => d.status === 'approving');
  const doneThisMonth = done.filter((d) => handledDoc(user, d, today.slice(0, 7))).length;
  const go = (k: string, filters: Record<string, string> = {}) => {
    setPicked([]); setLateOnly(false); setType(undefined); setOrg(undefined); setKw('');
    setSp({ tab: k, ...filters }, { replace: true });
  };
  const selectedDocs = tab === 'todo' ? list.filter((d) => picked.includes(d.id)) : [];
  useEffect(() => {
    if (selectedDocs.length < picked.length) setPicked(selectedDocs.map((d) => d.id));
  }, [picked, selectedDocs]);

  const runBatch = () => {
    if (!selectedDocs.length) return;
    const result = act((c) => batchApprove(c, selectedDocs.map((d) => d.id), comment));
    if (!result) return;
    setBatchOpen(false); setComment(''); setPicked([]);
    if (result.failed.length) modal.warning({ title: `已通过 ${result.done} 张，${result.failed.length} 张未能通过`, okText: '确定',
      content: <div>{result.failed.map((x) => <div key={x.no}>{x.no}：{x.reason}</div>)}</div> });
    else modal.success({ title: `已通过 ${result.done} 张单据`, okText: '确定' });
  };

  return (
    <div className="page">
      <PageHeader title="审批中心" desc="立项、变更、预算调整、额度下拨、预提、兑现、追回冲销、终止、评价九类单据统一办理；审批通过后由系统自动完成预算、状态与接口联动。" />
      <div className="kpi-grid" style={{ marginBottom: 12 }}>
        <Kpi label="待我审批" value={todo.length} unit="张" hint={todo.length ? `合计 ${todo.reduce((a, d) => a + d.amount, 0).toLocaleString()} 元` : '暂无待办'} color="#1d4ed8" onClick={() => go('todo')} />
        <Kpi label="其中已超时" value={todo.filter(late).length} unit="张" hint={`当前环节停留超过 ${limit} 天`} color={todo.some(late) ? '#dc2626' : undefined} onClick={() => { go('todo'); setLateOnly(true); }} />
        <Kpi label="我发起的在审单据" value={mineOpen.length} unit="张" hint={mineOpen.some(late) ? `${mineOpen.filter(late).length} 张停留超时，可催办` : '均在时限内'} onClick={() => go('mine', { status: 'approving' })} />
        <Kpi label="本月已办理" value={doneThisMonth} unit="张" hint="通过与退回合计" onClick={() => go('done', { handledMonth: today.slice(0, 7) })} />
      </div>
      <Tabs activeKey={tab} onChange={go} items={[
        { key: 'todo', label: `待我审批（${todo.length}）` }, { key: 'mine', label: `我发起的（${mine.length}）` }, { key: 'done', label: `我已办理（${done.length}）` }, { key: 'all', label: `全部单据（${all.length}）` },
      ]} />
      <Flex gap={12} wrap align="center" style={{ marginBottom: 12 }}>
        <Input.Search allowClear placeholder="单据编号或标题" style={{ width: 240 }} value={kw} onChange={(e) => setKw(e.target.value)} />
        <Select allowClear placeholder="单据类型" style={{ width: 140 }} value={type} onChange={setType} options={(Object.keys(DOC_NAME) as DocType[]).map((k) => ({ value: k, label: DOC_NAME[k] }))} />
        <Select allowClear placeholder="机构" style={{ width: 150 }} value={org} onChange={setOrg} options={orgs.map((id) => ({ value: id, label: orgName(id) }))} />
        {tab !== 'todo' && <Select allowClear placeholder="单据状态" style={{ width: 130 }} value={status} onChange={(v) => setFilter('status', v)} options={(Object.keys(DOC_STATUS) as Doc['status'][]).map((k) => ({ value: k, label: DOC_STATUS[k].text }))} />}
        {tab === 'done' && <DatePicker picker="month" aria-label="办理月份" placeholder="办理月份" value={handledMonth ? dayjs(handledMonth) : null} onChange={(v) => setFilter('handledMonth', v?.format('YYYY-MM'))} />}
        <Checkbox checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)}>只看停留超时</Checkbox>
        {tab === 'todo' && <Space style={{ marginLeft: 'auto' }}>
          {selectedDocs.length > 0 && <Typography.Text type="secondary">已选 {selectedDocs.length} 张，合计 {selectedDocs.reduce((a, d) => a + d.amount, 0).toLocaleString()} 元</Typography.Text>}
          <Button type="primary" disabled={!selectedDocs.length} onClick={() => setBatchOpen(true)}>批量通过</Button>
        </Space>}
      </Flex>
      <Table size="middle" rowKey="id" dataSource={list} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: tab === 'todo' ? '暂无待审批单据' : '暂无单据' }}
        rowSelection={tab === 'todo' ? { selectedRowKeys: selectedDocs.map((d) => d.id), onChange: (keys) => setPicked(keys as string[]) } : undefined}
        expandable={{ expandedRowRender: (d) => <div style={{ maxWidth: 720 }}><FlowTrack doc={d} /></div>, rowExpandable: (d) => d.steps.length > 0 || !!d.history?.length }}
        columns={[
          { title: '单据编号', width: 130, render: (_v, d) => <a onClick={() => nav(`/docs/${d.id}`)}>{d.no}</a> },
          { title: '类型', width: 90, render: (_v, d) => <DocTypeTag type={d.type} /> },
          { title: '标题与审批要点', render: (_v, d) => <div><a onClick={() => nav(`/docs/${d.id}`)} style={{ color: 'inherit' }}>{d.title}</a><div className="muted" style={{ fontSize: 12.5 }}>{keyPoints(d, lc).join('　·　')}</div></div> },
          { title: '金额（元）', width: 120, align: 'right', render: (_v, d) => <Money v={d.amount} /> },
          { title: '发起', width: 170, render: (_v, d) => <div>{userOf(d.createdBy)?.name} · {orgName(d.orgId)}<div className="muted" style={{ fontSize: 12.5 }}>{(d.submittedAt ?? d.createdAt).slice(0, 16)}</div></div> },
          { title: '当前环节', width: 180, render: (_v, d) => { const c = d.steps.find((s) => s.status === 'current'); const w = waitDays(d, today); return c ? <span>{c.name}（{userOf(c.userId)?.name}）{w != null && <div className="muted" style={{ fontSize: 12.5 }}>已停留 {w} 天{late(d) && <Tag color="error" style={{ marginLeft: 6 }}>超时</Tag>}</div>}</span> : '—'; } },
          { title: '状态', width: 80, render: (_v, d) => <DocStatusTag status={d.status} /> },
          { title: '操作', width: 100, render: (_v, d) => <Space size={10}>
            <a onClick={() => nav(`/docs/${d.id}`)}>{tab === 'todo' ? '办理' : '查看'}</a>
            {d.status === 'approving' && d.createdBy === user.id && <a onClick={() => act((c) => { urge(c, d.id); return true; }, '已催办当前环节办理人')}>催办</a>}
          </Space> },
        ]} />
      <Modal title={`批量通过 ${selectedDocs.length} 张单据`} open={batchOpen} okButtonProps={{ disabled: !selectedDocs.length }} okText="通过" cancelText="取消" onCancel={() => setBatchOpen(false)} onOk={runBatch}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>逐张按单张通过的规则办理；末环节通过时按当时预算余额重新校验，不满足的单据保留在待办中并说明原因。</Typography.Paragraph>
        {selectedDocs.map((d) => <div key={d.id}>{d.no} · {d.title}</div>)}
        <Input.TextArea aria-label="审批意见" rows={3} maxLength={300} showCount placeholder="审批意见（选填），写入每张单据" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Modal>
    </div>
  );
}
