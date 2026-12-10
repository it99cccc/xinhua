import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g: any = globalThis;
g.window = dom.window; g.document = dom.window.document;
for (const k of ['HTMLElement', 'Element', 'Node', 'MouseEvent', 'KeyboardEvent', 'Event', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'MutationObserver', 'DocumentFragment', 'SVGElement', 'CSSStyleDeclaration', 'ShadowRoot', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLBodyElement', 'HTMLHtmlElement', 'HTMLButtonElement', 'HTMLDivElement', 'Text', 'getSelection', 'HTMLAnchorElement', 'FocusEvent', 'PointerEvent', 'localStorage']) { try { g[k] = (dom.window as any)[k]; } catch {} }
Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true });
g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
(dom.window as any).ResizeObserver = g.ResizeObserver;
(dom.window as any).matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
(dom.window as any).scrollTo = () => {};
g.IS_REACT_ACT_ENVIRONMENT = true;


async function main() {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { MemoryRouter } = await import('react-router-dom');
  const { ConfigProvider, App: AntApp } = await import('antd');
  const { StoreProvider } = await import('@/store');
  const { LifecycleProvider } = await import('@/store/lifecycle');
  const App = (await import('@/App')).default;
  const { boot } = await import('@/store/boot');
  const errs: string[] = [];
  console.error = (...a: any[]) => { const t = a.map(String).join(' '); if (/not wrapped in act|useLayoutEffect|findDOMNode|Could not parse CSS|deprecated in favor|Future Flag/.test(t)) return; errs.push(t.slice(0, 400)); };
  console.warn = console.error;
  const wait = (ms = 30) => act(async () => { await new Promise((x) => setTimeout(x, ms)); });
  const body = () => document.body.textContent ?? '';
  const btn = (text: string, root: ParentNode = document.body) => [...root.querySelectorAll('button, a, .ant-segmented-item, .ant-tabs-tab-btn, label')].filter((b) => (b.textContent ?? '').replace(/\s/g, '').includes(text.replace(/\s/g, ''))).pop() as HTMLElement | undefined;
  const click = async (text: string, root?: ParentNode) => { const b = btn(text, root); if (!b) { console.log('  !! 找不到按钮', text); return false; } await act(async () => { b.dispatchEvent(new (window as any).MouseEvent('click', { bubbles: true })); }); await wait(); return true; };
  const check = (name: string, ok: boolean, extra = '') => console.log(ok ? 'PASS' : 'FAIL', name, extra);
  const mount = async (uid: string, route: string) => {
    localStorage.setItem('xinhua-plan-lifecycle-user', uid);
    document.body.innerHTML = '<div id="root"></div>';
    const el = document.getElementById('root')!;
    const root = createRoot(el);
    await act(async () => { root.render(<ConfigProvider><AntApp><StoreProvider><LifecycleProvider><MemoryRouter initialEntries={[route]}><App /></MemoryRouter></LifecycleProvider></StoreProvider></AntApp></ConfigProvider>); });
    await wait();
    return { el, done: async () => { await act(async () => { root.unmount(); }); } };
  };
  const mode = process.env.MODE ?? 'all';

  if (mode === 'dump') {
    for (const r of (process.env.ROUTES ?? '').split(',')) { const m = await mount(process.env.U ?? 'u-hb-1', r); console.log(`\n===== ${r}\n` + (m.el.querySelector('.ant-layout-content, main') ?? m.el).textContent); await m.done(); }
    console.log('errors', errs); process.exit(0);
  }

  /* 1 指标中心：张晓视角 */
  let m = await mount('u-hb-1', '/library/custom');
  check('菜单分组：指标中心 / 自定义指标 / 基础指标 / 筛选项', ['指标中心', '自定义指标', '基础指标', '筛选项'].every((x) => body().includes(x)));
  check('列表含总部下发与本机构指标', body().includes('个险有效FYC') && body().includes('总部下发') && body().includes('本机构'));
  check('张晓看不到待复核的总部草稿', !body().includes('个险有效FYC（剔除自保互保）'));
  await click('我的（'); check('张晓可见本人指标', body().includes('有效件数（剔除自保互保）')); await click('全部（');
  const row = [...document.querySelectorAll('tr')].find((t) => t.textContent?.includes('个险有效FYC') && t.textContent?.includes('总部下发')) as HTMLElement;
  await act(async () => { row.dispatchEvent(new (window as any).MouseEvent('click', { bubbles: true })); }); await wait();
  const dr = () => document.querySelector('.ant-drawer-content-wrapper')?.textContent ?? '';
  check('详情：口径全文、引用情况、版本记录', ['口径', '须回访成功', '剔除犹豫期撤单', '引用情况', '版本记录'].every((x) => dr().includes(x)), dr().slice(0, 0));
  check('总部下发指标对机构只读，可复制并调整', !btn('修订', document.querySelector('.ant-drawer')!) && !!btn('复制并调整', document.querySelector('.ant-drawer')!));
  await click('复制并调整'); await wait(80);
  const bd = () => [...document.querySelectorAll('.ant-drawer-content-wrapper')].map((x) => x.textContent).join(' ');
  check('构建界面：去重、筛选、折算与口径预览', ['① 基础指标', '③ 保单与人员筛选', '② 去重', '折算（选填）', '④ 名称与归属', '口径全文'].every((x) => bd().includes(x)));
  const saveBtn = () => [...document.querySelectorAll('.ant-drawer button')].find((b) => (b.textContent ?? '').replace(/\s/g, '') === '保存') as HTMLButtonElement;
  check('复制后口径未调整：提示已有相同口径指标，保存不可用', bd().includes('已有口径相同的指标，请直接使用') && bd().includes('查看该指标') && saveBtn().disabled, bd().slice(-260));
  { const ev = (n: Element, t: string) => n.dispatchEvent(new (window as any).MouseEvent(t, { bubbles: true }));
    if (!document.querySelector('.ant-drawer [aria-label="剔除保单"]')) { const chip = [...document.querySelectorAll('.ant-drawer .quick-add button')].find((x) => (x.textContent ?? '').trim() === '剔除保单') as HTMLElement; if (chip) { await act(async () => { chip.click(); }); await wait(60); } }
    const sel = document.querySelector('.ant-drawer [aria-label="剔除保单"]')?.closest('.ant-select') as HTMLElement;
    if (!sel) console.log('  !! 无剔除保单行');
    else { await act(async () => { ev(sel.querySelector('.ant-select-selector') ?? sel, 'mousedown'); }); await wait(60);
      const opt = [...document.querySelectorAll('.ant-select-item-option')].find((o) => (o.textContent ?? '').trim() === '自保件') as HTMLElement;
      if (!opt) console.log('  !! 无自保件选项'); else await act(async () => { ev(opt, 'mousedown'); ev(opt, 'mouseup'); opt.click(); }); await wait(60); } }
  check('调整口径后：查重通过，可保存', bd().includes('已查重：可用范围内没有口径相同的指标') && !saveBtn().disabled, bd().slice(-200));
  await act(async () => { saveBtn().click(); }); await wait(80);
  check('保存后打开新指标，记录复制来源', dr().includes('（调整）') && dr().includes('复制自'), dr().slice(0, 80));
  await m.done();

  /* 2 总部：钱伟复核 */
  m = await mount('u-hq-2', '/library/custom');
  check('钱伟：待复核入口与条目', body().includes('待复核') && body().includes('个险有效FYC（剔除自保互保）'));
  const row2 = [...document.querySelectorAll('tr')].find((t) => t.textContent?.includes('个险有效FYC（剔除自保互保）')) as HTMLElement;
  await act(async () => { row2.dispatchEvent(new (window as any).MouseEvent('click', { bubbles: true })); }); await wait();
  check('复核按钮可见', !!btn('复核通过并下发') && !!btn('退回'));
  await click('复核通过并下发'); await wait(60);
  check('复核通过后启用', boot().lc.indicators.find((x) => x.name === '个险有效FYC（剔除自保互保）')?.status === 'active');
  await m.done();
  m = await mount('u-hq-1', '/library/custom');
  const row3 = [...document.querySelectorAll('tr')].find((t) => t.textContent?.includes('有效新单规模保费')) as HTMLElement;
  await act(async () => { row3.dispatchEvent(new (window as any).MouseEvent('click', { bubbles: true })); }); await wait();
  check('v2 指标：版本记录含 v1 与修订说明、引用方案标注非最新版本', dr().includes('v2') && dr().includes('v1') && dr().includes('修订说明') && dr().includes('非最新版本'), '');
  await m.done();
  m = await mount('u-hb-1', '/library/custom');
  check('下发后张晓可见', body().includes('个险有效FYC（剔除自保互保）'));
  await m.done();

  /* 3 方案录入：引用指标汇总 → 从指标库引用 */
  m = await mount('u-hb-1', '/schemes/S-HB-47/measures');
  check('引用指标汇总页', body().includes('引用指标汇总') && body().includes('从指标库引用'));
  const before = boot().schemes.find((s) => s.id === 'S-HB-47')!.measures.length;
  await click('从指标库引用'); await wait(60);
  const md = () => [...document.querySelectorAll('.ant-modal-content, .ant-modal-container, .ant-modal')].map((x) => x.textContent).join(' ');
  check('选择指标窗口：分栏与新建入口', ['总部下发', '本机构', '我的', '基础指标', '新建指标'].every((x) => md().includes(x)), md().slice(0, 300));
  await click('总部下发', document.querySelector('.ant-modal')!); await wait();
  const prow = [...document.querySelectorAll('.ant-modal tr')].find((t) => t.textContent?.includes('个险有效FYC（剔除自保互保）')) as HTMLElement | undefined;
  check('选择窗口含新下发指标', !!prow);
  if (prow) { await click('引用', prow); await wait(60); }
  const after = boot().schemes.find((s) => s.id === 'S-HB-47')!;
  check('引用后登记到方案并锁定版本', after.measures.length === before + 1 && after.measures.some((x) => x.ref?.name === '个险有效FYC（剔除自保互保）' && x.ref.version === 1), `${before} -> ${after.measures.length}`);
  check('汇总页显示新引用', body().includes('个险有效FYC（剔除自保互保）') && body().includes('尚未使用'));
  await click('查看 / 更换'); await wait(60);
  check('口径查看窗口：更换指标、另存为新指标', md().includes('更换指标') && md().includes('调整口径并另存为新指标'), md().slice(-200));
  await m.done();

  /* 4 对象与范围页不再出现业绩认定口径固定区域；基本信息不再有时间安排（业绩认定在对象与范围 · 统计期间与业绩认定） */
  m = await mount('u-hb-1', '/schemes/S-HB-47/participants');
  check('对象与范围页无保单筛选/业绩认定口径固定区域', !/业绩认定口径|保单筛选与业绩认定/.test(m.el.textContent ?? '') && !m.el.querySelector('#participants-product [aria-label="保单状态"]'));
  await m.done();
  m = await mount('u-hb-1', '/schemes/S-HB-47/basic');
  check('基本信息不再有时间安排', !/时间安排|业绩认定时间/.test(m.el.textContent ?? ''));
  await m.done();
  m = await mount('u-hb-1', '/schemes/S-HB-47/review');
  await click('方案说明'); await wait();
  check('检查与提交 · 方案说明含引用指标及口径', (m.el.textContent ?? '').includes('引用指标及口径'));
  await m.done();
  const init = boot().lc.docs.find((d) => d.type === 'initiation')!;
  m = await mount('u-hb-2', `/docs/${init.id}`);
  check('立项单含引用指标及口径', (m.el.textContent ?? '').includes('引用指标及口径'), init.id);
  await m.done();
  console.log('console errors', errs.length); errs.slice(0, 10).forEach((e) => console.log('  ', e));
  process.exit(0);
}
main();
