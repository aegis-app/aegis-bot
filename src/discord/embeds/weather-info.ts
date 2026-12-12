// ==========================================
// 🌦️ 気象情報の Embed
// ==========================================
// 🌦️ 気象情報（顕著な大雨に関する情報は linear-rain が優先する
// ため、ここに来るのはそれ以外）。線状降水帯の Embed と同じ作法で、
// 標題・発表官署・対象地域・見出し＋本文で構成する。

import { EmbedBuilder } from "discord.js";
import type { WeatherInfoEvent } from "../../domain/types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText, setEventTimestamp } from "./common.js";
import { weatherInfoColor } from "../../domain/presentation/weather-info.js";
export { weatherInfoColor } from "../../domain/presentation/weather-info.js";

export function buildWeatherInfoEmbed(e: WeatherInfoEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(e.title || "気象情報")
    .setColor(weatherInfoColor(e))
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "分類", value: e.category, inline: true },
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
