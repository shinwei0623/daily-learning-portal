const SCHOOL_MARKS = ['宜蘭高中', '員生合作社', 'ylsh', 'shinwei0623'];

export function hasSchoolMark(value) {
  const text = String(value ?? '').toLowerCase();
  return SCHOOL_MARKS.some((mark) => text.includes(mark.toLowerCase()));
}

/** Charming 版不輸出含校方字樣的標註；其他標註兩邊都顯示。 */
export function visibleGameCredit(credit, brand) {
  const text = String(credit ?? '').trim();
  if (!text) return '';
  if (brand === 'charming' && hasSchoolMark(text)) return '';
  return text;
}
