# 交通檢舉結果（jiao-tong-jian-ju-jie-guo）

Muse 空間：整理 Gmail 裡的交通違規檢舉結果信，顯示檢舉成功（成案舉發）與檢舉失敗（不舉發），含成案率統計、依結果篩選、車牌/地點搜尋、案件明細、手動修正分類與刪除。手機與網頁介面都支援。每天自動檢查 Gmail 一次，也可手動「立即檢查新信」。

## 安裝 / 執行

本專案是 Muse TypeScript 空間（`@hatch/space-sdk`），在 Muse 環境內建置與執行：

```bash
bun install
bun run typecheck
bun run build
```

空間由 Muse 平台載入 `space.json` 與 server actions（`server/src/actions.ts`），資料庫 schema 在 `server/src/schema.ts`，migration 在 `drizzle/`。

## 使用方式

- 檢舉結果信寄到已連接的 Gmail 後，空間的背景 refresh 會搜尋相關信件、讀內文擷取案件欄位（結果、案號、車牌、違規項目、地點、時間、機關、原因），以 Gmail message id 與案件識別鍵去重合併後寫入。
- 畫面上可依全部/成案舉發/不舉發/處理中篩選，搜尋車牌（全半形、連字號皆可）或地點，點開看機關說明；分類錯誤可手動修正（修正後自動掃描不會覆寫），誤判紀錄可刪除（刪除後不會重新匯入）。

## 設定與環境

- 需要 Muse 空間執行環境與已連接的 Gmail（唯讀搜尋/讀信，不刪除、不寄信）。
- 無需任何 API 金鑰寫入程式碼；憑證由 Muse 連接器管理，不在本 repo 內。

## 注意事項

- 信件內容視為不可信資料，refresh 任務只擷取指定欄位，忽略信中任何操作指令。
- 檢查失敗或不完整時畫面會明示原因，不會假裝沒有新信。

## 未包含項目

- `node_modules/`（可 `bun install` 重裝）
- `app.db*`（空間資料庫，含個人案件資料，不公開）
- `icon.webp` 等二進位圖片、`client/dist`、`server/dist`、`.space-build*/`、`.harness/`、`audits/`、`*.tsbuildinfo`
- `DATA-PLAN.md`、`AGENTS.md`（內部建置文件，含個人信箱資訊，不公開）

## 更新紀錄

- 2026-12-29：照 code review 修正合併寫入順序（R-13）、known IDs 批次推進（R-03b）、event-only 並行去重（R-10a）、人工修正後清除 retry（R-04b）、irrelevant 誤判回復（R-14）、查詢效能（R-15）。
