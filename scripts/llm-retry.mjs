/**
 * 產文時的兩種重試：
 * - 暫時性連線／HTTP（429、503、逾時）退避後再打一次
 * - 有回文字但檢查沒過（字數、JSON）就整段重寫
 * 兩段分開，避免 503 的退避被字數重試再乘一次。
 */

export const RETRYABLE_HTTP = new Set([429, 500, 502, 503, 504]);

/** 第一次立刻打，之後 15 秒、45 秒、90 秒。 */
export const TRANSIENT_BACKOFF_MS = [0, 15_000, 45_000, 90_000];

/** 字數、缺字、宜蘭字數或來源外數字等，重寫次數（含第一次）。 */
export const CONTENT_ATTEMPTS = 5;

const CONTENT_ERROR =
  /字數|單字不是|未出現目標字|回傳不是|找不到 JSON|宜蘭正文|超過 300|來源沒有的數字|沒有回傳文字|資料來源|過於接近原文|禁用主題|缺少中文導讀|缺少標題|缺少 /;

export class SkipModelError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SkipModelError';
    this.skipModel = true;
  }
}

export function isRetryableRequestError(err) {
  if (err?.skipModel) return false;
  const msg0 = String(err?.message || '');
  if (msg0.startsWith('Gemini ') || msg0.startsWith('OpenAI ')) {
    const status = Number((msg0.match(/^(?:Gemini|OpenAI) (\d+)/) || [])[1]);
    return RETRYABLE_HTTP.has(status);
  }
  let cur = err;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const name = String(cur.name || '');
    const code = String(cur.code || '');
    const msg = String(cur.message || '');
    if (name === 'ReferenceError' || name === 'SyntaxError' || name === 'RangeError') return false;
    if (name === 'AbortError' || name === 'TimeoutError') return true;
    if (name === 'TypeError' && /fetch failed/i.test(msg)) return true;
    if (
      code === 'UND_ERR_HEADERS_TIMEOUT' ||
      code === 'UND_ERR_BODY_TIMEOUT' ||
      code === 'UND_ERR_CONNECT_TIMEOUT' ||
      code === 'UND_ERR_SOCKET' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNRESET' ||
      code === 'ECONNREFUSED' ||
      code === 'EPIPE' ||
      code === 'EAI_AGAIN' ||
      code === 'ENOTFOUND'
    ) {
      return true;
    }
    if (/headers timeout|body timeout|connect timeout|socket hang up|fetch failed|the operation was aborted/i.test(msg)) {
      return true;
    }
    cur = cur.cause;
  }
  return false;
}

export function isContentValidationError(err) {
  if (!err || err.skipModel || isRetryableRequestError(err)) return false;
  if (err instanceof SyntaxError) return true;
  const msg = String(err.message || '');
  if (err instanceof TypeError && /Cannot read properties|is not a function/i.test(msg)) return true;
  return CONTENT_ERROR.test(msg);
}

export function describeError(err) {
  const parts = [err?.name, err?.message, err?.code, err?.cause?.code, err?.cause?.message].filter(Boolean);
  return [...new Set(parts.map((part) => String(part)))].join(' / ');
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitMs(delay, err) {
  const hinted = Number(err?.retryAfterMs);
  if (Number.isFinite(hinted) && hinted > 0) return Math.max(delay, hinted);
  return delay;
}

/**
 * 同一請求的暫時失敗。非暫時錯誤（含模型不存在）立刻丟出。
 * delays[0] 應為 0，代表第一次不等待。
 */
export async function retryTransient(operation, {
  delays = TRANSIENT_BACKOFF_MS,
  sleep = defaultSleep,
  label = '請求',
} = {}) {
  let lastErr;
  for (let i = 0; i < delays.length; i++) {
    const delay = waitMs(delays[i], lastErr);
    if (delay) {
      console.log(`${label} 暫時忙碌或連線失敗，${Math.round(delay / 1000)} 秒後重試（第 ${i + 1} 次）…`);
      await sleep(delay);
    }
    try {
      return await operation(i + 1);
    } catch (err) {
      lastErr = err;
      if (err?.skipModel || !isRetryableRequestError(err)) throw err;
      console.log(`${label} 這次沒有成功：${describeError(err).slice(0, 400)}`);
    }
  }
  throw lastErr;
}

/** 模型有回文字，但字數或格式不合格時重寫。連線錯誤不再這裡乘上另一輪退避。 */
export async function retryContent(operation, {
  attempts = CONTENT_ATTEMPTS,
  label = '產文',
} = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastErr = err;
      if (!isContentValidationError(err)) throw err;
      if (attempt === attempts) {
        console.log(`${label} 第 ${attempt} 次仍未通過檢查：${err.message}`);
        break;
      }
      console.log(`${label} 第 ${attempt} 次未通過檢查，將重新產生：${err.message}`);
    }
  }
  throw lastErr;
}
