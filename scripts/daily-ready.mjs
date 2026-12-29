/**
 * 判斷某一天的產文是否已經齊，讓備援排程直接跳過。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ENGLISH_LEVELS = ['junior', 'senior'];
export const ENGLISH_SLOTS = [1, 2];

export function englishLevelReady(root, date, level) {
  return ENGLISH_SLOTS.every((slot) => existsSync(
    path.join(root, 'src/content/english', `${date}-${level}-${slot}.md`),
  ));
}

export function newsReady(root, date) {
  const file = path.join(root, 'src/content/english', `${date}-news-1.md`);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, 'utf8');
  return /site:\s+"?[^"\n]+/.test(text)
    && /url:\s+"?https?:/.test(text)
    && /published:\s+"?\d{4}-\d{2}-\d{2}/.test(text)
    && /title:\s+"?[^"\n]+/.test(text);
}

export function yilanReady(root, date) {
  return existsSync(path.join(root, 'src/content/yilan', `${date}.md`));
}

/** 入門兩篇、普通兩篇、英文時事一篇、宜蘭一則都在。 */
export function dailyContentReady(root, date) {
  return ENGLISH_LEVELS.every((level) => englishLevelReady(root, date, level))
    && newsReady(root, date)
    && yilanReady(root, date);
}
