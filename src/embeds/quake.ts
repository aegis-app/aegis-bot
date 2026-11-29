// ==========================================
// 🌍 地震情報の Embed
// ==========================================
// 🌍 地震情報の Embed。
// 📝 出典表記は「｜」区切り・括弧なしの確立書式（気象庁・P2P地震情報に
// A.A.S 編集電文を併記する）。

import { EmbedBuilder } from "discord.js";
import type { QuakeEvent } from "../types.js";
import { setEventTimestamp } from "./common.js";
import { scaleLabel, depthLabel, magnitudeLabel } from "../scale.js";

export const QUAKE_FOOTER = "出典: 気象庁・P2P地震情報｜A.A.S 編集電文";

// 🌊 津波の見通し（domesticTsunami の原文キー）の表示文
export function tsunamiKindLabel(kind: string): string {
  switch (kind) {
    case "None":
      return "津波の心配はありません";
    case "Forecast":
      return "若干の海面変動の可能性があります";
    case "Advisory":
      return "津波注意報が発表されています";
    case "Warning":
      return "津波警報が発表されています";
    case "MajorWarning":
      return "大津波警報が発表されています";
    case "Unknown":
      return "調査中";
    default:
      return kind || "不明";
  }
}

export function quakeColor(maxScale: number): number {
  if (maxScale >= 45) return 0xd32f2f;
  if (maxScale === 40) return 0xef6c00;
  if (maxScale === 30) return 0xf9a825;
  if (maxScale > 0) return 0x42a5f5;
  return 0x757575;
}

// 📍 都道府県別の最大震度を1行にまとめる（上位10件まで）
export function prefScaleLine(e: QuakeEvent, limit = 10): string {
  if (e.prefScales.length === 0) return "";
  const parts = e.prefScales.slice(0, limit).map((p) => `${p.pref} ${scaleLabel(p.scale)}`);
  const rest = e.prefScales.length - parts.length;
  return parts.join(" / ") + (rest > 0 ? ` ほか${rest}都道府県` : "");
}

// ------------------------------------------
// 🌍 地震 Embed の構築
// ------------------------------------------
export function buildQuakeEmbed(e: QuakeEvent): EmbedBuilder {
  const title = e.foreign ? "国外地震情報" : "地震情報";
  const embed = new EmbedBuilder()
    .setTitle(`${title} ${e.hypocenter}`)
    .setColor(quakeColor(e.maxScale))
    .setFooter({ text: QUAKE_FOOTER })
    .addFields(
      { name: "発生時刻", value: e.foreign && e.originTime ? e.originTime : e.time, inline: true },
      { name: "最大震度", value: scaleLabel(e.maxScale), inline: true },
      { name: "マグニチュード", value: magnitudeLabel(e.magnitude), inline: true },
      { name: "深さ", value: depthLabel(e.depthKm), inline: true },
      { name: "津波", value: tsunamiKindLabel(e.tsunamiKind), inline: true },
    );
  const line = prefScaleLine(e);
  if (line) embed.addFields({ name: "各地の最大震度", value: line });
  if (e.foreign && e.tsunamiText) embed.setDescription(e.tsunamiText);
  setEventTimestamp(embed, e.foreign && e.originTime ? e.originTime : e.time);
  return embed;
}
