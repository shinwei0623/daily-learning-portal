import { readFile, writeFile } from 'node:fs/promises';

/** 相對 dist 根目錄。public/ 裡的同名檔會原樣複製過來。 */
export const PINGAN_GAME_RELATIVE_PATH = 'games/pingan-shunxing-cheng/index.html';

function footerAuthorPattern() {
  return /<br>\s*作者 YLSH員生合作社協作(?=\s*<\/footer>)/g;
}

/**
 * 學校版原樣保留頁尾。Charming 版拿掉「作者 YLSH員生合作社協作」以及前面那顆只為換行的 br。
 * @param {string} html
 * @param {string | undefined} brand
 */
export function pinganHtmlForBrand(html, brand) {
  const source = String(html ?? '');
  if (brand !== 'charming') return source;
  const next = source.replace(footerAuthorPattern(), '');
  if (next === source) {
    throw new Error(
      'Charming 建置找不到平安順興城頁尾的「<br>作者 YLSH員生合作社協作」，無法移除學校作者標註。',
    );
  }
  return next;
}

/**
 * 靜態遊戲頁不經 Astro 模板，所以在 public 複製進 dist 之後再處理。
 * 學校版不寫檔，public/ 原文維持學校版。
 * @param {'charming' | 'ylsh'} brand
 * @returns {import('astro').AstroIntegration}
 */
export function charmingPinganFooter(brand) {
  return {
    name: 'charming-pingan-footer',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        if (brand !== 'charming') return;
        const fileUrl = new URL(PINGAN_GAME_RELATIVE_PATH, dir);
        let html;
        try {
          html = await readFile(fileUrl, 'utf8');
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            throw new Error(
              `Charming 建置找不到 ${PINGAN_GAME_RELATIVE_PATH}，無法移除頁尾作者標註。`,
              { cause: error },
            );
          }
          throw error;
        }
        await writeFile(fileUrl, pinganHtmlForBrand(html, 'charming'));
        logger.info('已移除平安順興城頁尾的學校作者標註');
      },
    },
  };
}
