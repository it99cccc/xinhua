/** 系统管理 · 用户与机构：机构树（总公司—分公司—中支）、用户清单、岗位调整与停用（留痕并记审计日志） */
import { useMemo, useState } from 'react';
import { Alert, Card, Flex, Form, Input, Modal, Select, Space, Table, Tag, Tree, Typography } from 'antd';
import { Link } from 'react-router-dom';
import { SearchOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { flatOrgs, orgName, orgTree } from '@/mock/library';
import { ROLE_NAME, inOrg, orgLevel } from '@/utils/lc';
import { pendingAssignments, orgRight, setUserOff, setUserRole, userRows, type UserRow } from '@/utils/sysadmin';
import type { RoleKey } from '@/types/lifecycle';
import type { OrgNode } from '@/types/scheme';

export default function OrgUserTab() {
  const { lc, user } = useLC();
  const act = useAct();
  const [org, setOrg] = useState('HQ');
  const [sub, setSub] = useState(true);
  const [kw, setKw] = useState('');
  const [role, setRole] = useState<RoleKey>();
  const [status, setStatus] = useState<string>();
  const [op, setOp] = useState<{ kind: 'role' | 'off' | 'on'; row: UserRow } | null>(null);
  const [form] = Form.useForm();
  const rows = userRows(lc);
  const pending = op ? pendingAssignments(lc, op.row.user.id) : [];
  const countIn = (id: string) => rows.filter((r) => inOrg(id, r.user.orgId)).length;
  const tree = useMemo(() => { type TN = { key: string; title: React.ReactNode; children?: TN[] }; const walk = (n: OrgNode): TN => ({ key: n.id, title: <span>{n.name}{countIn(n.id) ? <span className="muted">　{countIn(n.id)} 人</span> : null}</span>, children: n.children?.map(walk) }); const [hq, ...rest] = orgTree; return [{ ...walk(hq), children: rest.map(walk) }]; }, [lc.admin]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = rows.filter((r) => (sub ? inOrg(org, r.user.orgId) : r.user.orgId === org) && (!role || r.role === role) && (!status || (status === '停用') === r.off) && (!kw || `${r.name}${r.user.dept}`.includes(kw.trim())));
  const level = (l: string) => flatOrgs.filter((o) => o.level === l).length;
  const submit = async () => {
    const v = await form.validateFields(); const r = op!.row;
    const done = op!.kind === 'role' ? act((c) => { setUserRole(c, r.user.id, v.role, v.note); return true; }, '岗位已调整，已记入审计日志') : act((c) => { setUserOff(c, r.user.id, op!.kind === 'off', v.note); return true; }, op!.kind === 'off' ? '已停用，已记入审计日志' : '已恢复启用');
    if (done) setOp(null);
  };

  return (
    <>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} title="机构与账号授权" description="在这里调整岗位或停用账号。岗位和状态对当前演示系统的访问和新待办分派生效。" />
      <Flex gap={12} align="flex-start">
        <Card size="small" title="机构" style={{ width: 270, flex: 'none' }} extra={<span className="muted">分公司 {level('分公司')}　中支 {level('中支')}</span>}>
          <Tree blockNode defaultExpandedKeys={['HQ', 'HB']} selectedKeys={[org]} onSelect={(k) => k[0] && setOrg(String(k[0]))} treeData={tree} height={520} />
        </Card>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Card size="small" style={{ marginBottom: 12 }}>
            <Flex gap={24} wrap>
              <span><Typography.Text type="secondary">当前机构　</Typography.Text><b>{orgName(org)}</b></span>
              <span><Typography.Text type="secondary">机构层级　</Typography.Text>{orgLevel(org)}</span>
              <span><Typography.Text type="secondary">立项权限　</Typography.Text>{orgRight(orgLevel(org))}</span>
              <span><Typography.Text type="secondary">下辖机构　</Typography.Text>{flatOrgs.filter((o) => o.id !== org && inOrg(org, o.id)).length} 家</span>
              <span><Typography.Text type="secondary">用户　</Typography.Text>{countIn(org)} 人</span>
            </Flex>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '6px 0 0' }}>总公司、分公司、中支可发起立项；四级机构不设立项权，其方案由所属中支或分公司发起。</Typography.Paragraph>
          </Card>
          <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
            <Select style={{ width: 150 }} value={sub ? 'sub' : 'self'} onChange={(v) => setSub(v === 'sub')} options={[{ value: 'sub', label: '本级及下辖机构' }, { value: 'self', label: '仅本级' }]} />
            <Select allowClear placeholder="全部岗位" style={{ width: 160 }} value={role} onChange={setRole} options={(Object.keys(ROLE_NAME) as RoleKey[]).map((r) => ({ value: r, label: ROLE_NAME[r] }))} />
            <Select allowClear placeholder="全部状态" style={{ width: 110 }} value={status} onChange={setStatus} options={['在岗', '停用'].map((x) => ({ value: x, label: x }))} />
            <Input prefix={<SearchOutlined />} allowClear placeholder="姓名、部门" style={{ width: 200 }} value={kw} onChange={(e) => setKw(e.target.value)} />
            <span className="muted">共 {list.length} 人</span>
          </Flex>
          <Table<UserRow> size="middle" tableLayout="fixed" rowKey={(r) => r.user.id} dataSource={list} pagination={list.length > 12 ? { pageSize: 12, showSizeChanger: false } : false} locale={{ emptyText: '该机构范围内没有用户' }}
            columns={[
              { title: '姓名', width: 120, render: (_v, r) => <span>{r.name}{r.user.id === user.id && <Tag style={{ marginLeft: 6 }}>本人</Tag>}</span> },
              { title: '部门', render: (_v, r) => r.user.dept },
              { title: '岗位', width: 140, render: (_v, r) => <span>{ROLE_NAME[r.role]}{r.role !== r.user.role && <Tag color="gold" style={{ marginLeft: 6, marginInlineEnd: 0 }}>已调整</Tag>}</span> },
              { title: '渠道范围', width: 90, render: (_v, r) => r.user.channel ?? '全部渠道' },
              { title: '状态', width: 76, render: (_v, r) => <Tag color={r.off ? 'default' : 'success'} style={{ marginInlineEnd: 0 }}>{r.off ? '停用' : '在岗'}</Tag> },
              { title: '最近变更', width: 170, render: (_v, r) => (r.changed ? <Typography.Text style={{ fontSize: 12.5 }} ellipsis={{ tooltip: r.changed }}>{r.changed}</Typography.Text> : <span className="muted">统一身份认证平台同步</span>) },
              { title: '操作', width: 130, render: (_v, r) => r.user.id !== user.id && <Space size={10}><a onClick={() => { form.setFieldsValue({ role: r.role, note: '' }); setOp({ kind: 'role', row: r }); }}>调整岗位</a><a onClick={() => { form.setFieldsValue({ note: '' }); setOp({ kind: r.off ? 'on' : 'off', row: r }); }}>{r.off ? '启用' : '停用'}</a></Space> },
            ]} />
        </div>
      </Flex>
      <Modal title={op?.kind === 'role' ? '调整岗位' : op?.kind === 'off' ? '停用用户' : '恢复启用'} open={!!op} okText="确定" cancelText="取消" onCancel={() => setOp(null)} okButtonProps={{ disabled: op?.kind === 'role' && pending.length > 0 }} onOk={submit} destroyOnHidden>
        {pending.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }}
          title={`有 ${pending.length} 张单据待此人办理`} description={<>
            {op?.kind === 'off' ? '停用立即收回访问权限，以下审批仍需交接。' : op?.kind === 'on' ? '恢复后可按原分派继续办理。' : '请在调岗前完成或交接对应环节。'}
            <ul style={{ maxHeight: 150, overflowY: 'auto', marginBottom: 0 }}>
              {pending.map(({ doc, steps }) => <li key={doc.id}><Link to={`/docs/${doc.id}`}>{doc.no}</Link> · {steps.map(step => step.name).join('、')}</li>)}
            </ul>
          </>} />}
        <Form form={form} layout="vertical">
          <Form.Item label="用户"><Input disabled value={op ? `${op.row.name}（${op.row.user.dept}）` : ''} /></Form.Item>
          {op?.kind === 'role' && <Form.Item name="role" label="岗位" rules={[{ required: true }]} extra="岗位决定功能权限；数据范围仍按所属机构与渠道确定。"><Select options={(Object.keys(ROLE_NAME) as RoleKey[]).map((r) => ({ value: r, label: ROLE_NAME[r] }))} /></Form.Item>}
          <Form.Item name="note" label={op?.kind === 'role' ? '调整依据' : '原因'} rules={[{ required: true, whitespace: true, message: '请填写' }]}><Input.TextArea rows={2} maxLength={100} showCount placeholder={op?.kind === 'role' ? '如：人事调岗通知文号' : op?.kind === 'off' ? '如：离职、长期休假、账号异常' : '如：休假结束返岗'} /></Form.Item>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>本次操作记入授权审计日志，可在“日志”页签查询。</Typography.Text>
        </Form>
      </Modal>
    </>
  );
}
