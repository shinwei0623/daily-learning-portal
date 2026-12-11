import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const doc = JSON.parse(readFileSync(path.join(root, 'src/data/science-games.json'), 'utf8'));
const page = readFileSync(path.join(root, 'src/pages/science-games/index.astro'), 'utf8');
const header = readFileSync(path.join(root, 'src/components/Header.astro'), 'utf8');
const banned = ['宜蘭' + '高中', '員生' + '合作社', 'yl' + 'sh', 'shinwei' + '0623'];

describe('科學遊戲', () => {
  it('第一筆是數練速練 MathSprint', () => {
    assert.equal(doc.items[0].id, 'mathsprint');
    assert.equal(doc.items[0].name, '數練速練 MathSprint');
    assert.equal(
      doc.items[0].description,
      '108 課綱全 10 冊高中數學定義、定理、公式背誦、閃卡、小考卷與即時對戰速訓，支援離線刷題。',
    );
    assert.equal(doc.items[0].url, 'https://mathiff.github.io/math-sprint/');
  });

  it('每筆都有名稱、說明與 https 網址，而且沒有學校限定字樣', () => {
    const blob = `${JSON.stringify(doc)}\n${page}`.toLowerCase();
    for (const word of banned) {
      assert.equal(blob.includes(word.toLowerCase()), false, `含有 ${word}`);
    }
    assert.ok(doc.items.length >= 1);
    for (const item of doc.items) {
      assert.ok(String(item.id || '').trim());
      assert.ok(String(item.name || '').trim());
      assert.ok(String(item.description || '').trim());
      assert.match(item.url, /^https:\/\//);
    }
  });

  it('主導覽有科學遊戲，卡片連結另開新分頁', () => {
    assert.match(header, /\$\{base\}science-games\//);
    assert.match(header, /科學遊戲/);
    assert.match(page, /target="_blank"/);
    assert.match(page, /rel="noopener noreferrer"/);
    assert.match(page, /scienceGames\.items/);
  });
});
