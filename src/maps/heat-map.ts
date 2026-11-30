// ==========================================
// 🌡️ 熱中症警戒アラートレポート形式マップ（1280×720）
// ==========================================
// 📌 対象都道府県の EEW 細分区域を全て、レベルの色で塗る。
// 日最高 WBGT の地点が AMeDAS 観測所表（A2S /v1/master/amedas、
// 気象庁 amedastable.json の原表）で引ければ、その地点に
// マーカーも置く。
// 📌 都道府県の区域が引けず、地点マーカーも置けない場合は
// null（Embed のみ）。北海道のように区域名が都道府県より細か
// い場合は区域名からの解決も試す。
// 📌 解除は淡色で塗る（警報の解除と同じ扱い）。
import { isoToJstLabel } from "../embeds/common.js";
import { heatTargetLine } from "../embeds/heat.js";
import type { HeatEvent } from "../types.js";
import {
  fillSpecForRegions,
  prefRegionNames,
  regionAnchors,
  resolveAreaRegions,
} from "./area-fill.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  isValidCoord,
  panelYsFor,
  type MapPoint,
  type ReportPanelItem,
} from "./core.js";
import { pointInPolygon, type RegionPolygons } from "./region-fill.js";

// 📦 A2S /v1/master/amedas の形式（気象庁 amedastable.json 原表。
// 座標は [度, 分] の組）
export interface AmedasMaster {
  [code: string]: {
    kjName?: string;
    lat?: [number, number];
    lon?: [number, number];
  };
}

// 🎨 レベルごとの塗り色（Embed の heatColor と同じ段階）
export const HEAT_LEVEL_COLORS: Record<number, string> = {
  3: "#8e24aa",
  2: "#d32f2f",
  1: "#ef6c00",
};
// 🎨 解除時の淡色
export const HEAT_RELEASED_COLOR = "#90a4ae";

// 📍 [度, 分] の組を十進度へ
export function amedasDecimal(pair: [number, number] | undefined): number | null {
  if (!Array.isArray(pair) || pair.length !== 2) return null;
  const [deg, min] = pair;
  if (!Number.isFinite(deg) || !Number.isFinite(min)) return null;
  return deg + min / 60;
}

/**
 * 📍 日最高 WBGT の地点名を AMeDAS 観測所表で座標解決する。
 * 同名の観測所が複数ある場合は、対象区域内にあるものを優先し、
 * 次に区域の中心へ近いものを選ぶ。引けなければ null。
 */
export function resolveAmedasStation(
  amedas: AmedasMaster | null,
  stationName: string | null,
  regions: RegionPolygons | null,
  regionNames: string[],
): { name: string; lat: number; lon: number } | null {
  if (!amedas || !stationName) return null;
  const candidates: { name: string; lat: number; lon: number }[] = [];
  for (const entry of Object.values(amedas)) {
    if (!entry || entry.kjName !== stationName) continue;
    const lat = amedasDecimal(entry.lat);
    const lon = amedasDecimal(entry.lon);
    if (lat === null || lon === null || !isValidCoord(lat, lon)) continue;
    candidates.push({ name: stationName, lat, lon });
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1 || !regions || regionNames.length === 0) return candidates[0];
  // 📌 対象区域内にある観測所を優先する
  for (const c of candidates) {
    for (const name of regionNames) {
      const entry = regions[name];
      if (entry && pointInPolygon(c.lon, c.lat, entry.polygons)) return c;
    }
  }
  // 📌 無ければ区域の外接矩形の中心へ最も近い観測所
  const anchors = regionAnchors(regions, regionNames);
  if (anchors.length > 0) {
    const clat = anchors.reduce((s, a) => s + a.lat, 0) / anchors.length;
    const clon = anchors.reduce((s, a) => s + a.lon, 0) / anchors.length;
    let best = candidates[0];
    let bestD = Infinity;
    for (const c of candidates) {
      const d = (c.lat - clat) ** 2 + (c.lon - clon) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }
  return candidates[0];
}

// 📋 熱中症レポートのパネル項目
export function heatPanelItems(e: HeatEvent): ReportPanelItem[] {
  const color = e.released || e.level <= 0 ? HEAT_RELEASED_COLOR : (HEAT_LEVEL_COLORS[e.level] ?? "#757575");
  const items: ReportPanelItem[] = [];
  if (e.maxWbgt !== null && e.maxWbgt !== undefined) {
    items.push({
      label: "日最高WBGT",
      sub: "Max WBGT",
      values: [`${e.maxWbgt}`],
      kind: "big",
      color,
    });
  } else {
    items.push({
      label: "熱中症警戒",
      sub: "Heat Alert",
      values: [e.levelName || "熱中症警戒アラート"],
      kind: "grade",
      color,
    });
  }
  items.push({
    label: "発表日時",
    sub: "Date",
    values: dateValues(isoToJstLabel(e.reportDatetime)),
    kind: "date",
  });
  items.push({
    label: "地域",
    sub: "Area",
    values: [e.areaName],
    kind: "epicenter",
    note: e.prefName && e.prefName !== e.areaName ? e.prefName : undefined,
  });
  const targets = heatTargetLine(e);
  if (targets) {
    items.push({
      label: "対象日",
      sub: "Target Days",
      values: [targets],
      kind: "epicenter",
    });
  }
  if (e.maxWbgtStation) {
    items.push({
      label: "最高地点",
      sub: "Max Station",
      values: [e.maxWbgtStation],
      kind: "value",
    });
  }
  return dropPanelItemsToFit(items, (i) => i.label === "対象日");
}

/**
 * 🌡️ 熱中症警戒アラートレポート形式マップの PNG を生成する。
 * 区域も地点も特定できなければ null。
 */
export async function buildHeatMapPng(
  e: HeatEvent,
  regions: RegionPolygons | null,
  amedas: AmedasMaster | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  if (!regions) return null;
  // 📌 塗る区域: 都道府県の全区域 → 引けなければ区域名から解決
  let matched = prefRegionNames(regions, e.prefName);
  if (matched.length === 0) matched = resolveAreaRegions(regions, e.areaName);
  const station = resolveAmedasStation(amedas, e.maxWbgtStation, regions, matched);
  if (matched.length === 0 && !station) return null;
  const color =
    e.released || e.level <= 0 ? HEAT_RELEASED_COLOR : (HEAT_LEVEL_COLORS[e.level] ?? "#757575");
  const points: MapPoint[] = station
    ? [
        {
          name: station.name,
          lat: station.lat,
          lon: station.lon,
          rank: 100,
          radius: 11,
          color: "#b71c1c",
          markerLabel: "",
          darkLabel: false,
        },
      ]
    : [];
  const items = heatPanelItems(e);
  return assembleReportMap({
    titleMain: e.levelName || "熱中症警戒アラート",
    titleSub: "Heat Stroke Alert",
    issueTime: isoToJstLabel(e.reportDatetime),
    points,
    hypo: null,
    viewCoords: regionAnchors(regions, matched),
    panelItems: items,
    panelYs: panelYsFor(items),
    credit:
      "地図: 国土地理院 / 熱中症: 環境省熱中症予防情報サイトからの提供情報を利用｜A.A.S 編集電文",
    labelMode: "plan",
    regionFill: fillSpecForRegions(regions, matched, color),
    now: opts.now,
  });
}
