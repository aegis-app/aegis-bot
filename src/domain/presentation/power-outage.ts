// ==========================================
// 📝 表示ラベル・色の純粋ヘルパー（power-outage）
// ==========================================
// 📌 Embed（src/discord/embeds/power-outage.ts）と地図描画
// （src/render/maps/）の双方が使う表示用ラベル・色・整形を、
// discord.js に依存しない domain 層へ分離したもの。
// 旧配置からの import 互換のため embeds 側が再 export する。
import type { PowerOutageEvent } from "../types.js";

// 🎨 色: 発生中は橙（1万戸以上は赤）、復旧は緑
export function powerOutageColor(e: Pick<PowerOutageEvent, "status" | "totalHouseholds">): number {
  if (e.status === "recovered") return 0x43a047;
  return e.totalHouseholds !== null && e.totalHouseholds >= 10000 ? 0xd32f2f : 0xef6c00;
}
