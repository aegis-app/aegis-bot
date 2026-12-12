// ==========================================
// 🏔️ 土砂災害警戒情報の Embed
// ==========================================
// 🏔️ 土砂災害警戒情報の Embed。warning と同じ「現在有効な集合」型で、
// 通知は発表（対象市町村の新規追加）のみ。個別の解除は通知せず、
// 全解除だけを buildSedimentAllReleasedEmbed で1件にまとめる。

import { EmbedBuilder } from "discord.js";
import type { SedimentEvent } from "../../domain/types.js";
import { JMA_FOOTER, isoToJstLabel, setEventTimestamp } from "./common.js";

// ------------------------------------------
// 🏔️ 土砂災害 Embed の構築
// ------------------------------------------
export function buildSedimentEmbed(e: SedimentEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`土砂災害警戒情報 ${e.prefName}${e.cityName}`)
    .setColor(0xd32f2f)
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "都道府県", value: e.prefName, inline: true },
      { name: "対象市町村", value: e.cityName, inline: true },
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
    );
  if (e.headline) embed.setDescription(e.headline);
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}

// 📌 全解除（対象市町村が全て解除された）ときのまとめ通知
export function buildSedimentAllReleasedEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("土砂災害警戒情報（全解除）")
    .setColor(0x43a047)
    .setFooter({ text: JMA_FOOTER })
    .setDescription("土砂災害警戒情報は全ての市町村で解除されました。");
}
