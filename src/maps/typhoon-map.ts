// ==========================================
// 🌀 台風レポート形式マップ（1280×720）
// ==========================================
// 📌 台風の中心位置を ◎ 印（震源の ×・火山の ▲ とは別の形）で
// 示し、日本（本土側）と台風の両方が入る広域ビューで描く。
// 全国概観図にも同じ印を出し、枠外では日本と台風の両方が収ま
// る広域ビューへ切り替わる（国外地震と同じ仕組み）。
// 📌 進路予報の線は描かない: 上流の targetTc.json は予報点列を
// 含まず（台風ごとの詳細 JSON 側にしか無い）、ハブも運ばない
// ため、無いものを推測で足さない（DESIGN.md の判断記録）。
// 📍 座標はハブが位置表記（「北緯20.5度 東経130.0度付近」）から
// 数値化した lat / lon を使う。数値化できなかったイベントは
// 地理アンカーが無いため null（Embed のみ）。
import { isoToJstLabel } from "../embeds/common.js";
import { coordsLabel } from "../scale.js";
import type { TyphoonEvent } from "../types.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  isValidCoord,
  panelYsFor,
  type ReportPanelItem,
} from "./core.js";

// 🎨 台風マーカーと Embed の色
export const TYPHOON_COLOR = "#00838f";

// 🗾 メイン図の画角の目安（本土側）。日本全域（北端まで）と遠方
// の台風は最小ズームでも同時には収まらないため、メイン図は
// 台風と本土（北緯42度まで）を収める範囲とし、日本全域との
// 位置関係は全国概観図（広域ビューへ切り替わる）が担う
export const TYPHOON_FRAME = { latMin: 24, latMax: 42, lonMin: 124, lonMax: 146.5 };

// 📍 メイン図の範囲決めに使う画角の四隅（ビュー決定専用）
export function typhoonViewAnchors(): { lat: number; lon: number }[] {
  const f = TYPHOON_FRAME;
  return [
    { lat: f.latMin, lon: f.lonMin },
    { lat: f.latMin, lon: f.lonMax },
    { lat: f.latMax, lon: f.lonMin },
    { lat: f.latMax, lon: f.lonMax },
  ];
}

// 📍 台風の中心座標を解決する。（0, 0）は欠測として扱う
export function typhoonCoord(e: Pick<TyphoonEvent, "lat" | "lon">): { lat: number; lon: number } | null {
  if (!isValidCoord(e.lat, e.lon)) return null;
  if (e.lat === 0 && e.lon === 0) return null;
  return { lat: e.lat as number, lon: e.lon as number };
}

// 📝 ヒーローに載せる台風の呼び名（番号優先。無ければ名称）
export function typhoonHeroLabel(e: TyphoonEvent): string {
  if (e.number) return `台風第${e.number}号`;
  return e.name ?? e.englishName ?? "台風情報";
}

// 📝 中心位置の原文表記。fields の position → 表示行の中の位置
// らしい行の順に探し、どちらも無ければ座標表記にする
export function typhoonPositionText(e: TyphoonEvent, coord: { lat: number; lon: number }): string {
  const fromFields = e.fields?.position;
  if (typeof fromFields === "string" && fromFields.trim() !== "") return fromFields.trim();
  const fromLines = (e.lines ?? []).find((l) => typeof l === "string" && /[北南]緯/.test(l));
  if (fromLines) return fromLines.replace(/^・/, "").trim();
  return coordsLabel(coord.lat, coord.lon);
}

// 📋 台風レポートのパネル項目
export function typhoonPanelItems(e: TyphoonEvent, coord: { lat: number; lon: number }): ReportPanelItem[] {
  const items: ReportPanelItem[] = [
    {
      label: "台風",
      sub: "Typhoon",
      values: [typhoonHeroLabel(e)],
      kind: "grade",
      color: TYPHOON_COLOR,
    },
  ];
  // 📌 名称はヒーロー（番号）と重ならない場合だけ出す
  const name = e.englishName ?? e.name;
  if (name && name !== typhoonHeroLabel(e)) {
    items.push({
      label: "名称",
      sub: "Name",
      values: [name],
      kind: "value",
    });
  }
  if (e.time) {
    items.push({
      label: "日時",
      sub: "Date",
      values: dateValues(isoToJstLabel(e.time)),
      kind: "date",
    });
  }
  if (e.pressureHpa !== null && e.pressureHpa !== undefined) {
    items.push({
      label: "中心気圧",
      sub: "Pressure",
      values: [`${e.pressureHpa} hPa`],
      kind: "value",
    });
  }
  if (e.maxWindMs !== null && e.maxWindMs !== undefined) {
    items.push({
      label: "最大風速",
      sub: "Max Wind",
      values: [`${e.maxWindMs} m/s`],
      kind: "value",
    });
  }
  items.push({
    label: "中心位置",
    sub: "Position",
    values: [typhoonPositionText(e, coord)],
    kind: "epicenter",
  });
  // 📐 あふれる場合は中心位置→最大風速の順に落とす（ヒーロー・
  // 日時・中心気圧は落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "中心位置" || i.label === "最大風速");
}

/**
 * 🌀 台風レポート形式マップの PNG を生成する。
 * 中心座標を特定できなければ null。
 */
export async function buildTyphoonMapPng(
  e: TyphoonEvent,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const coord = typhoonCoord(e);
  if (!coord) return null;
  const items = typhoonPanelItems(e, coord);
  return assembleReportMap({
    titleMain: "台風情報",
    titleSub: "Typhoon Information",
    issueTime: e.time ? isoToJstLabel(e.time) : "",
    points: [],
    hypo: coord,
    hypoMarker: "typhoon",
    hypoLabel: e.englishName ? `${typhoonHeroLabel(e)}（${e.englishName}）` : typhoonHeroLabel(e),
    viewCoords: typhoonViewAnchors(),
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 気象庁 台風情報｜A.A.S 編集電文",
    labelMode: "plan",
    now: opts.now,
  });
}
