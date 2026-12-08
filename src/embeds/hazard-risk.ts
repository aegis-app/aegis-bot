// ==========================================
// 🌧️ 危険度分布（キキクル）の Embed
// ==========================================
// 🌧️ 危険度分布の Embed。lightning と同じ「現在有効な集合」型で、
// 通知は県の新規発生・危険度4以上への上昇・全解除の節目だけ
// （判定は state.ts のトラッカー）。個別県の解除は通知せず、
// 全解除だけを buildHazardRiskAllReleasedEmbed で1件にまとめる。
// 📌 災害種別（土砂災害・浸水害・洪水害）ごとの内訳はハブの集約
// そのままに項目へ出し、市区町村も種別ごとに示す（黙って
// 落とさない。県全体の最大危険度は全種別を通じた値）。
// 📌 出典は気象庁のキキクル（危険度分布）。電文ではないが、
// A.A.S が復号・集約した編集データであるため A.A.S 編集電文と
// 明示する（HAZARD_RISK_FOOTER）。

import { EmbedBuilder } from "discord.js";
import type { HazardRiskEvent, HazardRiskHazardSummary } from "../types.js";
import { isoToJstLabel, setEventTimestamp, truncateText } from "./common.js";

// 🌧️ キキクルの出典フッター
export const HAZARD_RISK_FOOTER = "出典: 気象庁 キキクル（危険度分布）｜A.A.S 編集電文";

// 🎨 危険度の色。気象庁キキクルの凡例色（タイルの符号化色）:
// 2=黄 (242,231,0) / 3=赤 (255,40,0) / 4=紫 (170,0,170) /
// 5=黒に近い紫 (12,0,12)。0（解除）は灰
export function hazardRiskColor(level: number): number {
  if (level >= 5) return 0x0c000c;
  if (level === 4) return 0xaa00aa;
  if (level === 3) return 0xff2800;
  if (level === 2) return 0xf2e700;
  return 0x757575;
}

// 🎨 地図側で使う16進文字列版（凡例色そのまま）
export function hazardRiskColorHex(level: number): string {
  if (level >= 5) return "#0c000c";
  if (level === 4) return "#aa00aa";
  if (level === 3) return "#ff2800";
  if (level === 2) return "#f2e700";
  return "#90a4ae";
}

// 📋 災害種別ごとの、危険度のある市区町村の要約行。最大危険度の
// 降順（イベントの保持順）で先頭だけを出し、残りは件数で示す
// （黙って落とさない）
export function hazardRiskMunicipalityLine(h: HazardRiskHazardSummary, max = 10): string {
  const names = h.municipalities.slice(0, max).map((m) => `${m.name}（危険度${m.maxLevel}）`);
  const rest = h.municipalities.length - names.length;
  return rest > 0 ? `${names.join("、")}、ほか${rest}市区町村` : names.join("、");
}

// ------------------------------------------
// 🌧️ 危険度分布 Embed の構築
// ------------------------------------------
export function buildHazardRiskEmbed(e: HazardRiskEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`危険度分布 ${e.prefName}`)
    .setColor(hazardRiskColor(e.maxLevel))
    .setFooter({ text: HAZARD_RISK_FOOTER })
    .addFields(
      { name: "都道府県", value: e.prefName, inline: true },
      { name: "最大危険度", value: `${e.maxLevelName}（危険度${e.maxLevel}）`, inline: true },
      { name: "対象時刻", value: isoToJstLabel(e.validTime), inline: true },
    );
  // 🌧️ 災害種別ごとの内訳（危険度のある種別だけがイベントに
  // 載る）。市区町村は種別ごとに示す
  for (const h of e.hazards) {
    const lines = [
      `最大危険度 ${h.maxLevelName}（危険度${h.maxLevel}）・危険メッシュ ${h.meshCount}件`,
    ];
    if (h.municipalities.length > 0) {
      lines.push(hazardRiskMunicipalityLine(h));
    }
    embed.addFields({
      name: `${h.hazardName}（${h.municipalities.length}市区町村）`,
      value: truncateText(lines.join("\n"), 1024),
    });
  }
  setEventTimestamp(embed, e.validTime);
  return embed;
}

// 📌 全解除（危険度があった県が全て解除された）ときのまとめ通知
export function buildHazardRiskAllReleasedEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle("危険度分布（全解除）")
    .setColor(0x43a047)
    .setFooter({ text: HAZARD_RISK_FOOTER })
    .setDescription("危険度分布は全ての都道府県で危険度なしになりました。");
}
