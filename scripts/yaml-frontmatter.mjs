/**
 * 產文 Markdown 的 YAML frontmatter 安全輸出與讀回檢查。
 * 字串一律雙引號（含 true/yes/on/null/數字樣字串、中文、冒號、引號）。
 * 僅 slot 等指定欄位保持數字。
 */
import { parse, stringify } from 'yaml';

const DUMP_OPTS = {
  defaultStringType: 'QUOTE_DOUBLE',
  defaultKeyType: 'PLAIN',
  lineWidth: 0,
};

export const DEFAULT_NUMERIC_FIELDS = ['slot'];

export function asString(value) {
  if (value == null) return '';
  return String(value);
}

export function coerceStringFields(data, { numericFields = DEFAULT_NUMERIC_FIELDS } = {}) {
  const numeric = new Set(numericFields);
  function walk(value, key) {
    if (Array.isArray(value)) return value.map((item) => walk(item, key));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, k);
      return out;
    }
    if (numeric.has(key)) {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) {
        throw new Error(`欄位 ${key} 應為數字，實際是 ${JSON.stringify(value)}`);
      }
      return n;
    }
    return asString(value);
  }
  return walk(data, '');
}

export function dumpFrontmatter(data, options) {
  const yaml = stringify(coerceStringFields(data, options), DUMP_OPTS);
  return `---\n${yaml}---\n\n`;
}

export function parseMarkdownFrontmatter(markdown) {
  const m = String(markdown).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) throw new Error('缺少 YAML frontmatter');
  return parse(m[1], {
    customTags: ['timestamp'],
    merge: true,
    schema: 'core',
  });
}

export function assertStringFields(data, { numericFields = DEFAULT_NUMERIC_FIELDS } = {}) {
  const numeric = new Set(numericFields);
  const issues = [];
  function walk(value, path) {
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${path}.${i}`));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        walk(v, path ? `${path}.${k}` : k);
      }
      return;
    }
    const key = path.split('.').filter(Boolean).at(-1);
    if (numeric.has(key) && typeof value === 'number' && Number.isFinite(value)) return;
    if (typeof value !== 'string') {
      const kind = value === null ? 'null' : typeof value;
      issues.push(`${path || '(root)'} 應為字串，實際是 ${kind}（${JSON.stringify(value)}）`);
    }
  }
  walk(data, '');
  if (issues.length) {
    throw new Error(`YAML frontmatter 欄位型別錯誤：\n${issues.join('\n')}`);
  }
  return data;
}

export function assertMarkdownStringFields(markdown, options) {
  return assertStringFields(parseMarkdownFrontmatter(markdown), options);
}
