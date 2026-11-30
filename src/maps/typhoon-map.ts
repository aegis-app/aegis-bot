// ==========================================
// 🌀 台風レポート形式マップ（1280×720）
// ==========================================
// 📌 台風の中心位置を ◎ 印（震源の ×・火山の ▲ とは別の形）で
// 示し、メイン図は台風位置を中心に寄せた画角で描く。日本
// 全域との位置関係は全国概観図が担う（同じ印を出し、枠外では
// 日本と台風の両方が収まる広域ビューへ切り替わる。国外地震と
// 同じ仕組み）。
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

// 🗾 メイン図の画角は台風位置を中心に取る。半幅は緯度 3 度・
// 経度 3.5 度で、中心の周辺（島嶼・海岸線・周辺の陸地）が見える
// 広さにしつつ、◎ が画面中央に来るようにする。
// 📌 当初は日本側へ寄せた適応枠（北端を段階的に下げる方式）で、
// 南の台風ほど ◎ が下端へ寄っていた。日本全域との位置関係は
// 全国概観図が担うため、メイン図は台風中心に割り切る（判断
// 記録: 全種別の画像生成の見直しの判断反映）
const TYPHOON_FRAME_HALF_LAT = 3;
const TYPHOON_FRAME_HALF_LON = 3.5;

export interface TyphoonFrame {
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
}

// 📍 画角の四隅（ビュー決定専用）
export function typhoonFrameAnchors(frame: TyphoonFrame): { lat: number; lon: number }[] {
  return [
    { lat: frame.latMin, lon: frame.lonMin },
    { lat: frame.latMin, lon: frame.lonMax },
    { lat: frame.latMax, lon: frame.lonMin },
    { lat: frame.latMax, lon: frame.lonMax },
  ];
}

// 🖼️ 台風位置を中心とする画角を返す（純粋関数）。
// 📌 原点をタイル境界へ吸着させると、スパンに余りが無いケース
// で吸着のずらし（最大1タイル）が台風を画面外へ押し出すため、
// 描画側は吸着なし（freeOrigin）でこの枠を使う。枠の四隅と
// 中心がすべて余白内に収まるズームはエンジン（computeMapView）
// が選ぶ
export function typhoonFrameFor(coord: { lat: number; lon: number }): TyphoonFrame {
  return {
    latMin: Math.max(-85, coord.lat - TYPHOON_FRAME_HALF_LAT),
    latMax: Math.min(85, coord.lat + TYPHOON_FRAME_HALF_LAT),
    lonMin: coord.lon - TYPHOON_FRAME_HALF_LON,
    lonMax: coord.lon + TYPHOON_FRAME_HALF_LON,
  };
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
    viewCoords: typhoonFrameAnchors(typhoonFrameFor(coord)),
    freeOrigin: true,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 気象庁 台風情報｜A.A.S 編集電文",
    labelMode: "plan",
    now: opts.now,
  });
}
