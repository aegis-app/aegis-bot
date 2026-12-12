// ==========================================
// 🔌 停電情報の Embed
// ==========================================
// 🔌 一般送配電事業者の公開ページ由来の停電情報（事業者×都道府県
// が1件）。通知要否は transition で調停側（notify.ts）が決め、
// ここは表示だけを担う。出典は事業者の公開ページであり気象庁では
// ないため、フッターは事業者名を出す。

import { EmbedBuilder } from "discord.js";
import type { PowerOutageEvent } from "../../domain/types.js";
import { isoToJstLabel, truncateText, setEventTimestamp } from "./common.js";
import { powerOutageColor } from "../../domain/presentation/power-outage.js";
export { powerOutageColor } from "../../domain/presentation/power-outage.js";

export const POWER_OUTAGE_MUNICIPALITY_LIMIT = 15;

// 📍 市区町村ごとの行（市区町村名＋戸数ラベル）
export function powerOutageMunicipalityLines(e: PowerOutageEvent, limit = POWER_OUTAGE_MUNICIPALITY_LIMIT): string[] {
  return (e.municipalities ?? []).slice(0, limit).map((m) => (m.householdsLabel ? `${m.name}: ${m.householdsLabel}` : m.name));
}

export function buildPowerOutageEmbed(e: PowerOutageEvent): EmbedBuilder {
  const recovered = e.status === "recovered";
  const embed = new EmbedBuilder()
    .setTitle(recovered ? `停電復旧 ${e.prefName}` : `停電情報 ${e.prefName}`)
    .setColor(powerOutageColor(e))
    .setFooter({ text: `出典: ${e.utilityName} 停電情報｜A.A.S 編集電文` })
    .addFields(
      { name: "事業者", value: e.utilityName || "不明", inline: true },
      { name: "都道府県", value: e.prefName, inline: true },
    );
  if (recovered) {
    embed.setDescription("県内の停電は復旧しました。");
  } else {
    if (e.totalHouseholdsLabel) {
      embed.addFields({ name: "停電戸数（合計）", value: e.totalHouseholdsLabel, inline: true });
    }
    const lines = powerOutageMunicipalityLines(e);
    if (lines.length > 0) {
      const rest = (e.municipalities?.length ?? 0) - lines.length;
      const body = lines.join("\n") + (rest > 0 ? `\nほか${rest}市区町村` : "");
      embed.addFields({ name: `停電中の市区町村（${e.municipalities.length}件）`, value: truncateText(body, 1024) });
    }
  }
  if (e.reportedAt) {
    embed.addFields({ name: "出典時点", value: isoToJstLabel(e.reportedAt), inline: true });
  }
  if (e.sourceUrl) {
    embed.addFields({ name: "出典", value: `[${e.utilityName} 停電情報](${e.sourceUrl})` });
  }
  setEventTimestamp(embed, e.reportedAt ?? (e.time || null));
  return embed;
}
