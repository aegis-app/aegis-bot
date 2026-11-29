// ==========================================
// 📚 緊急地震速報レポート形式マップ（1280×720）
// ==========================================
// 📌 旧 Bot（aegis-discord-bot）の eew-map.ts と同じ体裁・項目・
// 表記で、座標解決の入力だけを A2S マスターデータの索引
// （PrefStationIndex）に差し替えたもの。
// - 対象地域は細分区域の代表座標に予想震度の丸マーカーを置く
// - 震源は × 印（白の下地＋赤の本線）
// - 取消報は描かない（null）。地域座標が無くても震源があれば描く
// 📍 マーカーの重なり回避で座標データは改変しない。
import { scaleLabel } from "../scale.js";
import type { EewEvent } from "../types.js";
import {
  assembleReportMap,
  dateValues,
  isValidCoord,
  scaleColor,
  scaleRadius,
  type MapPoint,
  type ReportPanelItem,
} from "./core.js";
import {
  resolveEewAreaPoints,
  resolveEewHypocenterPoint,
  type EewAreaPoint,
  type PrefStationIndex,
} from "./eew-area-coords.js";
import type { RegionPolygons } from "./region-fill.js";

// 📍 震源座標の正規化（(0,0) は欠測として扱う）
function eewHypo(e: EewEvent): { lat: number; lon: number } | null {
  const { lat, lon } = e;
  if (typeof lat !== "number" || typeof lon !== "number" || !isValidCoord(lat, lon)) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

// 📝 マーカー内の文字（「程度以上」は ↑ を付ける）
export function eewMarkerLabel(scale: number, scaleToValue: number | null): string {
  const label = scaleLabel(scale);
  const openEnded = scaleToValue === 99;
  return openEnded ? `${label}↑` : label;
}

const PANEL_YS = [24, 136, 196, 276, 380];

// 📋 EEW レポートのパネル項目
export function eewPanelItems(e: EewEvent, areaCount: string | null): ReportPanelItem[] {
  const hypoNotes: string[] = [];
  if (e.depthKm !== null && e.depthKm !== undefined) {
    hypoNotes.push(`深さ ${e.depthKm === 0 ? "ごく浅い" : `約${e.depthKm}km`}`);
  }
  if (e.isAssumption) hypoNotes.push("仮定震源要素");
  const items: ReportPanelItem[] = [
    {
      label: "推定最大震度",
      sub: "Est. Max Intensity",
      values: [e.estScale > 0 ? scaleLabel(e.estScale) : "不明"],
      kind: "big",
    },
    {
      label: "推定規模",
      sub: "Magnitude",
      values: [e.estMagnitude !== null && e.estMagnitude !== undefined ? `M${e.estMagnitude.toFixed(1)}` : "M―"],
      kind: "value",
    },
    { label: "発生時刻", sub: "Date", values: dateValues(e.originTime), kind: "date" },
    {
      label: "震源地",
      sub: "Epicenter",
      values: [e.hypocenter || "不明"],
      kind: "epicenter",
      note: hypoNotes.length > 0 ? hypoNotes.join(" / ") : undefined,
    },
  ];
  if (areaCount !== null) {
    items.push({
      label: "対象地域",
      sub: "Areas",
      values: [areaCount],
      kind: "value",
      note: e.serial !== null && e.serial !== undefined ? `第${e.serial}報` : undefined,
    });
  }
  return items;
}

// 📝 対象地域の件数表記（地域名の重複を除いた数。引けなければ
// 都道府県数、それも無ければ null）
export function eewAreaCount(e: EewEvent): string | null {
  const names = new Set<string>();
  for (const a of e.areaScales ?? []) {
    if (a && typeof a.name === "string" && a.name !== "" && a.scale > 0) names.add(a.name);
  }
  if (names.size > 0) return `${names.size}地域`;
  const prefs = new Set<string>();
  for (const a of e.areaScales ?? []) {
    if (a && typeof a.pref === "string" && a.pref !== "") prefs.add(a.pref);
  }
  if (prefs.size > 0) return `${prefs.size}都道府県`;
  return null;
}

/**
 * 📍 EEW 地図に描く地域点を決める。通常は areaScales の解決結果。
 * 1件も解決できなかった場合は、取消でなく推定最大震度が判明して
 * いるときに限り、震源地域の点を推定最大震度で1件だけ補う
 * （resolveEewHypocenterPoint。電文の見出しの範囲を超えない）。
 */
export function eewMapPoints(index: PrefStationIndex, e: EewEvent): EewAreaPoint[] {
  const { points } = resolveEewAreaPoints(index, e);
  if (points.length > 0) return points;
  if (e.cancel || !(e.estScale > 0)) return points;
  const fallback = resolveEewHypocenterPoint(index, e);
  return fallback ? [fallback] : points;
}

/**
 * 🗺️ 塗る区域名 → 予想震度の対応を求める（区域塗り用）。
 * - 通常の地域は areaScales の地域名が区域キーと完全一致するため、
 *   名前でそのまま引く（同名は最大震度を残す）。マーカー座標を
 *   解決できなかった地域も、ポリゴン側で塗れるため対象に含める
 * - 震源地域フォールバックの点（areaScales に無い名前の点）は、
 *   表示名（= 震源地名）→ 震源地名 → 末尾の「地方」を落とした形
 *   の順に区域キーを試し、最初に一致した区域を推定最大震度で塗る
 */
export function eewRegionScales(
  e: EewEvent,
  areaPoints: EewAreaPoint[],
  regions: RegionPolygons,
): Map<string, number> {
  const result = new Map<string, number>();
  const areaNames = new Set<string>();
  for (const a of e.areaScales ?? []) {
    if (!a || typeof a.name !== "string" || a.name === "" || !(a.scale > 0)) continue;
    areaNames.add(a.name);
    if (!regions[a.name]) continue;
    const prev = result.get(a.name);
    if (prev === undefined || a.scale > prev) result.set(a.name, a.scale);
  }
  const hypocenter = typeof e.hypocenter === "string" ? e.hypocenter.trim() : "";
  for (const p of areaPoints) {
    // 📌 通常の地域点は areaScales 側で処理済み
    if (areaNames.has(p.name)) continue;
    const candidates: string[] = [p.name];
    if (hypocenter !== "" && hypocenter !== p.name) candidates.push(hypocenter);
    for (const c of [...candidates]) {
      if (c.endsWith("地方")) candidates.push(c.slice(0, -"地方".length));
    }
    for (const c of candidates) {
      if (regions[c]) {
        result.set(c, p.scale);
        break;
      }
    }
  }
  return result;
}

/**
 * 🗾 緊急地震速報レポート形式マップの PNG を生成する。
 * 取消報・（地域座標も震源も無い場合）は null。
 */
export async function buildEewMapPng(
  e: EewEvent,
  index: PrefStationIndex,
  opts: { now?: Date } = {},
  regions: RegionPolygons | null = null,
): Promise<Buffer | null> {
  if (e.cancel) return null;
  const hypo = eewHypo(e);
  const areaPoints = eewMapPoints(index, e);
  if (areaPoints.length === 0 && !hypo) return null;
  const points: MapPoint[] = areaPoints.map((p) => ({
    name: p.name,
    lat: p.lat,
    lon: p.lon,
    rank: p.scale,
    radius: scaleRadius(p.scale),
    color: scaleColor(p.scale),
    markerLabel: eewMarkerLabel(p.scale, p.scaleTo),
    darkLabel: p.scale === 40,
  }));
  const anyOpenEnded = areaPoints.some((p) => p.openEnded);
  // 🗺️ 区域ポリゴンが渡された場合だけ区域塗りを有効にする
  const scaleByName = regions ? eewRegionScales(e, areaPoints, regions) : null;
  return assembleReportMap({
    titleMain: e.isWarn ? "緊急地震速報（警報）" : "緊急地震速報（予報）",
    titleSub: "Earthquake Early Warning",
    titleWidth: 348,
    issueTime: e.time,
    points,
    hypo,
    panelItems: eewPanelItems(e, eewAreaCount(e)),
    panelYs: PANEL_YS,
    credit: "地図: 国土地理院 / 出典: 気象庁 緊急地震速報｜A.A.S 編集電文",
    labelMode: "choose",
    legend: anyOpenEnded ? "↑ … 程度以上（予想の下限のみ判明）" : undefined,
    regionFill: scaleByName ? { regions: regions!, scaleByName } : null,
    now: opts.now,
  });
}
