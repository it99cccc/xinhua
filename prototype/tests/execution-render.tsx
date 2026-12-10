import assert from 'node:assert/strict';
import { renderToString } from 'react-dom/server';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LifecycleProvider } from '@/store/lifecycle';
import { StoreProvider } from '@/store';
import { boot, USER_KEY } from '@/store/boot';
import Monitor from '@/pages/Monitor';
import Archive from '@/pages/plan/Archive';
import Accrual from '@/pages/Accrual';
import DocPage from '@/pages/doc/DocPage';

const values = new Map<string, string>([[USER_KEY, 'u-hb-3']]);
const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
Object.assign(globalThis, { localStorage: storage, sessionStorage: storage });
const w = boot();
const accrual = w.lc.docs.find(d => d.type === 'accrual' && d.orgId === 'HB' && d.payload.accrualDetails?.length)!;
assert.ok(accrual);
const cases: [string, RegExp[]][] = [
  ['/monitor?sort=due&page=2', [/方案执行/, /预警中心/, /发布与送达/, /预提任务/, /子方案明细/]],
  ['/monitor?tab=alert', [/预警事项/, /权限范围全部预警/]],
  ['/monitor?tab=publish', [/一键发布/, /送达/]],
  ['/monitor?tab=accrual', [/阶段性预提任务/, /发起预提/]],
  ['/archive/S-HB-31?tab=exec&from=monitor&returnTo=%2Fmonitor%3Fpage%3D2', [/返回执行监控/, /执行范围/, /进度与预测/, /阶段性预提任务/]],
  ['/archive/S-HB-31?tab=exec&section=r', [/本方案预警规则/, /投产比/, /预警与单据/]],
  ['/archive/S-HB-31?tab=exec&asOf=2026-10-31', [/所选机构或日期没有/, /恢复权限范围最新数据/]],
  ['/archive/S-HB-31?tab=exec&asOf=2026-11-25', [/历史查看/, /回到最新数据/]],
  ['/accrual?scheme=S-HB-31&returnTo=%2Farchive%2FS-HB-31%3Ftab%3Dexec', [/阶段性预提任务/, /月度/]],
  [`/docs/${accrual.id}?scheme=S-HB-31&returnTo=%2Fmonitor`, [/预提批次与计算快照/, /人—事—单明细/, /财务与数据集市推送回执/]],
];
for (const [url, expected] of cases) {
  values.set(USER_KEY, url.includes('tab=publish') ? 'u-hb-1' : 'u-hb-3');
  const html = renderToString(<AntApp><LifecycleProvider><StoreProvider><MemoryRouter initialEntries={[url]}><Routes><Route path="/monitor" element={<Monitor />} /><Route path="/archive/:id" element={<Archive />} /><Route path="/accrual" element={<Accrual />} /><Route path="/docs/:id" element={<DocPage />} /></Routes></MemoryRouter></StoreProvider></LifecycleProvider></AntApp>);
  for (const text of expected) assert.match(html, text, url);
  assert.doesNotMatch(html, /NaN|Infinity/, url);
  console.log(`PASS ${url} (${html.length} chars)`);
}
console.log(`PASS ${cases.length} route rendering cases; world=${(JSON.stringify(w).length / 1024 / 1024).toFixed(2)} Mi characters`);
