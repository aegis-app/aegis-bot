// ==========================================
// ⚠️ 気象警報・注意報レポート形式マップ（1280×720）
// ==========================================
// 📌 対象の一次細分区域を EEW 細分区域ポリゴンへ解決し、区域内
// の最大重要度の色で塗る。区域名の解決は area-fill.ts（実イベ
// ント 53 件で 52 件解決、残る宮城県「東部」は EEW 区域に存在
// しないため原理的に解決不可）。
// 📌 解決できない場合は塗りなしで都道府県全体のビュー＋パネル
// 表示へ縮退し、パネルにその旨を注記する。都道府県自体が引け
// なければ null（Embed のみ）。
// 📌 解除イベントは、津波の解除で地図を付けないのとは違い、
// 対象区域が特定できる情報なので淡色で塗って出す（どの区域の
// 解除かが一目で分かることが価値になる）。
import { isoToJstLabel } from "../embeds/common.js";
import { warningLines, warningSeverityLabel } from "../embeds/warning.js";
import type { WarningEvent } from "../types.js";
import { fillSpecForRegions, matchSubdivisions, prefRegionNames, regionAnchors } from "./area-fill.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  panelYsFor,
  type ReportPanelItem,
} from "./core.js";
import type { RegionPolygons } from "./region-fill.js";

// 🎨 重要度ごとの塗り色（Embed の warningColor と同じ段階）
export const WARNING_SEVERITY_COLORS: Record<number, string> = {
  4: "#8e24aa",
  3: "#d32f2f",
  2: "#f9a825",
};
// 🎨 解除時の淡色
export const WARNING_RELEASED_COLOR = "#90a4ae";

export interface WarningFillPlan {
  // 🗺️ 塗る EEW 細分区域名
  matched: string[];
  // 🎨 塗り色
  color: string;
  // 📍 ビュー決定用の座標（塗る区域、縮退時は都道府県全体）
  anchors: { lat: number; lon: number }[];
  // 📌 細分区域を特定できず都道府県表示へ縮退したか
  prefFallback: boolean;
}

/**
 * 🗺️ 警報イベントの塗り計画を立てる（純粋関数）。
 * 都道府県自体が引けなければ null。
 */
export function warningFillPlan(e: WarningEvent, regions: RegionPolygons): WarningFillPlan | null {
  if (!regions) return null;
  const matched = matchSubdivisions(regions, e.prefName, e.areaName);
  const released = e.released || e.maxSeverity <= 0;
  const color = released
    ? WARNING_RELEASED_COLOR
    : (WARNING_SEVERITY_COLORS[e.maxSeverity] ?? "#757575");
  if (matched.length > 0) {
    return { matched, color, anchors: regionAnchors(regions, matched), prefFallback: false };
  }
  // 📌 縮退: 都道府県全体をビュー範囲にし、塗りはしない
  const prefNames = prefRegionNames(regions, e.prefName);
  if (prefNames.length === 0) return null;
  return { matched: [], color, anchors: regionAnchors(regions, prefNames), prefFallback: true };
}

// 📝 ヒーローに載せる最も強い警報・注意報の名前
export function warningTopName(e: WarningEvent): string | null {
  const top = (e.warnings ?? []).filter((w) => w.severity === e.maxSeverity);
  if (top.length > 0) return top[0].name;
  const any = (e.warnings ?? [])[0];
  return any ? any.name : null;
}

// 📋 警報レポートのパネル項目
export function warningPanelItems(e: WarningEvent, plan: WarningFillPlan): ReportPanelItem[] {
  const released = e.released || e.maxSeverity <= 0;
  const items: ReportPanelItem[] = [];
  if (released) {
    items.push({
      label: "最大重要度",
      sub: "Max Severity",
      values: ["解除"],
      kind: "grade",
      color: "#78909c",
    });
  } else {
    items.push({
      label: "最大重要度",
      sub: "Max Severity",
      values: [warningTopName(e) ?? warningSeverityLabel(e.maxSeverity)],
      kind: "grade",
      color: plan.color,
    });
  }
  items.push({
    label: "発表日時",
    sub: "Date",
    values: dateValues(isoToJstLabel(e.reportDatetime)),
    kind: "date",
  });
  items.push({
    label: "対象地域",
    sub: "Area",
    values: [`${e.prefName} ${e.areaName}`],
    kind: "epicenter",
    note: plan.prefFallback ? "細分区域を特定できず都道府県範囲で表示" : undefined,
  });
  const lines = warningLines(e);
  if (lines.length > 0) {
    items.push({
      label: "発表中の警報・注意報",
      sub: "Warnings",
      values: [lines.join(" ")],
      kind: "epicenter",
    });
  }
  if (e.headline) {
    items.push({
      label: "見出し",
      sub: "Headline",
      values: [e.headline],
      kind: "epicenter",
    });
  }
  return dropPanelItemsToFit(items, (i) => i.label === "見出し");
}

/**
 * ⚠️ 警報・注意報レポート形式マップの PNG を生成する。
 * 都道府県自体を特定できなければ null。
 */
export async function buildWarningMapPng(
  e: WarningEvent,
  regions: RegionPolygons | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  if (!regions) return null;
  const plan = warningFillPlan(e, regions);
  if (!plan) return null;
  const items = warningPanelItems(e, plan);
  const released = e.released || e.maxSeverity <= 0;
  return assembleReportMap({
    titleMain: released ? "気象警報・注意報（解除）" : "気象警報・注意報",
    titleSub: "Weather Warning",
    issueTime: isoToJstLabel(e.reportDatetime),
    points: [],
    hypo: null,
    viewCoords: plan.anchors,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 気象庁 警報・注意報｜A.A.S 編集電文",
    labelMode: "plan",
    regionFill: fillSpecForRegions(regions, plan.matched, plan.color),
    now: opts.now,
  });
}
