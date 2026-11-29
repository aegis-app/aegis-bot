// ==========================================
// 📚 Embed 変換の共通部品
// ==========================================
// 📌 Embed 変換の共通部品（出典フッター、時刻・文字列の整形）。
// 📝 出典表記は「｜」区切り・括弧なしの確立書式で、種別ごとの実際の
// 情報源に合わせる（API.md §6 の表示義務に従う）。

// ------------------------------------------
// 📝 出典フッター
// ------------------------------------------
// 📌 気象庁が情報源の種別（警報・台風・洪水・土砂・竜巻・記録的短時間
// 大雨・線状降水帯・火山）。気象庁防災情報XML 由来は編集電文の明示が
// 必要で、書式は旧 Bot v1.30.x の防災系フッターと同一にする
export const JMA_FOOTER = "出典: 気象庁｜A.A.S 編集電文";

// 🏞️ 河川・ダム（国土交通省「川の防災情報」。値は速報値（未精査）で
// ある旨は Embed 本文にも併記する）
export const RIVER_FOOTER = "出典: 国土交通省 川の防災情報｜A.A.S 編集電文";

// 🌡️ 熱中症警戒アラート（環境省熱中症予防情報サイトからの提供情報を
// 利用している旨の明記が利用条件）
export const HEAT_FOOTER = "出典: 環境省熱中症予防情報サイトからの提供情報を利用｜A.A.S 編集電文";

// ------------------------------------------
// 🕐 時刻・文字列の整形
// ------------------------------------------
// 🕐 ISO 8601 の日時を JST の "YYYY/MM/DD HH:mm" 表記にする。
// 解釈できなければ原文を返す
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
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`;
}

// 📝 Discord の上限に収まるよう文字列を切り詰める（末尾に … を付ける）
export function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + "…";
}

// 📝 見出し（headline）と本文（text）を重複なくつなぐ。気象庁 XML では
// 見出しが本文の冒頭そのものになっていることが多く、そのまま連結
// すると同じ文が2回並ぶ（降灰予報の実電文で確認）。本文が見出しで
// 始まる場合は本文だけを、逆の場合も長い方だけを返す
export function joinHeadlineAndText(headline: string, text: string): string {
  const h = (headline ?? "").trim();
  const t = (text ?? "").trim();
  if (!h) return t;
  if (!t) return h;
  if (t.startsWith(h)) return t;
  if (h.startsWith(t)) return h;
  return `${h}\n${t}`;
}
