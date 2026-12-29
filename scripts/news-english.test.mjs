import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NEWS_VOCAB_COUNT,
  NEWS_WORD_MAX,
  NEWS_WORD_MIN,
  assertNewsMarkdownHasSources,
  cleanNewsBody,
  countEnglishWords,
  isBannedTopic,
  isNewsInLevelsLevel3,
  overlapRatio,
  parseRssItems,
  produceNewsWithFallback,
  rankNewsCandidates,
  sourceLooksComplete,
  validateNewsArticle,
} from './news-english.mjs';
import { newsReady } from './daily-ready.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sampleXml = `<?xml version="1.0"?>
<rss><channel>
<item>
  <title>Why people stutter – level 3</title>
  <link>https://www.newsinlevels.com/products/why-people-stutter-level-3/</link>
  <pubDate>Tue, 29 Dec 2026 14:00:34 +0000</pubDate>
  <description>short</description>
  <content:encoded><![CDATA[29-12-2026 15:00 More than 70 million people worldwide stutter, which is about one percent of the global population. Five percent of all children go through a period of stuttering, and most recover by late childhood. However, some have a long-term stutter, and scientists still do not fully understand why. They studied the brains of people who stutter or who recovered from a stutter; they found they are different from the brains of people who do not. This study means that a stutter has a neurological origin, and it comes from genetic differences. The condition often runs in families. Difficult words: stutter.]]></content:encoded>
</item>
<item>
  <title>Why people stutter – level 1</title>
  <link>https://www.newsinlevels.com/products/why-people-stutter-level-1/</link>
  <pubDate>Tue, 29 Dec 2026 14:00:34 +0000</pubDate>
  <description>Some people stutter. A stutter changes how they speak. Sometimes they cannot say some words. Sometimes they repeat the same word more times. Or they make pauses when they talk to friends at school every day after class.</description>
</item>
<item>
  <title>Army missile kills dozens – level 3</title>
  <link>https://www.newsinlevels.com/products/army-missile-kills-dozens-level-3/</link>
  <pubDate>Tue, 29 Dec 2026 06:00:00 +0000</pubDate>
  <content:encoded>A missile attack killed dozens of people in a sudden war. Families described the deaths in hospitals and asked for weapons to stop later. This report is too violent for a high school classroom reading today.</content:encoded>
</item>
</channel></rss>`;

function goodArticle(overrides = {}) {
  const story = `More than seventy million people around the world stutter when they talk, which is close to one percent of the global population. About five percent of children go through a stage of stuttering, and a large share of them later recover and speak with less struggle. A smaller group continues into later life, and scientists still cannot explain every long-term case. Brain studies compared people who currently stutter, people who used to stutter, and people who never did. The results showed measurable differences, supporting the view that stuttering has a neurological basis rather than being only a nervous habit. Researchers also report genetic influences. The condition often appears in more than one relative, and some inherited patterns are linked to sex. Boys are more likely to stutter in childhood, and men are more likely to keep stuttering as adults. Support is not the same for every age. Methods used with a very young child soon after onset differ from those used with a school-age student or an adult. Practice techniques can reduce how often speech breaks down, yet they do not erase the underlying brain differences. Useful therapy therefore also teaches that the message matters more than perfectly smooth delivery. Classmates, teachers, and the wider public are not always patient, so social understanding remains part of the challenge. Families can help by listening to ideas first, giving speakers enough time, and treating stuttering as a difference in speech rather than a personal failure.`;
  return {
    title: 'Why Stuttering Has Roots in the Brain',
    title_zh: '口吃為何與大腦有關',
    intro_zh: '這篇說明口吃研究與治療重點，適合高中生閱讀時事先掌握方向。',
    story,
    words: ['stutter', 'recover', 'neurological', 'genetic', 'onset', 'therapy'].map((word) => ({
      word,
      pos: 'n.',
      def_zh: '說明',
      def_en: 'meaning',
      kk: '[x]',
      ipa: '/x/',
      example: `This is ${word}.`,
      example_zh: '例句',
    })),
    sources: [{
      site: 'News in Levels',
      title: 'Why people stutter',
      url: 'https://www.newsinlevels.com/products/why-people-stutter-level-3/',
      published: '2026-12-29',
    }],
    ...overrides,
  };
}

describe('英文時事來源挑選', () => {
  it('解析 RSS，並只留 News in Levels Level 3、排除血腥題', () => {
    const items = parseRssItems(sampleXml);
    assert.equal(items.length, 3);
    assert.equal(isNewsInLevelsLevel3(items[0]), true);
    assert.equal(isBannedTopic(items[2].title), true);
    const ranked = rankNewsCandidates(items, {
      today: '2026-12-29',
      source: { id: 'news-in-levels', name: 'News in Levels', prefer_level3: true },
    });
    assert.equal(ranked.length, 1);
    assert.match(ranked[0].link, /level-3/);
    assert.ok(countEnglishWords(cleanNewsBody(ranked[0].body)) >= 40);
  });

  it('沒有來源或驗證失敗時改下一則，全部失敗才丟錯', async () => {
    const calls = [];
    await assert.rejects(
      () => produceNewsWithFallback({ candidates: [], produce: async () => ({}) }),
      /沒有可用的英文時事來源/,
    );
    const result = await produceNewsWithFallback({
      candidates: [{ link: 'https://example.com/a' }, { link: 'https://example.com/b' }],
      produce: async (item) => {
        calls.push(item.link);
        if (item.link.endsWith('/a')) throw new Error('英文時事缺少資料來源');
        return { ok: true };
      },
    });
    assert.deepEqual(calls, ['https://example.com/a', 'https://example.com/b']);
    assert.equal(result.article.ok, true);
  });
});

describe('英文時事驗證', () => {
  it('完整稿可通過；缺來源、字數不符、太像原文都要退回', () => {
    const article = goodArticle();
    const n = countEnglishWords(article.story);
    assert.ok(n >= NEWS_WORD_MIN && n <= NEWS_WORD_MAX, `字數 ${n}`);
    assert.equal(article.words.length, NEWS_VOCAB_COUNT);
    validateNewsArticle(article, {
      sourceText: 'More than 70 million people worldwide stutter, which is about one percent of the global population.',
      expectedSource: article.sources[0],
    });
    assert.equal(sourceLooksComplete(article.sources[0]), true);
    assert.throws(() => validateNewsArticle(goodArticle({ sources: [] })), /資料來源/);
    assert.throws(() => validateNewsArticle(goodArticle({ story: 'Too short stutter recover neurological genetic onset therapy.' })), /字數/);
    const copied = 'More than 70 million people worldwide stutter which is about one percent of the global population. '.repeat(20);
    assert.ok(overlapRatio(copied, copied) > 0.9);
    assert.throws(
      () => validateNewsArticle(goodArticle({ story: `${copied} stutter recover neurological genetic onset therapy extra words to pad length `.repeat(3) }), { sourceText: copied }),
      /字數|過於接近原文|未出現目標字/,
    );
  });

  it('倉庫裡今天的樣張含完整資料來源，且 newsReady 為真', () => {
    const md = readFileSync(path.join(root, 'src/content/english/2026-12-29-news-1.md'), 'utf8');
    assertNewsMarkdownHasSources(md);
    assert.match(md, /資料來源|sources:/);
    assert.match(md, /News in Levels/);
    assert.match(md, /why-people-stutter-level-3/);
    assert.match(md, /published: "2026-12-29"/);
    assert.equal(newsReady(root, '2026-12-29'), true);
    const page = readFileSync(path.join(root, 'src/pages/english/[level]/[date].astro'), 'utf8');
    assert.match(page, /資料來源/);
    const printPage = readFileSync(path.join(root, 'src/pages/english/news/[date]/print.astro'), 'utf8');
    assert.match(printPage, /資料來源/);
    const home = readFileSync(path.join(root, 'src/pages/index.astro'), 'utf8');
    assert.match(home, /'junior', 'senior', 'news'/);
    assert.match(home, /grid-3/);
  });
});
