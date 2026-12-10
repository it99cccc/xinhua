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
  const { USERS } = await import('@/mock/users');
  const w = boot();
  const errs: string[] = [];
  const oerr = console.error;
  let cur = '';
  console.error = (...a: any[]) => { const t = a.map(String).join(' '); if (/not wrapped in act|useLayoutEffect|findDOMNode|Could not parse CSS|deprecated in favor|Future Flag/.test(t)) return; errs.push(`[${cur}] ${t.slice(0, 400)}`); };
  console.warn = console.error;
  const docIds = Object.fromEntries(['initiation', 'change', 'adjust', 'allocate', 'accrual', 'settle', 'clawback', 'terminate', 'evaluate'].map((t) => [t, w.lc.docs.find((d) => d.type === t)?.id]));
  const ids = w.schemes.map((s: any) => s.id);
  const routes = ['/plans', '/plans/M-HB-2607A', '/schemes/new', ...ids.flatMap((i: string) => { const s = w.schemes.find((x: any) => x.id === i)!; return [`/schemes/${i}/basic`, `/schemes/${i}/participants`, `/schemes/${i}/measures`, ...s.rewards.slice(0, 2).map((r: any) => `/schemes/${i}/rewards/${r.id}`), `/schemes/${i}/rewards`, `/schemes/${i}/settlement`, `/schemes/${i}/review`, `/archive/${i}`]; })];
  let n = 0;
  const denied: string[] = [];
  const seen = { rule: 0, scopes: 0, order: 0, payee: 0, redis: 0 };
  const banned = /计奖单位|领取人为|汇总到|沿用方案对象/;
  for (const uid of ['u-hb-1', 'u-zj-1', 'u-hb-2']) {
    if (!USERS.some((u: any) => u.id === uid)) { console.log('skip user', uid); continue; }
    localStorage.setItem('xinhua-plan-lifecycle-user', uid);
    for (const r of routes) {
      cur = `${uid} ${r}`;
      const el = document.createElement('div'); document.body.appendChild(el);
      const root = createRoot(el);
      try {
        await act(async () => { root.render(<ConfigProvider><AntApp><StoreProvider><LifecycleProvider><MemoryRouter initialEntries={[r]}><App /></MemoryRouter></LifecycleProvider></StoreProvider></AntApp></ConfigProvider>); });
        await act(async () => { await new Promise((x) => setTimeout(x, 5)); });
        const t = el.textContent ?? '';
        if (/无权查看|无权访问|无权限/.test(t)) denied.push(cur);
        else {
          if (t.length < 200) errs.push(`[${cur}] short render: ${t.slice(0, 100)}`);
          if (/undefined|NaN|\[object/.test(t)) errs.push(`[${cur}] bad text: ${(t.match(/.{30}(undefined|NaN|\[object).{30}/) ?? [])[0]}`);
          if (r.includes('/schemes/') && banned.test(t)) errs.push(`[${cur}] 旧概念文字: ${(t.match(new RegExp(`.{20}(${banned.source}).{20}`)) ?? [])[0]}`);
          if (/\/rewards\/[^/]+$/.test(r)) { if (el.querySelector('.rule-slot') || /本条规则/.test(t)) errs.push(`[${cur}] 仍有“本条规则”回显`); else seen.rule++; }
          if (r.endsWith('/participants')) { if (el.querySelector('#participants-thresholds') && /(人员|机构)筛选/.test(t) && !/在职状态仅限在职人员|出勤前提/.test(t)) seen.filters = (seen.filters ?? 0) + 1; else errs.push(`[${cur}] 方案对象未按“筛选＋参加门槛”展示`); }
          if (r.endsWith('/basic')) { if (!el.querySelector('#basic-milestones') && !/时间安排|业绩认定时间|添加时间节点/.test(t)) seen.time = (seen.time ?? 0) + 1; else errs.push(`[${cur}] 基本信息仍有时间安排`); }
          if (r.includes('/schemes/') && /基本信息 · 时间安排/.test(t)) errs.push(`[${cur}] 仍引导到“基本信息 · 时间安排”`);
          if (r.endsWith('/participants')) { if (el.querySelector('#participants-scopes') && el.querySelectorAll('.scope-row').length >= 1 && /奖励对象/.test(t) && /统计范围/.test(t)) seen.scopes++; else errs.push(`[${cur}] 方案对象缺少两个区块`); }
          if (r.endsWith('/settlement')) { if (el.querySelector('.calc-step') || /计算顺序（固定）/.test(t)) errs.push(`[${cur}] 仍有“计算顺序”条`); else seen.order++; if (el.querySelector('#settlement-payee')) seen.payee++; else errs.push(`[${cur}] 缺少领取与分配`); if (/机构二次分配办法/.test(t)) seen.redis++; }
        }
        n++;
      } catch (e: any) { errs.push(`[${cur}] THROW ${String(e?.stack ?? e).slice(0, 500)}`); }
      await act(async () => { root.unmount(); }); el.remove();
    }
  }
  console.log('seen', JSON.stringify(seen));
  console.log('rendered', n, 'errors', errs.length, 'denied(403)', denied.length);
  const byUser: Record<string, string[]> = {};
  denied.forEach((d) => { const [u, r] = d.split(' '); (byUser[u] ??= []).push(r); });
  Object.entries(byUser).forEach(([u, rs]) => console.log('  403', u, rs.join(' ')));
  [...new Set(errs.map((e) => e.replace(/^\[u-\S+ /, '[')))].slice(0, 40).forEach((e) => console.log(e));
  process.exit(0);
}
main();
