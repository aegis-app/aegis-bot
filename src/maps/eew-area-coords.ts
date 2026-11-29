// ==========================================
// 📍 EEW 細分区域の座標導出
// ==========================================
// 📌 EEW の細分区域名（例: 群馬県南部）から、その区域を代表する
// 座標を震度観測点マスターから導出する。
// 導出方法: 区域名から都道府県接頭辞と「地方」を落とし、残りを
// 「地名キーワード＋方角」に分解する。都道府県内の観測点のうち
// キーワードを含むものを候補にし、方角で中央値分割して絞り、
// 残りの重心を代表座標とする。
// 📍 特例: 東京都の「23区」は、名前に「区」を含む観測点の重心。

import type { StationRow } from "../master.js";
import type { LatLon } from "./core.js";

// ------------------------------------------
// 📍 都道府県別の観測点索引
// ------------------------------------------
export interface PrefStationIndex {
  // 📍 住所 → 座標と都道府県
  byAddr: Map<string, { lat: number; lon: number; pref: string }>;
}

// 📌 観測点マスターと観測点→都道府県マスターから索引を作る
export function buildPrefStationIndex(
  stations: StationRow[],
  prefs: Record<string, string>,
): PrefStationIndex {
  const byAddr = new Map<string, { lat: number; lon: number; pref: string }>();
  for (const s of stations) {
    const pref = prefs[s.name];
    if (!pref) continue;
    if (typeof s.lat !== "number" || typeof s.lon !== "number") continue;
    byAddr.set(s.addr, { lat: s.lat, lon: s.lon, pref });
  }
  return { byAddr };
}

// 📍 方角の語（複合方角を先に判定するため長い順に並べる）
const DIRECTIONS = ["北東部", "北西部", "南東部", "南西部", "北部", "南部", "東部", "西部", "中部"] as const;
type Direction = (typeof DIRECTIONS)[number];

// 📝 全角数字を半角にする
function toHalfWidthDigits(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

// 📍 重心（小数第4位まで）
function centroid(points: LatLon[]): LatLon {
  const lat = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const lon = points.reduce((a, p) => a + p.lon, 0) / points.length;
  return { lat: Math.round(lat * 10000) / 10000, lon: Math.round(lon * 10000) / 10000 };
}

// 🔢 ソート済み配列のパーセンタイル値
function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[idx];
}

// 📍 方角で点群を絞る（中央値分割。中部は中央の1/3）
function filterByDirection(points: LatLon[], direction: Direction): LatLon[] {
  const lats = points.map((p) => p.lat).sort((a, b) => a - b);
  const lons = points.map((p) => p.lon).sort((a, b) => a - b);
  const medLat = percentile(lats, 0.5);
  const medLon = percentile(lons, 0.5);
  switch (direction) {
    case "北部":
      return points.filter((p) => p.lat > medLat);
    case "南部":
      return points.filter((p) => p.lat < medLat);
    case "東部":
      return points.filter((p) => p.lon > medLon);
    case "西部":
      return points.filter((p) => p.lon < medLon);
    case "北東部":
      return points.filter((p) => p.lat > medLat && p.lon > medLon);
    case "北西部":
      return points.filter((p) => p.lat > medLat && p.lon < medLon);
    case "南東部":
      return points.filter((p) => p.lat < medLat && p.lon > medLon);
    case "南西部":
      return points.filter((p) => p.lat < medLat && p.lon < medLon);
    case "中部": {
      const latLo = percentile(lats, 1 / 3);
      const latHi = percentile(lats, 2 / 3);
      const lonLo = percentile(lons, 1 / 3);
      const lonHi = percentile(lons, 2 / 3);
      return points.filter((p) => p.lat >= latLo && p.lat <= latHi && p.lon >= lonLo && p.lon <= lonHi);
    }
  }
}

// ------------------------------------------
// 📍 細分区域名 → 代表座標
// ------------------------------------------
// 📌 導出できなければ null
export function resolveEewAreaCoord(
  index: PrefStationIndex,
  pref: string,
  areaName: string,
): LatLon | null {
  const prefStations: (LatLon & { name: string })[] = [];
  for (const [addr, v] of index.byAddr) {
    if (v.pref === pref) prefStations.push({ lat: v.lat, lon: v.lon, name: addr });
  }
  if (prefStations.length === 0) return null;

  // 📝 都道府県接頭辞と「地方」を落とす
  let core = areaName;
  if (core.startsWith(pref)) {
    core = core.slice(pref.length);
  } else {
    const prefCore = pref.replace(/[県府都]$/, "");
    if (prefCore && prefCore !== pref && core.startsWith(prefCore)) {
      core = core.slice(prefCore.length);
    }
  }
  if (core.endsWith("地方")) core = core.slice(0, core.length - 2);
  core = toHalfWidthDigits(core).trim();
  if (!core) return null;

  // 📍 特例: 東京都の「23区」
  if (core === "23区") {
    const wardPoints = prefStations.filter((s) => s.name.includes("区"));
    if (wardPoints.length < 3) return null;
    return centroid(wardPoints);
  }

  // 📝 「・」で分割し、各節をキーワードと方角に分解する
  const keywords: string[] = [];
  let direction: Direction | null = null;
  for (const segment of core.split("・")) {
    const seg = segment.trim();
    if (!seg) continue;
    let matched: Direction | null = null;
    for (const d of DIRECTIONS) {
      if (seg.endsWith(d)) {
        matched = d;
        break;
      }
    }
    if (matched) {
      if (!direction) direction = matched;
      const kw = seg.slice(0, seg.length - matched.length).trim();
      if (kw) keywords.push(kw);
    } else {
      keywords.push(seg);
    }
  }

  // 🔍 キーワードで候補を絞る
  let candidates: LatLon[] = prefStations;
  if (keywords.length > 0) {
    const filtered = prefStations.filter((s) => keywords.some((k) => s.name.includes(k)));
    if (filtered.length === 0) return null;
    candidates = filtered;
  }

  // 📍 方角でさらに絞る（3点以上残る場合だけ採用する）
  if (direction) {
    const directed = filterByDirection(candidates, direction);
    if (directed.length >= 3) {
      candidates = directed;
    } else if (keywords.length === 0) {
      return null;
    }
  }
  if (candidates.length === 0) return null;
  return centroid(candidates);
}

// ------------------------------------------
// 📍 EEW の対象区域すべての解決
// ------------------------------------------
export interface ResolvedEewAreaPoint extends LatLon {
  // 📍 細分区域名
  name: string;
  // 📍 都道府県名
  pref: string;
  // 🔢 予想震度コード
  scale: number;
  // 🔢 予想震度の上限。99 は「〜程度以上」、null は上限なし
  scaleTo: number | null;
  // 📌 上限が「〜程度以上」（scaleTo=99）かどうか
  openEnded: boolean;
}

export function resolveEewAreaPoints(
  index: PrefStationIndex,
  areaScales: { pref: string; name: string; scale: number; scaleTo: number | null }[],
): { points: ResolvedEewAreaPoint[]; unresolved: string[] } {
  // 📌 同名区域は最大震度のものを残す（震度0以下と空名は対象外）
  const byName = new Map<string, { pref: string; name: string; scale: number; scaleTo: number | null }>();
  for (const a of areaScales) {
    if (!a.name || a.scale <= 0) continue;
    const prev = byName.get(a.name);
    if (!prev || a.scale > prev.scale) byName.set(a.name, a);
  }
  const points: ResolvedEewAreaPoint[] = [];
  const unresolved: string[] = [];
  for (const a of byName.values()) {
    const coord = resolveEewAreaCoord(index, a.pref, a.name);
    if (!coord) {
      unresolved.push(a.name);
      continue;
    }
    points.push({
      ...coord,
      name: a.name,
      pref: a.pref,
      scale: a.scale,
      scaleTo: a.scaleTo,
      openEnded: a.scaleTo === 99,
    });
  }
  points.sort((a, b) => b.scale - a.scale || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { points, unresolved };
}
