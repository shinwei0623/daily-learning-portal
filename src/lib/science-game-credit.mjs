const SCHOOL_MARKS = ['宜蘭高中', '員生合作社', 'ylsh', 'shinwei0623', 't231', '衛生組'];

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

/** 若資料有分品牌署名就依品牌取用；否則沿用單一 credit 欄。 */
export function creditForBrand(item, brand) {
  const byBrand = item?.creditByBrand;
  if (byBrand && typeof byBrand === 'object') {
    const key = brand === 'charming' ? 'charming' : 'ylsh';
    return String(byBrand[key] ?? '').trim();
  }
  return visibleGameCredit(item?.credit, brand);
}
