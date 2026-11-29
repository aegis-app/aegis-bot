// ==========================================
// 🌡️ 熱中症警戒アラートの Embed
// ==========================================
// 🌡️ 熱中症警戒アラートの Embed。warning と同じ「現在有効な集合」型で、
// 通知は発表とレベルの変化のみ。個別の解除は通知せず、全解除だけを
// buildHeatAllReleasedEmbed で1件にまとめる。
// 📌 出典は「環境省熱中症予防情報サイトからの提供情報を利用」の明記が
// 利用条件（HEAT_FOOTER）。

import { EmbedBuilder } from "discord.js";
import type { HeatEvent } from "../types.js";
import { HEAT_FOOTER, isoToJstLabel, setEventTimestamp } from "./common.js";

export function heatColor(level: number): number {
  if (level >= 3) return 0x8e24aa;
  if (level === 2) return 0xd32f2f;
  if (level === 1) return 0xef6c00;
  return 0x757575;
}

// 🕐 対象日（当日・翌日）のうち発表があるものを1行にまとめる
export function heatTargetLine(e: HeatEvent): string {
  const parts: string[] = [];
  if (e.target1.flag >= 1) parts.push(`当日（${e.target1.date}）`);
  if (e.target2.flag >= 1) parts.push(`翌日（${e.target2.date}）`);
  return parts.join(" / ");
}

// ------------------------------------------
// 🌡️ 熱中症 Embed の構築
// ------------------------------------------
export function buildHeatEmbed(e: HeatEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${e.levelName} ${e.areaName}`)
    .setColor(heatColor(e.level))
    .setFooter({ text: HEAT_FOOTER })
    .addFields(
      { name: "都道府県", value: e.prefName, inline: true },
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
    );
  const targets = heatTargetLine(e);
  if (targets) embed.addFields({ name: "対象日", value: targets, inline: true });
  if (e.maxWbgt !== null) {
    embed.addFields({
      name: "日最高 WBGT（暑さ指数）",
      value: e.maxWbgtStation ? `${e.maxWbgt}（${e.maxWbgtStation}）` : `${e.maxWbgt}`,
      inline: true,
    });
  }
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}

// 📌 全解除（発表中だった区域が全て解除された）ときのまとめ通知
export function buildHeatAllReleasedEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("熱中症警戒アラート（全解除）")
    .setColor(0x43a047)
    .setFooter({ text: HEAT_FOOTER })
    .setDescription("熱中症警戒アラートは全ての区域で解除されました。");
}
