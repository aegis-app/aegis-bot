// ==========================================
// 🌧️ 線状降水帯レポート形式マップ（1280×720）
// ==========================================
// 📌 対象地域を EEW 細分区域ポリゴンへ解決し、大雨の深刻さを
// 示す紫で塗る。ヒーローは「線状降水帯」。
// 📌 対象地域が空・解決できない場合は null（Embed のみ）。
// 線状降水帯の電文は対象地域を持たない場合があり、その場合は
// 発表官署名から地域を推測することもしない（官署の管轄は複数
// 県にまたがり、推測した塗りは誤情報になるため。DESIGN.md の
// 判断記録）。
import { isoToJstLabel } from "../embeds/common.js";
import type { LinearRainEvent } from "../types.js";
import { fillSpecForRegions, regionAnchors, resolveAreasRegions } from "./area-fill.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  panelYsFor,
  type ReportPanelItem,
} from "./core.js";
import type { RegionPolygons } from "./region-fill.js";

// 🎨 塗り色（特別警報級の大雨を示す紫）
export const LINEAR_RAIN_FILL_COLOR = "#8e24aa";

// 📋 線状降水帯レポートのパネル項目
export function linearRainPanelItems(e: LinearRainEvent): ReportPanelItem[] {
  const items: ReportPanelItem[] = [
    {
      label: "顕著な大雨",
      sub: "Linear Rainband",
      values: ["線状降水帯"],
      kind: "grade",
      color: LINEAR_RAIN_FILL_COLOR,
    },
    {
      label: "発表日時",
      sub: "Date",
      values: dateValues(isoToJstLabel(e.reportDatetime)),
      kind: "date",
    },
  ];
  const areas = (e.areas ?? []).filter((a) => typeof a === "string" && a !== "");
  if (areas.length > 0) {
    items.push({
      label: "対象地域",
      sub: "Areas",
      values: [areas.join("、")],
      kind: "epicenter",
    });
  }
  items.push({
    label: "発表官署",
    sub: "Office",
    values: [e.office],
    kind: "value",
  });
  if (e.headline) {
    items.push({
      label: "見出し",
      sub: "Headline",
      values: [e.headline],
      kind: "epicenter",
    });
  }
  // 📐 あふれる場合は末尾の見出しから落とす（dropPanelItemsToFit
  // は後ろから落とすため、落としやすい項目を後ろに置く）
  return dropPanelItemsToFit(items, (i) => i.label === "見出し" || i.label === "発表官署");
}

/**
 * 🌧️ 線状降水帯レポート形式マップの PNG を生成する。
 * 対象地域が無い・解決できなければ null。
 */
export async function buildLinearRainMapPng(
  e: LinearRainEvent,
  regions: RegionPolygons | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  if (!regions) return null;
  const matched = resolveAreasRegions(regions, e.areas ?? []);
  if (matched.length === 0) return null;
  const items = linearRainPanelItems(e);
  return assembleReportMap({
    titleMain: "顕著な大雨に関する情報",
    titleSub: "Significant Heavy Rain",
    issueTime: isoToJstLabel(e.reportDatetime),
    points: [],
    hypo: null,
    viewCoords: regionAnchors(regions, matched),
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 気象庁 顕著な大雨に関する気象情報｜A.A.S 編集電文",
    labelMode: "plan",
    regionFill: fillSpecForRegions(regions, matched, LINEAR_RAIN_FILL_COLOR),
    now: opts.now,
  });
}
