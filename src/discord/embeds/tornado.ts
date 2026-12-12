// ==========================================
// 🌪️ 竜巻注意情報の Embed
// ==========================================
// 🌪️ 竜巻注意情報の Embed。目撃情報付き（VPHW51）はタイトルで示す。

import { EmbedBuilder } from "discord.js";
import type { TornadoEvent } from "../../domain/types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText, setEventTimestamp } from "./common.js";

// ------------------------------------------
// 🌪️ 竜巻 Embed の構築
// ------------------------------------------
export function buildTornadoEmbed(e: TornadoEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(e.witnessed ? "竜巻注意情報（目撃情報あり）" : "竜巻注意情報")
    .setColor(0xe64a19)
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
      { name: "発表官署", value: e.office || "不明", inline: true },
    );
  if (e.validUntil) {
    embed.addFields({ name: "有効期限", value: isoToJstLabel(e.validUntil), inline: true });
  }
  if (e.areas?.length) {
    embed.addFields({ name: "対象地域", value: truncateText(e.areas.join("、"), 1000) });
  }
  const desc = joinHeadlineAndText(e.headline, e.text);
  if (desc) embed.setDescription(truncateText(desc, 1200));
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}
