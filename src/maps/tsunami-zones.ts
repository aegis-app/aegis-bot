// ==========================================
// 🌊 津波予報区の座標解決
// ==========================================
// 📌 津波予報区名から代表座標を引く。
// 予報区名とマスターの区域名は「沿岸」の有無で揺れるため、
// 完全一致 → 末尾の「沿岸」を除去 → 「沿岸」を付加、の順に試す。

import type { LatLon } from "./core.js";

// ------------------------------------------
// 🌊 予報区データの読み取り
// ------------------------------------------
// 📌 A2S の tsunami-zones データセット本体から名称→座標の表を作る。
// 本体の形（配列 / { zones } / { areas }）の揺れをここで吸収する。
export function parseTsunamiZones(body: unknown): Map<string, LatLon> {
  const map = new Map<string, LatLon>();
  const rows: unknown[] = Array.isArray(body)
    ? body
    : Array.isArray((body as { zones?: unknown[] })?.zones)
      ? (body as { zones: unknown[] }).zones
      : Array.isArray((body as { areas?: unknown[] })?.areas)
        ? (body as { areas: unknown[] }).areas
        : [];
  for (const row of rows) {
    const r = row as { name?: unknown; lat?: unknown; lon?: unknown };
    if (typeof r?.name === "string" && typeof r.lat === "number" && typeof r.lon === "number") {
      map.set(r.name, { lat: r.lat, lon: r.lon });
    }
  }
  return map;
}

// 📍 予報区名から座標を引く（「沿岸」の揺れを吸収する）
export function tsunamiZoneCoord(zones: Map<string, LatLon>, areaName: string): LatLon | null {
  const direct = zones.get(areaName);
  if (direct) return direct;
  if (areaName.endsWith("沿岸")) {
    const stripped = zones.get(areaName.slice(0, -2));
    if (stripped) return stripped;
  }
  return zones.get(`${areaName}沿岸`) ?? null;
}

// ------------------------------------------
// 🌊 グレードの順位・色・略号
// ------------------------------------------
// 📌 グレードの順位（大津波警報=3 / 津波警報=2 / 注意報=1 / その他=0）
export function tsunamiGradeRank(grade: string): number {
  switch (grade) {
    case "MajorWarning":
      return 3;
    case "Warning":
      return 2;
    case "Watch":
      return 1;
    default:
      return 0;
  }
}

// 📌 グレードのマーカー色
export function tsunamiGradeColor(grade: string): string {
  switch (grade) {
    case "MajorWarning":
      return "#8e24aa";
    case "Warning":
      return "#e53935";
    case "Watch":
      return "#fdd835";
    default:
      return "#1e88e5";
  }
}

// 📌 グレードの漢字略号（マーカー内表示用）
export function tsunamiGradeKanji(grade: string): string {
  switch (grade) {
    case "MajorWarning":
      return "大";
    case "Warning":
      return "警";
    case "Watch":
      return "注";
    default:
      return "予";
  }
}

// 📌 グレード順位ごとのマーカー半径
export function gradeRadius(rank: number): number {
  if (rank >= 3) return 17;
  if (rank === 2) return 15;
  if (rank === 1) return 13;
  return 11;
}

// ------------------------------------------
// 🌊 対象区域すべての解決
// ------------------------------------------
export interface ResolvedTsunamiPoint extends LatLon {
  // 🌊 予報区名
  name: string;
  // 🌊 グレード
  grade: string;
  // 📌 グレードの順位
  rank: number;
  // 🌊 予想される津波の高さの説明。無ければ null
  maxHeightLabel: string | null;
}

export function resolveTsunamiAreaPoints(
  zones: Map<string, LatLon>,
  areas: { name: string; grade: string; maxHeightLabel: string | null }[],
): { points: ResolvedTsunamiPoint[]; unresolved: string[] } {
  // 📌 同名区域は最も高いグレードのものを残す
  const byName = new Map<string, { name: string; grade: string; maxHeightLabel: string | null }>();
  for (const a of areas) {
    const prev = byName.get(a.name);
    if (!prev || tsunamiGradeRank(a.grade) > tsunamiGradeRank(prev.grade)) {
      byName.set(a.name, a);
    }
  }
  const points: ResolvedTsunamiPoint[] = [];
  const unresolved: string[] = [];
  for (const a of byName.values()) {
    const coord = tsunamiZoneCoord(zones, a.name);
    if (!coord) {
      unresolved.push(a.name);
      continue;
    }
    points.push({ ...coord, name: a.name, grade: a.grade, rank: tsunamiGradeRank(a.grade), maxHeightLabel: a.maxHeightLabel });
  }
  points.sort((a, b) => b.rank - a.rank || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { points, unresolved };
}

// ------------------------------------------
// 🏞️ 海岸線データの読み取り
// ------------------------------------------
export interface CoastSegment {
  // 🌊 対象の予報区名
  zone: string;
  // 📍 折れ線の点列
  points: LatLon[];
}

// 📌 A2S の coastline データセット本体から折れ線の列を作る
export function parseCoastline(body: unknown): CoastSegment[] {
  const rows: unknown[] = Array.isArray(body)
    ? body
    : Array.isArray((body as { segments?: unknown[] })?.segments)
      ? (body as { segments: unknown[] }).segments
      : [];
  const segments: CoastSegment[] = [];
  for (const row of rows) {
    const r = row as { zone?: unknown; name?: unknown; points?: unknown };
    const zone = typeof r?.zone === "string" ? r.zone : typeof r?.name === "string" ? r.name : null;
    if (!zone || !Array.isArray(r.points)) continue;
    const points: LatLon[] = [];
    for (const p of r.points) {
      if (Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number") {
        points.push({ lon: p[0], lat: p[1] });
      } else if (typeof (p as LatLon)?.lat === "number" && typeof (p as LatLon)?.lon === "number") {
        points.push({ lat: (p as LatLon).lat, lon: (p as LatLon).lon });
      }
    }
    if (points.length >= 2) segments.push({ zone, points });
  }
  return segments;
}
