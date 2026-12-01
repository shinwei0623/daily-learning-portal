import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dumpFrontmatter,
  parseMarkdownFrontmatter,
  assertStringFields,
  assertMarkdownStringFields,
} from './yaml-frontmatter.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const dangerousWords = ['true', 'false', 'yes', 'no', 'on', 'off', 'null', '~', '123', '01', 'Y', 'n'];

describe('dumpFrontmatter', () => {
  it('把 true/no/on/null/數字樣單字都輸出成雙引號字串，讀回仍是字串', () => {
    const words = dangerousWords.map((word, i) => ({
      word: word,
      pos: 'n',
      def_zh: '說明：測試',
      def_en: `meaning of ${word}`,
      kk: `[${word}]`,
      ipa: `/${word}/`,
      example: `This is ${word}.`,
      example_zh: `這是 ${word}。`,
      audio: `audio/${word}.mp3`,
    }));
    const md = dumpFrontmatter({
      date: '2026-12-01',
      level: 'junior',
      slot: 2,
      title: 'A "true" title: yes',
      title_zh: '標題：測試 "引號"',
      topic: 'school-life',
      words,
    }) + 'A short story about **true** and **no**.\n';

    for (const word of dangerousWords) {
      assert.match(md, new RegExp(`word: "${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    }
    assert.match(md, /title: "A \\"true\\" title: yes"/);
    assert.match(md, /title_zh: "標題：測試 \\"引號\\""/);
    assert.match(md, /slot: 2\n/);

    const data = assertMarkdownStringFields(md, { numericFields: ['slot'] });
    assert.equal(data.slot, 2);
    assert.equal(typeof data.slot, 'number');
    assert.equal(data.title, 'A "true" title: yes');
    assert.equal(data.title_zh, '標題：測試 "引號"');
    assert.equal(data.words.length, dangerousWords.length);
    data.words.forEach((item, i) => {
      assert.equal(typeof item.word, 'string');
      assert.equal(item.word, dangerousWords[i]);
      assert.equal(typeof item.def_zh, 'string');
      assert.equal(typeof item.example, 'string');
    });
  });

  it('寫入前若誤傳布林或數字，會自動轉成字串再輸出', () => {
    const md = dumpFrontmatter({
      date: '2026-12-01',
      level: 'junior',
      slot: '1',
      title: true,
      words: [
        { word: true, pos: false, def_zh: null, def_en: 123, example: undefined },
      ],
    });
    const data = assertMarkdownStringFields(md, { numericFields: ['slot'] });
    assert.equal(data.slot, 1);
    assert.equal(data.title, 'true');
    assert.equal(data.words[0].word, 'true');
    assert.equal(data.words[0].pos, 'false');
    assert.equal(data.words[0].def_zh, '');
    assert.equal(data.words[0].def_en, '123');
    assert.equal(data.words[0].example, '');
  });

  it('未加引號的 true/null/數字讀回會變成非字串，檢查必須失敗', () => {
    const raw = `---
date: "2026-12-01"
level: junior
slot: 1
title: Hello
words:
  - word: true
    pos: no
    def_zh: 真的
    def_en: 123
    example: on
    example_zh: null
    audio: ~
---

Story
`;
    const parsed = parseMarkdownFrontmatter(raw);
    assert.equal(parsed.words[0].word, true);
    assert.equal(typeof parsed.words[0].word, 'boolean');
    // YAML 1.2 core（Astro 使用）把 yes/no/on/off 當字串，但 true/null/~／數字不是
    assert.equal(parsed.words[0].pos, 'no');
    assert.equal(typeof parsed.words[0].def_en, 'number');
    assert.equal(parsed.words[0].example, 'on');
    assert.equal(parsed.words[0].example_zh, null);
    assert.equal(parsed.words[0].audio, null);
    assert.throws(
      () => assertStringFields(parsed, { numericFields: ['slot'] }),
      /words\.0\.word 應為字串/,
    );
  });
});

describe('既有內容 frontmatter', () => {
  it('src/content 裡的欄位讀回後都是正確型別', () => {
    const dirs = [
      path.join(root, 'src/content/english'),
      path.join(root, 'src/content/yilan'),
    ];
    const files = [];
    for (const dir of dirs) {
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        if (name.endsWith('.md')) files.push(path.join(dir, name));
      }
    }
    assert.ok(files.length > 0, '應有既有內容檔可檢查');
    for (const file of files) {
      const md = readFileSync(file, 'utf8');
      assertMarkdownStringFields(md, { numericFields: ['slot'] });
    }
  });
});
