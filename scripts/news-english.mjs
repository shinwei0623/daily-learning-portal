/**
 * 英文時事：抓免費新聞來源、挑選適合高中生的題材、驗證改寫稿與資料來源。
 * 不得整篇轉貼原文；沒有可用來源或驗證失敗時改下一則／下一個來源。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isContentValidationError } from './llm-retry.mjs';

export const NEWS_WORD_MIN = 180;
export const NEWS_WORD_MAX = 250;
export const NEWS_VOCAB_COUNT = 6;
export const NEWS_MAX_AGE_DAYS = 10;
export const NEWS_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 DailyLearningPortal/1.0 (educational)';

export const BANNED_TOPIC =
  /\b(war|wars|missile|airstrike|killed|kills|kill|murder|dead|death|deaths|die|dies|died|suicide|weapon|weapons|shooting|terror|terrorism|bomb|rape|porn|nude|election|campaign|democrat|republican|taliban|hostage|invasion|genocide|massacre)\b/i;

const STOP = new Set([
  'about', 'after', 'again', 'their', 'there', 'these', 'those', 'which', 'while',
  'would', 'could', 'should', 'because', 'before', 'being', 'other', 'where',
  'people', 'world', 'still', 'using', 'through', 'every',
]);

export function newsArticlePath(root, date) {
  return path.join(root, 'src/content/english', `${date}-news-1.md`);
}

export function countEnglishWords(text) {
  return String(text || '')
    .replace(/[*_`]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function decodeXml(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

export function stripTags(value) {
  return decodeXml(String(value || ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function innerTag(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = String(block).match(re);
  return m ? m[1] : '';
}

export function parseRssItems(xml) {
  const items = [];
  const chunks = String(xml || '').split(/<item[\s>]/i).slice(1);
  for (const raw of chunks) {
    const block = raw.split(/<\/item>/i)[0];
    const encoded = innerTag(block, 'content:encoded') || innerTag(block, 'encoded');
    const description = innerTag(block, 'description');
    const link = stripTags(innerTag(block, 'link')) || stripTags(innerTag(block, 'guid'));
    items.push({
      title: stripTags(innerTag(block, 'title')),
      link,
      pubDate: stripTags(innerTag(block, 'pubDate') || innerTag(block, 'updated')),
      description: stripTags(description),
      content: stripTags(encoded || description),
    });
  }
  return items.filter((item) => item.title && item.link);
}

export function parsePubDateISO(pubDate) {
  const t = Date.parse(pubDate);
  if (!Number.isFinite(t)) {
    const m = String(pubDate || '').match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
    if (m) {
      const [, d, mo, y] = m;
      return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return '';
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(t));
}

export function daysBetween(isoA, isoB) {
  const a = Date.parse(`${isoA}T00:00:00Z`);
  const b = Date.parse(`${isoB}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round(Math.abs(a - b) / 86_400_000);
}

export function isBannedTopic(text) {
  return BANNED_TOPIC.test(String(text || ''));
}

export function isNewsInLevelsLevel3(item) {
  return /level\s*3/i.test(item.title) || /level-3/i.test(item.link);
}

export function cleanNewsBody(text) {
  return String(text || '')
    .replace(/^\d{1,2}-\d{1,2}-\d{4}\s+\d{1,2}:\d{2}\s+/, '')
    .replace(/Difficult words:[\s\S]*$/i, '')
    .replace(/You can watch the video[\s\S]*$/i, '')
    .replace(/The post [\s\S]*appeared first[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ngrams(text, n = 6) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const grams = [];
  for (let i = 0; i <= words.length - n; i++) grams.push(words.slice(i, i + n).join(' '));
  return grams;
}

export function overlapRatio(rewrite, source, n = 6) {
  const a = ngrams(rewrite, n);
  if (!a.length) return 0;
  const b = new Set(ngrams(source, n));
  let hit = 0;
  for (const g of a) if (b.has(g)) hit += 1;
  return hit / a.length;
}

export function sourceLooksComplete(source) {
  if (!source || typeof source !== 'object') return false;
  const site = String(source.site || '').trim();
  const title = String(source.title || '').trim();
  const url = String(source.url || '').trim();
  const published = String(source.published || '').trim();
  if (!site || !title || !url || !published) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  } catch {
    return false;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(published);
}

export function validateNewsArticle(article, { sourceText = '', expectedSource } = {}) {
  if (!article || typeof article !== 'object') throw new Error('英文時事回傳不是物件');
  const story = String(article.story || '').trim();
  const n = countEnglishWords(story);
  if (n < NEWS_WORD_MIN || n > NEWS_WORD_MAX) {
    throw new Error(`英文時事字數 ${n}，應介於 ${NEWS_WORD_MIN}–${NEWS_WORD_MAX}`);
  }
  if (!String(article.title || '').trim() || !String(article.title_zh || '').trim()) {
    throw new Error('英文時事缺少標題');
  }
  const intro = String(article.intro_zh || '').trim();
  if (intro.length < 12) throw new Error('英文時事缺少中文導讀');
  if (!article.words || article.words.length !== NEWS_VOCAB_COUNT) {
    throw new Error(`英文時事單字不是 ${NEWS_VOCAB_COUNT} 個`);
  }
  const lower = story.replace(/\*\*/g, '').toLowerCase();
  for (const item of article.words) {
    const word = String(item?.word || '').trim();
    if (!word) throw new Error('英文時事單字是空的');
    if (!lower.includes(word.toLowerCase())) {
      throw new Error(`英文時事短文未出現目標字 ${word}`);
    }
    for (const key of ['pos', 'def_zh', 'def_en', 'kk', 'ipa', 'example', 'example_zh']) {
      if (!String(item[key] || '').trim()) throw new Error(`英文時事單字缺少 ${key}`);
    }
  }
  const sources = Array.isArray(article.sources) ? article.sources : [];
  if (!sources.length) throw new Error('英文時事缺少資料來源');
  for (const source of sources) {
    if (!sourceLooksComplete(source)) throw new Error('英文時事資料來源不完整');
  }
  if (expectedSource) {
    const hit = sources.some((s) => s.url === expectedSource.url || s.title === expectedSource.title);
    if (!hit) throw new Error('英文時事資料來源與挑選的原文不符');
  }
  if (isBannedTopic(`${article.title} ${story}`)) {
    throw new Error('英文時事碰到禁用主題');
  }
  if (sourceText) {
    const ratio = overlapRatio(story.replace(/\*\*/g, ''), sourceText, 6);
    if (ratio > 0.28) throw new Error(`英文時事過於接近原文（重疊 ${(ratio * 100).toFixed(0)}%）`);
  }
  return true;
}

export function collectUsedNewsUrls(englishDir) {
  const used = new Set();
  if (!existsSync(englishDir)) return used;
  for (const name of readdirSync(englishDir)) {
    if (!name.endsWith('-news-1.md')) continue;
    const text = readFileSync(path.join(englishDir, name), 'utf8');
    for (const m of text.matchAll(/^\s+url:\s+"?(https?:[^"\n]+)"?/gm)) {
      used.add(m[1].trim());
    }
  }
  return used;
}

export function rankNewsCandidates(items, { today, source, usedUrls = new Set() }) {
  const maxAge = Number(source.max_age_days) > 0 ? Number(source.max_age_days) : NEWS_MAX_AGE_DAYS;
  const ranked = [];
  for (const item of items) {
    if (source.prefer_level3 && !isNewsInLevelsLevel3(item)) continue;
    if (usedUrls.has(item.link)) continue;
    const published = parsePubDateISO(item.pubDate) || parsePubDateISO(item.content);
    if (!published) continue;
    const age = daysBetween(today, published);
    if (age > maxAge) continue;
    const blob = `${item.title} ${item.content || item.description}`;
    if (isBannedTopic(blob)) continue;
    const body = cleanNewsBody(item.content || item.description);
    if (countEnglishWords(body) < 60) continue;
    ranked.push({
      ...item,
      published,
      body,
      site: source.name,
      sourceId: source.id,
      age,
    });
  }
  ranked.sort((a, b) => a.age - b.age || a.title.localeCompare(b.title));
  return ranked;
}

export async function fetchText(url, { fetchImpl = fetch, timeoutMs = 25_000 } = {}) {
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent': NEWS_USER_AGENT,
      Accept: 'application/rss+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5',
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`下載失敗 ${res.status}：${url}`);
  return res.text();
}

export async function loadSourceCandidates({
  sources,
  today,
  usedUrls,
  fetchImpl = fetch,
}) {
  const all = [];
  const errors = [];
  for (const source of sources) {
    try {
      const xml = await fetchText(source.feed, { fetchImpl });
      const items = parseRssItems(xml);
      const ranked = rankNewsCandidates(items, { today, source, usedUrls });
      all.push(...ranked);
    } catch (err) {
      errors.push(`${source.id}: ${err.message || err}`);
      console.log(`英文時事來源 ${source.name} 讀取失敗：${err.message || err}`);
    }
  }
  return { candidates: all, errors };
}

export function newsPrompt(candidate) {
  return `You write an original English current-events reading for Taiwan senior-high students (CEFR B2).
Use ONLY the facts in the source notes. Do NOT copy sentences from the source. Rewrite fully in your own words.
Return ONLY one JSON object. No markdown fence.
{
  "title": English title,
  "title_zh": Traditional Chinese title,
  "intro_zh": 2-3 sentences of Traditional Chinese (臺灣用字) guiding the reader,
  "topic": one of science, health, environment, culture, education, technology, society,
  "story": ${NEWS_WORD_MIN}-${NEWS_WORD_MAX} English words. Count before answering. Outside that range will be rejected. Wrap each target vocabulary word in **word** the first time it appears. Suitable for high-school students. No gore, no ads, no extreme political controversy.
  "words": array of ${NEWS_VOCAB_COUNT} objects:
    { "word", "pos", "def_zh" (Traditional Chinese), "def_en" (short), "kk" (Taiwan KK), "ipa", "example", "example_zh" },
  "sources": [{
    "site": ${JSON.stringify(candidate.site)},
    "title": ${JSON.stringify(candidate.title.replace(/\s*[–-]\s*level\s*\d+\s*$/i, ''))},
    "url": ${JSON.stringify(candidate.link)},
    "published": ${JSON.stringify(candidate.published)}
  }]
}
The sources array MUST keep the given site, title, url, and published date exactly.
Chinese must be Traditional Chinese.
Source title: ${candidate.title}
Source URL: ${candidate.link}
Source date: ${candidate.published}
Source notes:
${candidate.body}`;
}

export function isNewsSourceFailure(err) {
  if (isContentValidationError(err)) return true;
  const msg = String(err?.message || '');
  return /下載失敗|資料來源|過於接近原文|禁用主題|缺少中文導讀|來源/.test(msg);
}

export async function produceNewsWithFallback({ candidates, produce }) {
  if (!candidates.length) {
    throw new Error('沒有可用的英文時事來源。請檢查新聞 RSS 是否可讀，且題材適合高中生。');
  }
  const failures = [];
  for (const candidate of candidates) {
    try {
      const article = await produce(candidate);
      return { candidate, article, failures };
    } catch (err) {
      if (!isNewsSourceFailure(err)) throw err;
      failures.push({ url: candidate.link, message: String(err?.message || err) });
      console.log(`英文時事「${candidate.title}」未通過，改下一則：${err?.message || err}`);
    }
  }
  const detail = failures.map((item) => `${item.url}（${item.message}）`).join('；');
  throw new Error(`所有英文時事候選都失敗：${detail}`);
}

export function assertNewsMarkdownHasSources(markdown) {
  const text = String(markdown || '');
  if (!/資料來源|sources:/.test(text)) throw new Error('英文時事缺少資料來源');
  if (!/url:\s+"?https?:/.test(text)) throw new Error('英文時事缺少原文連結');
  if (!/published:\s+"?\d{4}-\d{2}-\d{2}/.test(text)) throw new Error('英文時事缺少原文發布日期');
  if (!/site:\s+"?[^"\n]+/.test(text)) throw new Error('英文時事缺少來源網站名稱');
  return true;
}
