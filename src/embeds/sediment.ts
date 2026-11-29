// ==========================================
// 📌 土砂災害警戒情報の埋め込み
// ==========================================
// 📌 A2S の土砂災害警戒情報イベントを Discord 埋め込みにする。
// 発表は市町村単位。全解除は専用の埋め込み。

import { EmbedBuilder } from "discord.js";
import type { SedimentEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel } from "./common.js";

// ------------------------------------------
// 📌 土砂災害警戒情報の埋め込みを組み立てる
// ------------------------------------------
export function buildSedimentEmbed(e: SedimentEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`土砂災害警戒情報 ${e.prefName} ${e.cityName}`)
    .setDescription("土砂災害の危険が高まっています。崖や沢の近くから離れてください。")
    .setColor(0xef6c00)
    .setFooter({ text: JMA_FOOTER })
    .addFields({ name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true });
  if (e.headline) embed.addFields({ name: "見出し", value: e.headline });
  return embed;
}

// 📌 全解除の埋め込み
export function buildSedimentAllReleasedEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("土砂災害警戒情報はすべて解除されました")
    .setDescription("発表されていた土砂災害警戒情報はすべて解除されました。")
    .setColor(0x43a047)
    .setFooter({ text: JMA_FOOTER });
}
