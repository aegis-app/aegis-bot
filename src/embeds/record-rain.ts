// ==========================================
// 📌 記録的短時間大雨情報の埋め込み
// ==========================================
// 📌 A2S の記録的短時間大雨情報イベントを Discord 埋め込みにする。
// 雨量は A2S が本文から抽出した値（観測 / 解析雨量）を使う。

import { EmbedBuilder } from "discord.js";
import type { RecordRainEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText } from "./common.js";

// ------------------------------------------
// 📌 記録的短時間大雨情報の埋め込みを組み立てる
// ------------------------------------------
export function buildRecordRainEmbed(e: RecordRainEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`記録的短時間大雨情報 ${e.office}`)
    .setColor(0x3949ab)
    .setFooter({ text: JMA_FOOTER })
    .addFields({ name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true });
  if (e.areas.length > 0) {
    embed.addFields({ name: "対象地域", value: e.areas.join("、") });
  }
  if (e.rainfallLabel) {
    const typeLabel = e.rainfallType === "observed" ? "観測" : e.rainfallType === "analysis" ? "解析雨量" : "";
    embed.addFields({
      name: "雨量",
      value: typeLabel ? `${e.rainfallLabel}（${typeLabel}）` : e.rainfallLabel,
      inline: true,
    });
  }
  if (e.station) {
    embed.addFields({ name: "観測地点", value: e.station, inline: true });
  }
  const body = joinHeadlineAndText(e.headline, e.text);
  if (body) embed.setDescription(truncateText(body, 1000));
  return embed;
}
