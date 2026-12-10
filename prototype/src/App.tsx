/**
 * 应用框架与路由
 *  /workbench                工作台
 *  /plans  /plans/:id        方案中心（主方案、子方案）
 *  /schemes/new  /schemes/:id/...   子方案配置工作区
 *  /archive/:id              方案档案（子方案全生命周期视图）
 *  /approvals  /docs/:id     审批中心与单据
 *  /budget  /budget/pools/:id  预算池
 *  /monitor                  执行监控与预警
 *  /accrual                  月度预提
 *  /settlement               兑现中心
 *  /evaluation               评价与对标、模板库
 *  /library/...              指标中心（常用指标、自定义指标、基础指标、筛选项）、参数中心、方案分类与编码
 *  /system                   系统管理
 * 路由守卫：页面按权限项准入；方案、主方案、单据、预算池的详情页按数据范围校验，范围外统一显示“无权查看”。
 */
import { Suspense, lazy, useMemo, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Dropdown, Empty, Grid, Layout, Menu, Popover, Result, Space, Spin, Tag, Tooltip, Typography } from 'antd';
import { LogoutOutlined,
  AppstoreOutlined, AuditOutlined, BellOutlined, ClusterOutlined, CalendarOutlined, DatabaseOutlined, DownOutlined, FilterOutlined, FundOutlined,
  LineChartOutlined, PayCircleOutlined, ProfileOutlined, SettingOutlined, SlidersOutlined, TrophyOutlined, UserOutlined, WalletOutlined,
} from '@ant-design/icons';
import SchemeCreate from './pages/SchemeCreate';
import SchemeShell from './pages/scheme/SchemeShell';
import OnePage from './pages/scheme/OnePage';
import TrialPage from './pages/scheme/TrialPage';
import Basic from './pages/scheme/Basic';
import Participants from './pages/scheme/Participants';
import Measures from './pages/scheme/Measures';
import Rewards from './pages/scheme/Rewards';
import RewardEditor from './pages/scheme/RewardEditor';
import Settlement from './pages/scheme/Settlement';
import Review from './pages/scheme/Review';
import Indicators from './pages/library/Indicators';
import CommonIndicators from './pages/library/CommonIndicators';
import CustomIndicators from './pages/library/CustomIndicators';
import { canReview } from './utils/indicatorLib';
import Dimensions from './pages/library/Dimensions';
import Params from './pages/library/Params';
import Workbench from './pages/Workbench';
import PlanList from './pages/plan/PlanList';
import PlanDetail from './pages/plan/PlanDetail';
import Archive from './pages/plan/Archive';
import DocCenter from './pages/doc/DocCenter';
import DocPage from './pages/doc/DocPage';
import Budget from './pages/budget/Budget';
import PoolDetail from './pages/budget/PoolDetail';
import Monitor from './pages/Monitor';
import Accrual from './pages/Accrual';
import SettleCenter from './pages/SettleCenter';
import Evaluation from './pages/Evaluation';
import SchemeLibrary from './pages/library/SchemeLibrary';
import System from './pages/System';
import { useLC } from './store/lifecycle';
import { signOut } from './auth';
import { activeUsers } from './utils/effectiveUsers';
import { orgName } from './mock/library';
import { ROLE_NAME, branchOf, orgLevel } from './utils/lc';
import { todosOf } from './utils/insight';
import { useStore } from './store';
import { PAGE_PERMS, canPage, enterConfig, hasPerm, seeDoc, seeMaster, seePool, seeScheme, seeSchemeDetail, type PageKey } from './utils/guard';

const Categories = lazy(() => import('./pages/library/Categories'));

/* ---------- 路由守卫 ---------- */
function Denied({ config = false }: { config?: boolean }) {
  const nav = useNavigate();
  const description = config
    ? '当前登录身份无法查看此方案。可在右上角切换登录身份，系统会重新检查页面权限。'
    : '当前登录身份的权限或数据范围不包含该内容。如需查看，请联系本机构系统管理员。';
  return <Result status="403" title="无权查看" subTitle={description} extra={<Button type="primary" onClick={() => nav('/workbench')}>返回工作台</Button>} />;
}
/** 页面级权限：不具备准入权限项时显示无权查看 */
function Page({ page, children }: { page: PageKey; children: ReactNode }) {
  const { lc, user } = useLC();
  return canPage(lc, user, page) ? <>{children}</> : <Denied />;
}
/** 数据范围：按详情对象所属机构、渠道与办理关系校验；对象不存在时交由页面自身提示 */
function Scope({ of, children }: { of: 'archive' | 'config' | 'master' | 'pool' | 'doc'; children: ReactNode }) {
  const { id } = useParams();
  const { lc, user } = useLC();
  const { schemes } = useStore();
  let ok = true;
  if (of === 'archive' || of === 'config') {
    const s = schemes.find((x) => x.id === id);
    if (s) ok = of === 'config' ? enterConfig(lc, user, s) : seeSchemeDetail(lc, user, s);
  } else if (of === 'master') {
    const m = lc.masters.find((x) => x.id === id);
    if (m) ok = seeMaster(lc, schemes, user, m);
  } else if (of === 'pool') {
    const p = lc.pools.find((x) => x.id === id);
    if (p) ok = hasPerm(lc, user, PAGE_PERMS.budget) && seePool(lc, user, p);
    else ok = hasPerm(lc, user, PAGE_PERMS.budget);
  } else {
    const d = lc.docs.find((x) => x.id === id);
    if (d) ok = seeDoc(lc, user, d);
  }
  return ok ? <>{children}</> : <Denied config={of === 'config'} />;
}

const ROUTE_KEY: [RegExp, string][] = [
  [/^\/workbench/, 'workbench'], [/^\/(plans|schemes|archive)/, 'plans'], [/^\/(approvals|docs)/, 'approvals'], [/^\/budget/, 'budget'], [/^\/monitor/, 'monitor'],
  [/^\/accrual/, 'accrual'], [/^\/settlement/, 'settlement'], [/^\/evaluation/, 'evaluation'], [/^\/scheme-library/, 'schemeLibrary'], [/^\/library\/common/, 'common'], [/^\/library\/custom/, 'custom'], [/^\/library\/indicators/, 'ind'], [/^\/library\/dimensions/, 'dim'], [/^\/library\/params/, 'params'], [/^\/library\/categories/, 'cat'], [/^\/system/, 'system'],
];
const PATH: Record<string, string> = { workbench: '/workbench', plans: '/plans', approvals: '/approvals', budget: '/budget', monitor: '/monitor', accrual: '/accrual', settlement: '/settlement', evaluation: '/evaluation', schemeLibrary: '/scheme-library', common: '/library/common', custom: '/library/custom', ind: '/library/indicators', dim: '/library/dimensions', params: '/library/params', cat: '/library/categories', system: '/system' };

export default function App() {
  const nav = useNavigate();
  const loc = useLocation();
  const compactMenu = Grid.useBreakpoint().sm === false;
  const schemeWorkspace = /^\/schemes\/(?!new)[^/]+\//.test(loc.pathname);
  const { lc, user, setUser, today, run } = useLC();
  const { schemes, persistenceError } = useStore();
  const configId = /^\/schemes\/(?!new(?:\/|$))([^/]+)(?:\/|$)/.exec(loc.pathname)?.[1];
  const copyId = loc.pathname === '/schemes/new' ? new URLSearchParams(loc.search).get('copy') : null;
  const linkedScheme = schemes.find(({ id }) => id === (configId ?? copyId));
  const retrySchemeLink = copyId
    ? !linkedScheme || !canPage(lc, user, 'schemeNew') || !seeScheme(user, linkedScheme)
    : linkedScheme && !enterConfig(lc, user, linkedScheme);
  const directory = useMemo(() => activeUsers(lc), [lc.admin]);
  const switchUser = (nextId: string) => {
    if (nextId === user.id) return;
    const nextUser = directory.find(({ id }) => id === nextId);
    if (!nextUser) return;
    const canStayOnScheme = configId && linkedScheme && nextUser && enterConfig(lc, nextUser, linkedScheme);
    setUser(nextId);
    if (!retrySchemeLink && !canStayOnScheme) nav('/workbench');
  };
  const key = ROUTE_KEY.find(([re]) => re.test(loc.pathname))?.[1] ?? 'workbench';
  const todoCount = useMemo(() => todosOf(lc, schemes, user, today).length, [lc, schemes, user, today]);
  const notices = lc.notices.filter((n) => n.to === user.id);
  const unread = notices.filter((n) => !n.read).length;
  const openNotice = (id: string, link: string) => { run((c) => { const n = c.w.lc.notices.find((x) => x.id === id); if (n) n.read = true; }); nav(link); };
  const readAll = () => run((c) => { c.w.lc.notices.forEach((n) => { if (n.to === c.user.id) n.read = true; }); });

  const orgs = [...new Set(directory.map((u) => branchOf(u.orgId)))];
  const userMenu = [
    { key: '_hint', disabled: true, style: { cursor: 'default', height: 28, lineHeight: '28px' }, label: <Typography.Text type="secondary" style={{ fontSize: 12 }}>切换登录用户</Typography.Text> },
    { type: 'divider' as const, key: '_div' },
    ...orgs.map((o) => ({
    key: o, label: orgName(o),
    children: directory.filter((u) => branchOf(u.orgId) === o).map((u) => ({ key: u.id, label: <span>{u.name}　<Typography.Text type="secondary" style={{ fontSize: 12 }}>{orgLevel(u.orgId) === '中支' ? `${orgName(u.orgId)} · ` : ''}{ROLE_NAME[u.role]}</Typography.Text></span> })),
    })),
  ];

  const page = (k: PageKey) => canPage(lc, user, k);
  const indReview = lc.indicators.filter((x) => canReview(lc, x, user)).length;
  const exec = [
    ...(page('monitor') ? [{ key: 'monitor', icon: <LineChartOutlined />, label: '执行监控' }] : []),
    ...(page('accrual') ? [{ key: 'accrual', icon: <CalendarOutlined />, label: '月度预提' }] : []),
    ...(page('settlement') ? [{ key: 'settlement', icon: <PayCircleOutlined />, label: '兑现中心' }] : []),
  ];
  const items = [
    { key: 'workbench', icon: <AppstoreOutlined />, label: <Space size={6}>工作台{todoCount > 0 && <Badge count={todoCount} size="small" />}</Space> },
    { type: 'group' as const, label: '方案管理', children: [
      { key: 'plans', icon: <ProfileOutlined />, label: '方案中心' },
      { key: 'approvals', icon: <AuditOutlined />, label: '审批中心' },
    ] },
    ...(page('budget') ? [{ type: 'group' as const, label: '预算管理', children: [{ key: 'budget', icon: <WalletOutlined />, label: '预算池' }] }] : []),
    ...(exec.length ? [{ type: 'group' as const, label: '执行与兑现', children: exec }] : []),
    ...(page('evaluation') ? [{ type: 'group' as const, label: '评价与沉淀', children: [{ key: 'evaluation', icon: <TrophyOutlined />, label: '方案评价' }, { key: 'schemeLibrary', icon: <DatabaseOutlined />, label: '方案库' }] }] : []),
    { type: 'group' as const, label: '指标中心', children: [
      { key: 'common', icon: <AppstoreOutlined />, label: '常用指标' },
      { key: 'custom', icon: <FundOutlined />, label: <Space size={6}>自定义指标{indReview > 0 && <Badge count={indReview} size="small" />}</Space> },
      { key: 'ind', icon: <DatabaseOutlined />, label: '基础指标' },
      { key: 'dim', icon: <FilterOutlined />, label: '筛选项' },
    ] },
    { type: 'group' as const, label: '基础配置', children: [
      { key: 'params', icon: <SlidersOutlined />, label: '参数中心' },
      { key: 'cat', icon: <ClusterOutlined />, label: '方案分类与编码' },
    ] },
    ...(page('system') ? [{ type: 'group' as const, label: '系统管理', children: [{ key: 'system', icon: <SettingOutlined />, label: '系统管理' }] }] : []),
  ];

  const noticePanel = (
    <div style={{ width: 380 }}>
      <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 4 }}><b>消息</b>{unread > 0 && <a onClick={readAll}>全部标为已读</a>}</Space>
      {notices.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无消息" /> : (
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {notices.slice(0, 30).map((n) => (
            <div key={n.id} className="todo-row" onClick={() => openNotice(n.id, n.link)}>
              <Badge status={n.read ? 'default' : 'processing'} />
              <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13, fontWeight: n.read ? 400 : 600 }}>{n.text}</div><div className="muted">{n.time}</div></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (!directory.some(account => account.id === user.id)) {
    return <Result status="403" title="当前账号已停用" subTitle={user.name}
      extra={<Dropdown trigger={['click']} menu={{ items: userMenu, onClick: ({ key }) => switchUser(key) }}>
        <Button className="user-chip">切换演示账号</Button>
      </Dropdown>} />;
  }
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <div className="app-header">
        <div className="app-logo">方</div>
        <Typography.Text strong className="app-title">业务方案管理系统</Typography.Text>
        <div className="app-header-actions">
          <Typography.Text type="secondary" className="app-business-date"><FundOutlined /> 业务日期 {today}</Typography.Text>
          <Popover trigger="click" placement="bottomRight" content={noticePanel}>
            <Badge count={unread} size="small"><BellOutlined aria-label="消息" style={{ fontSize: 17, cursor: 'pointer', color: '#4b5563' }} /></Badge>
          </Popover>
          <Dropdown trigger={['click']} menu={{ items: userMenu, selectedKeys: [user.id], onClick: ({ key: k }) => switchUser(k), style: { maxHeight: 520, overflow: 'auto' } }}>
            <button type="button" className="user-chip" aria-label={`切换账号，当前 ${user.name}`}>
              <UserOutlined /><span className="user-name">{user.name}</span>
              <Tag variant="filled" className="user-role" style={{ marginInlineEnd: 0 }}>{orgName(user.orgId)} · {ROLE_NAME[user.role]}</Tag>
              <DownOutlined style={{ fontSize: 10, color: '#9ca3af' }} />
            </button>
          </Dropdown>
          <Tooltip title="退出登录"><Button type="text" size="small" aria-label="退出登录" icon={<LogoutOutlined />} onClick={signOut} style={{ color: '#4b5563', marginInlineStart: -8 }} /></Tooltip>
        </div>
      </div>
      <Layout>
        {/* 进入子方案配置工作区后收起全局菜单，给配置区让出宽度 */}
        <Layout.Sider width={188} className="app-sider" collapsed={schemeWorkspace || compactMenu} collapsedWidth={schemeWorkspace ? 0 : 56} trigger={null}>
          <Menu mode="inline" selectedKeys={[key]} style={{ borderInlineEnd: 0, paddingTop: 8 }} onClick={({ key: k }) => nav(PATH[k] ?? '/workbench')} items={items} />
        </Layout.Sider>
        <Layout.Content className="app-main">
          {persistenceError && <Alert banner type="error" message="浏览器未能写入本次修改。请保留当前页面，检查浏览器存储后重试。" />}
          <Suspense fallback={<div style={{ padding: 80, textAlign: 'center' }}><Spin /></div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/workbench" replace />} />
            <Route path="/workbench" element={<Workbench />} />
            <Route path="/plans" element={<PlanList />} />
            <Route path="/plans/:id" element={<Scope of="master"><PlanDetail /></Scope>} />
            <Route path="/archive/:id" element={<Scope of="archive"><Archive /></Scope>} />
            <Route path="/schemes" element={<Navigate to="/plans" replace />} />
            <Route path="/schemes/new" element={<Page page="schemeNew"><SchemeCreate key={`${user.id}:${loc.search}`} /></Page>} />
            <Route path="/schemes/:id" element={<Scope of="config"><SchemeShell key={user.id} /></Scope>}>
              <Route index element={<Navigate to="basic" replace />} />
              <Route path="basic" element={<Basic />} />
              <Route path="participants" element={<Participants />} />
              <Route path="measures" element={<Measures />} />
              <Route path="rewards" element={<Rewards />} />
              <Route path="rewards/:rid" element={<RewardEditor />} />
              <Route path="settlement" element={<Settlement />} />
              <Route path="review" element={<Review />} />
              <Route path="one" element={<OnePage />} />
              <Route path="one/trial" element={<TrialPage />} />
            </Route>
            <Route path="/approvals" element={<DocCenter />} />
            <Route path="/docs/:id" element={<Scope of="doc"><DocPage /></Scope>} />
            <Route path="/budget" element={<Page page="budget"><Budget /></Page>} />
            <Route path="/budget/pools/:id" element={<Scope of="pool"><PoolDetail /></Scope>} />
            <Route path="/monitor" element={<Page page="monitor"><Monitor /></Page>} />
            <Route path="/accrual" element={<Page page="accrual"><Accrual /></Page>} />
            <Route path="/settlement" element={<Page page="settlement"><SettleCenter /></Page>} />
            <Route path="/evaluation" element={<Page page="evaluation"><Evaluation /></Page>} />
            <Route path="/scheme-library" element={<Page page="evaluation"><SchemeLibrary /></Page>} />
            <Route path="/library/common" element={<CommonIndicators />} />
            <Route path="/library/custom" element={<CustomIndicators />} />
            <Route path="/library/indicators" element={<Indicators />} />
            <Route path="/library/dimensions" element={<Dimensions />} />
            <Route path="/library/params" element={<Params />} />
            <Route path="/library/categories" element={<Categories />} />
            <Route path="/system" element={<Page page="system"><System /></Page>} />
            <Route path="*" element={<Navigate to="/workbench" replace />} />
          </Routes>
          </Suspense>
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
