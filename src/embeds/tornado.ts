// ==========================================
// 📌 竜巻注意情報の埋め込み
// ==========================================
// 📌 A2S の竜巻注意情報イベントを Discord 埋め込みにする。
// 目撃情報付きの場合はその旨を明示する。

import { EmbedBuilder } from "discord.js";
import type { TornadoEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText } from "./common.js";

// ------------------------------------------
// 📌 竜巻注意情報の埋め込みを組み立てる
// ------------------------------------------
export function buildTornadoEmbed(e: TornadoEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`竜巻注意情報 ${e.office}`)
    .setColor(0x8d6e63)
    .setFooter({ text: JMA_FOOTER })
    .addFields({ name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true });
  if (e.areas.length > 0) {
    embed.addFields({ name: "対象地域", value: e.areas.join("、") });
  }
  if (e.validUntil) {
    embed.addFields({ name: "有効期限", value: isoToJstLabel(e.validUntil), inline: true });
  }
  if (e.witnessed) {
    embed.addFields({ name: "目撃情報", value: "竜巻等の激しい突風の目撃情報があります", inline: true });
  }
  const body = joinHeadlineAndText(e.headline, e.text);
  if (body) embed.setDescription(truncateText(body, 1000));
  return embed;
}
