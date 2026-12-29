import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { visibleGameCredit } from '../src/lib/science-game-credit.mjs';

const root = path.resolve(import.meta.dirname, '..');
const doc = JSON.parse(readFileSync(path.join(root, 'src/data/science-games.json'), 'utf8'));
const page = readFileSync(path.join(root, 'src/pages/science-games/index.astro'), 'utf8');
const header = readFileSync(path.join(root, 'src/components/Header.astro'), 'utf8');
const config = readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');

function navLabels(source) {
  const nav = source.slice(source.indexOf('<nav'), source.indexOf('</nav>'));
  return [...nav.matchAll(/>([^<]+)<\/a>/g)].map((match) => match[1].trim());
}

describe('科學遊戲', () => {
  it('第一筆是數練速練 MathSprint，並標註數學科教師製作', () => {
    assert.equal(doc.items[0].id, 'mathsprint');
    assert.equal(doc.items[0].name, '數練速練 MathSprint');
    assert.equal(
      doc.items[0].description,
      '108 課綱全 10 冊高中數學定義、定理、公式背誦、閃卡、小考卷與即時對戰速訓，支援離線刷題。',
    );
    assert.equal(doc.items[0].url, 'https://mathiff.github.io/math-sprint/');
    assert.equal(doc.items[0].credit, 'YLSH數學科教師製作');
  });

  it('每筆都有名稱、說明與 https 網址；校方標註只在學校版顯示', () => {
    assert.ok(doc.items.length >= 1);
    for (const item of doc.items) {
      assert.ok(String(item.id || '').trim());
      assert.ok(String(item.name || '').trim());
      assert.ok(String(item.description || '').trim());
      assert.match(item.url, /^https:\/\//);
    }
    assert.equal(visibleGameCredit(doc.items[0].credit, 'ylsh'), 'YLSH數學科教師製作');
    assert.equal(visibleGameCredit(doc.items[0].credit, 'charming'), '');
    assert.equal(visibleGameCredit('公開練習網站', 'charming'), '公開練習網站');
    assert.equal(visibleGameCredit('', 'ylsh'), '');
    assert.match(page, /visibleGameCredit\(item\.credit, BRAND\)/);
  });

  it('學校版主導覽保留科學遊戲；Charming 版改在同一位置放遊戲研究室', () => {
    const labels = navLabels(header);
    const science = labels.indexOf('科學遊戲');
    const lab = labels.indexOf('遊戲研究室');
    const resources = labels.indexOf('教育資源分享');
    assert.ok(science !== -1 && resources !== -1 && science < resources);
    assert.ok(lab !== -1 && lab < resources);
    assert.match(header, /BRAND === 'charming'/);
    assert.match(header, /\$\{base\}science-games\//);
    assert.match(header, /\$\{base\}games\//);
    assert.match(page, /target="_blank"/);
    assert.match(page, /rel="noopener noreferrer"/);
    assert.match(page, /scienceGames\.items/);
    assert.match(config, /charmingDropScienceGames\(brand\)/);
  });

  it('學校版科學遊戲頁另有遊戲研究室卡片，連到本站 /games/', () => {
    assert.equal(doc.lab.name, '遊戲研究室');
    assert.equal(doc.lab.page, 'games/');
    assert.match(page, /scienceGames\.lab/);
    assert.match(page, /進入研究室/);
    assert.match(page, /\$\{base\}\$\{lab\.page\}/);
  });
});
