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
    case "Checking":
      // 📌 ハブ側の語彙では「確認中」も未確定を表す一級の値（Unknown と同義）
      return "調査中";
    default:
      return kind || "不明";
  }
}

// 📌 地震 Embed の見出し（発表段階に応じた情報名）。
// 震度速報（ScalePrompt）の段階では震源・マグニチュード・深さがまだ
// 無く、詳細報（震源・震度情報）とは別物として読める必要がある
export function quakeKindLabel(e: QuakeEvent): string {
  if (e.foreign) return "国外地震情報";
  return e.issueType === "ScalePrompt" ? "震度速報" : "震源・震度情報";
}

// 📌 震度速報の段階かどうか（震源・規模・深さがまだ届いていない）
export function isQuakePromptStage(e: QuakeEvent): boolean {
  return !e.foreign && e.issueType === "ScalePrompt";
}

// 📌 詳細報の段階かどうか（震源・震度情報／各地の震度情報。震源・
// マグニチュード・深さが揃い、震度速報の内容を置き換えられる段階）
export function isQuakeDetailStage(e: QuakeEvent): boolean {
  return !e.foreign && (e.issueType === "ScaleAndDestination" || e.issueType === "DetailScale");
}

// 📍 震源地名が判明しているか。ハブ側変換は未判明時にプレースホルダ
// 「不明」を入れるため、空文字と併せて「不明」も未判明として扱う
export function hypocenterKnown(e: QuakeEvent): boolean {
  const name = e.hypocenter?.trim() ?? "";
  return name !== "" && name !== "不明";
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
  const label = quakeKindLabel(e);
  // 📌 震源地名が未判明の段階ではタイトルに付けない（「地震情報 不明」
  // のようなプレースホルダ入りの見出しにしない）
  const title = hypocenterKnown(e) ? `${label} ${e.hypocenter}` : label;
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(quakeColor(e.maxScale))
    .setFooter({ text: QUAKE_FOOTER })
    .addFields(
      { name: "発生時刻", value: e.foreign && e.originTime ? e.originTime : e.time, inline: true },
      { name: "最大震度", value: scaleLabel(e.maxScale), inline: true },
    );
  // 📌 未判明の項目は「不明」と書かず、項目ごと出さない（震度速報の
  // 段階ではマグニチュード・深さがまだ無いのが通常の状態のため）
  if (e.magnitude !== null) {
    embed.addFields({ name: "マグニチュード", value: magnitudeLabel(e.magnitude), inline: true });
  }
  if (e.depthKm !== null) {
    embed.addFields({ name: "深さ", value: depthLabel(e.depthKm), inline: true });
  }
  embed.addFields({ name: "津波", value: tsunamiKindLabel(e.tsunamiKind), inline: true });
  const line = prefScaleLine(e);
  if (line) embed.addFields({ name: "各地の最大震度", value: line });
  if (e.foreign && e.tsunamiText) embed.setDescription(e.tsunamiText);
  setEventTimestamp(embed, e.foreign && e.originTime ? e.originTime : e.time);
  return embed;
}
