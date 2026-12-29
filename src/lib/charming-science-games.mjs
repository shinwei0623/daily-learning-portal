import { rm } from 'node:fs/promises';

/** Charming 建置不公開科學遊戲頁。 */
export const SCIENCE_GAMES_RELATIVE_PATH = 'science-games';

/**
 * 學校版保留科學遊戲。Charming 版在產出後刪除整個科學遊戲目錄，避免頁面與 math-sprint 連結留在成品裡。
 * @param {'charming' | 'ylsh'} brand
 * @returns {import('astro').AstroIntegration}
 */
export function charmingDropScienceGames(brand) {
  return {
    name: 'charming-drop-science-games',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        if (brand !== 'charming') return;
        const target = new URL(`${SCIENCE_GAMES_RELATIVE_PATH}/`, dir);
        await rm(target, { recursive: true, force: true });
        logger.info('已從 Charming 建置移除科學遊戲頁');
      },
    },
  };
}
