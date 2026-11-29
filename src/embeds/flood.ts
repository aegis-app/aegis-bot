// ==========================================
// 🏞️ 指定河川洪水予報の Embed
// ==========================================
// 🏞️ 指定河川洪水予報の Embed。標題（title）をそのままタイトルにし、
// 解除は色と表記で示す。

import { EmbedBuilder } from "discord.js";
import type { FloodEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText, setEventTimestamp } from "./common.js";

export function floodColor(e: Pick<FloodEvent, "severity" | "cancelled">): number {
  if (e.cancelled || e.severity <= 0) return 0x43a047;
  if (e.severity >= 5) return 0x8e24aa;
  if (e.severity === 4) return 0xd32f2f;
  if (e.severity === 3) return 0xef6c00;
  return 0xf9a825;
}

// 📍 対象観測所の現況行（上位8件まで）
export function floodStationLines(e: FloodEvent, limit = 8): string[] {
  return (e.stations ?? []).slice(0, limit).map((s) => {
    const parts = [s.name];
    if (s.waterLevel) parts.push(`水位 ${s.waterLevel}m`);
    if (s.condition) parts.push(s.condition);
    return parts.join(" / ");
  });
}

// ------------------------------------------
// 🏞️ 洪水予報 Embed の構築
// ------------------------------------------
export function buildFloodEmbed(e: FloodEvent): EmbedBuilder {
  const title = e.title || `${e.river} ${e.category}`;
  const embed = new EmbedBuilder()
    .setTitle(e.cancelled ? `${title}（解除）` : title)
    .setColor(floodColor(e))
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "対象河川", value: (e.rivers?.length ? e.rivers : [e.river]).join("、") || "不明", inline: true },
      { name: "予報区域", value: e.area || "不明", inline: true },
      { name: "種別", value: e.category || "不明", inline: true },
      { name: "発表官署", value: e.office || "不明", inline: true },
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
    );
  const desc = joinHeadlineAndText(e.headline, e.text);
  if (desc) embed.setDescription(truncateText(desc, 1200));
  const lines = floodStationLines(e);
  if (lines.length > 0) {
    const rest = (e.stations?.length ?? 0) - lines.length;
    embed.addFields({
      name: "対象観測所の現況",
      value: lines.join("\n") + (rest > 0 ? `\nほか${rest}観測所` : ""),
    });
  }
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}
