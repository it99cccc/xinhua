/** 系统管理：审批流程、角色与权限、用户与机构、管控参数、接口监控、日志（各页签见 components/sysadmin） */
import { useSearchParams } from 'react-router-dom';
import { App, Badge, Button, Dropdown, Result, Tabs } from 'antd';
import { useLC } from '@/store/lifecycle';
import { PageHeader } from '@/components/common';
import { exportData, hasBackup, importData, resetAll, restoreBackup } from '@/store/boot';
import { adminOf } from '@/utils/libadmin';
import { allIfaces } from '@/utils/sysadmin';
import FlowTab from '@/components/sysadmin/FlowTab';
import PermTab from '@/components/sysadmin/PermTab';
import OrgUserTab from '@/components/sysadmin/OrgUserTab';
import CtrlTab from '@/components/sysadmin/CtrlTab';
import IfaceTab from '@/components/sysadmin/IfaceTab';
import LogTab from '@/components/sysadmin/LogTab';

/** 页签键与地址栏 ?tab= 对应；其他页面按此约定跳转（如执行监控的“修改阈值”跳 ?tab=ctrl） */
const TABS = ['flow', 'perm', 'user', 'ctrl', 'iface', 'log'];

export default function System() {
  const [sp, setSp] = useSearchParams();
  const { lc, today, can } = useLC();
  const { modal, message } = App.useApp();
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `业务方案管理系统数据-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  const upload = () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return;
      const raw = await file.text();
      modal.confirm({ title: '导入数据', content: `将用「${file.name}」中的方案、指标、单据与预算数据替换当前数据。当前数据会留作备份，可通过“恢复上次备份”换回。`, okText: '导入', cancelText: '取消',
        onOk: () => { const r = importData(raw); if (r.ok) { message.success('数据已导入'); setTimeout(() => window.location.reload(), 600); } else message.error(r.reason); } });
    };
    input.click();
  };
  const back = () => modal.confirm({ title: '恢复上次备份', content: '将用备份替换当前数据；当前数据转为备份，可再次换回。', okText: '恢复', cancelText: '取消',
    onOk: () => { const r = restoreBackup(); if (r.ok) { message.success('已恢复备份'); setTimeout(() => window.location.reload(), 600); } else message.error(r.reason); } });
  if (!can('sys.manage')) return <Result status="403" title="无权访问" subTitle="系统管理仅对系统管理员开放" />;
  const tab = TABS.includes(sp.get('tab') ?? '') ? sp.get('tab')! : 'flow';
  const handled = adminOf(lc).ifaceHandled;
  const failed = allIfaces(lc, today).filter((x) => x.status === '失败' && !handled[x.id]).length;

  return (
    <div className="page">
      <PageHeader title="系统管理" extra={<Dropdown trigger={['click']} menu={{ items: [
        { key: 'export', label: '导出数据', onClick: download },
        { key: 'import', label: '导入数据', onClick: upload },
        ...(hasBackup() ? [{ key: 'back', label: '恢复上次备份', onClick: back }] : []),
        { type: 'divider' as const },
        { key: 'reset', danger: true, label: '恢复初始数据', onClick: () => modal.confirm({ title: '恢复初始数据', content: '将清除当前浏览器中保存的全部方案、单据与预算数据，并重新载入系统初始数据。', okText: '恢复', cancelText: '取消', onOk: resetAll }) },
      ] }}><Button>数据维护</Button></Dropdown>} />
      <Tabs activeKey={tab} destroyOnHidden onChange={(k) => setSp(k === 'flow' ? {} : { tab: k }, { replace: true })} items={[
        { key: 'flow', label: '审批流程', children: <FlowTab /> },
        { key: 'perm', label: '角色与权限', children: <PermTab /> },
        { key: 'user', label: '用户与机构', children: <OrgUserTab /> },
        { key: 'ctrl', label: '管控参数', children: <CtrlTab /> },
        { key: 'iface', label: <span>接口监控{failed > 0 && <Badge count={failed} size="small" offset={[4, -2]} />}</span>, children: <IfaceTab /> },
        { key: 'log', label: '日志', children: <LogTab /> },
      ]} />
    </div>
  );
}
