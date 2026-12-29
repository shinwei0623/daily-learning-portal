# 日日學

非營利公益學習網站：每天準備入門與普通英語短文、一篇英文時事，以及一則 300 字以內、附來源與授權圖片的宜蘭歷史／地理見聞，並可一鍵列印 A4 或下載 PDF。

本專案由助理以**職員／工作帳號**託管與發布，使用者只需收到網址。請不要推送到個人 GitHub 帳號 `@shinwei0623`。

## 本機預覽

需要 Node.js 22 以上。

```bash
cd daily-learning-portal
npm install
npm run dev
```

完整建置（靜態檔在 `dist/`，可重建，原始碼不放在 dist/build 資料夾裡）：

```bash
npm run build
npm run pdf          # 需本機有 Chrome／Chromium，產出 public/pdfs 與 dist/pdfs
npm run preview
```

## 每日自動產文

GitHub Actions 每天跑三次（台灣沒有日光節約，台北時間 = UTC+8）。主跑避開整點；若 GitHub 延遲或略過，後面兩次會再試。同一天的內容若已齊（入門兩篇、普通兩篇、英文時事一篇、宜蘭一則），產文程式直接結束，也不會做出空的 git 提交。

| 用途 | 台北時間 | cron（UTC） |
| --- | --- | --- |
| 主跑 | 05:17 | `17 21 * * *`（前一日 21:17 UTC） |
| 備援 | 06:47 | `47 22 * * *`（前一日 22:47 UTC） |
| 備援 | 07:37 | `37 23 * * *`（前一日 23:37 UTC） |

以 12 月 10 日早上為例：主跑是 12 月 9 日 21:17 UTC，兩次備援是 12 月 9 日 22:47 與 23:37 UTC。

`workflow_dispatch` 仍可手動跑。推上 `main` 時只建置並發布，不產新文。

Gemini 若回 503、429，或連線逾時，會先等 15 秒、45 秒、90 秒再試，然後換備用模型。英語短文（字數須在 80–130）或宜蘭正文檢查沒過時，會重新產生，最多共 5 次才算失敗。宜蘭某一題在這 5 次後仍未通過，或圖片下不來，會把該題記入 `failed_on` 並改寫下一個有授權圖片的題目，已經寫好的英語短文不會因此被捨棄。只有每一題都失敗，或錯誤是連線、模型服務而不是單一題的內容問題時，這次產文才會失敗，當天不提交。

若尚未設定 API 鑰匙，排程不會產新文，但仍會發布既有內容。需要在倉庫的 Secrets 設定**其中一個**：

| Secret 名稱 | 說明 |
| --- | --- |
| `GEMINI_API_KEY` | 建議。至 Google AI Studio 申請 Gemini API 鑰匙 |
| `OPENAI_API_KEY` | 備用 |
| `CHARMING_DISPATCH_TOKEN` | 選用。學校站**成功寫入新內容**後，用來通知 Charming 站立刻同步。沒有這把鑰匙時學校站照常發布，不會因此失敗 |

### 通知 Charming 站

Charming 站倉庫是 `Charming-share/Charming-share.github.io`，工作流程 `.github/workflows/sync-daily-learning.yml`。學校站這次環境無法直接改那個倉庫，請擁有推送權限的人把觸發改成下面這樣（保留原本的品牌字樣檢查，不要拿掉 `宜蘭高中|員生合作社|ylsh|shinwei0623`）：

```yaml
on:
  schedule:
    # 台北 08:07 = 當日 00:07 UTC。學校站成功產出新內容時會另以 repository_dispatch 立刻觸發；這段只做備援。
    - cron: "7 0 * * *"
  workflow_dispatch:
  repository_dispatch:
    types: [daily-learning-ready]
```

請拿掉舊的 `40 22 * * *`（台北 06:40）。否則備援若拖到 06:47 才產文，Charming 會在內容更新前就建置。

`CHARMING_DISPATCH_TOKEN` 加在**學校站倉庫**（本倉庫）的 Actions secrets，不要寫進程式：

1. 用對 Charming 倉庫有寫入權限的帳號建立權杖。Fine-grained PAT：只勾 `Charming-share/Charming-share.github.io`，Repository permission 的 Contents 設為 Read and write（GitHub 規定 `POST /repos/{owner}/{repo}/dispatches` 要這個權限；Metadata 的 Read 會自動帶上）。Classic PAT 則用 `public_repo` 即可，因為該倉庫是公開的。
2. 本倉庫 Settings → Secrets and variables → Actions → New repository secret。名稱必須是 `CHARMING_DISPATCH_TOKEN`。
3. Charming 工作流程合併到 `main` 之後，學校站成功提交新內容才會送出 `repository_dispatch`，event type 是 `daily-learning-ready`。在那之前，Charming 仍只靠自己的排程。

這把權杖也能改 Charming 倉庫的檔案，請只授權那一個倉庫，不要拿去別處共用。

可選變數：`GEMINI_MODEL`（預設 `gemini-3.8-flash`；忙碌或不可用時會改試 `gemini-3.6-flash`、`gemini-3.5-flash-lite`）、`SITE_URL`、`BASE_PATH`（若以 `username.github.io/repo-name/` 發布，設為 `/repo-name/`）。建置品牌預設 `BRAND=ylsh`（宜蘭高中員生合作社頁尾與連結，學校站不變）；`BRAND=charming` 會改為 Charming 支持文案與粉專連結。可用 `BRAND_LINK_LABEL`、`BRAND_LINK_URL`、`SUPPORTER_TEXT` 覆寫。

宜蘭見聞採「先有來源再改寫」：題目與摘錄在 `src/data/yilan-topics.json`。沒有可用授權圖片（`download_url`）的題目會被跳過，以免無圖或授權不明的內容自動上線。

英語短文由字庫抽字。`src/data/wordbank-*.json` 是精簡常用字，**不是**大考中心全文。完整官方字表請依非營利條件自行從官方 PDF 匯入。

英文時事每天一篇，程度約 CEFR B2、約 180–250 字。產文會讀 `src/data/news-sources.json`：先用教育資源裡的 News in Levels（優先 Level 3），再備援 BBC News 科學與環境、NASA、VOA Learning English。只取適合高中生的真實新聞，避開血腥、政治爭議過激與廣告；依事實改寫成原創短文，文末必須有資料來源（網站名稱、原文標題、連結、發布日期）。沒有可用來源或驗證失敗時改下一則，不會上線缺來源的文章。網址為 `/english/news/` 與 `/english/news/YYYY-MM-DD/`。

普通程度範圍依大學入學考試中心《高中英文參考詞彙表》（111 學年度起適用，6,005 字）；入門程度依十二年國教課綱英語文領域附錄五（約 2,000 字）。字表著作權屬財團法人大學入學考試中心基金會，僅供非營利使用，轉載須註明出處。

## 發布（職員帳號）

1. 用職員 GitHub 帳號開一個**新的公開倉庫**（不要用 `@shinwei0623`）。
2. 把本目錄推上去。
3. 倉庫 Settings → Pages → Build and deployment 選 GitHub Actions。
4. 加入 `GEMINI_API_KEY` secret。
5. 若網址是 `https://<職員帳號>.github.io/<倉庫名>/`，在 Actions variables 設 `BASE_PATH=/<倉庫名>/` 與 `SITE_URL=https://<職員帳號>.github.io/<倉庫名>`。
6. 手動跑一次工作流程，確認 Pages 網址可開啟。

## 內容與版面

- `/` 今日總覽（入門、普通、英文時事三欄）
- `/english/` 三欄入口；`/english/junior/`、`/english/senior/`、`/english/news/` 與依日期的檔案頁
- `/english/news/YYYY-MM-DD/` 英文時事文章（文末資料來源；另有 `/print/` 列印版）
- `/yilan/` 與 `/yilan/YYYY-MM-DD/` 見聞頁（含列印 A4 與 PDF）
- `/science-games/` 科學遊戲列表（含遊戲研究室入口；僅學校版產出）
- `/games/` 遊戲研究室：十一款小遊戲，另開原網站，頁面不印出遊戲網址。Charming 版由主導覽進入，且不產出科學遊戲頁
- `/resources/` 教育資源分享（只連官方免費網站）
- `/about/` 出處與授權說明

列印使用 CSS `@page { size: A4; margin: 12mm; }`，並另有列印版面與 PDF。
