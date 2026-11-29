// ==========================================
// 📝 埋め込み共通部品
// ==========================================
// 📝 通知埋め込みで共通に使う表記・整形の部品。
// 出典フッターは A2S 編集電文の表記ルールに従う:
// 自前編集した内容には出典を明記し「A.A.S 編集電文」を付ける。

// ------------------------------------------
// 📝 出典フッター
// ------------------------------------------
// 🌍 地震情報の出典
export const QUAKE_FOOTER = "出典: 気象庁・P2P地震情報｜A.A.S 編集電文";
// 🚨 緊急地震速報（警報）の出典
export const EEW_WARN_FOOTER = "出典: 気象庁 緊急地震速報（警報）｜A.A.S 編集電文";
// 🚨 緊急地震速報（予報）の出典
export const EEW_FORECAST_FOOTER = "出典: 気象庁 緊急地震速報（予報）｜A.A.S 編集電文";
// 🌊 津波情報の出典
export const TSUNAMI_FOOTER = "出典: 気象庁・P2P地震情報（津波情報）｜A.A.S 編集電文";
// 📌 気象庁 XML 系の出典
export const JMA_FOOTER = "出典: 気象庁｜A.A.S 編集電文";
// 🏞️ 河川・ダムの出典
export const RIVER_FOOTER = "出典: 国土交通省 川の防災情報｜A.A.S 編集電文";
// 🌡️ 熱中症の出典
export const HEAT_FOOTER = "出典: 環境省熱中症予防情報サイトからの提供情報を利用｜A.A.S 編集電文";

// ------------------------------------------
// 🕐 時刻表記の整形
// ------------------------------------------
// 📝 ISO 8601 を JST の "YYYY/MM/DD HH:mm" にする。解析できなければ原文
export function isoToJstLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`;
}

// 📝 長すぎる文を最大長に切り詰める（末尾に …）
export function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

// 📝 見出しと本文の重なりを避けて連結する。
// 本文が見出しで始まっている場合は本文だけを返し、そうでなければ
// 見出し + 改行 + 本文にする。どちらか空ならもう一方だけを返す。
export function joinHeadlineAndText(headline: string, text: string): string {
  const h = headline.trim();
  const t = text.trim();
  if (!h) return t;
  if (!t) return h;
  if (t.startsWith(h)) return t;
  return `${h}\n${t}`;
}
