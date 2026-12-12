// ==========================================
// 📝 表示ラベル・色の純粋ヘルパー（common）
// ==========================================
// 📌 Embed（src/discord/embeds/common.ts）と地図描画
// （src/render/maps/）の双方が使う表示用ラベル・色・整形を、
// discord.js に依存しない domain 層へ分離したもの。
// 旧配置からの import 互換のため embeds 側が再 export する。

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
