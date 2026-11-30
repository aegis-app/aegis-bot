// ==========================================
// 📚 津波予報区の代表座標の解決
// ==========================================
// 旧 Bot（aegis-discord-bot）の tsunami-area-coords.ts と同じ規則で、
// 代表座標表を A2S マスターデータ（tsunami-zones）に差し替えたもの。
// 名称の表記ゆれ（末尾の「沿岸」の有無）は、完全一致 → 「沿岸」を
// 外す → 「沿岸」を付ける、の順に正規化して吸収する。引けない
// 予報区は推測で置かず未解決として返す。
import type { TsunamiEvent } from "../types.js";

// 📌 A2S /v1/master/tsunami-zones の形式
export interface TsunamiZonesMaster {
  // 📦 予報区名 → 代表座標等の対応表
  zones: Record<string, { code: number; lat: number; lon: number; stations: number }>;
}

// 🌊 海岸線（A2S /v1/master/coastline の形式。線分列は [lon, lat] の列）
export interface CoastlineMaster {
  // 📦 予報区名 → 海岸線の線分列の対応表
  zones: Record<string, [number, number][][]>;
}

// ------------------------------------------
// 🌊 区分の順位・ラベル・色
// ------------------------------------------
// 🌊 区分の順位（大津波警報 > 津波警報 > 津波注意報 > 津波予報）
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

export function tsunamiAreaGradeLabel(grade: string): string {
  switch (grade) {
    case "MajorWarning":
      return "大津波警報";
    case "Warning":
      return "津波警報";
    case "Watch":
      return "津波注意報";
    default:
      return "津波予報";
  }
}

// 📌 区分のマーカー色（気象庁の配色に倣う）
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

// ------------------------------------------
// 📍 代表座標の解決
// ------------------------------------------
/** 予報区名（電文の表記）から代表座標を引く。引けなければ null。 */
export function tsunamiZoneCoord(
  zones: TsunamiZonesMaster["zones"],
  name: string,
): { lat: number; lon: number } | null {
  if (typeof name !== "string") return null;
  const s = name.trim();
  if (s === "") return null;
  const direct = zones[s];
  if (direct && Number.isFinite(direct.lat) && Number.isFinite(direct.lon)) {
    return { lat: direct.lat, lon: direct.lon };
  }
  if (s.endsWith("沿岸")) {
    const stripped = zones[s.slice(0, -"沿岸".length)];
    if (stripped) return { lat: stripped.lat, lon: stripped.lon };
  } else {
    const appended = zones[`${s}沿岸`];
    if (appended) return { lat: appended.lat, lon: appended.lon };
  }
  return null;
}

export interface TsunamiAreaPoint {
  // 📝 予報区名
  name: string;
  // 🌊 津波の区分
  grade: string;
  // 📝 予想高さのラベル（無ければ null）
  maxHeightLabel: string | null;
  // 🕐 第1波到達予想時刻の表記 "HH:MM"（電文に無ければ null。
  // 津波予報級の区域には到達予想自体が無いのが正しい状態）
  arrivalLabel: string | null;
  // 📍 代表座標の緯度
  lat: number;
  // 📍 代表座標の経度
  lon: number;
}

/**
 * 🌊 津波情報の全予報区を代表座標つきの点へ変換する。同名の予報区は
 * 最も高い区分のものを残す。座標を引けなかった予報区名は
 * unresolved に集める。
 */
export function resolveTsunamiAreaPoints(
  zones: TsunamiZonesMaster["zones"],
  t: Pick<TsunamiEvent, "areas">,
): { points: TsunamiAreaPoint[]; unresolved: string[] } {
  const byName = new Map<string, TsunamiEvent["areas"][number]>();
  for (const a of t.areas ?? []) {
    if (!a || typeof a.name !== "string" || a.name === "") continue;
    const prev = byName.get(a.name);
    if (!prev || tsunamiGradeRank(a.grade) > tsunamiGradeRank(prev.grade)) byName.set(a.name, a);
  }
  const points: TsunamiAreaPoint[] = [];
  const unresolved: string[] = [];
  for (const a of byName.values()) {
    const coord = tsunamiZoneCoord(zones, a.name);
    if (!coord) {
      unresolved.push(a.name);
      continue;
    }
    points.push({
      name: a.name,
      grade: a.grade,
      maxHeightLabel: a.maxHeightLabel ?? null,
      arrivalLabel: a.arrivalLabel ?? null,
      lat: coord.lat,
      lon: coord.lon,
    });
  }
  points.sort(
    (x, y) => tsunamiGradeRank(y.grade) - tsunamiGradeRank(x.grade) || (x.name < y.name ? -1 : 1),
  );
  return { points, unresolved };
}

// 📌 第1波到達予想をマーカー脇に添える区分（大津波警報・津波
// 警報・津波注意報）。津波予報級の区域には到達予想時刻自体が
// 電文に無いため、区分で門前払いする（捏造しない）
const ARRIVAL_LABEL_GRADES: ReadonlySet<string> = new Set(["MajorWarning", "Warning", "Watch", "Advisory"]);

/**
 * 📝 マーカー脇に添える詳細ラベル（MapPoint.labelText 用）。
 * - 予想高さ: マーカー内に入り切らず区分の1文字へ縮退した場合
 *   は、脇に必ず全文を添える（マーカー内に出ている短い高さは
 *   二重に出さない）。高さの有無にかかわらず「常時見える」状態
 *   を保つための規則
 * - 第1波到達予想: 警報・注意報級で電文が到達予想を持っている
 *   場合だけ「第1波 HH:MM」を併記する
 * どちらも無ければ null（脇ラベルなし）。
 */
export function tsunamiPointLabel(p: {
  grade: string;
  maxHeightLabel: string | null;
  arrivalLabel: string | null;
}): string | null {
  const parts: string[] = [];
  if (p.maxHeightLabel && tsunamiMarkerLabel(p) !== p.maxHeightLabel) {
    parts.push(p.maxHeightLabel);
  }
  if (ARRIVAL_LABEL_GRADES.has(p.grade) && p.arrivalLabel) {
    parts.push(`第1波 ${p.arrivalLabel}`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

// 📝 マーカー内に描く文字（予想高さラベルが短ければそれ、無ければ
// 区分の1文字。旧 Bot の tsunamiMarkerLabel と同じ）
export function tsunamiMarkerLabel(p: { grade: string; maxHeightLabel: string | null }): string {
  const h = p.maxHeightLabel;
  if (h && h.length <= 4) return h;
  switch (p.grade) {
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
