/** 系统管理 · 日志：操作日志、登录日志、授权审计日志的筛选查询与导出 */
import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Button, DatePicker, Flex, Input, Segmented, Select, Table, Tag, Typography } from 'antd';
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useLC } from '@/store/lifecycle';
import { auditLogs, downloadCsv, loginLogs } from '@/utils/sysadmin';

type Range = [dayjs.Dayjs | null, dayjs.Dayjs | null] | null;
const inRange = (time: string, r: Range) => (!r?.[0] || time.slice(0, 10) >= r[0].format('YYYY-MM-DD')) && (!r?.[1] || time.slice(0, 10) <= r[1].format('YYYY-MM-DD'));
const MODULES: [string, RegExp][] = [['方案立项', /主方案|立项|变更|终止|模板/], ['审批', /审批通过|审批退回|退回|撤回|作废/], ['预算管理', /预算|下拨/], ['预提与兑现', /预提|兑现|发放|佣金|追回/], ['方案评价', /评价/], ['指标中心', /指标|筛选项/], ['基础配置', /参数|科目/], ['系统管理', /流程|权限|用户|岗位|管控|接口/]];
const moduleOf = (action: string) => MODULES.find(([, re]) => re.test(action))?.[0] ?? '其他';
const AUDIT_COLOR: Record<string, string> = { 授权变更: 'gold', 账号变更: 'blue', 登录失败: 'error', 登录: 'default', 退出: 'default' };

export default function LogTab() {
  const { lc, today } = useLC();
  const [view, setView] = useState('op');
  const [range, setRange] = useState<Range>(null);
  const [who, setWho] = useState<string>();
  const [mod, setMod] = useState<string>();
  const [kind, setKind] = useState<string>();
  const [kw, setKw] = useState('');
  const k = kw.trim();
  const logins = useMemo(() => loginLogs(lc, today), [lc, today]);
  const audits = useMemo(() => auditLogs(lc), [lc]);
  const ops = lc.logs.filter((l) => inRange(l.time, range) && (!who || l.user === who) && (!mod || moduleOf(l.action) === mod) && (!k || `${l.action}${l.target}`.includes(k)));
  const lg = logins.filter((l) => inRange(l.login, range) && (!who || l.user === who) && (!kind || l.exit === kind) && (!k || `${l.ip}${l.content}${l.org}`.includes(k)));
  const au = audits.filter((l) => inRange(l.time, range) && (!who || l.user === who) && (!kind || l.kind === kind) && (!k || l.detail.includes(k)));
  const users = [...new Set((view === 'op' ? lc.logs.map((l) => l.user) : view === 'login' ? logins.map((l) => l.user) : audits.map((l) => l.user)))].sort();
  const stamp = today.replace(/-/g, '');
  const exportNow = () => {
    if (view === 'op') downloadCsv(`操作日志-${stamp}.csv`, ['时间', '操作人', '功能模块', '操作', '对象'], ops.map((l) => [l.time, l.user, moduleOf(l.action), l.action, l.target]));
    else if (view === 'login') downloadCsv(`登录日志-模拟-${stamp}.csv`, ['操作员', '机构', 'IP 地址（模拟）', '登录时间（模拟）', '退出时间（模拟）', '退出方式（模拟）', '操作内容'], lg.map((l) => [l.user, l.org, l.ip, l.login, l.logout, l.exit, l.content]));
    else downloadCsv(`授权审计日志-${stamp}.csv`, ['时间', '类型', '操作人', '机构', 'IP 地址', '内容'], au.map((l) => [l.time, l.kind, l.user, l.org, l.ip, l.detail]));
  };
  const count = view === 'op' ? ops.length : view === 'login' ? lg.length : au.length;

  return (
    <>
      <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
        <Segmented value={view} onChange={(v) => { setView(String(v)); setWho(undefined); setKind(undefined); setMod(undefined); setKw(''); }} options={[{ value: 'op', label: `操作日志（${lc.logs.length}）` }, { value: 'login', label: `登录日志 · 模拟（${logins.length}）` }, { value: 'audit', label: `授权审计（${audits.length}）` }]} />
        <DatePicker.RangePicker allowEmpty={[true, true]} value={range} onChange={(r) => setRange(r as Range)} style={{ width: 240 }} />
        <Select allowClear showSearch optionFilterProp="label" placeholder="全部操作人" style={{ width: 240 }} value={who} onChange={setWho} options={users.map((u) => ({ value: u, label: u }))} />
        {view === 'op' && <Select allowClear placeholder="全部功能模块" style={{ width: 140 }} value={mod} onChange={setMod} options={[...MODULES.map(([m]) => m), '其他'].map((m) => ({ value: m, label: m }))} />}
        {view === 'login' && <Select allowClear placeholder="退出方式" style={{ width: 170 }} value={kind} onChange={setKind} options={['主动退出', '闲置超时强制退出', '在线'].map((m) => ({ value: m, label: m }))} />}
        {view === 'audit' && <Select allowClear placeholder="全部类型" style={{ width: 130 }} value={kind} onChange={setKind} options={['授权变更', '账号变更'].map((m) => ({ value: m, label: m }))} />}
        <Input prefix={<SearchOutlined />} allowClear placeholder={view === 'op' ? '操作、对象' : view === 'login' ? 'IP、机构、操作内容' : '内容'} style={{ width: 200 }} value={kw} onChange={(e) => setKw(e.target.value)} />
        <span className="muted">共 {count} 条</span>
        <Button icon={<DownloadOutlined />} disabled={!count} onClick={exportNow} style={{ marginLeft: 'auto' }}>导出</Button>
      </Flex>
      {view === 'op' && <Table size="middle" rowKey={(l) => l.time + l.user + l.action + l.target} dataSource={ops} pagination={{ pageSize: 15, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的日志' }}
        columns={[{ title: '时间', width: 150, dataIndex: 'time' }, { title: '操作人', width: 250, dataIndex: 'user' }, { title: '功能模块', width: 110, render: (_v, l) => moduleOf(l.action) }, { title: '操作', width: 190, dataIndex: 'action' }, { title: '对象', dataIndex: 'target' }]} />}
      {view === 'login' && <Table size="middle" rowKey="id" dataSource={lg} pagination={{ pageSize: 15, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的日志' }}
        columns={[
          { title: '操作员', dataIndex: 'user', width: 260 }, { title: '机构', dataIndex: 'org', width: 130 }, { title: 'IP 地址', dataIndex: 'ip', width: 130 },
          { title: '登录时间', dataIndex: 'login', width: 150 }, { title: '退出时间', dataIndex: 'logout', width: 150, render: (v: string) => v || '—' },
          { title: '退出方式', width: 150, render: (_v, l) => <Tag color={l.exit === '在线' ? 'processing' : l.exit === '主动退出' ? 'default' : 'gold'} style={{ marginInlineEnd: 0 }}>{l.exit}</Tag> },
          { title: '操作内容', dataIndex: 'content' },
        ]} />}
      {view === 'audit' && <Table size="middle" rowKey="id" dataSource={au} pagination={{ pageSize: 15, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的日志' }}
        columns={[
          { title: '时间', dataIndex: 'time', width: 150 },
          { title: '类型', width: 100, render: (_v, l) => <Tag color={AUDIT_COLOR[l.kind]} style={{ marginInlineEnd: 0 }}>{l.kind}</Tag> },
          { title: '操作人', dataIndex: 'user', width: 250 }, { title: 'IP 地址', dataIndex: 'ip', width: 130, render: (v?: string) => v ?? '未采集' },
          { title: '内容', dataIndex: 'detail' },
        ]} />}
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>
        {view === 'op' ? '可按办理人、功能模块和日期查询及导出当前留存的操作记录。' : view === 'login' ? `显示近 21 天的模拟登录记录。正式登录时间、退出方式及 IP 以统一身份认证平台提供的记录为准。` : '授权变更记录保留操作人、时间和变更内容。旧演示记录中的 IP 为模拟值，本地办理不采集 IP。'}
      </Typography.Paragraph>
    </>
  );
}
