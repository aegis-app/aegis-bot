// ==========================================
// 📌 顕著な大雨に関する情報（線状降水帯）の埋め込み
// ==========================================
// 📌 A2S の線状降水帯イベントを Discord 埋め込みにする。

import { EmbedBuilder } from "discord.js";
import type { LinearRainEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText } from "./common.js";

// ------------------------------------------
// 📌 線状降水帯の埋め込みを組み立てる
// ------------------------------------------
export function buildLinearRainEmbed(e: LinearRainEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(e.title || "顕著な大雨に関する情報")
    .setColor(0x283593)
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true },
      { name: "発表官署", value: e.office, inline: true },
    );
  if (e.areas.length > 0) {
    embed.addFields({ name: "対象地域", value: e.areas.join("、") });
  }
  const body = joinHeadlineAndText(e.headline, e.text);
  if (body) embed.setDescription(truncateText(body, 1000));
  return embed;
}
