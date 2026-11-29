// ==========================================
// 🌊 津波情報の埋め込み
// ==========================================
// 📌 A2S の津波イベントを Discord 埋め込みにする。
// 🌊 グレード（大津波警報 / 津波警報 / 津波注意報）ごとに色と
// タイトルを切り替え、区域ごとの予想高さ・到達時刻を並べる。

import { EmbedBuilder } from "discord.js";
import type { TsunamiEvent } from "../types.js";
import { TSUNAMI_FOOTER } from "./common.js";

// 🌊 グレードの表示名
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

// 🌊 グレードに応じた埋め込みの色
function tsunamiColor(grade: string): number {
  switch (grade) {
    case "MajorWarning":
      return 0x8e24aa;
    case "Warning":
      return 0xe53935;
    case "Watch":
      return 0xfdd835;
    default:
      return 0x1e88e5;
  }
}

// ------------------------------------------
// 🌊 津波情報の埋め込みを組み立てる
// ------------------------------------------
export function buildTsunamiEmbed(e: TsunamiEvent): EmbedBuilder {
  if (e.cancelled) {
    return new EmbedBuilder()
      .setTitle("津波警報・注意報は解除されました")
      .setDescription("発表されていた津波警報・注意報はすべて解除されました。")
      .setColor(0x43a047)
      .setFooter({ text: TSUNAMI_FOOTER });
  }
  const embed = new EmbedBuilder()
    .setTitle(`${tsunamiGradeLabel(e.grade)}が発表されました`)
    .setDescription("海岸や河口付近から離れ、安全な場所へ避難してください。")
    .setColor(tsunamiColor(e.grade))
    .setFooter({ text: TSUNAMI_FOOTER })
    .addFields({ name: "発表時刻", value: e.time, inline: true });
  const head = e.areas.slice(0, 15);
  for (const area of head) {
    const parts: string[] = [tsunamiGradeLabel(area.grade)];
    if (area.maxHeightLabel) parts.push(`予想 ${area.maxHeightLabel}`);
    if (area.arrivalLabel) parts.push(`第1波 ${area.arrivalLabel}`);
    if (area.firstHeightCondition) parts.push(area.firstHeightCondition);
    embed.addFields({ name: area.name, value: parts.join(" / "), inline: true });
  }
  const rest = e.areas.length - head.length;
  if (rest > 0) {
    embed.addFields({ name: "対象区域", value: `ほか${rest}区域` });
  }
  return embed;
}
