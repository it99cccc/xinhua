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
  let n = 0; const denied: string[] = [];
  const { fireEvent } = await import('@testing-library/dom').catch(() => ({ fireEvent: null as any }));
  const click = async (node: Element | null | undefined, what: string) => { if (!node) { errs.push(`缺少可点击元素：${what}`); return false; } await act(async () => { node.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true })); node.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true })); (node as HTMLElement).click(); }); await act(async () => { await new Promise((x) => setTimeout(x, 30)); }); return true; };
  localStorage.setItem('xinhua-plan-lifecycle-user', 'u-hb-1');
  const mount = async (r: string) => { const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el); await act(async () => { root.render(<ConfigProvider><AntApp><StoreProvider><LifecycleProvider><MemoryRouter initialEntries={[r]}><App /></MemoryRouter></LifecycleProvider></StoreProvider></AntApp></ConfigProvider>); }); await act(async () => { await new Promise((x) => setTimeout(x, 10)); }); return { el, root }; };
  const byText = (root: ParentNode, sel: string, re: RegExp) => [...root.querySelectorAll(sel)].find((x) => re.test(x.textContent ?? ''));
  const openSelect = async (root: ParentNode, label: string) => { const inp = root.querySelector(`[aria-label="${label}"]`); const box = inp?.closest('.ant-select') ?? inp; return click(box?.querySelector('.ant-select-selector') ?? box, `${label}下拉`); };
  // 〇、只登记“本人”、只有方案期间时，指标旁不出现任何取值选择，也没有取值方式弹窗
  cur = '交互 默认无取值选择';
  { const { el, root } = await mount('/schemes/S-HB-23/rewards/r1');
    const sec = el.querySelector('#reward-object')!;
    console.log('默认：指标旁取值选择', el.querySelectorAll('.take-inline').length, '｜可点取值标签', el.querySelectorAll('.take-chip:not(.static)').length, '｜区块 1', (sec.textContent ?? '').slice(0, 40));
    if (el.querySelector('.take-inline') || el.querySelector('.take-chip:not(.static)') || el.querySelector('[aria-label="取值方式"]')) errs.push('只有本人、方案期间时指标旁仍出现取值选择');
    if (!/计算周期/.test(sec.textContent ?? '') || /业绩认定/.test(sec.textContent ?? '') || sec.querySelector('[aria-label="统计期间"]')) errs.push('奖励项区块 1 应只保留计算周期');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  // 一、对象与范围：增加统计范围
  cur = '交互 对象与范围';
  { const { el, root } = await mount('/schemes/S-HB-23/participants');
    if (!/对象与范围/.test(el.textContent ?? '')) errs.push('页名未改为“对象与范围”');
    if (/只统计其中部分|只统计本机构部分/.test(el.textContent ?? '') || el.querySelector('.scope-members')) errs.push('统计范围仍有“只统计部分人员”');
    const before = el.querySelectorAll('#participants-scopes .scope-row').length;
    await click(el.querySelector('button[aria-label="增加统计范围"]'), '增加统计范围');
    const items = [...document.querySelectorAll('.ant-dropdown-menu-item')].map((x) => x.textContent);
    console.log('可选归集关系', items.length, items.map((x) => (x ?? '').slice(0, 6)).join(' | '));
    await click(byText(document, '.ant-dropdown-menu-item', /^所辖团队/), '所辖团队');
    const after = el.querySelectorAll('#participants-scopes .scope-row').length;
    console.log('统计范围行数', before, '→', after);
    if (after !== before + 1) errs.push('增加统计范围未生效');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  // 二、奖励项：登记了第二个统计范围后，指标旁出现范围下拉（没有弹窗）
  cur = '交互 奖励项';
  { const { el, root } = await mount('/schemes/S-HB-23/rewards/r1');
    const box = el.querySelector('.take-inline');
    console.log('指标旁取值选择', el.querySelectorAll('.take-inline').length, '｜范围下拉', !!box?.querySelector('[aria-label="统计范围"]'), '｜期间下拉', !!box?.querySelector('[aria-label="统计期间"]'));
    if (!box?.querySelector('[aria-label="统计范围"]')) errs.push('登记多个统计范围后指标旁未出现范围下拉');
    if (box?.querySelector('[aria-label="统计期间"]')) errs.push('未登记其他统计期间时不应出现期间下拉');
    await openSelect(box ?? el, '统计范围');
    const opts = [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')].map((x) => x.textContent);
    console.log('统计范围可选', opts.join(' / '));
    if (!opts.some((x) => /所辖团队/.test(x ?? ''))) errs.push('范围下拉中未出现已登记的统计范围');
    await click(byText(document, '.ant-select-item-option', /所辖团队/), '选择所辖团队');
    const side = el.querySelector('.side-panel')?.textContent ?? el.textContent ?? '';
    console.log('规则预览含所辖团队', /所辖团队/.test(side));
    if (!/所辖团队/.test(side)) errs.push('选用范围后规则预览未更新');
    if (document.querySelector('.ant-popover:not(.ant-popover-hidden)') && /取值方式/.test(document.querySelector('.ant-popover:not(.ant-popover-hidden)')?.textContent ?? '')) errs.push('仍出现取值方式弹窗');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  // 对象与范围：人员筛选一点即加；参加门槛
  cur = '交互 人员筛选';
  { const { el, root } = await mount('/schemes/S-HB-23/participants');
    const card = el.querySelector('#participants-eligibility') ?? byText(el, '.ant-card', /人员筛选/)!;
    const rows0 = card.querySelectorAll('.cond-row').length;
    const chips = [...card.querySelectorAll('.quick-add button')].map((x) => x.textContent);
    console.log('人员筛选 已有行', rows0, '｜常用项', chips.join(' / '), '｜其他筛选项下拉', !!card.querySelector('[aria-label="添加其他筛选项"]'));
    const pick = chips.find((c) => c === '绩优／荣誉／聘才身份') ?? chips[0];
    await click(byText(card, '.quick-add button', new RegExp(`^${pick}$`)), `常用项 ${pick}`);
    const rows1 = card.querySelectorAll('.cond-row').length;
    console.log('点击', pick, '后行数', rows0, '→', rows1, '｜常用项剩余', [...card.querySelectorAll('.quick-add button')].map((x) => x.textContent).join(' / '));
    if (rows1 !== rows0 + 1) errs.push('常用筛选项未添加');
    if ([...card.querySelectorAll('.quick-add button')].some((x) => x.textContent === pick)) errs.push('已添加的常用项仍在快捷区');
    const th = el.querySelector('#participants-thresholds')!;
    const t0 = th.querySelectorAll('.cond-row').length;
    await click(byText(th, '.quick-add button', /^出勤率$/), '门槛 出勤率');
    console.log('参加门槛行数', t0, '→', th.querySelectorAll('.cond-row').length, '｜', (th.querySelector('.cond-row')?.textContent ?? '').slice(0, 40));
    if (th.querySelectorAll('.cond-row').length !== t0 + 1) errs.push('出勤率门槛未添加');
    await click(byText(th, '.quick-add button', /^新人、非新人分设出勤率$/), '门槛 分设');
    console.log('分设后门槛区含“新人”“非新人”两组', /新人/.test(th.textContent ?? '') && th.querySelectorAll('.cond-group.nested').length >= 3);
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  // 时间：统计期间与业绩认定在“对象与范围”登记；奖励项只选用；兑现窗口直接填日期
  cur = '交互 统计期间与业绩认定';
  { const { el, root } = await mount('/schemes/S-HB-42/participants');
    const sec = el.querySelector('#participants-periods')!;
    console.log('S-HB-42 业绩认定摘要', /业绩认定\s*全方案统一/.test(sec?.textContent ?? ''), (sec?.textContent ?? '').match(/业绩认定\s*全方案统一.{0,60}/)?.[0]);
    if (!sec || !/方案期间\s*默认/.test(sec.textContent ?? '')) errs.push('统计期间卡片缺少默认的方案期间');
    await click(sec.querySelector('button[aria-label="设置业绩认定"]'), '修改业绩认定');
    const reqs = () => [...sec.querySelectorAll('.policy-req')].map((x) => (x.textContent ?? '').replace(/\s+/g, ''));
    console.log('展开后：归属日期下拉', !!sec.querySelector('[aria-label="业绩归属日期"]'), '｜日期要求行', reqs().join(' ‖ '));
    if (!sec.querySelector('.fixed-form')) errs.push('业绩认定未能在对象与范围页展开');
    if (reqs().length !== 2 || !reqs().some((x) => /客户签收日期.*按统计月滚动截止/.test(x)) || !reqs().some((x) => /客户回单日期.*按统计月滚动截止/.test(x))) errs.push('已有的签收、回单截止未显示为日期要求行');
    if (sec.querySelector('.ant-radio-group')) errs.push('业绩归属日期仍是固定单选');
    await openSelect(sec, '业绩归属日期');
    const basis = [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')].map((x) => x.textContent);
    console.log('归属日期可选', basis.join(' / '));
    if (!['按指标定义', '承保日', '预收日期', '生效日', '交易日'].every((x) => basis.includes(x))) errs.push('归属日期选项未取自指标库期间基准');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  cur = '交互 保单范围与指标自带';
  { const { el, root } = await mount('/schemes/S-HB-46/participants');
    const card = el.querySelector('#participants-product')!;
    const lines = (root2: Element | null) => [...(root2?.querySelectorAll('.carried-line') ?? [])].map((x) => (x.textContent ?? '').replace(/\s+/g, ''));
    const carried = lines(card);
    const boxes = [...el.querySelectorAll('#participants-eligibility .filter-box')];
    const dr = el.querySelector('#person-box-directRecruit');
    console.log('指标自带（保单）', carried.join(' ‖ ').slice(0, 300), '｜人员筛选分框', boxes.map((b) => b.querySelector('.filter-box-title b')?.textContent).join(' / '), '｜直接增员', lines(dr).join(' ‖ ').slice(0, 260));
    if (!carried.some((x) => /保单状态属于回访成功.*指标自带.*(仅对.*生效|对全部业绩指标生效)/.test(x))) errs.push('保单范围筛选框内未自动带出指标自带的须回访成功');
    if (boxes.length !== 2 || !dr) errs.push('人员筛选未按统计范围分框');
    if (!lines(dr).some((x) => /签约类型.*首次入司.*指标自带/.test(x))) errs.push('直接增员框内未自动带出指标自带的人员限定');
    if (el.querySelector('.scope-carried')) errs.push('统计范围卡片下仍有指标自带说明');
    { const before = lines(dr).length; const btn = [...(dr?.querySelectorAll('.carried-line button') ?? [])].find((b) => (b.textContent ?? '').replace(/\s/g, '') === '应用到全部指标');
      await click(btn ?? null, '应用到全部指标');
      const after = lines(dr);
      console.log('应用到全部指标后', after.filter((x) => /全部指标生效（/.test(x)).join(' ‖ ').slice(0, 160));
      if (after.length !== before || !after.some((x) => /本范围全部指标生效（其中\d+个指标自带）/.test(x))) errs.push('应用到全部指标后未合并为一行');
      await click(dr?.querySelector('.carried-line.merged button'), '取消应用到全部指标');
      if (lines(dr).some((x) => /本范围全部指标生效（/.test(x))) errs.push('取消应用后未恢复'); }
    if (carried.some((x) => /保单状态.*对全部业绩指标生效/.test(x)) && [...card.querySelectorAll('.quick-add button')].some((x) => (x.textContent ?? '').trim() === '保单状态')) errs.push('已全覆盖的保单状态仍出现在继续添加中');
    { const chip = [...(dr?.querySelectorAll('.quick-add button') ?? [])].find((x) => (x.textContent ?? '').trim() === '在职状态');
      await click(chip ?? null, '直接增员·在职状态');
      if (!dr?.querySelector('.cond-row:not(.carried-line)')) errs.push('直接增员框不能添加筛选行'); }
    const chip2 = [...card.querySelectorAll('.quick-add button')].find((x) => (x.textContent ?? '').trim() === '剔除保单');
    await click(chip2 ?? null, '剔除保单');
    if (!card.querySelector('[aria-label="剔除保单"]')) errs.push('方案保单范围不能添加剔除保单');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-23/participants');
    const card = el.querySelector('#participants-product')!;
    const chip = [...card.querySelectorAll('.quick-add button')].find((x) => (x.textContent ?? '').trim() === '保单状态');
    console.log('S-HB-23 保单范围常用项', [...card.querySelectorAll('.quick-add button')].map((x) => (x.textContent ?? '').trim()).join(' / '), '｜人员筛选分框数', el.querySelectorAll('#participants-eligibility .filter-box').length);
    if (chip) { await click(chip, '保单状态');
      if (!card.querySelector('[aria-label="保单状态"]')) errs.push('方案保单范围不能添加保单状态');
      await click(card.querySelector('[aria-label="删除保单状态"]'), '删除保单状态');
      if (card.querySelector('[aria-label="保单状态"]')) errs.push('保单状态行未能删除'); }
    else if (![...card.querySelectorAll('.carried-line')].some((x) => /保单状态.*对全部业绩指标生效/.test((x.textContent ?? '').replace(/\s+/g, '')))) errs.push('保单状态既不可添加也未被指标全覆盖');
    { const nb = el.querySelectorAll('#participants-eligibility .filter-box').length; const ns = el.querySelectorAll('#participants-scopes .scope-row').length; if (ns > 1 ? nb !== ns : nb !== 0) errs.push(`人员筛选分框数 ${nb} 与统计范围数 ${ns} 不符`); }
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-47/participants');
    const sec = el.querySelector('#participants-periods')!;
    await click(sec.querySelector('button[aria-label="设置业绩认定"]'), '设置业绩认定');
    const reqs = () => [...sec.querySelectorAll('.policy-req')].map((x) => (x.textContent ?? '').replace(/\s+/g, ''));
    const had = reqs().length;
    await click(sec.querySelector('button[aria-label="删除日期要求客户签收日期"]'), '删除客户签收截止');
    const n0 = reqs().length;
    if (n0 !== had - 1) errs.push('日期要求行不能删除');
    const quick0 = [...sec.querySelectorAll('#policy-dates .quick-add button')].map((x) => x.textContent);
    await click(byText(sec, '#policy-dates .quick-add button', /^客户签收截止$/), '一键添加客户签收截止');
    console.log('S-HB-47 日期要求', n0, '→', reqs().length, '｜快捷项', quick0.join(' / '), '→', [...sec.querySelectorAll('#policy-dates .quick-add button')].map((x) => x.textContent).join(' / '), '｜', reqs().join(' ‖ '));
    if (reqs().length !== n0 + 1 || !reqs().some((x) => /客户签收日期按统计月滚动截止统计月次月日前/.test(x))) errs.push('一键添加客户签收截止未生效');
    await openSelect(sec.querySelector('#policy-dates .quick-add')!, '其他日期');
    const others = [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')].map((x) => x.textContent);
    console.log('其他日期可选', others.join(' / '));
    await click(byText(document, '.ant-select-item-option', /^回访成功日期$/), '回访成功日期');
    console.log('添加回访成功日期后', reqs().join(' ‖ '));
    if (reqs().length !== n0 + 2 || !reqs().some((x) => /回访成功日期按统计月滚动截止/.test(x))) errs.push('其他日期（回访成功）不能配置滚动截止');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-47/participants');
    const t = el.querySelector('#participants-periods')?.textContent ?? '';
    console.log('S-HB-47 业绩认定摘要', t.match(/业绩认定\s*全方案统一.{0,80}/)?.[0]);
    if (!/前客户签收/.test(t) || !/前回访成功/.test(t)) errs.push('业绩认定摘要未体现新增的日期要求');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-23/participants');
    const sec = el.querySelector('#participants-periods')!;
    const before = sec.querySelectorAll('.stat-period').length;
    await click(sec.querySelector('button[aria-label="增加统计期间"]'), '增加统计期间');
    console.log('S-HB-23 增加统计期间', before, '→', sec.querySelectorAll('.stat-period').length, '｜名称与起止输入', !!sec.querySelector('input[aria-label="期间名称"]') && !!sec.querySelector('.ant-picker-range'));
    if (sec.querySelectorAll('.stat-period').length !== before + 1 || !sec.querySelector('input[aria-label="期间名称"]')) errs.push('增加统计期间未生效');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-47/participants');
    const th = el.querySelector('#participants-thresholds')!;
    await click(byText(th, 'button', /添加门槛/), '添加门槛');
    console.log('S-HB-47 参加门槛占位', (th.textContent ?? '').includes('选择指标或条件') ? '选择指标或条件' : (th.textContent ?? '').includes('选择指标') ? '选择指标' : '无');
    if (!(th.textContent ?? '').includes('选择指标') || (th.textContent ?? '').includes('选择指标或条件')) errs.push('参加门槛应只选指标');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-23/rewards/r1');
    const sec = el.querySelector('#reward-object')!;
    if (!sec.querySelector('[aria-label="统计期间"]')) await click(sec.querySelector('.ant-collapse-header, .section-head, [role="button"]'), '展开计算周期');
    console.log('登记统计期间后：奖励项可选用', !!sec.querySelector('[aria-label="统计期间"]'), '｜指标旁期间下拉', el.querySelectorAll('.take-inline [aria-label="统计期间"]').length);
    if (!sec.querySelector('[aria-label="统计期间"]')) errs.push('登记统计期间后奖励项未出现期间选择');
    if (!el.querySelector('.take-inline [aria-label="统计期间"]')) errs.push('登记统计期间后指标旁未出现期间选择');
    if (sec.querySelector('.fixed-form') || /业绩认定/.test(sec.textContent ?? '')) errs.push('奖励项仍有业绩认定');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  for (const id of ['S-HB-42', 'S-HB-23']) { const { el, root } = await mount(`/schemes/${id}/basic`);
    console.log(id, '基本信息无时间安排', !el.querySelector('#basic-milestones') && !/时间安排|添加时间节点/.test(el.textContent ?? ''), '｜方案期间仍在', /方案期间/.test(el.textContent ?? ''));
    if (el.querySelector('#basic-milestones')) errs.push(`${id} 基本信息仍有时间安排`);
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  { const { el, root } = await mount('/schemes/S-HB-23/settlement');
    console.log('兑现窗口直接填日期', !!el.querySelector('#settlement-arrangement .ant-picker-range') && !/基本信息 · 时间安排/.test(el.textContent ?? ''));
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  // 三、兑现与控制：机构对象出现二次分配；检查页提交按钮
  cur = '交互 检查与提交';
  // 本项条件精简
  cur = '交互 本项条件';
  { const { el, root } = await mount('/schemes/S-HB-23/rewards/r1');
    const sec = el.querySelector('#reward-eligibility')?.textContent ?? '';
    console.log('本项条件', sec.slice(0, 120));
    if (!/本项条件/.test(sec) || /已自动生效|本项附加条件/.test(sec)) errs.push('本项条件区块未按精简后的写法显示');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  for (const id of ['S-HB-44', 'S-HB-23']) { const { el, root } = await mount(`/schemes/${id}/review`);
    const btn = byText(el, 'button', /提交立项/) as HTMLButtonElement | undefined;
    console.log(id, '提交按钮', btn?.textContent, btn?.disabled ? '置灰' : '可点');
    await act(async () => { root.unmount(); }); el.remove(); n++; }
  console.log('rendered', n, 'errors', errs.length, 'denied(403)', denied.length);
  const byUser: Record<string, string[]> = {};
  denied.forEach((d) => { const [u, r] = d.split(' '); (byUser[u] ??= []).push(r); });
  Object.entries(byUser).forEach(([u, rs]) => console.log('  403', u, rs.join(' ')));
  [...new Set(errs.map((e) => e.replace(/^\[u-\S+ /, '[')))].slice(0, 40).forEach((e) => console.log(e));
  process.exit(0);
}
main();
