import { buildSeed } from '@/mock/lifecycle';
import { checkScheme } from '@/utils/checks';
const w = buildSeed();
const m = w.lc.masters.find((x) => x.id === 'M-HB-2607A')!;
console.log('主方案', m.code, m.name, m.periodStart, m.periodEnd);
for (const rt of w.lc.runtimes.filter((r) => r.masterId === m.id)) {
  const s = w.schemes.find((x) => x.id === rt.schemeId)!;
  const iss = checkScheme(s);
  console.log(`\n${s.id} ${s.basic.name} [${s.status}] kind=${rt.kind} 必须处理${iss.filter(i=>i.level==='error').length} 提醒${iss.filter(i=>i.level==='warn').length}`);
  iss.filter(i => i.level !== 'info').forEach((i) => console.log('   ', i.level, i.path ?? i.section, i.text));
}
