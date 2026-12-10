import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const temporary = await mkdtemp(path.join(tmpdir(), 'xinhua-execution-render-'));
try {
  const outfile = path.join(temporary, 'render.cjs');
  await build({ entryPoints: ['tests/execution-render.tsx'], tsconfig: 'tsconfig.json', bundle: true, platform: 'node', outfile, loader: { '.csv': 'text' }, define: { __ONE_PAGE__: 'true', 'process.env.NODE_ENV': '"production"', 'import.meta.env.BASE_URL': '"/"' } });
  const result = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
