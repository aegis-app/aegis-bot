// ==========================================
// 🏞️ 河川観測値の埋め込み
// ==========================================
// 📌 A2S の河川観測値イベントを Discord 埋め込みにする。
// 🌊 値は速報値（未精査）である旨を明記する（川の防災情報の作法）。
// 通知は状態トラッカーが警戒域への遷移と回復だけを通す。

import { EmbedBuilder } from "discord.js";
import type { RiverEvent } from "../types.js";
import { RIVER_FOOTER } from "./common.js";

// 📝 基準水位との比較状態の表示名
export function riverStateLabel(stateSeverity: number): string {
  switch (stateSeverity) {
    case 5:
      return "氾濫発生水位";
    case 4:
      return "氾濫危険水位";
    case 3:
      return "避難判断水位";
    case 2:
      return "氾濫注意水位";
    case 1:
      return "水防団待機水位";
    case 0:
      return "平常";
    default:
      return "欠測";
  }
}

// ⚠️ 状態に応じた埋め込みの色
function riverColor(stateSeverity: number): number {
  if (stateSeverity >= 5) return 0x8e24aa;
  if (stateSeverity >= 4) return 0xe53935;
  if (stateSeverity >= 3) return 0xef6c00;
  if (stateSeverity >= 2) return 0xfdd835;
  return 0x43a047;
}

// ------------------------------------------
// 🏞️ 河川観測値の埋め込みを組み立てる
// ------------------------------------------
export function buildRiverEmbed(e: RiverEvent): EmbedBuilder {
  const isRain = e.metric === "rain";
  const embed = new EmbedBuilder()
    .setTitle(`${e.riverName} ${e.stationName}`)
    .setColor(riverColor(e.stateSeverity))
    .setFooter({ text: RIVER_FOOTER })
    .addFields(
      { name: "状態", value: riverStateLabel(e.stateSeverity), inline: true },
      { name: "観測時刻", value: e.time, inline: true },
    );
  if (isRain) {
    const parts: string[] = [];
    if (e.rain10m !== null) parts.push(`10分雨量 ${e.rain10m}mm`);
    if (e.value !== null) parts.push(`現在値 ${e.value}mm`);
    embed.addFields({ name: "雨量", value: parts.length > 0 ? parts.join(" / ") : "欠測" });
  } else {
    embed.addFields({
      name: "水位",
      value: e.value !== null ? `${e.value.toFixed(2)}m` : "欠測",
      inline: true,
    });
    const t = e.thresholds;
    const thresholdParts: string[] = [];
    if (t.standby !== null) thresholdParts.push(`水防団待機 ${t.standby.toFixed(2)}m`);
    if (t.caution !== null) thresholdParts.push(`氾濫注意 ${t.caution.toFixed(2)}m`);
    if (t.refuge !== null) thresholdParts.push(`避難判断 ${t.refuge.toFixed(2)}m`);
    if (t.danger !== null) thresholdParts.push(`氾濫危険 ${t.danger.toFixed(2)}m`);
    if (thresholdParts.length > 0) {
      embed.addFields({ name: "基準水位", value: thresholdParts.join(" / ") });
    }
  }
  embed.setDescription("水位・雨量は速報値（未精査）です。");
  return embed;
}
