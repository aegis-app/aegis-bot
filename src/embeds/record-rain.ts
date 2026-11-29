// ==========================================
// 🌧️ 記録的短時間大雨情報の Embed
// ==========================================
// 🌧️ 記録的短時間大雨情報の Embed。雨量の種別（観測 / 解析雨量）は
// 見出し文の文面上の区別を A2S が保持したもので、そのまま示す。

import { EmbedBuilder } from "discord.js";
import type { RecordRainEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText, setEventTimestamp } from "./common.js";

export function rainfallTypeLabel(type: RecordRainEvent["rainfallType"]): string {
  if (type === "observed") return "観測";
  if (type === "analysis") return "解析雨量";
  return "";
}

// ------------------------------------------
// 🌧️ 記録的短時間大雨 Embed の構築
// ------------------------------------------
export function buildRecordRainEmbed(e: RecordRainEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle("記録的短時間大雨情報")
    .setColor(0x5e35b1)
    .setFooter({ text: JMA_FOOTER })
    .addFields({ name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true });
  if (e.station) embed.addFields({ name: "地点", value: e.station, inline: true });
  if (e.rainfallLabel) {
    const type = rainfallTypeLabel(e.rainfallType);
    embed.addFields({
      name: "雨量（1時間）",
      value: type ? `${e.rainfallLabel}（${type}）` : e.rainfallLabel,
      inline: true,
    });
  }
  if (e.areas?.length) {
    embed.addFields({ name: "対象地域", value: truncateText(e.areas.join("、"), 1000) });
  }
  const desc = joinHeadlineAndText(e.headline, e.text);
  if (desc) embed.setDescription(truncateText(desc, 1200));
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}
