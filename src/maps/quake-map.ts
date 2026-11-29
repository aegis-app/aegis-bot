// ==========================================
// 🌍 地震情報のレポートマップ
// ==========================================
// 📌 震度観測点の色付きマーカー＋震源の × 印＋右パネル
// （最大震度・規模・発生時刻・震源地・津波）で構成する。
// 📍 観測点の座標は震度観測点マスター（住所キー）から引く。

import type { QuakeEvent } from "../types.js";
import { depthLabel, scaleLabel } from "../scale.js";
import { renderReportMap, type PanelItem, type PlottedPoint } from "./core.js";

// ------------------------------------------
// 🔢 震度ごとのマーカー色
// ------------------------------------------
export const SCALE_COLORS: Record<number, string> = {
  10: "#9e9e9e",
  20: "#1e88e5",
  30: "#43a047",
  40: "#fdd835",
  45: "#fb8c00",
  50: "#e53935",
  55: "#c2185b",
  60: "#8e24aa",
  70: "#6a1b9a",
};

// 📌 震度コードの色。未定義の値は、以下で最も大きい定義済み震度の色
export function scaleColor(scale: number): string {
  const direct = SCALE_COLORS[scale];
  if (direct) return direct;
  const defined = Object.keys(SCALE_COLORS)
    .map((k) => Number(k))
    .filter((k) => k <= scale)
    .sort((a, b) => b - a);
  return SCALE_COLORS[defined[0] ?? 10];
}

// 📌 震度コードのマーカー半径
export function scaleRadius(scale: number): number {
  if (scale >= 45) return 16;
  if (scale >= 30) return 13;
  return 11;
}

// 📝 地図クレジット
export const QUAKE_MAP_CREDIT = "地図: 国土地理院 / 震度: 気象庁（P2P地震情報）｜A.A.S 編集電文";

// 🌊 パネル表示用の津波の見通し。表示しない場合は null
export function reportTsunamiText(tsunamiKind: string): string | null {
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

// 📋 パネル項目の開始 Y 座標列
const PANEL_YS = [24, 140, 200, 282, 392];

// ------------------------------------------
// 🌍 地震マップを生成する
// ------------------------------------------
// 📌 座標が引けた観測点が1つも無く震源座標も無い場合は null
export async function buildQuakeMap(
  event: QuakeEvent,
  coordIndex: Map<string, { lat: number; lon: number }>,
): Promise<Buffer | null> {
  const points: PlottedPoint[] = [];
  for (const p of event.points) {
    const coord = coordIndex.get(p.name);
    if (!coord) continue;
    points.push({
      lat: coord.lat,
      lon: coord.lon,
      name: p.name,
      color: scaleColor(p.scale),
      radius: scaleRadius(p.scale),
      rank: p.scale,
      markerText: scaleLabel(p.scale),
    });
  }
  const hypocenter =
    event.lat !== null && event.lon !== null ? { lat: event.lat, lon: event.lon } : null;
  if (points.length === 0 && !hypocenter) return null;

  // 📍 最も震度の大きい観測点に名前ラベルを付ける
  const top = [...points].sort((a, b) => b.rank - a.rank)[0];
  if (top) top.textLabel = top.name;

  const panelItems: PanelItem[] = [
    { kind: "big", label: "最大震度", value: scaleLabel(event.maxScale) },
    {
      kind: "value",
      label: "規模",
      value: event.magnitude !== null ? `M${event.magnitude.toFixed(1)}` : "M―",
    },
    { kind: "date", label: "発生時刻", value: event.time },
    {
      kind: "epicenter",
      label: "震源地",
      value: event.hypocenter,
      note: `深さ ${depthLabel(event.depthKm)}`,
    },
  ];
  const tsunamiText = reportTsunamiText(event.tsunamiKind);
  if (tsunamiText) {
    panelItems.push({ kind: "value", label: "津波", value: tsunamiText });
  }

  return renderReportMap({
    points,
    hypocenter,
    credit: QUAKE_MAP_CREDIT,
    panelItems,
    panelYs: PANEL_YS.slice(0, panelItems.length),
    title: "各地域の震度情報",
    titleWidth: 288,
    issueTime: event.announcedTime || event.time,
  });
}
