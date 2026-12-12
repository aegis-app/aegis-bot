// ==========================================
// 🌧️ 顕著な大雨に関する情報（線状降水帯）の Embed
// ==========================================
// 🌧️ 顕著な大雨に関する情報（線状降水帯）の Embed。標題をタイトルに
// し、構造化された対象地域が無い電文では title / headline の原文で
// 地域を表す（A2S の保持方針どおり）。

import { EmbedBuilder } from "discord.js";
import type { LinearRainEvent } from "../../domain/types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText, setEventTimestamp } from "./common.js";

// ------------------------------------------
// 🌧️ 線状降水帯 Embed の構築
// ------------------------------------------
export function buildLinearRainEmbed(e: LinearRainEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(e.title || "顕著な大雨に関する情報")
    .setColor(0x5e35b1)
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "発表官署", value: e.office || "不明", inline: true },
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
    );
  if (e.areas?.length) {
    embed.addFields({ name: "対象地域", value: truncateText(e.areas.join("、"), 1000) });
  }
  const desc = joinHeadlineAndText(e.headline, e.text);
  if (desc) embed.setDescription(truncateText(desc, 1500));
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}
