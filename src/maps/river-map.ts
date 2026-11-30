// ==========================================
// 🏞️ 河川観測値レポート形式マップ（1280×720）
// ==========================================
// 📌 観測所が属する河川を河川マスター（A2S /v1/master/rivers）
// で引き、状態の色でなぞって強調する。洪水予報と同じ土台。
// 📍 観測所マーカーはイベントに座標がある場合だけ置く。ただし
// 川の防災情報の JSON（rvrlist / rsyslist）は座標フィールドを
// 一切持たないため、現行の上流では座標は常に無く、マーカーは
// 出ない（ハブ側で確認済み。マスタが座標を持つようになれば
// そのまま有効になる）。地図のアンカーは河川線そのもの。
// 📌 河川がマスターに無い場合は null（Embed のみ）。河川名の
// 推測や近似はしない。
import { riverColor } from "../embeds/river.js";
import type { RiverEvent } from "../types.js";
import {
  assembleReportMap,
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

// 📌 Embed の色（数値）を地図用の #rrggbb へ
export function colorHex(n: number): string {
  return `#${n.toString(16).padStart(6, "0")}`;
}

// 🌊 現在値の表記（水位は m、雨量は mm、欠測はその旨）
export function riverValueLabel(e: Pick<RiverEvent, "metric" | "value">): string {
  if (e.value === null || e.value === undefined) return "欠測";
  return e.metric === "rain" ? `${e.value}mm` : `${e.value}m`;
}

/**
 * 📏 基準水位の階段を現在値の位置つきで1文字列にする（純粋
 * 関数）。設定のある基準水位を値の昇順に並べ、現在値をその
 * 大きさの位置へ差し込む（例: 「待機 1m / 注意 2m / 現在
 * 3.42m / 危険 4m」）。現在値が欠測なら階段だけを返す。
 * 基準水位が1つも設定されていなければ空文字列。
 */
export function riverThresholdLadder(e: Pick<RiverEvent, "thresholds" | "value">): string {
  const t = e.thresholds ?? { standby: null, caution: null, refuge: null, danger: null, flood: null };
  const steps: { label: string; value: number }[] = [];
  if (t.standby !== null) steps.push({ label: "待機", value: t.standby });
  if (t.caution !== null) steps.push({ label: "注意", value: t.caution });
  if (t.refuge !== null) steps.push({ label: "避難判断", value: t.refuge });
  if (t.danger !== null) steps.push({ label: "危険", value: t.danger });
  if (t.flood !== null) steps.push({ label: "発生", value: t.flood });
  if (steps.length === 0) return "";
  steps.sort((a, b) => a.value - b.value);
  const parts = steps.map((s) => `${s.label} ${s.value}m`);
  const current = e.value;
  if (current !== null && current !== undefined) {
    const at = steps.findIndex((s) => current < s.value);
    parts.splice(at < 0 ? parts.length : at, 0, `現在 ${current}m`);
  }
  return parts.join(" / ");
}

// 📋 河川観測値レポートのパネル項目
export function riverPanelItems(e: RiverEvent): ReportPanelItem[] {
  const color = colorHex(riverColor(e.stateSeverity));
  const items: ReportPanelItem[] = [
    {
      label: e.metric === "rain" ? "時間雨量" : "現在水位",
      sub: e.metric === "rain" ? "Rainfall" : "Water Level",
      values: [riverValueLabel(e)],
      kind: "big",
      color,
    },
    {
      label: "状態",
      sub: "State",
      values: [e.levelState],
      kind: "value",
    },
    {
      label: "観測所",
      sub: "Station",
      values: [e.stationName],
      kind: "epicenter",
      // 📌 河川・水系は観測所の注記に寄せる（パネルの枠に
      // 基準水位の階段まで収めるため）
      note: e.riverName
        ? e.systemName && e.systemName !== e.riverName
          ? `${e.riverName}（${e.systemName}）`
          : e.riverName
        : undefined,
    },
  ];
  if (e.metric === "level") {
    const ladder = riverThresholdLadder(e);
    if (ladder) {
      items.push({
        label: "基準水位",
        sub: "Thresholds",
        values: [ladder],
        kind: "epicenter",
        // 📐 階段は安全側の情報（危険・発生の基準水位）まで
        // 欠かさず見せるため3行まで許す。収まらなければ従来
        // どおり dropPanelItemsToFit が階段ごと落とす
        maxLines: 3,
      });
    }
  } else if (e.rain10m !== null && e.rain10m !== undefined) {
    items.push({
      label: "10分雨量",
      sub: "Rain 10min",
      values: [`${e.rain10m}mm`],
      kind: "value",
    });
  }
  items.push({
    label: "観測時刻",
    sub: "Observed",
    // 📐 日時は1行に寄せる（基準水位の階段を3行まで見せる
    // ための枠のやりくり。2行に分けると階段が収まらず、
    // dropPanelItemsToFit に落とされてしまう）
    values: [e.observedAt],
    kind: "date",
  });
  // 📐 あふれる場合は基準水位を落とす（ヒーロー・状態・観測所・
  // 観測時刻は落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "基準水位");
}

/**
 * 🏞️ 河川観測値レポート形式マップの PNG を生成する。
 * 対象河川がマスターに無ければ null。
 */
export async function buildRiverMapPng(
  e: RiverEvent,
  rivers: RiversMaster["rivers"] | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const resolved = resolveRiverLinesByNames([e.riverName], rivers);
  if (resolved.length === 0) return null;
  const anchors = riverAnchors(resolved);
  if (anchors.length === 0) return null;
  const color = colorHex(riverColor(e.stateSeverity));
  // 📍 観測所マーカーは座標がある場合だけ（現行の上流では常に
  // 座標が無いため通常は出ない。将来の座標つきマスタ向け）
  const points: MapPoint[] =
    isValidCoord(e.lat, e.lon) && !(e.lat === 0 && e.lon === 0)
      ? [
          {
            name: e.stationName,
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
  const items = riverPanelItems(e);
  return assembleReportMap({
    titleMain: "河川観測値",
    titleSub: "River Observation",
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
