// ==========================================
// 🏠 避難情報の Embed
// ==========================================
// 🏠 自治体が発表する避難情報（A.A.S が都道府県の防災ポータルから
// 取り込む）。地図は付けず、警戒レベル・対象地区・対象世帯数/人数・
// 出典リンクで構成する。解除はハブ側が市区町村単位に1回だけ
// status: "lifted" のイベントとして配信するため、警報系のような
// 「全解除を1件にまとめる」集約は Bot 側では行わない。

import { EmbedBuilder } from "discord.js";
import type { EvacuationEvent } from "../types.js";
import { EVACUATION_FOOTER, truncateText, setEventTimestamp } from "./common.js";

// ------------------------------------------
// ⚠️ 警戒レベルの名称と色
// ------------------------------------------
// ⚠️ 警戒レベルの名称（避難情報の区分: 3=高齢者等避難 /
// 4=避難指示 / 5=緊急安全確保）
export function evacuationLevelLabel(level: number): string {
  switch (level) {
    case 3:
      return "レベル3 高齢者等避難";
    case 4:
      return "レベル4 避難指示";
    case 5:
      return "レベル5 緊急安全確保";
    default:
      return `レベル${level}`;
  }
}

// 🎨 Embed の色。発令中は警戒レベルの公式色（3=赤 / 4=紫 / 5=黒）に
// 沿い、レベルが読み取れない発令は警戒色のオレンジ、解除は
// 「終わった」ことが分かる灰色にする
export function evacuationColor(e: Pick<EvacuationEvent, "status" | "maxLevel">): number {
  if (e.status === "lifted") return 0x78909c;
  switch (e.maxLevel) {
    case 5:
      return 0x212121;
    case 4:
      return 0x8e24aa;
    case 3:
      return 0xd32f2f;
    default:
      return 0xef6c00;
  }
}

// ------------------------------------------
// 📋 対象地区の表示
// ------------------------------------------
// 📋 対象地区の表示行の上限。地区が数百件になる市区町村（横浜市
// など）でも Embed に収まるよう、件数は見出しに出して本文は
// 先頭だけに絞る
export const EVACUATION_DISTRICT_LIMIT = 10;

// 📍 対象地区の表示行（地区名＋ポータル原表記の区分名）
export function evacuationDistrictLines(
  e: EvacuationEvent,
  limit: number = EVACUATION_DISTRICT_LIMIT,
): string[] {
  return (e.districts ?? []).slice(0, limit).map((d) => (d.category ? `${d.name}（${d.category}）` : d.name));
}

// ------------------------------------------
// 🏠 避難情報 Embed の構築
// ------------------------------------------
export function buildEvacuationEmbed(e: EvacuationEvent): EmbedBuilder {
  const lifted = e.status === "lifted";
  const place = `${e.prefName}${e.cityName}`;
  const embed = new EmbedBuilder()
    .setTitle(lifted ? `避難情報 解除 ${place}` : `避難情報 ${place}`)
    .setColor(evacuationColor(e))
    .setFooter({ text: EVACUATION_FOOTER });
  // ⚠️ 非公式ソース（将来のフォールバック経路）のイベントは、
  // 公式発表と取り違えないよう Embed 内で明示する
  if (!e.official) {
    embed.addFields({
      name: "⚠️ 非公式ソース",
      value: "この情報は公式ポータル由来ではありません。避難の判断は自治体・都道府県の公式発表を確認してください",
    });
  }
  if (!lifted && e.maxLevel !== null) {
    embed.addFields({ name: "警戒レベル", value: evacuationLevelLabel(e.maxLevel), inline: true });
  }
  if (e.totalHouseholds !== null) {
    embed.addFields({
      name: "対象世帯数",
      value: `${e.totalHouseholds.toLocaleString("ja-JP")}世帯`,
      inline: true,
    });
  }
  if (e.totalPeople !== null) {
    embed.addFields({
      name: "対象人数",
      value: `${e.totalPeople.toLocaleString("ja-JP")}人`,
      inline: true,
    });
  }
  const districts = e.districts ?? [];
  if (districts.length > 0) {
    const lines = evacuationDistrictLines(e);
    const rest = districts.length - lines.length;
    const value = lines.join("\n") + (rest > 0 ? `\nほか${rest}地区` : "");
    embed.addFields({
      name: `対象地区（${districts.length}地区）`,
      value: truncateText(value, 1024),
    });
  }
  const announced: string[] = [];
  if (e.headline) announced.push(e.headline);
  if (e.announcedAt) announced.push(e.announcedAt);
  if (announced.length > 0) {
    embed.addFields({ name: "発表", value: truncateText(announced.join("\n"), 1024) });
  }
  if (e.sourceUrl) {
    // 🔗 出典ラベルは由来に合わせる。公式ポータル由来は
    // 「<都道府県>防災ポータル」、非公式フォールバック（Yahoo!天気・
    // 災害）由来は媒体名そのものにする（Issue #26）
    const sourceLabel = e.official ? `${e.prefName}防災ポータル` : "Yahoo!天気・災害";
    embed.addFields({ name: "出典", value: `[${sourceLabel}](${e.sourceUrl})` });
  }
  setEventTimestamp(embed, e.announcedAt ?? (e.time || null));
  return embed;
}
