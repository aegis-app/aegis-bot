// ==========================================
// 🌍 地震情報の埋め込み
// ==========================================
// 📌 A2S の地震イベントを Discord 埋め込みにする。
// 📝 表記ルール: 震度は 5- / 5+ 形式（scale.ts）、震源地名は原文のまま。
// 🌊 津波の見通しは tsunamiKind / tsunamiText から組み立てる。

import { EmbedBuilder } from "discord.js";
import type { QuakeEvent } from "../types.js";
import { depthLabel, magnitudeLabel, scaleLabel } from "../scale.js";
import { QUAKE_FOOTER } from "./common.js";

// 🌊 津波の見通しの表示文。情報が無い場合は null（行自体を出さない）
export function quakeTsunamiText(e: QuakeEvent): string | null {
  switch (e.tsunamiKind) {
    case "None":
      return "津波の心配はありません";
    case "Forecast":
      return "若干の海面変動が予想されます";
    case "Advisory":
      return "津波注意報が発表されています";
    case "Warning":
      return "津波警報が発表されています";
    case "MajorWarning":
      return "大津波警報が発表されています";
    case "Checking":
      return "津波の有無を確認中です";
    default:
      return null;
  }
}

// 📍 都道府県別の最大震度（上位10件 + 残りの件数）
export function prefScaleLine(e: QuakeEvent): string {
  if (e.prefScales.length === 0) return "";
  const sorted = [...e.prefScales].sort((a, b) => b.scale - a.scale);
  const head = sorted.slice(0, 10).map((p) => `${p.pref}: ${scaleLabel(p.scale)}`);
  const rest = sorted.length - head.length;
  return head.join(" / ") + (rest > 0 ? ` ほか${rest}都道府県` : "");
}

// 📍 地域・観測点の震度（上位8件 + 残りの件数）
export function areaScaleLine(e: QuakeEvent): string {
  if (e.points.length === 0) return "";
  const sorted = [...e.points].sort((a, b) => b.scale - a.scale);
  const head = sorted.slice(0, 8).map((p) => `${p.name}: ${scaleLabel(p.scale)}`);
  const rest = sorted.length - head.length;
  return head.join(" / ") + (rest > 0 ? ` ほか${rest}地域` : "");
}

// 🌍 最大震度に応じた埋め込みの色
function quakeColor(maxScale: number): number {
  if (maxScale >= 45) return 0xd32f2f;
  if (maxScale >= 40) return 0xef6c00;
  if (maxScale >= 30) return 0xf9a825;
  if (maxScale > 0) return 0x42a5f5;
  return 0x757575;
}

// ------------------------------------------
// 🌍 地震情報の埋め込みを組み立てる
// ------------------------------------------
export function buildQuakeEmbed(e: QuakeEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${e.hypocenter} 最大震度 ${scaleLabel(e.maxScale)}`)
    .setColor(quakeColor(e.maxScale))
    .setFooter({ text: QUAKE_FOOTER })
    .addFields(
      { name: "発生時刻", value: e.time, inline: true },
      { name: "規模", value: magnitudeLabel(e.magnitude), inline: true },
      { name: "深さ", value: depthLabel(e.depthKm), inline: true },
    );
  const tsunami = quakeTsunamiText(e);
  if (tsunami) embed.addFields({ name: "津波", value: tsunami });
  const areas = areaScaleLine(e);
  if (areas) embed.addFields({ name: "各地の震度", value: areas });
  const prefs = prefScaleLine(e);
  if (prefs) embed.addFields({ name: "都道府県別の最大震度", value: prefs });
  if (e.foreign) embed.setDescription("国外で発生した地震の情報です。");
  return embed;
}
