// ==========================================
// 🚨 緊急地震速報の埋め込み
// ==========================================
// 📌 A2S の EEW イベントを Discord 埋め込みにする。
// 🚨 警報と予報で出典フッターを切り替える（A2S の表記ルール）。
// ⚠️ 取消は専用の簡潔な埋め込みにする。

import { EmbedBuilder } from "discord.js";
import type { EewEvent } from "../types.js";
import { depthLabel, magnitudeLabel, scaleLabel, scaleRangeLabel } from "../scale.js";
import { EEW_FORECAST_FOOTER, EEW_WARN_FOOTER } from "./common.js";

// 📍 細分区域ごとの予想震度行（上位8件 + 残りの件数）
export function eewAreaLine(e: EewEvent): string {
  const sorted = [...e.areaScales].sort((a, b) => b.scale - a.scale);
  const head = sorted
    .slice(0, 8)
    .map((a) => `${a.name}: ${scaleRangeLabel(a.scale, a.scaleTo)}`);
  const rest = sorted.length - head.length;
  return head.join(" / ") + (rest > 0 ? ` ほか${rest}地域` : "");
}

// 🚨 揺れへの備えの案内文。取消の場合は空文字
export function eewActionGuide(e: EewEvent): string {
  if (e.cancel) return "";
  if (e.estScale >= 45) return "強い揺れに備え、頭を守り安全な場所へ移動してください。";
  if (e.estScale === 40) return "やや強い揺れに備えてください。落下物に注意し、頭を守ってください。";
  if (e.estScale > 0) return "揺れに注意してください。";
  // 📌 推定震度が不明（-1）の場合は警報かどうかで文面を決める
  return e.isWarn
    ? "強い揺れに備え、頭を守り安全な場所へ移動してください。"
    : "揺れに注意してください。";
}

// ------------------------------------------
// 🚨 緊急地震速報の埋め込みを組み立てる
// ------------------------------------------
export function buildEewEmbed(e: EewEvent): EmbedBuilder {
  if (e.cancel) {
    return new EmbedBuilder()
      .setTitle("緊急地震速報は取り消されました")
      .setDescription(`${e.hypocenter} の緊急地震速報は取り消されました。`)
      .setColor(0x43a047)
      .setFooter({ text: e.isWarn ? EEW_WARN_FOOTER : EEW_FORECAST_FOOTER });
  }
  const title = e.isWarn ? "緊急地震速報（警報）" : "緊急地震速報（予報）";
  const color = e.isWarn ? 0xd32f2f : e.estScale >= 45 ? 0xd32f2f : 0xef6c00;
  const embed = new EmbedBuilder()
    .setTitle(`${title} ${e.hypocenter}`)
    .setDescription(eewActionGuide(e))
    .setColor(color)
    .setFooter({ text: e.isWarn ? EEW_WARN_FOOTER : EEW_FORECAST_FOOTER })
    .addFields(
      { name: "推定最大震度", value: scaleLabel(e.estScale), inline: true },
      { name: "推定規模", value: magnitudeLabel(e.estMagnitude), inline: true },
      { name: "深さ", value: depthLabel(e.depthKm), inline: true },
      { name: "発生時刻", value: e.originTime, inline: true },
    );
  if (e.serial !== null) {
    embed.addFields({ name: "報番号", value: `第${e.serial}報${e.isFinal ? "（最終報）" : ""}`, inline: true });
  }
  if (e.isAssumption) {
    embed.addFields({ name: "震源要素", value: "仮定震源要素による速報です", inline: true });
  }
  const areas = eewAreaLine(e);
  if (areas) embed.addFields({ name: "予想震度（細分区域）", value: areas });
  if (e.prefs.length > 0) {
    embed.addFields({ name: "対象都道府県", value: e.prefs.join("、") });
  }
  return embed;
}
