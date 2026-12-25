import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist/learning');
async function snapshot(directory, prefix = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (['node_modules', 'dist', '.git'].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await snapshot(path, prefix));
    else files.push([relative(prefix, path), createHash('sha256').update(await readFile(path)).digest('hex')]);
  }
  return files;
}
function build() {
  const result = spawnSync('npm', ['run', 'build:learning'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

test('learning source builds reproducibly without changing source or mounted assets', async () => {
  const sourceBefore = await snapshot(join(root, 'apps/learning'));
  const mountedBefore = await snapshot(join(root, 'app/public/learning'));
  build();
  const first = await snapshot(output);
  assert.ok(first.length > 1, 'Emits HTML and bundled assets');
  // A stale file inside the owned output must disappear on the next build.
  await writeFile(join(output, 'obsolete.txt'), 'stale build output');
  const neighbor = join(root, 'dist/learning-build-neighbor');
  await mkdir(neighbor, { recursive: true });
  await writeFile(join(neighbor, 'keep.txt'), 'unrelated output');
  try {
    build();
    assert.deepEqual(await snapshot(output), first, 'Two builds emit byte-identical file sets');
    assert.equal(await readFile(join(neighbor, 'keep.txt'), 'utf8'), 'unrelated output');
    assert.deepEqual(await snapshot(join(root, 'apps/learning')), sourceBefore);
    assert.deepEqual(await snapshot(join(root, 'app/public/learning')), mountedBefore);
  } finally {
    await rm(neighbor, { recursive: true, force: true });
  }
});

test('learning build keeps asset URLs under the existing /learning/ mount', async () => {
  const html = await readFile(join(output, 'index.html'), 'utf8');
  const assetUrls = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(match => match[1]);
  assert.ok(assetUrls.length >= 2, 'HTML references JavaScript and CSS');
  for (const url of assetUrls) {
    assert.ok(url.startsWith('/learning/assets/'), url);
    assert.ok((await readFile(join(output, url.slice('/learning/'.length)))).length > 0, url);
  }
});
