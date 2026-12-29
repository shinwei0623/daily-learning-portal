import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { creditForBrand, hasSchoolMark } from '../src/lib/science-game-credit.mjs';

const root = path.resolve(import.meta.dirname, '..');
const games = JSON.parse(readFileSync(path.join(root, 'src/data/games.json'), 'utf8'));
const page = readFileSync(path.join(root, 'src/pages/games/index.astro'), 'utf8');
const brandCheck = readFileSync(path.join(root, 'scripts/assert-brand-clean.py'), 'utf8');

const expected = [
  ['校園回收十關', '益智策略', '把午餐後的回收角整理乾淨，再調度全校人力迎戰園遊會。'],
  ['墨彩對決', '方塊競技', '讓詩人和畫家組隊。排滿一行，替你的隊伍攢下反擊的靈感。'],
  ['音符守護者', '音樂冒險', '拾取碎片，裝備三首樂譜。用慢板拖住默靈，趁休止符看清下一個音。'],
  ['噶瑪蘭尼亞', '歷史桌遊', '四群人，共用一片蘭陽平原。下次在渡口相遇，你會伸手還是握拳？'],
  ['線的另一端', '互動故事', '房間裡的東西怎麼也搬不完。牆上的傳聲筒，剛才是不是動了？'],
  ['抓住-雅博渡口', '聖經敘事', '河邊的夜還很長。直到破曉，你能抓住最後一絲力氣嗎？'],
  ['閃閃造型師', '創意換裝', '接下通告，挑布料、搭造型，拍一張屬於自己的雜誌封面。'],
  ['服事大作戰', '策略塔防', '主日快開始了，音控卻出包！調度九組同工，從迎賓一路守到百週年。'],
  ['折翼之後', '水墨武俠', '從雨巷走進命運的裂縫。配置行囊、閃避與做出抉擇，讓每場任務改變結局。'],
  ['三國弈：千軍', '戰術棋戰', '六座戰場，十二種陣法。前線增援、疊兵破營，或邀好友即時對弈。'],
  ['飛行紀元 福爾摩沙', '民航飛行模擬', '飛越臺灣，探索真實地景，練習飛行、導航與天氣判讀。需連線。'],
];

describe('遊戲研究室', () => {
  it('列出指定的十一款遊戲，名稱、類型與介紹相符', () => {
    assert.equal(games.items.length, 11);
    expected.forEach(([name, genre, description], index) => {
      assert.equal(games.items[index].name, name);
      assert.equal(games.items[index].genre, genre);
      assert.equal(games.items[index].description, description);
    });
  });

  it('中文路徑已做 URL 編碼，飛行紀元使用獨立遊戲網址', () => {
    for (const item of games.items.slice(0, 10)) {
      assert.match(item.url, /^https:\/\/shinwei0623\.github\.io\/ylsh-arcade\//);
      assert.doesNotMatch(item.url, /[^\x00-\x7F]/);
    }
    assert.equal(
      games.items[0].url,
      'https://shinwei0623.github.io/ylsh-arcade/%E6%A0%A1%E5%9C%92%E5%9B%9E%E6%94%B6%E5%8D%81%E9%97%9C/fair.html',
    );
    assert.equal(games.items[10].url, 'https://sky-frontier-formosa.vercel.app/');
  });

  it('頁面只把網址放在開始遊戲連結，不印出網址文字，也不內嵌 iframe', () => {
    assert.match(page, /開始遊戲/);
    assert.match(page, /href=\{item\.url\}/);
    assert.match(page, /target="_blank"/);
    assert.match(page, /rel="noopener noreferrer"/);
    assert.doesNotMatch(page, /<iframe/i);
    assert.doesNotMatch(page, />\{item\.url\}/);
    assert.doesNotMatch(page, /gameHost/);
    assert.doesNotMatch(page, /title=\{item\.url\}/);
    assert.match(page, /game-lab-credit/);
    assert.equal((page.match(/creditForBrand/g) || []).length, 2);
  });

  it('署名只依品牌切換一處，Charming 署名不含學校字樣', () => {
    assert.equal(creditForBrand(games, 'ylsh'), 'BY YLSH T231衛生組');
    assert.equal(creditForBrand(games, 'charming'), 'BY SUPER CHARMING');
    assert.equal(hasSchoolMark(games.creditByBrand.charming), false);
    assert.doesNotMatch(page, /宜蘭高中|宜中|衛生組|T231|shinwei0623|ylsh-arcade/);
  });

  it('品牌檢查只對十一個遊戲 href 開例外，並涵蓋 T231 與衛生組', () => {
    assert.match(brandCheck, /strip_allowed_game_hrefs/);
    assert.match(brandCheck, /allowed_game_hrefs/);
    assert.match(brandCheck, /t231/);
    assert.match(brandCheck, /衛生組/);
    assert.match(brandCheck, /shinwei0623/);
    assert.match(brandCheck, /ylsh/);
  });
});
