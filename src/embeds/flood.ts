// ==========================================
// 🏞️ 指定河川洪水予報の埋め込み
// ==========================================
// 📌 A2S の洪水予報イベントを Discord 埋め込みにする。
// ⚠️ 重要度（氾濫発生=5 〜 氾濫注意=2、解除=0）で色を切り替え、
// 対象観測所の水位状況を並べる。

import { EmbedBuilder } from "discord.js";
import type { FloodEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, truncateText } from "./common.js";

// ⚠️ 重要度に応じた埋め込みの色
function floodColor(severity: number): number {
  if (severity >= 5) return 0x8e24aa;
  if (severity >= 4) return 0xe53935;
  if (severity >= 3) return 0xef6c00;
  if (severity >= 2) return 0xfdd835;
  return 0x43a047;
}

// ------------------------------------------
// 🏞️ 洪水予報の埋め込みを組み立てる
// ------------------------------------------
export function buildFloodEmbed(e: FloodEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${e.category} ${e.river}`)
    .setColor(floodColor(e.severity))
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true },
      { name: "発表官署", value: e.office, inline: true },
    );
  if (e.area) embed.addFields({ name: "予報区域", value: e.area, inline: true });
  const body = e.headline || e.text;
  if (body) embed.setDescription(truncateText(body, 1000));
  if (e.stations.length > 0) {
    const lines = e.stations.map((s) => {
      const parts = [s.name];
      if (s.waterLevel) parts.push(`水位 ${s.waterLevel}m`);
      if (s.condition) parts.push(s.condition);
      return parts.join(" ");
    });
    embed.addFields({ name: "観測所の状況", value: truncateText(lines.join("\n"), 1000) });
  }
  return embed;
}
