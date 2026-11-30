// ==========================================
// 🏞️ ダム諸量レポート形式マップ（1280×720）
// ==========================================
// 📌 ダムが属する河川を河川マスター（A2S /v1/master/rivers）で
// 引き、放流状態の色でなぞって強調する。河川観測値と同じ土台。
// 📍 ダムマーカーはイベントに座標がある場合だけ置く。河川観測
// 値と同じく、現行の川の防災情報 JSON は座標を持たないため
// 常に無く、マーカーは出ない（地図のアンカーは河川線）。
// 📌 ヒーローは放流状態にする: ダム諸量の通知は放流の開始/停止
// （discharging の遷移）のときだけ届くため、その遷移こそが
// 通知の意味になる。貯水率はパネル項目で併記する。
// 📌 河川がマスターに無い場合は null（Embed のみ）。
import type { DamEvent } from "../types.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  isValidCoord,
  panelYsFor,
  type MapPoint,
  type ReportPanelItem,
} from "./core.js";
import {
  resolveRiverLinesByNames,
  riverAnchors,
  riverLineUnderlay,
  riverOverviewLines,
  type RiversMaster,
} from "./flood-map.js";
import { colorHex } from "./river-map.js";

// 🎨 放流状態の色（Embed の buildDamEmbed と同じ段階）
export function damStateColor(e: Pick<DamEvent, "discharging">): string {
  return e.discharging ? "#ef6c00" : "#42a5f5";
}

// 🔢 数値の表記（Embed と同じく欠測はその旨）
function numLabel(v: number | null | undefined, unit: string): string {
  return v !== null && v !== undefined ? `${v}${unit}` : "欠測";
}

// 📋 ダム諸量レポートのパネル項目
export function damPanelItems(e: DamEvent): ReportPanelItem[] {
  const items: ReportPanelItem[] = [
    {
      label: "放流状態",
      sub: "Discharge",
      values: [e.discharging ? "放流中" : "放流なし"],
      kind: "grade",
      color: damStateColor(e),
    },
    {
      label: "ダム名",
      sub: "Dam",
      values: [e.name],
      kind: "epicenter",
    },
  ];
  if (e.riverName) {
    items.push({
      label: "河川",
      sub: "River",
      values: [e.riverName],
      kind: "epicenter",
      note: e.systemName && e.systemName !== e.riverName ? `${e.systemName}` : undefined,
    });
  }
  items.push(
    {
      label: "貯水率",
      sub: "Storage Rate",
      values: [numLabel(e.storageRate, "%")],
      kind: "value",
    },
    {
      label: "貯水位",
      sub: "Storage Level",
      values: [numLabel(e.storageLevel, "m")],
      kind: "value",
    },
    {
      label: "全流入量",
      sub: "Inflow",
      values: [numLabel(e.inflow, "m³/s")],
      kind: "value",
    },
    {
      label: "全放流量",
      sub: "Outflow",
      values: [numLabel(e.outflow, "m³/s")],
      kind: "value",
    },
    {
      label: "観測時刻",
      sub: "Observed",
      values: dateValues(e.observedAt),
      kind: "date",
    },
  );
  // 📐 あふれる場合は全流入量→貯水位→河川の順に落とす（ヒーロー・
  // ダム名・貯水率・観測時刻は落とさない）
  return dropPanelItemsToFit(
    items,
    (i) => i.label === "全流入量" || i.label === "貯水位" || i.label === "河川",
  );
}

/**
 * 🏞️ ダム諸量レポート形式マップの PNG を生成する。
 * 対象河川がマスターに無ければ null。
 */
export async function buildDamMapPng(
  e: DamEvent,
  rivers: RiversMaster["rivers"] | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const resolved = resolveRiverLinesByNames([e.riverName], rivers);
  if (resolved.length === 0) return null;
  const anchors = riverAnchors(resolved);
  if (anchors.length === 0) return null;
  const color = damStateColor(e);
  // 📍 ダムマーカーは座標がある場合だけ（現行の上流では常に
  // 座標が無いため通常は出ない。将来の座標つきマスタ向け）
  const points: MapPoint[] =
    isValidCoord(e.lat, e.lon) && !(e.lat === 0 && e.lon === 0)
      ? [
          {
            name: e.name,
            lat: e.lat as number,
            lon: e.lon as number,
            rank: 100,
            radius: 11,
            color,
            markerLabel: "",
            darkLabel: false,
          },
        ]
      : [];
  const items = damPanelItems(e);
  return assembleReportMap({
    titleMain: "ダム諸量",
    titleSub: "Dam Observation",
    issueTime: e.observedAt,
    points,
    hypo: null,
    viewCoords: anchors,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 国土交通省 川の防災情報｜A.A.S 編集電文",
    labelMode: "plan",
    underlayFor: riverLineUnderlay(resolved, color),
    overviewLines: riverOverviewLines(resolved, color),
    now: opts.now,
  });
}
