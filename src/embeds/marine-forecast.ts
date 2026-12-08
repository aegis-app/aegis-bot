// ==========================================
// 🚢 海上予報の Embed
// ==========================================
// 🚢 海上予報（地方海上予報 VPCY51）をハブが電文ごとに変換
// したものの Embed。定時の発表ごとに通知する（購読は海上
// 警報と同じグループの既定 OFF で、明示的に有効化した
// チャンネルだけに届く）。
// 📌 表示方針: 予報海域と、予報時点で有効な海上警報を項目
// として出し、見出し・本文を説明文に出すダイジェスト形式。
// 予報対象時刻・有効期限も項目として出す（黙って落とさない）。

import { EmbedBuilder } from "discord.js";
import type { MarineForecastEvent } from "../types.js";
import { groupMarineWarnings, marineWarningsMaxRank } from "../marine.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText, setEventTimestamp } from "./common.js";

// 🎨 色。有効な海上警報があればその最大段階の色（海上警報の
// Embed と対応）、無ければ予報の青
export function marineForecastColor(e: Pick<MarineForecastEvent, "warnings">): number {
  switch (marineWarningsMaxRank(e.warnings)) {
    case 3:
      return 0xd32f2f;
    case 2:
      return 0xf57c00;
    case 1:
      return 0xfdd835;
    default:
      return 0x0277bd;
  }
}

export function buildMarineForecastEmbed(e: MarineForecastEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(e.title || "海上予報")
    .setColor(marineForecastColor(e))
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "発表官署", value: e.office || "不明", inline: true },
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
    );
  if (e.targetDateTime) {
    embed.addFields({ name: "予報対象時刻", value: isoToJstLabel(e.targetDateTime), inline: true });
  }
  if (e.validUntil) {
    embed.addFields({ name: "有効期限", value: isoToJstLabel(e.validUntil), inline: true });
  }
  if (e.areas?.length) {
    embed.addFields({ name: "予報海域", value: truncateText(e.areas.join("、"), 1024) });
  }
  // ⚠️ 予報時点で有効な海上警報（「海上警報なし」の海域は
  // ペイロードに含まれない）。警報が無ければその旨を出す
  const groups = groupMarineWarnings(e.warnings);
  embed.addFields({
    name: "有効な海上警報",
    value:
      groups.length > 0
        ? truncateText(groups.map((g) => `${g.name}: ${g.areas.join("、")}`).join("\n"), 1024)
        : "海上警報なし",
  });
  // 📢 見出しは標題へのフォールバックがあるため、標題と異なる
  // 場合だけ本文と合わせて説明文に出す
  const desc = joinHeadlineAndText(e.headline && e.headline !== e.title ? e.headline : "", e.text);
  if (desc) embed.setDescription(truncateText(desc, 1500));
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}
