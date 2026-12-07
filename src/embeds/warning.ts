// ==========================================
// ⚠️ 気象警報・注意報の Embed
// ==========================================
// ⚠️ 気象警報・注意報の Embed。
// 📌 warning は「現在有効な集合」型で、通知対象になるのは発表と切替
// （重要度の変化等）のみ。個別地域の解除は通知せず、全解除だけを
// buildWarningAllReleasedEmbed で1件にまとめる（判断は DESIGN.md）。

import { EmbedBuilder } from "discord.js";
import type { WarningEvent } from "../types.js";
import { JMA_FOOTER, isoToJstLabel, setEventTimestamp } from "./common.js";

// 📝 対象地域の表示名（都道府県名＋区域名）。一次細分区域が
// 1つだけの都道府県では区域名＝都道府県名になり「大阪府
// 大阪府」と重複するため、同名なら都道府県名だけにする
export function warningAreaLabel(prefName: string, areaName: string): string {
  if (!areaName || areaName === prefName) return prefName;
  return `${prefName} ${areaName}`;
}

export function warningSeverityLabel(severity: number): string {
  switch (severity) {
    case 4:
      return "特別警報";
    case 3:
      return "警報";
    case 2:
      return "注意報";
    default:
      return "警報・注意報";
  }
}

export function warningColor(maxSeverity: number): number {
  if (maxSeverity >= 4) return 0x8e24aa;
  if (maxSeverity === 3) return 0xd32f2f;
  if (maxSeverity === 2) return 0xf9a825;
  return 0x757575;
}

// 📝 警報・注意報1件の表示名（発表・切替などの状態を括弧で
// 付ける。継続は付けない）
function warningEntryLabel(w: WarningEvent["warnings"][number]): string {
  return w.status && w.status !== "継続" ? `${w.name}（${w.status}）` : w.name;
}

// ⚠️ 発表中の警報・注意報を重要度ごとの行にまとめる
export function warningLines(e: WarningEvent): string[] {
  const lines: string[] = [];
  for (const sev of [4, 3, 2]) {
    const names = e.warnings.filter((w) => w.severity === sev).map(warningEntryLabel);
    if (names.length > 0) lines.push(`${names.join("、")}`);
  }
  const others = e.warnings.filter((w) => w.severity !== 4 && w.severity !== 3 && w.severity !== 2);
  if (others.length > 0) lines.push(others.map((w) => w.name).join("、"));
  return lines;
}

// ⚠️ 発表中の警報・注意報を重要度の高い順に1件ずつ返す
// （地図パネルのリスト整形用。並びと表示名は warningLines と
// 同じ作法で、その他の重要度の項目は状態を付けない）
export function warningEntries(e: WarningEvent): string[] {
  const entries: string[] = [];
  for (const sev of [4, 3, 2]) {
    for (const w of e.warnings.filter((w) => w.severity === sev)) {
      entries.push(warningEntryLabel(w));
    }
  }
  for (const w of e.warnings.filter(
    (w) => w.severity !== 4 && w.severity !== 3 && w.severity !== 2,
  )) {
    entries.push(w.name);
  }
  return entries;
}

// ------------------------------------------
// ⚠️ 警報・注意報 Embed の構築
// ------------------------------------------
// 📌 change は通知の種別: "publish" = 新規発表、"change" = 切替（続報）
export function buildWarningEmbed(e: WarningEvent, change: "publish" | "change" = "publish"): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`気象警報・注意報（${change === "publish" ? "発表" : "切替"}） ${warningAreaLabel(e.prefName, e.areaName)}`)
    .setColor(warningColor(e.maxSeverity))
    .setFooter({ text: JMA_FOOTER })
    .addFields(
      { name: "発表日時", value: isoToJstLabel(e.reportDatetime), inline: true },
      { name: "最大重要度", value: warningSeverityLabel(e.maxSeverity), inline: true },
    );
  if (e.headline) embed.setDescription(e.headline);
  const lines = warningLines(e);
  if (lines.length > 0) embed.addFields({ name: "発表中の警報・注意報", value: lines.join("\n") });
  setEventTimestamp(embed, e.reportDatetime);
  return embed;
}

// 📌 全解除（発表中だった区域が全て解除された）ときのまとめ通知
export function buildWarningAllReleasedEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("気象警報・注意報（全解除）")
    .setColor(0x43a047)
    .setFooter({ text: JMA_FOOTER })
    .setDescription("発表されていた警報・注意報は全て解除されました。");
}
