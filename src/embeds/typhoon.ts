// ==========================================
// 🌀 台風情報の埋め込み
// ==========================================
// 📌 A2S の台風イベントを Discord 埋め込みにする。
// 🌀 A2S は表示行（lines）と要素の全スカラー値（fields）を保持する
// ため、表示行をそのまま本文に使い、主要な値だけを項目に抜く。

import { EmbedBuilder } from "discord.js";
import type { TyphoonEvent } from "../types.js";
import { JMA_FOOTER, truncateText } from "./common.js";

// 🌀 項目に抜く主要フィールド（キー → 表示名）
const FIELD_LABELS: [string, string][] = [
  ["category", "種別"],
  ["position", "位置"],
  ["centerPressure", "中心気圧"],
  ["maxWindSpeed", "最大風速"],
  ["maxGustSpeed", "最大瞬間風速"],
  ["movement", "進行方向・速さ"],
];

// ------------------------------------------
// 🌀 台風情報の埋め込みを組み立てる
// ------------------------------------------
export function buildTyphoonEmbed(e: TyphoonEvent): EmbedBuilder {
  const namePart = e.englishName ?? e.name ?? "";
  const numberPart = e.number ? `台風第${e.number}号` : "台風情報";
  const title = namePart ? `${numberPart}（${namePart}）` : numberPart;
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(0x5e35b1)
    .setFooter({ text: JMA_FOOTER })
    .addFields({ name: "発表時刻", value: e.time, inline: true });
  if (e.lines.length > 0) {
    embed.setDescription(truncateText(e.lines.join("\n"), 1000));
  }
  for (const [key, label] of FIELD_LABELS) {
    const v = e.fields[key];
    if (v !== undefined && v !== "") {
      embed.addFields({ name: label, value: String(v), inline: true });
    }
  }
  return embed;
}
