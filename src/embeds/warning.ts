// ==========================================
// ⚠️ 気象警報・注意報の埋め込み
// ==========================================
// 📌 A2S の警報・注意報イベントを Discord 埋め込みにする。
// ⚠️ 重要度（特別警報 / 警報 / 注意報）でグループ化して並べ、
// 状態トラッカーの判定（発表 / 切替）でタイトルを切り替える。
// 全解除は専用の埋め込み。

import { EmbedBuilder} from "discord.js";
import type { WarningEvent} from "../types.js";
import { JMA_FOOTER, isoToJstLabel} from "./common.js";

// ⚠️ 重要度のグループ見出し
const SEVERITY_GROUPS: { severity: number; label: string}[] = [
{ severity: 4, label: "特別警報"},
{ severity: 3, label: "警報"},
{ severity: 2, label: "注意報"},
];

// 📝 警報・注意報の一覧行（重要度グループごと）
export function warningLines(e: WarningEvent): string {
const lines: string[] = [];
const grouped = new Set<number>();
for (const g of SEVERITY_GROUPS) {
const items = e.warnings.filter((w) => w.severity === g.severity);
if (items.length === 0) continue;
grouped.add(g.severity);
const names = items.map((w) => (w.status && w.status!== "継続"? `${w.name}（${w.status}）`: w.name));
lines.push(`${names.join("、")}`);
}
// 📌 グループ外の重要度（想定外の値）はそのまま末尾に並べる
const others = e.warnings.filter((w) =>!grouped.has(w.severity));
if (others.length > 0) lines.push(others.map((w) => w.name).join("、"));
return lines.join("\n");
}

// ⚠️ 最高重要度に応じた埋め込みの色
function warningColor(maxSeverity: number): number {
if (maxSeverity >= 4) return 0x8e24aa;
if (maxSeverity >= 3) return 0xe53935;
if (maxSeverity >= 2) return 0xfdd835;
return 0x90a4ae;
}

// ------------------------------------------
// ⚠️ 警報・注意報の埋め込みを組み立てる
// ------------------------------------------
export function buildWarningEmbed(e: WarningEvent, change: "publish" | "change"): EmbedBuilder {
const verb = change === "publish"? "発表": "切替";
const embed = new EmbedBuilder()
.setTitle(`気象警報・注意報（${verb}） ${e.prefName} ${e.areaName}`)
.setColor(warningColor(e.maxSeverity))
.setFooter({ text: JMA_FOOTER})
.addFields({ name: "発表時刻", value: isoToJstLabel(e.reportDatetime), inline: true});
if (e.headline) embed.setDescription(e.headline);
const lines = warningLines(e);
if (lines) embed.addFields({ name: "警報・注意報", value: lines});
return embed;
}

// ⚠️ 全解除の埋め込み
export function buildWarningAllReleasedEmbed(): EmbedBuilder {
return new EmbedBuilder()
.setTitle("気象警報・注意報はすべて解除されました")
.setDescription("発表されていた警報・注意報はすべて解除されました。")
.setColor(0x43a047)
.setFooter({ text: JMA_FOOTER});
}
