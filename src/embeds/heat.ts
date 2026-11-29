// ==========================================
// 🌡️ 熱中症警戒アラートの埋め込み
// ==========================================
// 📌 A2S の熱中症イベントを Discord 埋め込みにする。
// 🌡️ レベル: 1=熱中症警戒アラート / 2=特別警戒の判定中 /
// 3=熱中症特別警戒アラート。全解除は専用の埋め込み。

import { EmbedBuilder } from "discord.js";
import type { HeatEvent } from "../types.js";
import { HEAT_FOOTER, isoToJstLabel } from "./common.js";

// 🌡️ レベルに応じた埋め込みの色
function heatColor(level: number): number {
  if (level >= 3) return 0x8e24aa;
  if (level >= 2) return 0xe53935;
  return 0xef6c00;
}

// ------------------------------------------
// 🌡️ 熱中症警戒アラートの埋め込みを組み立てる
// ------------------------------------------
export function buildHeatEmbed(e: HeatEvent): EmbedBuilder {
  const title = e.levelName || (e.level >= 3 ? "熱中症特別警戒アラート" : "熱中症警戒アラート");
  const embed = new EmbedBuilder()
    .setTitle(`${title} ${e.prefName}`)
    .setDescription("熱中症の危険が高まっています。こまめな水分補給と休憩を心がけてください。")
    .setColor(heatColor(e.level))
    .setFooter({ text: HEAT_FOOTER })
    .addFields({ name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true });
  if (e.maxWbgt !== null) {
    const station = e.maxWbgtStation ? `（${e.maxWbgtStation}）` : "";
    embed.addFields({ name: "日最高WBGT", value: `${e.maxWbgt}${station}`, inline: true });
  }
  return embed;
}

// 🌡️ 全解除の埋め込み
export function buildHeatAllReleasedEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("熱中症警戒アラートはすべて解除されました")
    .setDescription("発表されていた熱中症警戒アラートはすべて解除されました。")
    .setColor(0x43a047)
    .setFooter({ text: HEAT_FOOTER });
}
