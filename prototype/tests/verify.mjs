import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const temporary = await mkdtemp(path.join(tmpdir(), 'xinhua-schemes-test-'));
try {
  const outfile = path.join(temporary, 'scenarios.cjs');
  await build({ entryPoints: ['tests/scenarios.ts'], tsconfig: 'tsconfig.json', bundle: true, platform: 'node', outfile });
  const result = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
