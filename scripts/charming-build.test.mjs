import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const TEXT_SUFFIXES = new Set(['.html', '.css', '.js', '.mjs', '.json', '.xml', '.svg', '.txt', '.md', '.map']);

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

describe('Charming 建置撤下科學遊戲', () => {
  it('Charming 輸出不含科學遊戲、math-sprint 或 mathiff，並保留遊戲研究室', () => {
    execFileSync('npm', ['run', 'build'], {
      cwd: root,
      env: { ...process.env, BRAND: 'charming' },
      stdio: 'pipe',
    });

    assert.equal(existsSync(path.join(dist, 'science-games')), false);
    assert.equal(existsSync(path.join(dist, 'games', 'index.html')), true);

    const hits = [];
    for (const file of walk(dist)) {
      if (!TEXT_SUFFIXES.has(path.extname(file).toLowerCase())) continue;
      const text = readFileSync(file, 'utf8');
      if (/科學遊戲|math-sprint|mathiff/i.test(text)) {
        hits.push(path.relative(dist, file));
      }
    }
    assert.deepEqual(hits, []);

    const home = readFileSync(path.join(dist, 'index.html'), 'utf8');
    const lab = readFileSync(path.join(dist, 'games', 'index.html'), 'utf8');
    assert.match(home, /遊戲研究室/);
    assert.match(home, /\/games\//);
    assert.doesNotMatch(home, /科學遊戲/);
    assert.match(lab, /遊戲研究室/);
    assert.match(lab, /BY SUPER CHARMING/);
  });
});
