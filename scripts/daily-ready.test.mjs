import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dailyContentReady, englishLevelReady, newsReady, yilanReady } from './daily-ready.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('當日內容是否已齊', () => {
  it('四篇英語、英文時事加宜蘭都在才算完成；缺一篇就不跳過', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'daily-ready-'));
    const english = path.join(dir, 'src/content/english');
    const yilan = path.join(dir, 'src/content/yilan');
    mkdirSync(english, { recursive: true });
    mkdirSync(yilan, { recursive: true });
    const date = '2026-12-09';
    for (const name of ['junior-1', 'junior-2', 'senior-1', 'senior-2']) {
      writeFileSync(path.join(english, `${date}-${name}.md`), 'x\n');
    }
    assert.equal(englishLevelReady(dir, date, 'junior'), true);
    assert.equal(englishLevelReady(dir, date, 'senior'), true);
    assert.equal(newsReady(dir, date), false);
    assert.equal(yilanReady(dir, date), false);
    assert.equal(dailyContentReady(dir, date), false);

    writeFileSync(path.join(english, `${date}-news-1.md`), `---
sources:
  - site: "News in Levels"
    title: "Sample"
    url: "https://www.newsinlevels.com/products/sample-level-3/"
    published: "2026-12-09"
---
Story
`);
    writeFileSync(path.join(yilan, `${date}.md`), 'x\n');
    assert.equal(newsReady(dir, date), true);
    assert.equal(dailyContentReady(dir, date), true);

    rmSync(path.join(english, `${date}-senior-2.md`));
    assert.equal(englishLevelReady(dir, date, 'senior'), false);
    assert.equal(englishLevelReady(dir, date, 'junior'), true);
    assert.equal(dailyContentReady(dir, date), false);
    rmSync(dir, { recursive: true, force: true });
  });

  it('倉庫裡已有的日期，即使給了 API 鑰匙也立刻結束且不改檔', () => {
    const date = '2026-12-29';
    assert.equal(dailyContentReady(root, date), true);
    const sample = path.join(root, 'src/content/english', `${date}-senior-1.md`);
    const before = statSync(sample).mtimeMs;
    const started = Date.now();
    const result = spawnSync(process.execPath, ['scripts/generate-daily.mjs', '--date', date], {
      cwd: root,
      env: {
        ...process.env,
        GEMINI_API_KEY: 'test-key-not-used',
        OPENAI_API_KEY: '',
      },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /已存在/);
    assert.doesNotMatch(result.stdout, /wrote english|wrote yilan|Gemini|OpenAI/);
    assert.equal(statSync(sample).mtimeMs, before);
    assert.ok(Date.now() - started < 5000, '已有內容時不該去打 API');
  });
});
