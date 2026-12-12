// ==========================================
// 📝 表示ラベル・色の純粋ヘルパー（volcano）
// ==========================================
// 📌 Embed（src/discord/embeds/volcano.ts）と地図描画
// （src/render/maps/）の双方が使う表示用ラベル・色・整形を、
// discord.js に依存しない domain 層へ分離したもの。
// 旧配置からの import 互換のため embeds 側が再 export する。
import type { VolcanoEvent } from "../types.js";

export function volcanoColor(e: Pick<VolcanoEvent, "category" | "level">): number {
  if (e.category === "噴火速報") return 0xd32f2f;
  if (e.level !== null && e.level >= 4) return 0xd32f2f;
  if (e.level !== null && e.level >= 3) return 0xef6c00;
  if (e.category === "噴火警報・予報") return 0xef6c00;
  return 0x607d8b;
}
