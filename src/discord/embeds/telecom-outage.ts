// ==========================================
// 📶 通信障害情報の Embed
// ==========================================
// 📶 通信事業者の公開ページ由来の通信障害情報（事業者×案件が
// 1件）。通知要否は前回状態との比較で調停側（notify.ts /
// state.ts）が決め、ここは表示だけを担う。出典は事業者の公開
// ページであり気象庁ではないため、フッターは事業者名を出す。

import { EmbedBuilder } from "discord.js";
import type { TelecomOutageEvent, TelecomOutageStatus } from "../../domain/types.js";
import { isoToJstLabel, truncateText, setEventTimestamp } from "./common.js";
import { telecomOutageStatusLabel, telecomOutageColor } from "../../domain/presentation/telecom-outage.js";
export { TELECOM_OUTAGE_STATUS_LABELS, telecomOutageStatusLabel, telecomOutageColor } from "../../domain/presentation/telecom-outage.js";

// 📍 影響エリアの表示上限（クライアント各面の上限10件と揃える）
export const TELECOM_OUTAGE_AREA_LIMIT = 10;

// 📍 影響エリアごとの行（エリア名＋docomo の県別状態ラベル）
export function telecomOutageAreaLines(e: TelecomOutageEvent, limit = TELECOM_OUTAGE_AREA_LIMIT): string[] {
  return (e.areas ?? []).slice(0, limit).map((a) => (a.status ? `${a.name}（${telecomOutageStatusLabel(a.status)}）` : a.name));
}

export function buildTelecomOutageEmbed(e: TelecomOutageEvent): EmbedBuilder {
  const recovered = e.status === "recovered";
  const embed = new EmbedBuilder()
    .setTitle(recovered ? `通信障害復旧 ${e.carrierName}` : `通信障害情報 ${e.carrierName}`)
    .setColor(telecomOutageColor(e))
    .setFooter({ text: `出典: ${e.carrierName} 通信障害情報｜ATLAS 編集電文` })
    .addFields(
      { name: "事業者", value: e.carrierName || "不明", inline: true },
      { name: "状態", value: telecomOutageStatusLabel(e.status), inline: true },
    );
  if (recovered) {
    embed.setDescription("通信障害は復旧しました。");
  }
  const lines = telecomOutageAreaLines(e);
  if (lines.length > 0) {
    const rest = (e.areas?.length ?? 0) - lines.length;
    const body = lines.join("\n") + (rest > 0 ? `\nほか${rest}件` : "");
    embed.addFields({ name: `影響エリア（${e.areas.length}件）`, value: truncateText(body, 1024) });
  }
  if (e.detail) {
    embed.addFields({ name: "概要", value: truncateText(e.detail, 1024) });
  }
  if (e.startedAt) {
    embed.addFields({ name: "発生時刻", value: isoToJstLabel(e.startedAt), inline: true });
  }
  if (e.endedAt) {
    embed.addFields({ name: "復旧時刻", value: isoToJstLabel(e.endedAt), inline: true });
  }
  if (e.reportedAt) {
    embed.addFields({ name: "出典時点", value: isoToJstLabel(e.reportedAt), inline: true });
  }
  if (e.sourceUrl) {
    embed.addFields({ name: "出典", value: `[${e.carrierName} 通信障害情報](${e.sourceUrl})` });
  }
  setEventTimestamp(embed, e.startedAt ?? e.reportedAt ?? (e.time || null));
  return embed;
}
