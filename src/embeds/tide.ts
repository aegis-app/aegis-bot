// ==========================================
// 🌊 潮位観測情報の Embed
// ==========================================
// 🌊 気象庁「潮位観測情報」の観測点ごとの最新値。常時存在する
// 参照型データで、Bot 側では基準潮位との位置づけ
// （standardState）の遷移（警報級以上への上昇と、超過からの
// 回復）だけが通知として届く（state.ts の判断。2026-12-09 の
// 判断記録）。
// 📌 表示方針: 観測点・状態・現在潮位・偏差・天文潮位・基準
// 潮位・本日の最大値を項目として出す。基準潮位はハブが持つ
// 区域の公式値（警報級 = 高潮警報の発表基準相当、特別警報級
// = 高潮特別警報の発表基準相当）で、Bot 側で作った閾値では
// ない。

import { EmbedBuilder } from "discord.js";
import type { TideEvent, TideStandardState } from "../types.js";
import { TIDE_FOOTER, isoToJstLabel, setEventTimestamp } from "./common.js";

// 🏷️ 基準との位置づけの表示名
export function tideStateLabel(state: TideStandardState): string {
  switch (state) {
    case "above-level5":
      return "特別警報級の基準潮位を超過";
    case "above-level4":
      return "警報級の基準潮位を超過";
    case "below":
      return "基準潮位未満";
    default:
      return "基準潮位なし";
  }
}

// 🎨 状態ごとの色（警報級 = 赤、特別警報級 = 紫は警報系の
// 段階色に合わせる。回復は灰色）
export function tideColor(e: Pick<TideEvent, "standardState">): number {
  switch (e.standardState) {
    case "above-level5":
      return 0x8e24aa;
    case "above-level4":
      return 0xd32f2f;
    case "below":
      return 0x78909c;
    default:
      return 0x42a5f5;
  }
}

// 🔢 符号つきの cm 表記（偏差用。0 は符号なし）
export function signedCm(v: number): string {
  return v > 0 ? `+${v}cm` : `${v}cm`;
}

// ⚠️ 設定されている基準潮位だけを1行にまとめる（両方とも
// 無い区域では空文字列）
export function tideStandardLine(e: Pick<TideEvent, "standardLevel4Cm" | "standardLevel5Cm">): string {
  const parts: string[] = [];
  if (e.standardLevel4Cm !== null && e.standardLevel4Cm !== undefined) {
    parts.push(`警報級 ${e.standardLevel4Cm}cm`);
  }
  if (e.standardLevel5Cm !== null && e.standardLevel5Cm !== undefined) {
    parts.push(`特別警報級 ${e.standardLevel5Cm}cm`);
  }
  return parts.join(" / ");
}

// 📝 見出しの状態表記（タイトル用）
function tideTitleState(e: TideEvent, change: "publish" | "change"): string {
  if (e.standardState === "above-level5") return "特別警報級の基準を超過";
  if (e.standardState === "above-level4") return "警報級の基準を超過";
  // 📌 基準未満の Embed が届くのは、超過からの回復（change）
  // の場合だけ（トラッカーの作法）。それ以外は状態名のまま
  if (e.standardState === "below" && change === "change") return "基準潮位未満に回復";
  return tideStateLabel(e.standardState);
}

// ------------------------------------------
// 🌊 潮位 Embed の構築
// ------------------------------------------
export function buildTideEmbed(
  e: TideEvent,
  change: "publish" | "change" = "publish",
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`潮位観測情報 ${e.stationName}（${tideTitleState(e, change)}）`)
    .setColor(tideColor(e))
    .setFooter({ text: TIDE_FOOTER })
    .addFields(
      { name: "観測点", value: e.stationName || "不明", inline: true },
      { name: "所在地", value: e.cityName || "不明", inline: true },
      { name: "運営主体", value: e.operatorName || "不明", inline: true },
      { name: "状態", value: tideStateLabel(e.standardState), inline: true },
      { name: "現在潮位", value: `${e.levelCm}cm`, inline: true },
      { name: "潮位偏差", value: signedCm(e.departureCm), inline: true },
      { name: "天文潮位", value: `${e.astroCm}cm`, inline: true },
      { name: "本日の最大潮位", value: `${e.maxLevelCm}cm`, inline: true },
      { name: "本日の最大偏差", value: signedCm(e.maxDepartureCm), inline: true },
      { name: "観測時刻", value: isoToJstLabel(e.observedAt), inline: true },
    );
  const standards = tideStandardLine(e);
  if (standards) {
    embed.addFields({ name: "基準潮位", value: standards });
  }
  if (e.address) {
    embed.addFields({ name: "観測点所在地", value: e.address });
  }
  if (e.standardState === "below" && change === "change") {
    embed.setDescription("観測潮位は基準潮位未満に戻りました。");
  }
  setEventTimestamp(embed, e.observedAt);
  return embed;
}
