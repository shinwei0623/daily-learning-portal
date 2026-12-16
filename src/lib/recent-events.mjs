const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 近期活動。資料在 src/data/events.json，每天建置時依台北日期過濾。
 *
 * 每筆活動：
 * - title：標題
 * - location：地點
 * - schedule：日期與開放時間說明
 * - endDate：結束日期（含當天）。建置日的台北日期超過這天就不顯示
 * - url：官方來源連結
 * - sourceLabel：連結文字，例如機關介紹頁的名稱
 * - relatedTopic：最相關主題頁。null 表示與現有主題沒有足夠關聯，
 *   活動未結束時顯示在每一天的宜蘭見聞頁底部，不連到特定主題。
 *   若要掛主題，設成 { "id": "<yilan-topics.json 的 id>", "date": "YYYY-MM-DD" }。
 *   date 可省略，會連回該主題 used_on 的最後一天。
 *   有設主題時，只出現在該主題 used_on 的宜蘭見聞頁，並連回 date 那一頁。
 * - lines：可選。同一活動裡較早結束的句子（例如某件原件），各有自己的 endDate。
 *   句子到期只拿掉那一行，活動本體仍依 endDate 顯示。
 */

export function taipeiISODate(now = new Date()) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  assertDate(formatted, '台北日期');
  return formatted;
}

export function isStillOpen(today, endDate) {
  return today <= endDate;
}

function assertDate(value, label) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new Error(`${label}須為 YYYY-MM-DD，收到「${value}」。`);
  }
}

function requireText(event, key, label) {
  const value = event?.[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`活動「${event?.id || '未命名'}」缺少${label}。`);
  }
  return value.trim();
}

export function resolveRelatedTopic(event, topics) {
  if (!Object.prototype.hasOwnProperty.call(event, 'relatedTopic')) {
    throw new Error(`活動「${event.id || '未命名'}」要設定 relatedTopic。沒有對應主題時請設為 null。`);
  }
  const related = event.relatedTopic;
  if (related == null) return null;
  const id = requireText(related, 'id', '主題 id');
  const topic = (topics || []).find((item) => item.id === id);
  if (!topic) {
    throw new Error(`活動「${event.id}」找不到主題「${id}」。`);
  }
  const dates = Array.isArray(topic.used_on) ? topic.used_on.filter((day) => DATE_RE.test(day)) : [];
  if (!dates.length) {
    throw new Error(`活動「${event.id}」的主題「${id}」還沒有對應的宜蘭見聞頁。`);
  }
  const date = related.date || dates[dates.length - 1];
  assertDate(date, `活動「${event.id}」要連回的日期`);
  if (!dates.includes(date)) {
    throw new Error(`活動「${event.id}」要連回的 ${date} 不在主題「${id}」已刊出的日期裡。`);
  }
  const label = typeof related.label === 'string' && related.label.trim()
    ? related.label.trim()
    : String(topic.title_hint || date);
  return { id, date, label, dates };
}

export function visibleEvents({ events, topics, pageDate, today }) {
  assertDate(pageDate, '頁面日期');
  assertDate(today, '建置日期');
  if (!Array.isArray(events)) throw new Error('活動資料須為陣列。');

  const visible = [];
  for (const event of events) {
    const id = requireText(event, 'id', 'id');
    const title = requireText(event, 'title', '標題');
    const location = requireText(event, 'location', '地點');
    const schedule = requireText(event, 'schedule', '日期說明');
    const url = requireText(event, 'url', '官方連結');
    const sourceLabel = requireText(event, 'sourceLabel', '官方連結文字');
    if (!/^https:\/\//.test(url)) {
      throw new Error(`活動「${id}」的官方連結須為 https。`);
    }
    const endDate = event.endDate;
    assertDate(endDate, `活動「${id}」的結束日期`);
    const related = resolveRelatedTopic(event, topics);
    if (!isStillOpen(today, endDate)) continue;
    if (related && !related.dates.includes(pageDate)) continue;

    const lines = [];
    for (const line of event.lines ?? []) {
      const text = requireText({ ...line, id }, 'text', '內文');
      assertDate(line.endDate, `活動「${id}」句子的結束日期`);
      if (!isStillOpen(today, line.endDate)) continue;
      lines.push({ text, endDate: line.endDate });
    }

    visible.push({
      id,
      title,
      location,
      schedule,
      endDate,
      url,
      sourceLabel,
      lines,
      topicLink: related ? { id: related.id, date: related.date, label: related.label } : null,
    });
  }
  return visible;
}
