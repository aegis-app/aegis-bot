// ==========================================
// 🌊 津波情報のレポートマップ
// ==========================================
// 📌 対象予報区のグレード色マーカー＋海岸線の下地＋右パネル
// （区分・発表時刻・対象予報区・予想される高さ）で構成する。
// 📍 予報区の座標は津波予報区マスターから引く。
// 🌊 解除の場合は地図を作らない。

import type { TsunamiEvent } from "../types.js";
import { tsunamiGradeLabel } from "../embeds/tsunami.js";
import {
  renderReportMap,
  isSouthwest,
  panelYsFor,
  type PanelItem,
  type PlottedPoint,
  type RegionPlan,
} from "./core.js";
import type { SKRSContext2D } from "@napi-rs/canvas";
import {
  gradeRadius,
  resolveTsunamiAreaPoints,
  tsunamiGradeColor,
  tsunamiGradeKanji,
  type CoastSegment,
} from "./tsunami-zones.js";

// 📝 地図クレジット
export const TSUNAMI_MAP_CREDIT = "地図: 国土地理院 / 出典: 気象庁 津波情報｜A.A.S 編集電文";

// 📋 パネルの区分表示色
export const GRADE_PANEL_COLORS: Record<string, string> = {
  MajorWarning: "#ba68c8",
  Warning: "#ef5350",
  Watch: "#fdd835",
  Unknown: "#64b5f6",
};

// 📍 島嶼部とみなす南西諸島の予報区（これ以外が混ざる場合は
// インセットのラベルを「九州南部・南西諸島」に切り替える）
const ISLAND_SOUTHWEST = new Set([
  "沖縄本島地方",
  "大東島地方",
  "宮古島・八重山地方",
  "奄美群島・トカラ列島",
  "種子島・屋久島地方",
]);

// 🔢 高さ表記の順位（代表値の選定用。巨大=1000 / 高い=500 /
// 数値表記はその数値、「〜m超」は +0.5）
export function heightLabelRank(label: string | null): number {
  if (!label) return 0;
  if (label.includes("巨大")) return 1000;
  if (label.includes("高い")) return 500;
  const m = /(\d+(?:\.\d+)?)\s*m/.exec(label);
  if (m) return Number(m[1]) + (label.includes("超") ? 0.5 : 0);
  return 0;
}

// 🌊 代表となる予想高さ（最も高いグレードの区域から選ぶ）
export function representativeHeightLabel(event: TsunamiEvent): string {
  const ranked = [...event.areas].sort((a, b) => {
    const gradeDiff = gradeRankOf(b.grade) - gradeRankOf(a.grade);
    if (gradeDiff !== 0) return gradeDiff;
    return heightLabelRank(b.maxHeightLabel) - heightLabelRank(a.maxHeightLabel);
  });
  for (const a of ranked) {
    if (a.maxHeightLabel) return a.maxHeightLabel;
  }
  return "不明";
}

function gradeRankOf(grade: string): number {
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

// 📝 予報区名の正規化（末尾の「沿岸」を落とす）
function normalizeZoneName(name: string): string {
  return name.endsWith("沿岸") ? name.slice(0, -2) : name;
}

// ------------------------------------------
// 🌊 津波マップを生成する
// ------------------------------------------
// 📌 解除、または座標を引けた予報区が無い場合は null
export async function buildTsunamiMap(
  event: TsunamiEvent,
  zones: Map<string, { lat: number; lon: number }>,
  coastline: CoastSegment[] | null,
): Promise<Buffer | null> {
  if (event.cancelled) return null;
  const { points, unresolved } = resolveTsunamiAreaPoints(zones, event.areas);
  if (points.length === 0) return null;

  const plotted: PlottedPoint[] = points.map((p) => ({
    lat: p.lat,
    lon: p.lon,
    name: p.name,
    color: tsunamiGradeColor(p.grade),
    radius: gradeRadius(p.rank),
    rank: p.rank * 100 + heightLabelRank(p.maxHeightLabel),
    markerText:
      p.maxHeightLabel && p.maxHeightLabel.length <= 4 ? p.maxHeightLabel : tsunamiGradeKanji(p.grade),
  }));
  const top = plotted[0];
  if (top) top.textLabel = top.name;

  const panelItems: PanelItem[] = [
    {
      kind: "grade",
      label: "区分",
      value: tsunamiGradeLabel(event.grade),
      color: GRADE_PANEL_COLORS[event.grade] ?? "#64b5f6",
    },
    { kind: "date", label: "発表時刻", value: event.time },
    {
      kind: "value",
      label: "対象予報区",
      value: `${event.areas.length}区`,
      note: points.length < event.areas.length ? `地図には${points.length}区を表示` : undefined,
    },
    { kind: "value", label: "予想される高さ", value: representativeHeightLabel(event) },
  ];

  // 🏞️ 対象予報区の海岸線を、その区域のグレード色で下地に描く
  const gradeByZone = new Map(points.map((p) => [normalizeZoneName(p.name), p.grade]));
  const underlay = coastline
    ? (ctx: SKRSContext2D, region: RegionPlan): void => {
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 3;
        for (const seg of coastline) {
          const grade = gradeByZone.get(normalizeZoneName(seg.zone));
          if (!grade) continue;
          ctx.strokeStyle = tsunamiGradeColor(grade);
          ctx.beginPath();
          seg.points.forEach((pt, i) => {
            const pos = region.view.project(pt);
            const x = region.x + pos.x;
            const y = region.y + pos.y;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
        ctx.restore();
      }
    : undefined;

  // 📍 南西諸島インセットのラベル判定（島嶼部以外の区域が混ざる場合）
  const swPoints = points.filter((p) => isSouthwest(p));
  const southwestLabel =
    swPoints.length > 0 && swPoints.some((p) => !ISLAND_SOUTHWEST.has(p.name))
      ? "九州南部・南西諸島"
      : undefined;

  return renderReportMap({
    points: plotted,
    credit: TSUNAMI_MAP_CREDIT,
    panelItems,
    panelYs: panelYsFor(panelItems),
    title: tsunamiGradeLabel(event.grade),
    titleWidth: 348,
    issueTime: event.time,
    legend:
      unresolved.length > 0 ? `地図に表示できなかった予報区: ${unresolved.join("、")}` : undefined,
    southwestLabel,
    underlay,
  });
}
