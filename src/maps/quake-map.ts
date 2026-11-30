// ==========================================
// 📚 地震レポート形式マップ（1280×720）
// ==========================================
// 📌 旧 Bot（aegis-discord-bot）の quake-map.ts と同じ体裁・
// 項目・表記で、座標解決の入力だけを A2S マスターデータの
// 索引（buildStationCoordIndex の出力）に差し替えたもの。
// - 左に詳細地図、右に黒パネル、パネル下に全国概観図
// - 各地の震度は「都道府県内の最大震度」の丸マーカー（震度ラベル入り）
// - 震源は × 印（白の下地＋赤の本線）
// - 遠方地域は左下へ差し込み図を分離（本土と混在する場合のみ）
// 📍 マーカーの重なり回避で座標データは改変しない。
import { scaleLabel } from "../scale.js";
import type { QuakeEvent } from "../types.js";
import {
  assembleReportMap,
  isValidCoord,
  panelYsFor,
  scaleColor,
  scaleRadius,
  type MapPoint,
  type ReportPanelItem,
} from "./core.js";
import { dateValues } from "./core.js";
import { pointInPolygon, regionPolygonsBbox, type RegionPolygons } from "./region-fill.js";

// 📍 震度観測点の座標索引（addr → 座標）
export type StationCoordIndex = ReadonlyMap<string, { lat: number; lon: number }>;

// 📌 震源座標の正規化（(0,0) は欠測として扱う）
function quakeHypo(e: QuakeEvent): { lat: number; lon: number } | null {
  const { lat, lon } = e;
  if (typeof lat !== "number" || typeof lon !== "number" || !isValidCoord(lat, lon)) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

// 📍 観測点の座標解決。日本の観測点マスター（名前索引）が第一で、
// 引けない場合は点自身が持つ座標（国外イベント用。ハブが付与する）
// を使う。どちらも無ければ null（地域代表点は座標を持たないのが
// 通常で、その場合は従来どおりマスター解決のみに頼る。Issue #28）
function resolvePointCoord(
  p: { name: string; lat?: number; lon?: number },
  index: StationCoordIndex,
): { lat: number; lon: number } | null {
  const coord = index.get(p.name);
  if (coord) return coord;
  if (isValidCoord(p.lat, p.lon)) return { lat: p.lat as number, lon: p.lon as number };
  return null;
}

export interface QuakeMapPoints {
  // 📍 描く点群
  points: MapPoint[];
  // 📍 震源（×印）。無ければ null
  hypo: { lat: number; lon: number } | null;
  // 🔍 座標を解決できなかった観測点数
  unresolved: number;
}

/**
 * 📌 地震イベントを地図の点群へ変換する。
 * - 震度点は prefScales の「都道府県内の最大震度」で描く
 * - 都道府県の座標は、その都道府県の観測点のうち最大震度と
 *   一致する点（無ければ同県内の最大震度点）の座標を使う
 */
export function quakeMapPoints(e: QuakeEvent, index: StationCoordIndex): QuakeMapPoints {
  const points: MapPoint[] = [];
  let unresolved = 0;
  const byPref = new Map<string, { name: string; lat: number; lon: number; scale: number }[]>();
  for (const p of e.points ?? []) {
    if (!p || p.scale <= 0) continue;
    const coord = resolvePointCoord(p, index);
    if (!coord) {
      unresolved++;
      continue;
    }
    const list = byPref.get(p.pref) ?? [];
    list.push({ name: p.name, lat: coord.lat, lon: coord.lon, scale: p.scale });
    byPref.set(p.pref, list);
  }
  const prefScales = new Map<string, number>();
  for (const ps of e.prefScales ?? []) {
    if (ps && typeof ps.pref === "string") prefScales.set(ps.pref, ps.scale);
  }
  for (const [pref, stations] of byPref) {
    const maxScale = Math.max(...stations.map((s) => s.scale));
    const prefMax = prefScales.get(pref);
    const target = prefMax !== undefined && stations.some((s) => s.scale === prefMax) ? prefMax : maxScale;
    const rep = stations.find((s) => s.scale === target) ?? stations[0];
    points.push({
      name: pref,
      lat: rep.lat,
      lon: rep.lon,
      rank: target,
      radius: scaleRadius(target),
      color: scaleColor(target),
      markerLabel: scaleLabel(target),
      darkLabel: target === 40,
    });
  }
  return { points, hypo: quakeHypo(e), unresolved };
}

/**
 * 🗺️ 区域ごとの最大震度を求める（区域塗り用）。
 * バッジ用の都道府県代表点ではなく、座標を解決できた全観測点が
 * 対象。観測点の座標が区域ポリゴン内にあるかを点内判定し、区域
 * ごとに最大の震度を残す。どの区域にも入らない観測点は塗りに
 * 影響しない。
 */
export function quakeRegionScales(
  e: QuakeEvent,
  index: StationCoordIndex,
  regions: RegionPolygons,
): Map<string, number> {
  const entries = Object.entries(regions ?? {}).flatMap(([name, entry]) => {
    if (!entry || !Array.isArray(entry.polygons)) return [];
    const bbox = regionPolygonsBbox(entry.polygons);
    return bbox ? [{ name, polygons: entry.polygons, bbox }] : [];
  });
  const result = new Map<string, number>();
  if (entries.length === 0) return result;
  for (const p of e.points ?? []) {
    if (!p || !(p.scale > 0)) continue;
    const coord = resolvePointCoord(p, index);
    if (!coord) continue;
    for (const entry of entries) {
      const b = entry.bbox;
      if (coord.lon < b.lonMin || coord.lon > b.lonMax || coord.lat < b.latMin || coord.lat > b.latMax) {
        continue;
      }
      if (!pointInPolygon(coord.lon, coord.lat, entry.polygons)) continue;
      const prev = result.get(entry.name);
      if (prev === undefined || p.scale > prev) result.set(entry.name, p.scale);
    }
  }
  return result;
}

// 📝 津波の文言（パネル用。無ければ null）
export function reportTsunamiText(tsunamiKind: string | null | undefined): string | null {
  switch (tsunamiKind) {
    case "None":
      return "心配なし";
    case "Forecast":
      return "若干の海面変動";
    case "Advisory":
      return "津波注意報";
    case "Warning":
      return "津波警報";
    case "MajorWarning":
      return "大津波警報";
    case "Unknown":
      return "確認中";
    default:
      return null;
  }
}

// 📋 地震レポートのパネル項目
export function quakePanelItems(e: QuakeEvent): ReportPanelItem[] {
  const items: ReportPanelItem[] = [
    {
      label: "最大震度",
      sub: "Max Intensity",
      values: [e.maxScale > 0 ? scaleLabel(e.maxScale) : "不明"],
      kind: "big",
    },
    {
      label: "規模",
      sub: "Magnitude",
      values: [e.magnitude !== null && e.magnitude !== undefined ? `M${e.magnitude.toFixed(1)}` : "M―"],
      kind: "value",
    },
    {
      label: "発生時刻",
      sub: "Date",
      values: dateValues(e.foreign && e.originTime ? e.originTime : e.time),
      kind: "date",
    },
    {
      label: "震源地",
      sub: "Epicenter",
      values: [e.hypocenter || "不明"],
      kind: "epicenter",
      note: e.depthKm !== null && e.depthKm !== undefined ? `深さ ${e.depthKm === 0 ? "ごく浅い" : `約${e.depthKm}km`}` : undefined,
    },
  ];
  const tsunamiText = reportTsunamiText(e.tsunamiKind);
  if (tsunamiText !== null) {
    items.push({ label: "津波", sub: "Tsunami", values: [tsunamiText], kind: "value" });
  }
  return items;
}

/**
 * 🗾 地震レポート形式マップの PNG を生成する。
 * 震度点も震源も無い場合は null（描く意味がないため）。
 */
export async function buildQuakeMapPng(
  e: QuakeEvent,
  index: StationCoordIndex,
  opts: { now?: Date } = {},
  regions: RegionPolygons | null = null,
): Promise<Buffer | null> {
  const { points, hypo } = quakeMapPoints(e, index);
  if (points.length === 0 && !hypo) return null;
  // 🗺️ 区域ポリゴンが渡された場合だけ区域塗りを有効にする
  const scaleByName = regions ? quakeRegionScales(e, index, regions) : null;
  const items = quakePanelItems(e);
  return assembleReportMap({
    titleMain: "各地域の震度情報",
    titleSub: "Seismic Intensity Area Report",
    issueTime: e.announcedTime || e.time,
    points,
    hypo,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 震度: 気象庁（P2P地震情報）｜A.A.S 編集電文",
    labelMode: "plan",
    regionFill: scaleByName ? { regions: regions!, scaleByName } : null,
    now: opts.now,
  });
}
