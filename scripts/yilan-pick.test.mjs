import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isYilanTopicFailure,
  orderYilanCandidates,
  produceYilanWithFallback,
} from './yilan-pick.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const today = '2026-12-10';

function topic(id, extra = {}) {
  return {
    id,
    image: { download_url: `https://example.invalid/${id}.jpg` },
    used_on: [],
    ...extra,
  };
}

describe('宜蘭選題順序', () => {
  it('有圖且沒用過的題依 JSON 順序先拿，沒圖的題跳過', () => {
    const topics = [
      topic('used', { used_on: ['2026-11-01'] }),
      topic('no-image', { image: { download_url: '' } }),
      topic('second'),
      topic('first-unused'),
    ];
    topics.splice(2, 0, topic('earlier-unused'));
    const ids = orderYilanCandidates(topics, today).map((item) => item.id);
    assert.deepEqual(ids.slice(0, 3), ['earlier-unused', 'second', 'first-unused']);
    assert.equal(ids.at(-1), 'used');
    assert.equal(ids.includes('no-image'), false);
  });

  it('全部用過後，改選最近使用日最早的題，同一天再比 id', () => {
    const topics = [
      topic('c', { used_on: ['2026-12-02'] }),
      topic('b', { used_on: ['2026-11-20', '2026-12-01'] }),
      topic('a', { used_on: ['2026-12-01'] }),
    ];
    assert.deepEqual(
      orderYilanCandidates(topics, today).map((item) => item.id),
      ['a', 'b', 'c'],
    );
  });

  it('失敗過的題不再當成沒用過，隔天不會排在真正沒用過的題前面', () => {
    const topics = [
      topic('failed-yesterday', { failed_on: ['2026-12-09'] }),
      topic('fresh'),
      topic('older-use', { used_on: ['2026-11-01'] }),
    ];
    assert.equal(orderYilanCandidates(topics, today)[0].id, 'fresh');
  });

  it('沒有沒用過的題時，最近失敗的題排在較早用過的題後面', () => {
    const topics = [
      topic('failed', { failed_on: ['2026-12-09'] }),
      topic('old', { used_on: ['2026-11-01'] }),
      topic('newer', { used_on: ['2026-12-01'] }),
    ];
    assert.deepEqual(
      orderYilanCandidates(topics, today).map((item) => item.id),
      ['old', 'newer', 'failed'],
    );
  });

  it('今天已經用過的題不再進候選；圖或當日額度用盡時沿用原本的錯誤', () => {
    const topics = [topic('done', { used_on: [today] }), topic('open')];
    assert.deepEqual(orderYilanCandidates(topics, today).map((item) => item.id), ['open']);
    assert.throws(
      () => orderYilanCandidates([topic('done', { used_on: [today] })], today),
      /本日已用盡所有已備妥圖片的宜蘭題目/,
    );
    assert.throws(
      () => orderYilanCandidates([topic('blank', { image: {} })], today),
      /沒有已備妥授權圖片的宜蘭題目/,
    );
  });
});

describe('宜蘭產文失敗改挑下一題', () => {
  it('內容檢查失敗會記下失敗並改寫下一題，成功的題才記入 used_on', async () => {
    const topics = [topic('bad'), topic('good'), topic('later')];
    const calls = [];
    const result = await produceYilanWithFallback({
      topics,
      today,
      produce: async (item) => {
        calls.push(item.id);
        if (item.id === 'bad') throw new Error('宜蘭正文出現來源沒有的數字：1997');
        return { title: '好', body: '正文', compactLength: 2 };
      },
    });
    assert.deepEqual(calls, ['bad', 'good']);
    assert.equal(result.topic.id, 'good');
    assert.deepEqual(topics[0].failed_on, [today]);
    assert.deepEqual(topics[0].used_on, []);
    assert.deepEqual(topics[1].used_on, [today]);
    assert.equal(topics[1].failed_on, undefined);
    assert.deepEqual(topics[2].used_on, []);
    assert.deepEqual(result.failures.map((item) => item.id), ['bad']);
  });

  it('圖片失敗同樣改下一題', async () => {
    const topics = [topic('img'), topic('next')];
    const result = await produceYilanWithFallback({
      topics,
      today,
      produce: async (item) => {
        if (item.id === 'img') throw new Error('下載圖片失敗：https://example.invalid/img.jpg');
        return { body: 'ok' };
      },
    });
    assert.equal(result.topic.id, 'next');
    assert.deepEqual(topics[0].failed_on, [today]);
  });

  it('每一題都失敗才丟出錯誤，而且失敗都有記錄', async () => {
    const topics = [topic('a'), topic('b')];
    await assert.rejects(
      () => produceYilanWithFallback({
        topics,
        today,
        produce: async (item) => {
          throw new Error(`宜蘭正文是空的：${item.id}`);
        },
      }),
      /所有宜蘭候選題產文都失敗：a（宜蘭正文是空的：a）；b（宜蘭正文是空的：b）/,
    );
    assert.deepEqual(topics.map((item) => item.failed_on), [[today], [today]]);
    assert.deepEqual(topics.map((item) => item.used_on), [[], []]);
  });

  it('連線或模型服務錯誤立刻停止，不把這題記成內容失敗，也不繼續燒後面的題', async () => {
    const topics = [topic('first'), topic('second')];
    const calls = [];
    await assert.rejects(
      () => produceYilanWithFallback({
        topics,
        today,
        produce: async (item) => {
          calls.push(item.id);
          throw new Error('Gemini 503 (gemini-3.8-flash): unavailable');
        },
      }),
      /Gemini 503/,
    );
    assert.deepEqual(calls, ['first']);
    assert.equal(topics[0].failed_on, undefined);
    assert.equal(topics[1].failed_on, undefined);
  });

  it('英語產文在宜蘭之前，宜蘭改題不會改到網站版面程式', () => {
    const source = readFileSync(path.join(root, 'scripts/generate-daily.mjs'), 'utf8');
    const junior = source.indexOf("await generateEnglish('junior'");
    const senior = source.indexOf("await generateEnglish('senior'");
    const news = source.indexOf('await generateNewsEnglish()');
    const yilan = source.indexOf('await generateYilan()');
    assert.ok(junior > -1 && junior < senior && senior < news && news < yilan);
    assert.match(source, /produceYilanWithFallback/);
    assert.match(source, /process\.exit\(1\)/);
    const pages = readFileSync(path.join(root, 'src/pages/yilan/[date]/index.astro'), 'utf8');
    assert.doesNotMatch(pages, /failed_on|一句話記住|查證/);
  });
});

describe('題庫', () => {
  const doc = JSON.parse(readFileSync(path.join(root, 'src/data/yilan-topics.json'), 'utf8'));
  const newIds = [
    'wusha',
    'toucheng-touwei',
    'jiaoxi-tangwei',
    'zhuangwei-xiangyong',
    'yilan-city-wwei',
    'luodong-laodong',
    'li-rongchun',
    'old-caoling-tunnel',
    'taipingshan',
    'xueshan-tunnel',
  ];

  it('新題依開蘭路線與第二組的順序接在題庫後面，吳沙只有一題', () => {
    assert.deepEqual(doc.topics.slice(-newIds.length).map((item) => item.id), newIds);
    assert.equal(doc.topics.filter((item) => item.id === 'wusha' || item.title_hint === '吳沙').length, 1);
    const unusedIds = doc.topics
      .filter((topic) => topic.image?.download_url && !(topic.used_on || []).length && !(topic.failed_on || []).length)
      .map((topic) => topic.id);
    const ordered = orderYilanCandidates(doc.topics, today).map((item) => item.id);
    assert.deepEqual(ordered.slice(0, unusedIds.length), unusedIds);
  });

  it('新題都有授權圖與摘錄，而且沒有會讓 Charming 同步失敗的字樣', () => {
    const banned = ['宜蘭高中', '員生合作社', 'ylsh', 'shinwei0623'];
    for (const item of doc.topics.filter((topic) => newIds.includes(topic.id))) {
      assert.ok(item.sources?.length);
      for (const source of item.sources) {
        assert.match(source.url, /^https:\/\//);
        assert.ok(source.excerpt.trim());
      }
      const image = item.image;
      for (const key of ['download_url', 'file_page', 'author', 'license', 'license_url', 'alt', 'credit']) {
        assert.ok(String(image[key] || '').trim(), `${item.id} 缺少 ${key}`);
      }
      assert.match(image.file_page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      assert.match(image.download_url, /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//);
      const blob = JSON.stringify(item);
      for (const word of banned) {
        assert.equal(blob.toLowerCase().includes(word.toLowerCase()), false, `${item.id} 含有 ${word}`);
      }
    }
  });
});

describe('哪些錯誤可以改題', () => {
  it('字數、來源外數字、空文、圖片與 frontmatter 可以改題，服務錯誤不行', () => {
    assert.equal(isYilanTopicFailure(new Error('宜蘭正文 320 字，超過 300')), true);
    assert.equal(isYilanTopicFailure(new Error('宜蘭正文出現來源沒有的數字：1997')), true);
    assert.equal(isYilanTopicFailure(new Error('宜蘭正文是空的')), true);
    assert.equal(isYilanTopicFailure(new SyntaxError('Unexpected token')), true);
    assert.equal(isYilanTopicFailure(new Error('下載圖片失敗：https://example.invalid/a.jpg')), true);
    assert.equal(isYilanTopicFailure(new Error('縮圖失敗：nope')), true);
    assert.equal(isYilanTopicFailure(new Error('YAML frontmatter 欄位型別錯誤')), true);
    assert.equal(isYilanTopicFailure(new Error('Gemini 503 (m): unavailable')), false);
    assert.equal(isYilanTopicFailure(new Error('Gemini 400 (m): bad')), false);
  });
});
