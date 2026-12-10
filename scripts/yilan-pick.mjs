/**
 * 宜蘭選題與失敗改題。
 * 有授權圖的題才會進候選。沒用過、也沒失敗過的題依 JSON 順序先用。
 * 產文檢查或圖片失敗會記入 failed_on，隔天不再當成沒用過的題優先選。
 */
import { isContentValidationError } from './llm-retry.mjs';

export function isYilanTopicFailure(err) {
  if (isContentValidationError(err)) return true;
  const msg = String(err?.message || '');
  return /下載圖片失敗|縮圖失敗|YAML frontmatter|缺少 YAML frontmatter/.test(msg);
}

function lastMarkedDate(topic) {
  const dates = [...(topic.used_on || []), ...(topic.failed_on || [])];
  return dates.sort().at(-1) || '';
}

export function orderYilanCandidates(topics, today) {
  const withImage = (topics || []).filter((topic) => topic?.image?.download_url);
  if (!withImage.length) {
    throw new Error('沒有已備妥授權圖片的宜蘭題目。請先在 src/data/yilan-topics.json 補上 download_url 與授權資訊。');
  }
  const unused = withImage.filter((topic) => !(topic.used_on || []).length && !(topic.failed_on || []).length);
  const unusedSet = new Set(unused);
  const rest = withImage.filter((topic) => !unusedSet.has(topic) && !(topic.used_on || []).includes(today));
  rest.sort((a, b) => {
    const byDate = lastMarkedDate(a).localeCompare(lastMarkedDate(b));
    return byDate || String(a.id).localeCompare(String(b.id));
  });
  if (!unused.length && !rest.length) {
    throw new Error('本日已用盡所有已備妥圖片的宜蘭題目。');
  }
  return [...unused, ...rest];
}

export function markYilanFailure(topic, today) {
  topic.failed_on = [...new Set([...(topic.failed_on || []), today])];
}

export function markYilanUse(topic, today) {
  topic.used_on = [...new Set([...(topic.used_on || []), today])];
}

/**
 * produce 應已含單題的內容重試。這裡只在該題確定失敗後改下一題。
 * 連線或模型服務錯誤不是單一題的內容問題，立刻丟出，不記失敗、也不把後面的題燒完。
 */
export async function produceYilanWithFallback({ topics, today, produce }) {
  const candidates = orderYilanCandidates(topics, today);
  const failures = [];
  for (const topic of candidates) {
    try {
      const article = await produce(topic);
      markYilanUse(topic, today);
      return { topic, article, failures };
    } catch (err) {
      if (!isYilanTopicFailure(err)) throw err;
      markYilanFailure(topic, today);
      failures.push({ id: topic.id, message: String(err?.message || err) });
      console.log(`宜蘭題「${topic.id}」在重試後仍失敗，改挑下一題：${err?.message || err}`);
    }
  }
  const detail = failures.map((item) => `${item.id}（${item.message}）`).join('；');
  throw new Error(`所有宜蘭候選題產文都失敗：${detail}`);
}
