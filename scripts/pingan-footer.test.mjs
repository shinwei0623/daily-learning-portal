import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pinganHtmlForBrand } from '../src/lib/pingan-footer.mjs';

const root = path.resolve(import.meta.dirname, '..');
const html = readFileSync(path.join(root, 'public/games/pingan-shunxing-cheng/index.html'), 'utf8');
const config = readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');
const schoolMarks = /宜蘭高中|員生合作社|ylsh|shinwei0623/i;

describe('平安順興城頁尾', () => {
  it('學校版保留作者標註', () => {
    const out = pinganHtmlForBrand(html, 'ylsh');
    assert.equal(out, html);
    assert.match(out, /<br>作者 YLSH員生合作社協作<\/footer>/);
  });

  it('Charming 版移除作者標註與前面的 br，且不含學校限定字樣', () => {
    const out = pinganHtmlForBrand(html, 'charming');
    assert.equal((out.match(/<br>/g) || []).length, (html.match(/<br>/g) || []).length - 1);
    assert.match(out, /地圖為示意圖，不按實際比例。<\/footer>/);
    assert.doesNotMatch(out, /作者 YLSH員生合作社協作/);
    assert.doesNotMatch(out, /<br>\s*<\/footer>/);
    assert.equal(schoolMarks.test(out), false);
  });

  it('Charming 版找不到預期頁尾時會失敗，避免學校字樣漏進建置', () => {
    assert.throws(
      () => pinganHtmlForBrand('<footer>沒有作者</footer>', 'charming'),
      /作者 YLSH員生合作社協作/,
    );
  });

  it('建置設定會在品牌為 charming 時套用頁尾處理', () => {
    assert.match(config, /charmingPinganFooter\(brand\)/);
    assert.match(config, /integrations:\s*\[charmingPinganFooter\(brand\), charmingDropScienceGames\(brand\)\]/);
  });
});
