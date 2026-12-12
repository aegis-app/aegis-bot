// ==========================================
// 📝 表示ラベル・色の純粋ヘルパー（heat）
// ==========================================
// 📌 Embed（src/discord/embeds/heat.ts）と地図描画
// （src/render/maps/）の双方が使う表示用ラベル・色・整形を、
// discord.js に依存しない domain 層へ分離したもの。
// 旧配置からの import 互換のため embeds 側が再 export する。
import type { HeatEvent } from "../types.js";

// 🕐 対象日（当日・翌日）のうち発表があるものを1行にまとめる
export function heatTargetLine(e: HeatEvent): string {
  const parts: string[] = [];
  if (e.target1.flag >= 1) parts.push(`当日（${e.target1.date}）`);
  if (e.target2.flag >= 1) parts.push(`翌日（${e.target2.date}）`);
  return parts.join(" / ");
}
