// ==========================================
// 🌋 火山情報の埋め込み
// ==========================================
// 📌 A2S の火山イベントを Discord 埋め込みにする。
// 🌋 降灰予報の本文には全角スペース区切りの表が含まれるため、
// 行単位の読みやすい形に整形してから載せる（reformatVolcanoText）。

import { EmbedBuilder } from "discord.js";
import type { VolcanoEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, joinHeadlineAndText, truncateText } from "./common.js";

// ------------------------------------------
// 🌋 降灰予報の表の整形
// ------------------------------------------
// 📝 降灰予報の行: 「Ｄ日ＨＨ時からＨＨ時 ＜方向＞ 降灰量 ＜大小＞ 降灰範囲 ＜数値＞km 小さな噴石の落下範囲 ＜数値＞km」
const ASHFALL_ROW =
  /(\d+)日\s*(\d+)時から\s*(\d+)時\s+(.+?)\s+降灰量\s+\S+\s+降灰範囲\s+(\d+(?:\.\d+)?)km\s+小さな噴石の落下範囲\s+(\d+(?:\.\d+)?)km/;

// 🌋 全角英数字を半角にする
function toHalfWidth(s: string): string {
  return s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

// 📝 降灰予報の表を行単位に整形する。表でない行はそのまま返す
export function reformatVolcanoText(text: string): string {
  const out: string[] = [];
  for (const rawLine of text.split("\n")) {
    const line = toHalfWidth(rawLine).replace(/　/g, " ").replace(/\s+/g, " ").trim();
    const m = ASHFALL_ROW.exec(line);
    if (m) {
      out.push(`・${m[1]}日${m[2]}時〜${m[3]}時 ${m[4]}：降灰 ${m[5]}km／小さな噴石 ${m[6]}km`);
    } else if (line) {
      out.push(rawLine.trim());
    }
  }
  return out.join("\n");
}

// ------------------------------------------
// 🌋 火山情報の埋め込みを組み立てる
// ------------------------------------------
export function buildVolcanoEmbed(e: VolcanoEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${e.volcanoName} ${e.category}`)
    .setColor(0x6d4c41)
    .setFooter({ text: JMA_FOOTER })
    .addFields({ name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true });
  if (e.levelName) {
    embed.addFields({ name: "噴火警戒レベル", value: e.levelName, inline: true });
  } else if (e.level !== null) {
    embed.addFields({ name: "噴火警戒レベル", value: `レベル${e.level}`, inline: true });
  }
  if (e.areas.length > 0) {
    embed.addFields({ name: "対象地域", value: e.areas.join("、") });
  }
  const body = joinHeadlineAndText(e.headline, e.text);
  if (body) embed.setDescription(truncateText(reformatVolcanoText(body), 1500));
  return embed;
}
