// Keep the imported app unchanged and build into a staging directory only.
// Install its locked dependencies first: npm ci --prefix apps/learning
import { access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../apps/learning/', import.meta.url));
const output = fileURLToPath(new URL('../dist/learning/', import.meta.url));
try {
  await access(new URL('../apps/learning/node_modules/.bin/vite', import.meta.url));
  await access(new URL('../apps/learning/node_modules/.bin/tsc', import.meta.url));
} catch {
  console.error('Learning build dependencies missing. Run: npm ci --prefix apps/learning');
  process.exit(1);
}
const result = spawnSync('npm', ['run', 'build', '--', '--outDir', output, '--emptyOutDir'], {
  cwd: source,
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
