// ==========================================
// 🚨 緊急地震速報のレポートマップ
// ==========================================
// 📌 細分区域ごとの予想震度マーカー＋震源の × 印＋右パネル
// （推定最大震度・推定規模・発生時刻・震源地・対象地域）。
// 📍 区域の座標は震度観測点マスターから導出する
// （eew-area-coords.ts）。
// 🚨 取消の場合は地図を作らない。

import type { EewEvent } from "../types.js";
import { depthLabel, scaleLabel, scaleRangeLabel } from "../scale.js";
import { renderReportMap, type PanelItem, type PlottedPoint } from "./core.js";
import { scaleColor, scaleRadius } from "./quake-map.js";
import { resolveEewAreaPoints, type PrefStationIndex } from "./eew-area-coords.js";

// 📝 地図クレジット
export const EEW_MAP_CREDIT = "地図: 国土地理院 / 出典: 気象庁 緊急地震速報｜A.A.S 編集電文";

// 📋 パネル項目の開始 Y 座標列
const PANEL_YS = [24, 136, 196, 276, 380];

// ------------------------------------------
// 🚨 EEW マップを生成する
// ------------------------------------------
// 📌 取消、または座標を導出できた区域が無い場合は null
export async function buildEewMap(event: EewEvent, index: PrefStationIndex): Promise<Buffer | null> {
  if (event.cancel) return null;
  const { points } = resolveEewAreaPoints(index, event.areaScales);
  if (points.length === 0) return null;

  const plotted: PlottedPoint[] = points.map((p) => ({
    lat: p.lat,
    lon: p.lon,
    name: p.name,
    color: scaleColor(p.scale),
    radius: scaleRadius(p.scale),
    rank: p.scale,
    markerText: scaleRangeLabel(p.scale, p.scaleTo),
  }));
  const top = plotted[0];
  if (top) top.textLabel = top.name;

  const hypocenter =
    event.lat !== null && event.lon !== null ? { lat: event.lat, lon: event.lon } : null;

  const epicenterNotes: string[] = [`深さ ${depthLabel(event.depthKm)}`];
  if (event.isAssumption) epicenterNotes.push("仮定震源要素");

  const panelItems: PanelItem[] = [
    { kind: "big", label: "推定最大震度", value: scaleLabel(event.estScale) },
    {
      kind: "value",
      label: "推定規模",
      value: event.estMagnitude !== null ? `M${event.estMagnitude.toFixed(1)}` : "M―",
    },
    { kind: "date", label: "発生時刻", value: event.originTime },
    {
      kind: "epicenter",
      label: "震源地",
      value: event.hypocenter,
      note: epicenterNotes.join(" / "),
    },
    {
      kind: "value",
      label: "対象地域",
      value: `${points.length}地域`,
      note: event.serial !== null ? `第${event.serial}報` : undefined,
    },
  ];

  const anyOpenEnded = points.some((p) => p.openEnded);
  return renderReportMap({
    points: plotted,
    hypocenter,
    credit: EEW_MAP_CREDIT,
    panelItems,
    panelYs: PANEL_YS.slice(0, panelItems.length),
    title: event.isWarn ? "緊急地震速報（警報）" : "緊急地震速報（予報）",
    titleWidth: 348,
    issueTime: event.time,
    legend: anyOpenEnded ? "↑ … 程度以上（予想の下限のみ判明）" : undefined,
    labelMode: "choose",
  });
}
