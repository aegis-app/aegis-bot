// ==========================================
// 🌊 津波情報の Embed
// ==========================================
// 🌊 津波情報の Embed。
// 📝 出典表記は「｜」区切り・括弧なしの確立書式。

import { EmbedBuilder } from "discord.js";
import type { TsunamiEvent } from "../types.js";
import { setEventTimestamp } from "./common.js";

export const TSUNAMI_FOOTER = "出典: 気象庁・P2P地震情報（津波情報）｜A.A.S 編集電文";

// 🌊 津波グレードの表示名
export function tsunamiGradeLabel(grade: string): string {
  switch (grade) {
    case "MajorWarning":
      return "大津波警報";
    case "Warning":
      return "津波警報";
    case "Watch":
      return "津波注意報";
    default:
      return "津波情報";
  }
}

export function tsunamiColor(e: Pick<TsunamiEvent, "cancelled" | "grade">): number {
  if (e.cancelled) return 0x43a047;
  switch (e.grade) {
    case "MajorWarning":
      return 0x6a1b9a;
    case "Warning":
      return 0xd32f2f;
    case "Watch":
      return 0xf9a825;
    default:
      return 0x42a5f5;
  }
}

// 📍 予報区ごとの行（グレード・予想高さ・到達予想）。上位15件まで
export function tsunamiAreaLines(e: TsunamiEvent, limit = 15): string[] {
  return e.areas.slice(0, limit).map((a) => {
    const parts = [`${a.name}: ${tsunamiGradeLabel(a.grade)}`];
    if (a.maxHeightLabel) parts.push(`予想 ${a.maxHeightLabel}`);
    if (a.arrivalLabel) parts.push(`第1波到達 ${a.arrivalLabel}`);
    if (a.firstHeightCondition) parts.push(a.firstHeightCondition);
    return parts.join(" / ");
  });
}

// 🌊 観測値の行（地点・沖合/沿岸・高さ・観測時刻）。上位15件まで
export function tsunamiObservationLines(e: TsunamiEvent, limit = 15): string[] {
  return (e.observations ?? []).slice(0, limit).map((o) => {
    const place = o.offshore ? `${o.station}（沖合）` : `${o.station}（沿岸）`;
    return `${place}: ${o.heightLabel} / ${o.observedAt}`;
  });
}

// ------------------------------------------
// 🌊 津波 Embed の構築
// ------------------------------------------
export function buildTsunamiEmbed(e: TsunamiEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(e.cancelled ? "津波情報（解除）" : tsunamiGradeLabel(e.grade))
    .setColor(tsunamiColor(e))
    .setFooter({ text: TSUNAMI_FOOTER })
    .addFields({ name: "発表時刻", value: e.time, inline: true });
  const lines = tsunamiAreaLines(e);
  if (lines.length > 0) {
    const rest = e.areas.length - lines.length;
    const body = lines.join("\n") + (rest > 0 ? `\nほか${rest}区域` : "");
    embed.addFields({ name: "対象区域", value: body });
  }
  // 🌊 観測値（沿岸・沖合の観測情報がある場合のみ）。地点・高さ・
  // 観測時刻を出し、沖合観測はその旨を明示する
  const obs = tsunamiObservationLines(e);
  if (obs.length > 0) {
    const rest = (e.observations?.length ?? 0) - obs.length;
    const body = obs.join("\n") + (rest > 0 ? `\nほか${rest}地点` : "");
    embed.addFields({ name: "観測値", value: body });
  }
  if (e.cancelled) embed.setDescription("津波警報・注意報は解除されました。");
  setEventTimestamp(embed, e.time);
  return embed;
}
