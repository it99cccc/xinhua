/** 系统管理 · 角色与权限：角色—权限项矩阵（勾选后统一保存，记授权审计）、各角色的数据范围 */
import { useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Checkbox, Flex, Space, Table, Tag, Typography } from 'antd';
import { useLC, useAct } from '@/store/lifecycle';
import { PERMS } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { ROLE_NAME } from '@/utils/lc';
import { DATA_SCOPE, permDiff, savePerms, userRows } from '@/utils/sysadmin';
import type { RoleKey } from '@/types/lifecycle';

const roles = Object.keys(ROLE_NAME) as RoleKey[];
const groups = [...new Set(PERMS.map((p) => p.group))];

export default function PermTab() {
  const { lc } = useLC();
  const act = useAct();
  const { modal } = App.useApp();
  const saved = lc.settings.perms;
  const key = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  useEffect(() => { setDraft(structuredClone(lc.settings.perms)); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const diff = useMemo(() => permDiff(saved, draft), [saved, draft]);
  const toggle = (r: RoleKey, k: string, on: boolean) => setDraft((d) => ({ ...d, [r]: on ? [...d[r], k] : d[r].filter((x) => x !== k) }));
  const save = () => modal.confirm({ title: '保存角色权限', width: 520, okText: '保存', cancelText: '取消',
    content: <div><ul style={{ paddingLeft: 18, margin: '8px 0' }}>{diff.map((d) => <li key={d}>{d}</li>)}</ul><Typography.Text type="secondary">保存后立即生效：相关岗位的菜单与办理按钮随之调整。授权变更记入审计日志。</Typography.Text></div>,
    onOk: () => { act((c) => savePerms(c, draft), '权限已保存并生效'); } });
  const people = userRows(lc);

  return (
    <>
      <Card size="small" style={{ marginBottom: 12 }} title={<span>功能权限{diff.length > 0 && <Tag color="warning" style={{ marginLeft: 8 }}>有 {diff.length} 项修改未保存</Tag>}</span>}
        extra={<Space><Button disabled={!diff.length} onClick={() => setDraft(structuredClone(saved))}>还原</Button><Button type="primary" disabled={!diff.length} onClick={save}>保存</Button></Space>}>
        <Table size="small" rowKey="key" dataSource={PERMS} pagination={false}
          columns={[
            { title: '功能模块', width: 120, dataIndex: 'group', onCell: (p) => { const first = PERMS.findIndex((x) => x.group === p.group) === PERMS.indexOf(p); return { rowSpan: first ? PERMS.filter((x) => x.group === p.group).length : 0 }; } },
            { title: '权限项', dataIndex: 'name' },
            ...roles.map((r) => ({ title: <div>{ROLE_NAME[r]}<div className="muted" style={{ fontWeight: 400 }}>{draft[r].length} 项</div></div>, width: 128, align: 'center' as const,
              render: (_v: unknown, p: typeof PERMS[number]) => { const on = draft[r].includes(p.key); const changed = on !== saved[r].includes(p.key); return <span style={{ padding: '2px 8px', borderRadius: 4, background: changed ? '#fff7e6' : undefined }}><Checkbox aria-label={`${ROLE_NAME[r]}-${p.name}`} checked={on} disabled={r === 'admin' && p.key === 'sys.manage'} onChange={(e) => toggle(r, p.key, e.target.checked)} /></span>; } })),
          ]} />
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '8px 0 0' }}>共 {groups.length} 个功能模块、{PERMS.length} 个权限项。菜单、页面与办理按钮只对具备权限项的岗位显示；系统管理员的“流程、权限与接口管理”不可取消。</Typography.Paragraph>
      </Card>
      <Card size="small" title="数据范围">
        <Table size="small" rowKey="r" pagination={false} dataSource={roles.map((r) => ({ r }))}
          columns={[
            { title: '角色', width: 150, render: (_v, x) => <b>{ROLE_NAME[x.r]}</b> },
            { title: '机构范围', width: 170, render: (_v, x) => DATA_SCOPE[x.r].org },
            { title: '渠道范围', width: 110, render: (_v, x) => DATA_SCOPE[x.r].channel },
            { title: '说明', render: (_v, x) => DATA_SCOPE[x.r].note || '—' },
            { title: '用户数', width: 80, align: 'right', render: (_v, x) => people.filter((u) => u.role === x.r && !u.off).length },
          ]} />
        <Flex style={{ marginTop: 8 }}><Typography.Text type="secondary" style={{ fontSize: 12.5 }}>数据范围由用户所属机构与渠道自动确定，不逐人授权：总公司看全国，分公司看本机构及下辖中支，中支看本机构；渠道岗位只看本渠道。共 {USERS.length} 名用户。</Typography.Text></Flex>
      </Card>
    </>
  );
}
