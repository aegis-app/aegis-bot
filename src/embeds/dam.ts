// ==========================================
// 🏞️ ダム諸量の埋め込み
// ==========================================
// 📌 A2S のダム諸量イベントを Discord 埋め込みにする。
// 🌊 値は速報値（未精査）である旨を明記する。

import { EmbedBuilder } from "discord.js";
import type { DamEvent } from "../types.js";
import { RIVER_FOOTER } from "./common.js";

// ------------------------------------------
// 🏞️ ダム諸量の埋め込みを組み立てる
// ------------------------------------------
export function buildDamEmbed(e: DamEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${e.name}（${e.riverName}）`)
    .setColor(e.discharging ? 0xef6c00 : 0x42a5f5)
    .setFooter({ text: RIVER_FOOTER })
    .setDescription("ダム諸量は速報値（未精査）です。")
    .addFields({ name: "観測時刻", value: e.time, inline: true });
  if (e.storageLevel !== null) {
    embed.addFields({ name: "貯水位", value: `${e.storageLevel.toFixed(2)}m`, inline: true });
  }
  if (e.storageRate !== null) {
    embed.addFields({ name: "貯水率", value: `${e.storageRate.toFixed(1)}%`, inline: true });
  }
  if (e.inflow !== null) {
    embed.addFields({ name: "流入量", value: `${e.inflow}`, inline: true });
  }
  if (e.outflow !== null) {
    embed.addFields({ name: "放流量", value: `${e.outflow}`, inline: true });
  }
  embed.addFields({ name: "放流", value: e.discharging ? "放流中" : "放流なし", inline: true });
  return embed;
}
