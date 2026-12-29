#!/usr/bin/env node
/**
 * 每日產文：英語兩程度各兩篇、英文時事一篇、宜蘭一則（必須依據已提供來源改寫）。
 * 需要環境變數 GEMINI_API_KEY（建議）或 OPENAI_API_KEY。
 * 用法：node scripts/generate-daily.mjs [--date YYYY-MM-DD] [--force]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dumpFrontmatter, assertMarkdownStringFields } from './yaml-frontmatter.mjs';
import { dailyContentReady, englishLevelReady, newsReady, yilanReady } from './daily-ready.mjs';
import {
  collectUsedNewsUrls,
  loadSourceCandidates,
  newsPrompt,
  produceNewsWithFallback,
  validateNewsArticle,
  NEWS_VOCAB_COUNT,
} from './news-english.mjs';
import {
  CONTENT_ATTEMPTS,
  SkipModelError,
  describeError,
  isRetryableRequestError,
  retryContent,
  retryTransient,
} from './llm-retry.mjs';
import { produceYilanWithFallback } from './yilan-pick.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadDotEnv(path.join(root, '.env'));

const args = new Set(process.argv.slice(2));
const dateArg = process.argv.includes('--date')
  ? process.argv[process.argv.indexOf('--date') + 1]
  : null;
const force = args.has('--force');
const date = dateArg || taipeiDateISO();

const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
const openaiKey = process.env.OPENAI_API_KEY;
const geminiFallbacks = [...new Set([
  process.env.GEMINI_MODEL,
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
].filter(Boolean))];
let geminiModel = geminiFallbacks[0];
const openaiModel = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const REQUEST_TIMEOUT_MS = 75_000;

if (!geminiKey && !openaiKey) {
  console.log(`沒有可用的 LLM 鑰匙，略過 ${date} 的自動產文。
請在 GitHub Actions secrets 或本機 .env 設定以下其中一個：
  GEMINI_API_KEY   （建議，Google AI Studio / Gemini API）
  OPENAI_API_KEY   （備用）
可選：GEMINI_MODEL（預設 ${geminiModel}）、OPENAI_MODEL（預設 ${openaiModel}）。`);
  process.exit(0);
}

const englishDir = path.join(root, 'src/content/english');
const yilanDir = path.join(root, 'src/content/yilan');
if (dailyContentReady(root, date) && !force) {
  console.log(`${date} 的內容已存在（入門兩篇、普通兩篇、英文時事一篇、宜蘭見聞）。若要重產，請加 --force。`);
  process.exit(0);
}

const juniorBank = JSON.parse(readFileSync(path.join(root, 'src/data/wordbank-junior.json'), 'utf8'));
const seniorBank = JSON.parse(readFileSync(path.join(root, 'src/data/wordbank-senior.json'), 'utf8'));
const topicsFile = path.join(root, 'src/data/yilan-topics.json');
const topicsDoc = JSON.parse(readFileSync(topicsFile, 'utf8'));

const wordUsage = collectWordUsage(englishDir);
const banned = 'politics, political, election, religion, god, temple, church, war, kill, weapon, violence, drug, gambling, horror, terror, suicide, adult, dating app';

try {
  if (!englishLevelReady(root, date, 'junior') || force) {
    await generateEnglish('junior', juniorBank.words, 2);
  } else {
    console.log(`${date} 入門英語兩篇已存在，略過。`);
  }
  if (!englishLevelReady(root, date, 'senior') || force) {
    await generateEnglish('senior', seniorBank.words, 2);
  } else {
    console.log(`${date} 普通英語兩篇已存在，略過。`);
  }
  if (!newsReady(root, date) || force) {
    await generateNewsEnglish();
  } else {
    console.log(`${date} 英文時事已存在，略過。`);
  }
  if (!yilanReady(root, date) || force) {
    await generateYilan();
  } else {
    console.log(`${date} 宜蘭見聞已存在，略過。`);
  }
  console.log(`完成 ${date} 的產文。`);
} catch (err) {
  console.error(err);
  process.exit(1);
}

async function generateEnglish(level, bank, storyCount) {
  const picks = pickWords(bank, wordUsage, 5 * storyCount, date);
  const groups = [];
  for (let i = 0; i < storyCount; i++) groups.push(picks.slice(i * 5, i * 5 + 5));

  const prompt = `You write short English learning stories for Taiwan ${level === 'junior' ? 'junior-high (cefr A1-A2)' : 'senior-high (cefr B1-B2)'} students.
Return ONLY a JSON array with ${storyCount} objects. No markdown fence.
Each object:
{
  "title": English title,
  "title_zh": Traditional Chinese title,
  "topic": one of sports, music, food, nature, hobbies, school-life,
  "story": 90-110 English words. Count the words before answering. Fewer than 80 or more than 130 English words will be rejected and you must rewrite. Wrap each target word in **word** the first time it appears. Informal, friendly, everyday teen life. Do NOT mention politics, religion, violence, weapons, drugs, dating, or copyrighted character/brand names (no specific anime, game, or pop-star names).
  "words": array of 5 objects in the same order as given:
    { "word", "pos", "def_zh" (Traditional Chinese), "def_en" (short), "kk" (Taiwan KK phonetic, e.g. [ˋpræktɪs]), "ipa", "example" (one English sentence), "example_zh" }
}
Story 1 must use exactly these words in the story: ${groups[0].map((w) => w.word).join(', ')}
Story 2 must use exactly these words in the story: ${groups[1].map((w) => w.word).join(', ')}
Chinese must be Traditional Chinese (臺灣用字).`;

  await retryContent(async () => {
    const raw = await callLLM(prompt);
    const stories = extractJson(raw);
    if (!Array.isArray(stories) || stories.length !== storyCount) {
      throw new Error(`${level} 回傳不是 ${storyCount} 篇 JSON`);
    }
    stories.forEach((story, i) => writeEnglish(level, i + 1, story, groups[i]));
  }, { attempts: CONTENT_ATTEMPTS, label: `${level} 英語` });
}

function writeEnglish(level, slot, story, expected) {
  if (!story.words || story.words.length !== 5) throw new Error(`${level} #${slot} 單字不是 5 個`);
  const text = String(story.story || '').replace(/\*\*/g, '');
  const n = text.trim().split(/\s+/).length;
  if (n < 80 || n > 130) throw new Error(`${level} #${slot} 字數 ${n}，應介於 80–130`);
  const lower = text.toLowerCase();
  for (const w of expected) {
    if (!lower.includes(w.word.toLowerCase())) {
      throw new Error(`${level} #${slot} 短文未出現目標字 ${w.word}`);
    }
  }
  const words = story.words.map((item) => {
    const word = String(item.word ?? '');
    const audioRel = `audio/${word.toLowerCase()}.mp3`;
    downloadAudio(word, path.join(root, 'public', audioRel));
    return {
      word,
      pos: item.pos,
      def_zh: item.def_zh,
      def_en: item.def_en,
      kk: item.kk,
      ipa: item.ipa,
      example: item.example,
      example_zh: item.example_zh,
      audio: audioRel,
    };
  });
  const fm = dumpFrontmatter({
    date,
    level,
    slot,
    title: story.title,
    title_zh: story.title_zh,
    topic: story.topic || 'hobbies',
    words,
  }) + String(story.story).trim() + '\n';
  assertMarkdownStringFields(fm, { numericFields: ['slot'] });
  mkdirSync(englishDir, { recursive: true });
  writeFileSync(path.join(englishDir, `${date}-${level}-${slot}.md`), fm, 'utf8');
  console.log('wrote english', level, slot);
}

async function generateNewsEnglish() {
  const sourcesDoc = JSON.parse(readFileSync(path.join(root, 'src/data/news-sources.json'), 'utf8'));
  const usedUrls = collectUsedNewsUrls(englishDir);
  const { candidates, errors } = await loadSourceCandidates({
    sources: sourcesDoc.sources,
    today: date,
    usedUrls,
  });
  if (!candidates.length) {
    throw new Error(`沒有可用的英文時事來源。${errors.join('；')}`);
  }
  const { candidate } = await produceNewsWithFallback({
    candidates,
    produce: (item) => writeOneNews(item),
  });
  console.log('wrote english news', candidate.link);
}

async function writeOneNews(candidate) {
  const article = await retryContent(async () => {
    const raw = await callLLM(newsPrompt(candidate));
    const parsed = extractJson(raw);
    const story = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!Array.isArray(story.sources) || story.sources.length === 0) {
      story.sources = [{
        site: candidate.site,
        title: candidate.title.replace(/\s*[–-]\s*level\s*\d+\s*$/i, ''),
        url: candidate.link,
        published: candidate.published,
      }];
    }
    validateNewsArticle(story, {
      sourceText: candidate.body,
      expectedSource: {
        title: candidate.title.replace(/\s*[–-]\s*level\s*\d+\s*$/i, ''),
        url: candidate.link,
      },
    });
    return story;
  }, { attempts: CONTENT_ATTEMPTS, label: `英文時事 ${candidate.title}` });

  const words = article.words.map((item) => {
    const word = String(item.word ?? '');
    const audioRel = `audio/${word.toLowerCase()}.mp3`;
    downloadAudio(word, path.join(root, 'public', audioRel));
    return {
      word,
      pos: item.pos,
      def_zh: item.def_zh,
      def_en: item.def_en,
      kk: item.kk,
      ipa: item.ipa,
      example: item.example,
      example_zh: item.example_zh,
      audio: audioRel,
    };
  });
  if (words.length !== NEWS_VOCAB_COUNT) throw new Error(`英文時事單字不是 ${NEWS_VOCAB_COUNT} 個`);
  const fm = dumpFrontmatter({
    date,
    level: 'news',
    slot: 1,
    title: article.title,
    title_zh: article.title_zh,
    topic: article.topic || 'society',
    intro_zh: article.intro_zh,
    words,
    sources: article.sources.map((s) => ({
      site: s.site,
      title: s.title,
      url: s.url,
      published: s.published,
    })),
  }) + String(article.story).trim() + '\n';
  assertMarkdownStringFields(fm, { numericFields: ['slot'] });
  mkdirSync(englishDir, { recursive: true });
  const dest = path.join(englishDir, `${date}-news-1.md`);
  writeFileSync(dest, fm, 'utf8');
  if (!newsReady(root, date)) {
    try { unlinkSync(dest); } catch {}
    throw new Error('英文時事寫入後仍缺少資料來源');
  }
  console.log('wrote english news', 1);
  return article;
}

async function generateYilan() {
  const { topic, article } = await produceYilanWithFallback({
    topics: topicsDoc.topics,
    today: date,
    produce: (topic) => writeOneYilan(topic),
  });
  writeFileSync(topicsFile, JSON.stringify(topicsDoc, null, 2) + '\n', 'utf8');
  console.log('wrote yilan', topic.id, article.compactLength, 'chars');
}

async function writeOneYilan(topic) {
  const excerpts = topic.sources
    .map((s, i) => `來源${i + 1}「${s.title}」 ${s.url}\n${s.excerpt}`)
    .join('\n\n');
  const prompt = `你是嚴謹的臺灣史地寫手。只能根據下列來源摘錄改寫一則宜蘭介紹，不得添加摘錄中沒有的事實、數字、人名、地名或年代。
請用臺灣繁體中文，全文（含標點）不超過 300 字，語氣平實，適合張貼在校園公布欄。超過 300 字、空白、或出現摘錄裡沒有的數字都會被退回重寫。不要出現政治評價或宗教勸募。
回傳純 JSON（不要用 markdown 圍欄）：
{ "title": "標題", "body": "正文" }

來源摘錄：
${excerpts}`;

  const article = await retryContent(async () => {
    const raw = await callLLM(prompt);
    const parsed = extractJson(raw);
    const body = String(parsed?.body || '').trim();
    const compact = body.replace(/\s+/g, '');
    if (!body) throw new Error('宜蘭正文是空的');
    if (compact.length > 300) throw new Error(`宜蘭正文 ${compact.length} 字，超過 300`);
    const sourceText = topic.sources.map((s) => s.excerpt).join('\n');
    const extraNums = [...compact.matchAll(/\d+(?:\.\d+)?/g)]
      .map((m) => m[0])
      .filter((n) => !sourceText.includes(n));
    if (extraNums.length) {
      throw new Error(`宜蘭正文出現來源沒有的數字：${extraNums.join(', ')}`);
    }
    return { title: parsed.title, body, compactLength: compact.length };
  }, { attempts: CONTENT_ATTEMPTS, label: `宜蘭 ${topic.id}` });

  const imgRel = `images/yilan/${date}-${topic.id}.jpg`;
  const imgPath = path.join(root, 'public', imgRel);
  const mdPath = path.join(yilanDir, `${date}.md`);
  try {
    downloadAndResize(topic.image.download_url, imgPath);
    const fm = dumpFrontmatter({
      date,
      title: article.title || topic.title_hint,
      image: imgRel,
      image_alt: topic.image.alt,
      image_author: topic.image.author,
      image_credit: topic.image.credit,
      image_license: topic.image.license,
      image_license_url: topic.image.license_url,
      image_source_url: topic.image.file_page,
      sources: topic.sources.map((s) => ({
        title: s.title,
        url: s.url,
        note: '本文僅改寫此頁公開說明，未另增史實。',
      })),
    }) + article.body + '\n';
    assertMarkdownStringFields(fm);
    mkdirSync(yilanDir, { recursive: true });
    writeFileSync(mdPath, fm, 'utf8');
  } catch (err) {
    for (const file of [imgPath, `${imgPath}.orig`, mdPath]) {
      try { unlinkSync(file); } catch {}
    }
    throw err;
  }
  return article;
}

async function callLLM(prompt) {
  if (geminiKey) return callGemini(prompt);
  return callOpenAI(prompt);
}

async function callGemini(prompt) {
  const models = [geminiModel, ...geminiFallbacks.filter((m) => m !== geminiModel)];
  let lastErr;
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    try {
      const text = await retryTransient(async () => {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) {
          const body = await res.text();
          const message = `Gemini ${res.status} (${model}): ${body.slice(0, 500)}`;
          console.log(message);
          const err = res.status === 404 ? new SkipModelError(message) : new Error(message);
          const retryAfter = Number(res.headers.get('retry-after'));
          if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = Math.min(retryAfter * 1000, 120_000);
          throw err;
        }
        const data = await res.json();
        const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        if (!out) throw new Error(`Gemini 沒有回傳文字（${model}）`);
        return out;
      }, { label: `Gemini ${model}` });
      if (geminiModel !== model) {
        console.log(`改用 Gemini 模型 ${model}`);
        geminiModel = model;
      }
      return text;
    } catch (err) {
      lastErr = err;
      if (err?.skipModel) continue;
      if (!isRetryableRequestError(err)) throw err;
      console.log(`Gemini ${model} 多次失敗，改試下一個模型：${describeError(err).slice(0, 300)}`);
    }
  }
  throw lastErr;
}

async function callOpenAI(prompt) {
  return retryTransient(async () => {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({
        model: openaiModel,
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Reply with JSON only.' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const body = await res.text();
      const message = `OpenAI ${res.status}: ${body.slice(0, 500)}`;
      console.log(message);
      const err = new Error(message);
      const retryAfter = Number(res.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = Math.min(retryAfter * 1000, 120_000);
      throw err;
    }
    const data = await res.json();
    const out = data.choices?.[0]?.message?.content || '';
    if (!out) throw new Error('OpenAI 沒有回傳文字');
    return out;
  }, { label: 'OpenAI' });
}

function extractJson(text) {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = trimmed.search(/[\[{]/);
  if (start < 0) throw new Error('找不到 JSON');
  return JSON.parse(trimmed.slice(start));
}

function collectWordUsage(dir) {
  const usage = new Map();
  if (!existsSync(dir)) return usage;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.md')) continue;
    const text = readFileSync(path.join(dir, name), 'utf8');
    const dm = text.match(/^date:\s*"?(\d{4}-\d{2}-\d{2})"?/m);
    const when = (dm && dm[1]) || (name.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
    for (const m of text.matchAll(/^\s+- word:\s+"?([^"\n]+)"?/gm)) {
      const key = m[1].trim().toLowerCase();
      const prev = usage.get(key);
      if (!prev || when > prev) usage.set(key, when);
    }
  }
  return usage;
}

function pickWords(bank, usage, n, today) {
  const unused = [];
  const recycled = [];
  for (const w of bank) {
    const key = w.word.toLowerCase();
    const last = usage.get(key);
    if (!last) unused.push(w);
    else if (last !== today) recycled.push({ word: w, last });
  }
  shuffleInPlace(unused);
  const picks = unused.slice(0, n);
  if (picks.length < n) {
    recycled.sort((a, b) => a.last.localeCompare(b.last) || a.word.word.localeCompare(b.word.word));
    for (const item of recycled) {
      if (picks.length >= n) break;
      picks.push(item.word);
    }
  }
  if (picks.length < n) {
    throw new Error(`字庫中「本日尚未使用」的單字不足 ${n} 個（字庫共 ${bank.length} 個）。請擴充字庫。`);
  }
  picks.forEach((w) => usage.set(w.word.toLowerCase(), today));
  return picks;
}

function shuffleInPlace(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function downloadAudio(word, dest) {
  mkdirSync(path.dirname(dest), { recursive: true });
  if (existsSync(dest) && readFileSync(dest).length > 1000) return;
  const urls = [
    `https://ssl.gstatic.com/dictionary/static/sounds/20200429/${word}--_us_1.mp3`,
    `https://ssl.gstatic.com/dictionary/static/sounds/20200429/${word}--_gb_1.mp3`,
    `https://ssl.gstatic.com/dictionary/static/sounds/oxford/${word}--_us_1.mp3`,
  ];
  for (const url of urls) {
    const r = spawnSync('curl', ['-fsSL', '-A', 'DailyLearningPortal/1.0', '-o', dest, url], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(dest) && readFileSync(dest).length > 1000) return;
  }
  console.warn('找不到辭典音檔，將改用瀏覽器朗讀：', word);
}

function downloadAndResize(url, dest) {
  mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.orig';
  const r = spawnSync('curl', ['-fsSL', '-A', 'DailyLearningPortal/1.0 (educational)', '-o', tmp, url], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`下載圖片失敗：${url}\n${r.stderr}`);
  const py = `
from PIL import Image
im = Image.open(${JSON.stringify(tmp)}).convert('RGB')
im.thumbnail((1800, 1800))
im.save(${JSON.stringify(dest)}, quality=86, optimize=True)
`;
  const p = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
  if (p.status !== 0) throw new Error(`縮圖失敗：${p.stderr || p.stdout}`);
  try { unlinkSync(tmp); } catch {}
}

function taipeiDateISO(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
