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


  const dr = () => (document.querySelector('.ant-drawer-open, .ant-drawer') as HTMLElement)?.textContent ?? '';
  let m = await mount('u-hb-1', '/library/indicators');
  check('基础指标页：64 个、新类别、指标维度', body().includes('基础指标 64 个') && !body().includes('待入库') && ['保费类', '人力类', '佣金类', '继续率类'].every((x) => body().includes(x)) && body().includes('P-06') && !body().includes('口径码'));
  await m.done();
  m = await mount('u-hb-1', '/library/custom');
  await click('新建指标'); await wait(60);
  await click('选择基础指标'); await wait(60);
  const pick = async (name: string) => { const row = [...document.querySelectorAll('.ant-modal tr')].find((t) => t.querySelector('b')?.textContent === name) as HTMLElement; if (!row) { console.log('  !! 无此指标', name); return; } await act(async () => { row.dispatchEvent(new (window as any).MouseEvent('click', { bubbles: true })); }); await wait(60); };
  await pick('首年期交保费');
  const chips = (id: string) => [...document.querySelectorAll(`.ant-drawer #${id} .quick-add button`)].map((x) => (x.textContent ?? '').trim());
  const ev = (n: Element, t: string) => n.dispatchEvent(new (window as any).MouseEvent(t, { bubbles: true }));
  const choose = async (aria: string, text: string) => { const sel = document.querySelector(`.ant-drawer [aria-label="${aria}"]`)?.closest('.ant-select') as HTMLElement; if (!sel) { console.log('  !! 无', aria); return; }
    await act(async () => { ev(sel.querySelector('.ant-select-selector') ?? sel, 'mousedown'); }); await wait(60);
    const opt = [...document.querySelectorAll('.ant-select-item-option')].find((o) => (o.textContent ?? '').trim().startsWith(text)) as HTMLElement;
    if (!opt) { console.log('  !! 无选项', text); return; } await act(async () => { ev(opt, 'mousedown'); ev(opt, 'mouseup'); opt.click(); }); await wait(60); };
  check('保费类指标：按类别带出维度（产品、险种、险种类型、主附险、保障期限、缴费年期），新单为定义已限定；其他保单属性可选；保单状态、剔除保单为一键添加项，不再有认定规则', dr().includes('③ 保单与人员筛选') && !dr().includes('认定规则') && dr().includes('② 去重') && dr().includes('折算（选填）') && dr().includes('④ 名称与归属') && ['保单状态', '剔除保单'].every((x) => chips('builder-dims').includes(x)) && ['产品', '险种', '险种类型', '主附险', '保障期限', '缴费年期'].every((x) => chips('builder-dims').includes(x)) && !chips('builder-dims').includes('新单／续期／复效')
    && !document.querySelector('.ant-drawer [aria-label="保单状态"]') && !document.querySelector('.ant-drawer [aria-label="剔除保单"]') && !!document.querySelector('.ant-drawer #builder-dims [aria-label="其他属性"]') && !document.querySelector('.ant-drawer #builder-person')
    && dr().includes('基础指标定义已限定：新单／续期／复效为新单') && !dr().includes('业绩归属日期'), chips('builder-dims').join(','));
  { const chip = [...document.querySelectorAll('.ant-drawer #builder-dims .quick-add button')].find((x) => (x.textContent ?? '').trim() === '险种类型') as HTMLElement;
    await act(async () => { chip.click(); }); await wait(60);
    check('点“险种类型”增加一行，按钮随之消失', !!document.querySelector('.ant-drawer #builder-dims .ant-select') && !chips('builder-dims').includes('险种类型'), chips('builder-dims').join(',')); }
  { const sel = document.querySelector('.ant-drawer #builder-dims [aria-label="其他属性"]')?.closest('.ant-select') as HTMLElement;
    await act(async () => { ev(sel.querySelector('.ant-select-selector') ?? sel, 'mousedown'); }); await wait(60);
    const groups = [...document.querySelectorAll('.ant-select-item-group')].map((x) => (x.textContent ?? '').trim());
    const opts = [...document.querySelectorAll('.ant-select-item-option')].map((x) => (x.textContent ?? '').trim());
    check('业绩类指标的“其他属性”既有保单属性也有人员属性（含入司时间等人员日期）', groups.includes('保单属性') && groups.includes('人员属性'), groups.join(',') + ' | ' + opts.slice(0, 6).join(','));
    await act(async () => { ev(sel.querySelector('.ant-select-selector') ?? sel, 'mousedown'); }); await wait(30); }
  const blocked = dr().includes('与基础指标本身相同');
  { const chip = [...document.querySelectorAll('.ant-drawer #builder-dims .quick-add button')].find((x) => (x.textContent ?? '').trim() === '保单状态') as HTMLElement;
    await act(async () => { chip.click(); }); await wait(60);
    check('点“保单状态”增加一行，按钮随之消失', !!document.querySelector('.ant-drawer #builder-dims [aria-label="保单状态"]') && !chips('builder-dims').includes('保单状态')); }
  await choose('保单状态', '回访成功');
  { const nameInput = document.querySelector('.ant-drawer input[aria-label="指标名称"]') as HTMLInputElement;
    check('选“回访成功”后名称按口径自动生成', !!nameInput && nameInput.value.includes('首年期交保费') && nameInput.value !== '首年期交保费', nameInput?.value); }
  check('未加筛选时拦截，加了之后放行', blocked && !dr().includes('与基础指标本身相同'));
  check('适用渠道可选', dr().includes('适用渠道') && !!document.querySelector('.ant-drawer [aria-label="适用渠道"]'));
  check('未加限定时拦截，加了口径后放行', blocked && !dr().includes('与基础指标本身相同'));
  await m.done();
  m = await mount('u-hb-1', '/library/custom');
  await click('新建指标'); await wait(60); await click('选择基础指标'); await wait(60);
  await click('人力类', document.querySelector('.ant-modal')!); await wait(60);
  await pick('绩优人力');
  check('人力类指标：带出职级、团队、身份维度，不含继续率、出勤率', ['职级', '团队', '绩优／荣誉／聘才身份'].every((x) => chips('builder-dims').includes(x)) && !chips('builder-dims').includes('继续率') && !chips('builder-dims').includes('出勤率'), chips('builder-dims').join(','));
  await m.done();
  m = await mount('u-hb-1', '/schemes/S-HB-47/measures');
  check('湖北7月方案引用指标页：维度与口径显示', body().includes('试用营销员转正人力') && body().includes('职级：A101（试用/降级营销员）') && !body().includes('待登记口径'), '');
  await m.done();
  // 方案侧：产品范围
  m = await mount('u-hb-1', '/schemes/S-HB-04/participants');
  { const card = document.querySelector('#participants-product') as HTMLElement;
    const t = card?.textContent ?? '';
    check('对象与范围页有保单范围，样例已带出险种类型、缴费年期、险种', !!card && t.includes('保单范围') && ['险种类型', '缴费年期', '险种', '分红险', '3年交'].every((x) => t.includes(x)), t.slice(0, 160)); }
  await m.done();
  m = await mount('u-hb-1', '/schemes/S-HB-23/participants');
  { const card = document.querySelector('#participants-product') as HTMLElement;
    const names = () => [...card.querySelectorAll('.quick-add button')].map((x) => (x.textContent ?? '').trim());
    const before = names();
    check('未设置时列出可选维度', ['产品', '险种', '险种类型', '缴费年期', '主附险', '保障期限'].every((x) => before.includes(x)), before.join(','));
    const chip = [...card.querySelectorAll('.quick-add button')].find((x) => (x.textContent ?? '').trim() === '缴费年期') as HTMLElement;
    if (chip) { await act(async () => { chip.click(); }); await wait(60); }
    const c2 = document.querySelector('#participants-product') as HTMLElement;
    check('点“缴费年期”增加一行', !!chip && !!c2.querySelector('.ant-select') && ![...c2.querySelectorAll('.quick-add button')].some((x) => (x.textContent ?? '').trim() === '缴费年期'), (c2.textContent ?? '').slice(0, 120)); }
  await m.done();
  await m.done();
  m = await mount('u-hb-1', '/schemes/S-HB-43/participants');
  { const sc = document.querySelector('#participants-scopes') ?? document.body;
    check('统计范围只登记归集关系：没有“只统计部分人员”', !sc.querySelector('.scope-members') && !/只统计其中部分|范围内筛选条件/.test(sc.textContent ?? '') && /直接增员/.test(sc.textContent ?? ''), (sc.textContent ?? '').slice(0, 120));
    const pc = document.querySelector('#participants-periods') as HTMLElement;
    check('统计期间与业绩认定在对象与范围页：默认方案期间＋登记的期间', !!pc && /方案期间\s*默认/.test(pc.textContent ?? '') && pc.querySelectorAll('.stat-period').length >= 1 && /业绩认定/.test(pc.textContent ?? ''), (pc?.textContent ?? '').slice(0, 120)); }
  await m.done();
  m = await mount('u-hb-1', '/schemes/S-HB-43/measures');
  check('被统计人的条件体现在指标的人员维度', body().includes('首次签约新人结训人数') && /签约类型[：:]?\s*首次入司|首次入司/.test(body()), '');
  await m.done();
  console.log('console errors', errs.length, errs.slice(0, 3).join('\n'));
  process.exit(0);
}
main();
