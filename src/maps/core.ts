// ==========================================
// 🗾 レポート形式マップ描画エンジン
// ==========================================
// 📌 地震・EEW・津波の通知に添付する「レポート形式」の地図画像
// （1280×720）の共通描画エンジン。
// 構成: 左に詳細地図（960×720）、右に黒パネル（320px）へ
// 項目表示、その下に全国概観図を置く。
// 🗾 下地は自前描画の簡易行政地図（street-map.ts）を使う。
// 境界データ（国土数値情報・台湾公式・geoBoundaries・Natural
// Earth）から陸地・行政界・地名・陰影起伏を描くため、外部タイル
// への依存は無い（2026-12-02 の家族移行で旧来の地理院 pale /
// OpenStreetMap タイル取得を撤去した）。
// 📍 遠方地域（南西諸島・小笠原）は、対象が本土と混在する場合に
// だけ左下へ差し込み図（インセット）を分離する。全て遠方なら分離
// しない。
// 📍 それでもメイン図に収まらない点（震源が極端に遠い国外地震で
// 国内の観測点が画面外へ落ちる等）は、黙って落とさず「離れた
// 地域」の差し込み図へ移す（Issue #29）。差し込み図は最大2段。
// ⚠️ マーカーの重なり回避は「描画位置」だけをずらすもので、
// 座標データそのものは一切変更しない（座標の改変は誤情報になる）。

import { createCanvas, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import { FONT_STACK } from "../fonts.js";
import { drawRegionFill, regionPolygonsBbox, type RegionPolygons } from "./region-fill.js";
import { drawStreetMap, ACCURATE_UNIT_STROKE_MAX_SPAN, type StreetProjector } from "./street-map.js";
import { MUNICIPALITY_POLYGON_CREDIT_SUFFIX, type MunicipalityPolygonsMaster } from "./municipality-polygons.js";

// ------------------------------------------
// 🗾 寸法とレイアウト
// ------------------------------------------
export const W = 1280;
export const H = 720;
export const MAP_X = 0;
export const MAP_Y = 0;
export const MAP_W = 960;
export const MAP_H = 720;
export const PANEL_X = MAP_W;
export const PANEL_W = W - MAP_W;

export const INSET_W = 330;
export const INSET_H = 250;
export const INSET_MARGIN = 12;
export const INSET_SNAP = 128;
export const INSET_LABEL = "沖縄・奄美地方";
export const INSET_LABEL_OGASAWARA = "小笠原・伊豆諸島";
// 📍 メイン図に収まらなかった点を移す差し込み図のラベルと、
// 差し込み図の最大段数（左下に積めるのは2段まで）
export const INSET_LABEL_OVERFLOW = "離れた地域";
export const MAX_INSETS = 2;

export const TILE_SIZE = 256;
const FALLBACK_BG = "#0d2138";
export const MIN_ZOOM = 5;
// 📐 詳細図のズーム上限（2026-12-03 に 9 → 11 へ引き上げ。判断記録参照）
export const MAX_ZOOM = 11;

const JAPAN_EXTENT = { latMin: 24.0, latMax: 46.0, lonMin: 124.0, lonMax: 146.5 };
const OVERVIEW_ZOOM = 4;
export const OVERVIEW_X = PANEL_X + 16;
export const OVERVIEW_Y = 452;
export const OVERVIEW_W = PANEL_W - 32;
export const OVERVIEW_H = 216;

export const FONT = `${FONT_STACK}, sans-serif`;
export const ACCENT = "#f57c00";
export const PANEL_BG = "#0b0f14";
const PANEL_SUB_COLOR = "#9fb4c8";

// ------------------------------------------
// 🔢 震度の色とマーカー半径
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

const SCALE_ORDER = [10, 20, 30, 40, 45, 50, 55, 60, 70];

// 📌 震度コードの色。未定義の値は、以下で最も大きい定義済み震度の色
export function scaleColor(scale: number): string {
  if (SCALE_COLORS[scale]) return SCALE_COLORS[scale];
  let best = 10;
  for (const s of SCALE_ORDER) {
    if (s <= scale) best = s;
  }
  return SCALE_COLORS[best];
}

// 📌 震度コードのマーカー半径
export function scaleRadius(scale: number): number {
  if (scale >= 45) return 16;
  if (scale >= 30) return 13;
  return 11;
}

// ------------------------------------------
// 🌐 Web メルカトルの射影
// ------------------------------------------
export function lonToWorldX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * 2 ** zoom;
}

export function latToWorldY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * 2 ** zoom;
}

export function worldXToLon(x: number, zoom: number): number {
  return (x / (TILE_SIZE * 2 ** zoom)) * 360 - 180;
}

export function worldYToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * 2 ** zoom);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function isValidCoord(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

// ------------------------------------------
// 📍 表示範囲とズームの決定
// ------------------------------------------
export interface MapView {
  // 📌 ズームレベル
  zoom: number;
  // 📍 ビューの左端（ワールド座標 px）
  left: number;
  // 📍 ビューの上端（ワールド座標 px）
  top: number;
}

// 📌 収容判定のマージン（px）。点の中心ではなく、マーカーの半径と
// ラベルの高さまで含めて端の内側に収まる値にする。ビュー原点はタイル
// 境界（256px）へスナップされ、中心寄せの余白が最大 255px 食われる
// ため、小さいと判定を通っても描画が端にはりついて見切れる。
// 📐 ビュー端から対象点を離す余白（px）。ビルダーが「この枠なら
// ビューに収まるか」を事前に判定するときにも使う
export const VIEW_MARGIN = 64;
const MIN_LAT_SPAN = 0.8;
const MIN_LON_SPAN = 1.0;

/**
 * 📌 全点がスナップ後のビューポート内にマージンつきで収まる最大
 * ズームと原点を返す（旧 Bot の computeMapView と同じ規則。
 * スナップ後の実ビューポートで収容を検証し、全点の描画を保証する）。
 * 📌 最小ズームでも収まらない場合は、切り捨て（floor）以外の
 * スナップ位置（ceil との組み合わせ）も試す。中心寄せした原点を
 * floor でスナップすると最大でタイル1枚分ずれて、収まるはずの
 * 点が画面外へ押し出されることがあるため（Issue #29: 2026-11-28
 * カムチャツカ M6.8 で国内2点が y=744/764 へ落ちた）。従来の規則
 * で収まるビューは従来と同一のものを返す（候補の先頭が従来の
 * floor スナップで、最小ズーム以外では従来どおり floor のみ）。
 * それでも収まらない場合は従来どおり最小ズームのビューを返し、
 * 収まらなかった点の扱いは呼び出し側（planMainView）が担う。
 */
export function computeMapView(
  coords: { lat: number; lon: number }[],
  vpW: number = MAP_W,
  vpH: number = MAP_H,
  snap: number = TILE_SIZE,
  allowFreeOrigin: boolean = false,
  maxZoom: number = MAX_ZOOM,
  minSpan?: { lat: number; lon: number },
): MapView {
  const minLatSpan = minSpan?.lat ?? MIN_LAT_SPAN;
  const minLonSpan = minSpan?.lon ?? MIN_LON_SPAN;
  const pts = coords.length > 0 ? coords : [
    { lat: JAPAN_EXTENT.latMin, lon: JAPAN_EXTENT.lonMin },
    { lat: JAPAN_EXTENT.latMax, lon: JAPAN_EXTENT.lonMax },
  ];
  const lats = pts.map((c) => c.lat);
  const lons = pts.map((c) => c.lon);
  let latMin = Math.min(...lats);
  let latMax = Math.max(...lats);
  let lonMin = Math.min(...lons);
  let lonMax = Math.max(...lons);
  if (latMax - latMin < minLatSpan) {
    const c = (latMin + latMax) / 2;
    latMin = c - minLatSpan / 2;
    latMax = c + minLatSpan / 2;
  }
  if (lonMax - lonMin < minLonSpan) {
    const c = (lonMin + lonMax) / 2;
    lonMin = c - minLonSpan / 2;
    lonMax = c + minLonSpan / 2;
  }
  const centredOrigin = (zoom: number): { left: number; top: number } => {
    const cx = (lonToWorldX(lonMin, zoom) + lonToWorldX(lonMax, zoom)) / 2;
    const cy = (latToWorldY(latMin, zoom) + latToWorldY(latMax, zoom)) / 2;
    return { left: cx - vpW / 2, top: cy - vpH / 2 };
  };
  const makeView = (zoom: number): MapView => {
    const { left, top } = centredOrigin(zoom);
    if (allowFreeOrigin || snap <= 0) return { zoom, left, top };
    return { zoom, left: Math.floor(left / snap) * snap, top: Math.floor(top / snap) * snap };
  };
  // 📌 最小ズームでのみ試す追加のスナップ候補。中心寄せ原点の
  // floor / ceil の組み合わせ（先頭は従来の floor/floor）。
  // 収容可能なタイル整列原点が存在すれば、そのうち中心に最も
  // 近いものは必ずこの4候補のどれかになる
  const snapCandidates = (zoom: number): MapView[] => {
    const first = makeView(zoom);
    if (allowFreeOrigin || snap <= 0) return [first];
    const { left, top } = centredOrigin(zoom);
    const xs = [Math.floor(left / snap) * snap, Math.ceil(left / snap) * snap];
    const ys = [Math.floor(top / snap) * snap, Math.ceil(top / snap) * snap];
    const views: MapView[] = [];
    for (const y of ys) {
      for (const x of xs) {
        if (!views.some((v) => v.left === x && v.top === y)) views.push({ zoom, left: x, top: y });
      }
    }
    return views;
  };
  const fits = (view: MapView): boolean =>
    pts.every((c) => {
      const x = lonToWorldX(c.lon, view.zoom) - view.left;
      const y = latToWorldY(c.lat, view.zoom) - view.top;
      return x >= VIEW_MARGIN && y >= VIEW_MARGIN && x <= vpW - VIEW_MARGIN && y <= vpH - VIEW_MARGIN;
    });
  for (let z = maxZoom; z >= MIN_ZOOM; z--) {
    const candidates = z === MIN_ZOOM ? snapCandidates(z) : [makeView(z)];
    for (const view of candidates) {
      if (fits(view)) return view;
    }
  }
  return makeView(MIN_ZOOM);
}

// 📍 ビューに対する射影（ビューポート内のピクセル座標）
export function projectInView(view: MapView, lat: number, lon: number): { x: number; y: number } {
  return {
    x: lonToWorldX(lon, view.zoom) - view.left,
    y: latToWorldY(lat, view.zoom) - view.top,
  };
}

export interface MainViewPlan<T> {
  // 🗾 メイン図のビュー（kept と震源がマージン内に収まる）
  view: MapView;
  // 📍 メイン図に残す点
  kept: T[];
  // 📍 メイン図に収まらず差し込み図へ移す点
  overflow: T[];
}

/**
 * 📌 メイン図のビューと点の振り分けを計画する（純粋関数）。
 * computeMapView が全点＋震源を収めるビューを見つけられれば
 * overflow は空。見つからない場合は、ビュー中心から最も遠くへ
 * はみ出す点から順に overflow へ移し、残り（kept＋震源）が
 * 収まるまで繰り返す。震源は常に対象外で、メイン図に残る
 * （Issue #29: 点を黙って落とさないための振り分け）。
 */
export function planMainView<T extends { lat: number; lon: number }>(
  points: T[],
  hypo: { lat: number; lon: number } | null,
  vpW: number = MAP_W,
  vpH: number = MAP_H,
  snap: number = TILE_SIZE,
  anchors: { lat: number; lon: number }[] = [],
  freeOrigin = false,
): MainViewPlan<T> {
  let kept = [...points];
  const overflow: T[] = [];
  for (;;) {
    // 📌 anchors はビューの範囲決めにだけ含める（描画も overflow
    // 判定もしない。区域塗りのみの地図で塗り範囲へ寄せるため）
    const coords = [...(hypo ? [...kept, hypo] : kept), ...anchors];
    const view = computeMapView(coords, vpW, vpH, snap, freeOrigin);
    let worst: T | null = null;
    let worstOver = 0;
    for (const p of kept) {
      const { x, y } = projectInView(view, p.lat, p.lon);
      const over = Math.hypot(
        Math.max(VIEW_MARGIN - x, x - (vpW - VIEW_MARGIN), 0),
        Math.max(VIEW_MARGIN - y, y - (vpH - VIEW_MARGIN), 0),
      );
      if (over > worstOver) {
        worstOver = over;
        worst = p;
      }
    }
    if (!worst) return { view, kept, overflow };
    kept = kept.filter((p) => p !== worst);
    overflow.push(worst);
  }
}

// ------------------------------------------
// 📍 遠方地域の振り分け
// ------------------------------------------
const SW_LAT_MAX = 31.5;
const SW_LON_MAX = 132.0;
const OG_LAT_MAX = 33.5;
const OG_LON_MIN = 139.5;

export type RemoteRegionId = "southwest" | "ogasawara";

export function remoteRegionOf(lat: number, lon: number): RemoteRegionId | null {
  if (lat < SW_LAT_MAX && lon < SW_LON_MAX) return "southwest";
  if (lat < OG_LAT_MAX && lon >= OG_LON_MIN) return "ogasawara";
  return null;
}

export function splitRemotePoints<T extends { lat: number; lon: number }>(
  points: T[],
): { main: T[]; southwest: T[]; ogasawara: T[] } {
  const main: T[] = [];
  const southwest: T[] = [];
  const ogasawara: T[] = [];
  for (const p of points) {
    const region = remoteRegionOf(p.lat, p.lon);
    if (region === "southwest") southwest.push(p);
    else if (region === "ogasawara") ogasawara.push(p);
    else main.push(p);
  }
  return { main, southwest, ogasawara };
}

export interface ReportRegionPlanOptions {
  // 📝 南西諸島インセットのラベル上書き（任意）
  southwestLabel?: string;
  // 📝 収まらなかった点のインセットのラベル上書き（任意）
  overflowLabel?: string;
  // 📍 震源マーカーの形（任意。既定は震源の × 印。火山は三角形、台風は ◎）
  hypoMarker?: HypoMarkerKind;
  // 📝 震源マーカーのラベル（任意。既定は「震源」。火山は火山名）
  hypoLabel?: string;
  // 📍 ビュー決定だけに使う座標（任意。描画はしない）。
  // 区域塗りのみの地図（警報など）で、塗る区域の範囲にメイン図を
  // 合わせるために使う。メイン図に収まらなくても差し込み図へは
  // 移さない（点ではないため）
  viewCoords?: { lat: number; lon: number }[];
  // 📍 メインビューの原点をタイル境界に吸着させない（任意）。
  // 台風のように対象が遠方でスパンの余りが小さく、吸着のずらし
  // （最大1タイル）で対象が画面外へ押し出される場合に使う
  freeOrigin?: boolean;
  // 📝 震源ラベルが震源マーカー自体に被らないようにする（任意）。
  // 火山の ▲ は塗りつぶしマーカーで、ラベルが右隣の第一候補に
  // 置かれるとマーカーの大部分を覆ってしまうため、火山だけが
  // 有効化する（震源の × は線画で従来どおり。描画は不変）
  hypoLabelAvoidsMarker?: boolean;
  // 🚫 ラベルを置かない範囲（緯度経度の多角形列。任意）。各地域の
  // ビューへ投影した外接矩形がラベル配置の障害物になる。噴煙の
  // 流向ウェッジのように「図形の上へラベルを置きたくない」場合
  // に使う
  labelAvoidPolygons?: { lat: number; lon: number }[][];
  // 📐 メイン図の高さ（任意。既定は MAP_H）。地図下部に帯
  // （震度別ストリップなど）を置くビルダーが、帯の分だけ
  // メイン図を縮めるために指定する。差し込み図の積み位置も
  // この高さを基準にする
  mapH?: number;
}

// 📍 震源位置マーカーの形。cross=震源の × 印、triangle=火山の ▲、
// typhoon=台風の ◎
export type HypoMarkerKind = "cross" | "triangle" | "typhoon";

/**
 * 🗾 レポート形式マップの地域構成を計画する（純粋関数）。
 * 先頭がメイン図、以降が左下へ積む差し込み図（遠方地域→
 * メイン図に収まらなかった点の順）。差し込み図は最大 MAX_INSETS
 * 段で、枠が無い場合の overflow はメイン図に残す（従来動作）。
 * 震源は必ずメイン図に置く。
 */
export function planReportRegions(
  points: MapPoint[],
  hypo: { lat: number; lon: number } | null,
  opts: ReportRegionPlanOptions = {},
): MapRegion[] {
  // 📐 メイン図の高さ（帯を置く場合は呼び出し側が縮めた値を渡す）
  const mapH = opts.mapH ?? MAP_H;
  const allCoords: { lat: number; lon: number }[] = [...points];
  if (hypo) allCoords.push(hypo);
  const split = splitRemotePoints(allCoords);
  const hasRemote = (split.southwest.length > 0 || split.ogasawara.length > 0) && split.main.length > 0;
  const pointsOf = (list: { lat: number; lon: number }[]): MapPoint[] =>
    points.filter((p) => list.some((c) => c.lat === p.lat && c.lon === p.lon));
  const hypoIn = (list: { lat: number; lon: number }[]): { lat: number; lon: number } | null =>
    hypo && list.some((c) => c.lat === hypo.lat && c.lon === hypo.lon) ? hypo : null;

  const insets: { points: MapPoint[]; hypo: { lat: number; lon: number } | null; label: string }[] = [];
  let mainPoints = points;
  let mainHypo = hypo;
  if (hasRemote) {
    mainPoints = pointsOf(split.main);
    mainHypo = hypoIn(split.main);
    if (split.southwest.length > 0) {
      insets.push({
        points: pointsOf(split.southwest),
        hypo: hypoIn(split.southwest),
        label: opts.southwestLabel ?? INSET_LABEL,
      });
    }
    if (split.ogasawara.length > 0) {
      insets.push({
        points: pointsOf(split.ogasawara),
        hypo: hypoIn(split.ogasawara),
        label: INSET_LABEL_OGASAWARA,
      });
    }
  }

  // 📍 メイン図に収まらない点は、差し込み図の枠が残っていれば
  // 「離れた地域」として分離する（Issue #29）
  const plan = planMainView(
    mainPoints,
    mainHypo,
    MAP_W,
    mapH,
    TILE_SIZE,
    opts.viewCoords ?? [],
    opts.freeOrigin ?? false,
  );
  let mainView: MapView;
  if (plan.overflow.length > 0 && insets.length < MAX_INSETS) {
    mainView = plan.view;
    mainPoints = plan.kept;
    insets.push({ points: plan.overflow, hypo: null, label: opts.overflowLabel ?? INSET_LABEL_OVERFLOW });
  } else {
    const coords = [
      ...(mainHypo ? [...mainPoints, mainHypo] : mainPoints),
      ...(opts.viewCoords ?? []),
    ];
    mainView = computeMapView(coords, MAP_W, mapH, TILE_SIZE, opts.freeOrigin ?? false);
  }

  const regions: MapRegion[] = [
    {
      x: MAP_X,
      y: MAP_Y,
      w: MAP_W,
      h: mapH,
      view: mainView,
      points: mainPoints,
      hypo: mainHypo,
      hypoMarker: opts.hypoMarker,
      hypoLabel: opts.hypoLabel,
      hypoLabelAvoidsMarker: opts.hypoLabelAvoidsMarker,
      labelAvoidPolygons: opts.labelAvoidPolygons,
    },
  ];
  let insetY = mapH - INSET_MARGIN - INSET_H;
  for (const inset of insets) {
    const coords = inset.hypo ? [...inset.points, inset.hypo] : inset.points;
    regions.push({
      x: INSET_MARGIN,
      y: insetY,
      w: INSET_W,
      h: INSET_H,
      view: computeMapView(coords, INSET_W, INSET_H, INSET_SNAP),
      label: inset.label,
      points: inset.points,
      hypo: inset.hypo,
      hypoMarker: opts.hypoMarker,
      hypoLabel: opts.hypoLabel,
      hypoLabelAvoidsMarker: opts.hypoLabelAvoidsMarker,
      labelAvoidPolygons: opts.labelAvoidPolygons,
    });
    insetY -= INSET_H + INSET_MARGIN;
  }
  return regions;
}

// ------------------------------------------
// 📝 テキストラベルの配置計画
// ------------------------------------------
export interface LabelRect {
  // 📌 左
  x: number;
  // 📌 上
  y: number;
  // 📌 幅
  w: number;
  // 📌 高さ
  h: number;
}

function rectOverlapArea(a: LabelRect, b: LabelRect, pad: number): number {
  const ox = Math.min(a.x + a.w + pad, b.x + b.w + pad) - Math.max(a.x - pad, b.x - pad);
  const oy = Math.min(a.y + a.h + pad, b.y + b.h + pad) - Math.max(a.y - pad, b.y - pad);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function insideRect(r: LabelRect, w: number, h: number): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h;
}

// 📌 choose モードの候補（上→下→右→左）
export function chooseLabelRect(
  marker: { x: number; y: number; r: number },
  w: number,
  h: number,
  regionW: number,
  regionH: number,
  blocked: LabelRect[],
): LabelRect | null {
  const gap = marker.r + 6;
  const candidates: LabelRect[] = [
    { x: marker.x - w / 2, y: marker.y - gap - h, w, h },
    { x: marker.x - w / 2, y: marker.y + gap, w, h },
    { x: marker.x + gap, y: marker.y - h / 2, w, h },
    { x: marker.x - gap - w, y: marker.y - h / 2, w, h },
  ];
  for (const c of candidates) {
    if (insideRect(c, regionW, regionH) && !blocked.some((b) => rectOverlapArea(c, b, 2) > 0)) return c;
  }
  return null;
}

export interface PointLabelJob {
  // 📍 マーカーの位置（x）
  x: number;
  // 📍 マーカーの位置（y）
  y: number;
  // 📌 マーカーの半径
  r: number;
  // 📝 ラベル文字列
  text: string;
  // 📌 震源ラベルかどうか（色を変える）
  isHypo?: boolean;
  // 🚫 重ならない候補が無ければ落とす（任意。指定しないジョブは
  // 従来どおり重なり最小の候補へ置く。重なったまま・欠けたまま
  // 描くより出さない方が正しい詳細ラベル用。津波のみが使う）
  dropIfBlocked?: boolean;
}

export interface PlacedPointLabel {
  // 📝 ラベル文字列
  text: string;
  // 📌 ラベルの矩形
  rect: LabelRect;
  // 📌 震源ラベルかどうか
  isHypo: boolean;
}

const LABEL_FONT = `bold 15px ${FONT}`;

// 📏 ラベルの寸法を測る
export function measureLabel(ctx: SKRSContext2D, text: string): { w: number; h: number } {
  ctx.font = LABEL_FONT;
  return { w: Math.ceil(ctx.measureText(text).width) + 14, h: 24 };
}

// 📌 ラベルの配置を計画する。
// mode="plan": 近傍8方向（マーカー半径+6px）→44px→72px の順に探す。
//   全て塞がっていれば、試した候補の中で重なり面積が最小のものに置く。
//   72px より遠くには置かない（引き出し線で遠方へ逃がす方式は
//   Issue #10 で廃止した。線が読みにくく、対応関係も分かりにくいため）。
//   dropIfBlocked のジョブは最小重なりへの逃がしをせず、中心合わせ
//   で置けなければ縁合わせ（上下左右）の候補も試し、それでも完全に
//   空いた候補が無ければ落とす。
// mode="choose": 上下左右の chooseLabelRect で探す。
export function planPointLabels(
  ctx: SKRSContext2D,
  jobs: PointLabelJob[],
  regionW: number,
  regionH: number,
  hardRects: LabelRect[],
  mode: "plan" | "choose" = "plan",
): PlacedPointLabel[] {
  const placed: PlacedPointLabel[] = [];
  const blocked: LabelRect[] = [...hardRects];
  for (const job of jobs) {
    const { w, h } = measureLabel(ctx, job.text);
    const gap = job.r + 6;
    let rect: LabelRect | null = null;
    if (mode === "choose") {
      rect = chooseLabelRect(job, w, h, regionW, regionH, blocked);
    } else {
      const at = (dist: number, ang: number): LabelRect => ({
        x: job.x + Math.cos(ang) * dist - w / 2,
        y: job.y + Math.sin(ang) * dist - h / 2,
        w,
        h,
      });
      // 📌 候補の重なり総面積（0 なら完全に空いている）
      const overlapTotal = (c: LabelRect): number =>
        blocked.reduce((sum, b) => sum + rectOverlapArea(c, b, 2), 0);
      // 📌 空きが無い場合の予備: 重なりが最小だった候補（同点は先に試した方）
      let best: LabelRect | null = null;
      let bestOverlap = Number.POSITIVE_INFINITY;
      for (const dist of [gap, 44, 72]) {
        if (rect) break;
        for (let i = 0; i < 8; i++) {
          const c = at(dist, (i / 8) * Math.PI * 2);
          if (!insideRect(c, regionW, regionH)) continue;
          const overlap = overlapTotal(c);
          if (overlap <= 0) {
            rect = c;
            break;
          }
          if (overlap < bestOverlap) {
            bestOverlap = overlap;
            best = c;
          }
        }
      }
      // 📐 落下指定のジョブだけ、中心合わせで置けなければ縁を
      // 合わせた候補（マーカーの縁＋6px にラベルの縁を寄せる）
      // も試す。幅の広いラベルは、中心合わせでは最遠の 72px
      // 候補でも自分のマーカーへ被ってしまうため、この置き方
      // でなら重ならずに置ける場合がある。それでも完全に空い
      // た候補が無ければ落とす
      if (!rect && job.dropIfBlocked) {
        const edgeCandidates: LabelRect[] = [
          { x: job.x + gap, y: job.y - h / 2, w, h },
          { x: job.x - gap - w, y: job.y - h / 2, w, h },
          { x: job.x - w / 2, y: job.y + gap, w, h },
          { x: job.x - w / 2, y: job.y - gap - h, w, h },
        ];
        for (const c of edgeCandidates) {
          if (insideRect(c, regionW, regionH) && overlapTotal(c) <= 0) {
            rect = c;
            break;
          }
        }
      }
      // 🚫 落下指定のジョブは、完全に空いた候補が無ければ最小
      // 重なりの候補へも逃がさず落とす（planPointLabels の呼び
      // 出し側のうち津波の詳細ラベルだけが指定する）
      if (!job.dropIfBlocked) rect ??= best;
    }
    if (!rect) continue;
    placed.push({ text: job.text, rect, isHypo: job.isHypo ?? false });
    blocked.push(rect);
  }
  return placed;
}

// ------------------------------------------
// 🗾 下地（自前描画の簡易行政地図）
// ------------------------------------------
/**
 * 📝 クレジットの地図帰属を、実際に描いた境界データの出典に
 * 合わせて差し替える（純粋関数）。家族のクレジット方式
 * （COMMON-SPEC §7）に従い、ライセンス必須の出典だけを短い
 * 名前で ・ 連結して「地図: …」の部分に入れる。データ出典の
 * 部分（「震度: 気象庁…」など）はそのまま残す。ライセンス必須
 * の出典が何も描かれていない場合（Natural Earth のみ）は、
 * 地図帰属の部分自体を出さない。
 * 📌 ビルダー側のクレジット文字列は従来どおり「地図: 国土地理院」
 * の部分を含んで渡され、ここで実描画に合わせて書き換える
 * （旧タイル時代の OSM 切替と同じ位置づけ）。
 */
export function mapCreditForSources(credit: string, sources: string[]): string {
  if (!credit.includes("地図: 国土地理院")) return credit;
  if (sources.length === 0) {
    return credit.replace("地図: 国土地理院 / ", "").replace("地図: 国土地理院", "");
  }
  return credit.replace("地図: 国土地理院", `地図: ${sources.join("・")}`);
}

// 🗾 地図の下地を自前描画の簡易行政地図で描く。core の Web
// メルカトル投影を street-map へ注入し、下地の陸地・境界と
// この後の重畳（マーカー・区域塗り）の位置を一致させる。
// 戻り値は実際に描いたライセンス必須の出典名（クレジット用）
function drawBase(
  ctx: SKRSContext2D,
  view: MapView,
  ox: number,
  oy: number,
  w: number,
  h: number,
  seafloor = false,
  trenches = false,
): string[] {
  const minLon = worldXToLon(view.left, view.zoom);
  const maxLon = worldXToLon(view.left + w, view.zoom);
  const maxLat = worldYToLat(view.top, view.zoom);
  const minLat = worldYToLat(view.top + h, view.zoom);
  const projector: StreetProjector = {
    project: (lat, lon) => {
      const p = projectInView(view, lat, lon);
      return { x: ox + p.x, y: oy + p.y };
    },
    inverse: (x, y) => ({
      lat: worldYToLat(view.top + (y - oy), view.zoom),
      lon: worldXToLon(view.left + (x - ox), view.zoom),
    }),
    bbox: { minLon, minLat, maxLon, maxLat },
    lonSpanDeg: maxLon - minLon,
  };
  return drawStreetMap(
    ctx,
    { x: ox, y: oy, w, h },
    {
      centerLat: (minLat + maxLat) / 2,
      centerLon: (minLon + maxLon) / 2,
      spanLonDeg: maxLon - minLon,
      labels: true,
      relief: true,
      seafloor,
      trenches,
      projector,
      // 🏷️ 地図内クレジットはレポート図のクレジット帯が担う
      credit: false,
    },
  );
}

// ------------------------------------------
// 📍 描画点とパネル項目
// ------------------------------------------
export interface MapPoint {
  // 📝 点の名称
  name: string;
  // 📍 緯度
  lat: number;
  // 📍 経度
  lon: number;
  // 📌 優先度（大きいほど後に描き、ラベルを取りやすい）
  rank: number;
  // 📌 マーカーの半径（px）
  radius: number;
  // 📌 マーカーの塗り色
  color: string;
  // 📝 マーカー内に描く文字列
  markerLabel: string;
  // 📌 マーカー内文字を暗色にするか（明るい色のマーカー用）
  darkLabel: boolean;
  // 📝 マーカーの脇に添えるラベル（任意。予想高さ・到達予想時刻
  // など、マーカー内に入り切らない詳細を、その点の近くへ通常の
  // ラベル配置規則（マーカーを覆わない・座標は動かさない）で
  // 添える。未指定の点は従来どおり最上位の点の名前だけが付く）
  labelText?: string;
  // 🚫 脇ラベルが重ならずに置けない場合は落とす（任意。津波の
  // 詳細ラベル用。密集時に重ね描き・欠け描きをしない）
  labelDropIfBlocked?: boolean;
}

// 📏 水位ゲージの境界（基準水位1件分）。この境界より上の帯は、
// その水位帯に入ったときの状態色で塗る
export interface PanelGaugeBoundary {
  // 📌 境界の値（スケール座標）
  value: number;
  // 📝 境界のラベル（名称＋数値。例: 「危険 4m」）
  label: string;
  // 🎨 この境界より上の帯の色
  color: string;
}

// 📏 ゲージの副マーカー（任意）。現在値とは別の実測値（例:
// 津波の観測最大値）を破線で示す。主マーカーの見た目・配置
// には影響しない
export interface PanelGaugeMarker {
  // 📌 値（スケール座標）
  value: number;
  // 📝 ラベル（例: 「観測 0.5m」）
  label: string;
  // 🎨 線とラベルの色（任意。既定は水色）
  color?: string;
}

// 📏 水位ゲージの指定（パネル項目 kind="gauge" が持つ）。
// スケールは [min, max] で、境界列の外側（最低の基準水位より下・
// 最高の基準水位より上）まで余白を持たせた範囲をビルダー側が
// 決める。現在値がスケール外なら描画時に端へクランプし、
// 端に三角の印を付ける（値を偽らないため、ラベルは実値を出す）
export interface PanelGaugeSpec {
  // 📌 スケール下限
  min: number;
  // 📌 スケール上限
  max: number;
  // 🎨 最下の境界より下の帯の色（平常の状態色）
  baseColor: string;
  // 📌 境界列（値の昇順）
  boundaries: PanelGaugeBoundary[];
  // 📌 現在値
  current: number;
  // 📝 現在値のラベル（例: 「現在 3.42m」）
  currentLabel: string;
  // 📏 副マーカー列（任意。観測値など主値以外の実測）
  markers?: PanelGaugeMarker[];
  // 📐 本体を低くする（任意。2本のスケールを1パネルに収める
  // 種別向け。未指定は従来の高さで、河川・ダムの描画は不変）
  compact?: boolean;
}

// 🪜 レベルラダーの段（1件分）。色は種別側の正典（火山の
// 噴火警戒レベル色・避難情報の警戒レベル公式色など）から渡す
export interface PanelLadderStep {
  // 📝 段のラベル（例: 「レベル5 避難」）
  label: string;
  // 🎨 段の色（現在段の塗りと、非現在段の左帯・強調ラベルに使う）
  color: string;
  // 📌 明るい色の段で現在段の文字を暗色にするか（黄色など）
  darkText?: boolean;
  // 📌 公式スキームで強調される段か（避難情報のレベル4・5）。
  // 非現在でもラベルを段の色で出す（色そのものが公式の強調）
  emphasized?: boolean;
  // 📌 強調ラベルの色の上書き（段色が暗く、暗地では読めない
  // 場合に明色を指定する。例: 避難レベル5の黒）
  labelColor?: string;
}

// 🪜 レベルラダーの指定（パネル項目 kind="ladder" が持つ）。
// steps は昇順（先頭が最下位のレベル）。描画は最上位を一番上に
// 置く階段として出す。currentIndex は steps への添字
export interface PanelLadderSpec {
  // 📌 段列（レベルの昇順）
  steps: PanelLadderStep[];
  // 📌 現在の段の添字（steps の範囲内）
  currentIndex: number;
}

export interface ReportPanelItem {
  // 📝 項目名（日本語）
  label: string;
  // 📝 項目名（英語サブ）
  sub: string;
  // 📝 値（複数行になる場合は複数要素）
  values: string[];
  // 📌 項目の種別
  kind: "big" | "date" | "epicenter" | "grade" | "value" | "gauge" | "ladder";
  // 📝 補足（任意）
  note?: string;
  // 📌 区分バンドの色（grade のみ）
  color?: string;
  // 📐 折り返しの最大行数（epicenter のみ。既定 2）
  maxLines?: number;
  // 📐 注記の折り返しの最大行数（epicenter / value。既定 3）
  noteMaxLines?: number;
  // 📏 水位ゲージの指定（gauge のみ）
  gauge?: PanelGaugeSpec;
  // 🪜 レベルラダーの指定（ladder のみ）
  ladder?: PanelLadderSpec;
}

// 🕐 日時文字列をパネルの日付項目用に [日付, 時刻] へ分ける
export function dateValues(s: string): string[] {
  const m = /^(\d{4}\/\d{2}\/\d{2})[ ](\d{2}:\d{2})(?::\d{2})?$/.exec(s ?? "");
  if (m) return [m[1], m[2]];
  return [s];
}

// 📝 ラベル矩形を描く（半透明の黒地＋白文字。震源は赤系）
export function drawLabelRect(ctx: SKRSContext2D, label: PlacedPointLabel, ox: number, oy: number): void {
  const { rect } = label;
  ctx.fillStyle = "rgba(4,10,16,0.78)";
  ctx.beginPath();
  ctx.roundRect(ox + rect.x, oy + rect.y, rect.w, rect.h);
  ctx.fill();
  ctx.fillStyle = label.isHypo ? "#ff8a80" : "#ffffff";
  ctx.font = LABEL_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.text, ox + rect.x + rect.w / 2, oy + rect.y + rect.h / 2 + 1);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

// ------------------------------------------
// 📏 水位ゲージのジオメトリ（項目内の相対座標）
// ------------------------------------------
// 📐 本体は項目見出しの下（+28）から GAUGE_BODY_H の高さで置く。
// 左に境界ラベル（右寄せ）、中央に帯、右に現在値ラベルを並べる
export const GAUGE_BODY_TOP = 28;
// 📐 本体の高さは、近い値の境界と副マーカー（例: 津波の 1m 境界と
// 0.5m 観測）が線同士で密集しないよう、旧値 74 から広げた
// （2026-12-09 の利用者目視: 三陸ケースで 1m 境界と観測 0.5m の
// 破線が約7pxしか離れず、ラベルと合わせて読みにくかった）
export const GAUGE_BODY_H = 92;
// 📐 compact 指定時の本体の高さ（台風の2スケール向け）
export const GAUGE_BODY_H_COMPACT = 44;

// 📏 ゲージ本体の高さ（compact 指定で切り替える）
export function gaugeBodyH(spec: PanelGaugeSpec): number {
  return spec.compact ? GAUGE_BODY_H_COMPACT : GAUGE_BODY_H;
}
// 📐 境界ラベルの最小間隔（12px フォントの行高＋余白）
export const GAUGE_LABEL_GAP = 15;
// 📐 境界ラベルの右端（項目左端からの相対 px）。この左側に
// ラベルを右寄せで置く
export const GAUGE_LABEL_RIGHT = 148;
// 📐 帯の左端と幅（項目左端からの相対 px）
export const GAUGE_BAR_X = 160;
export const GAUGE_BAR_W = 30;

/**
 * 📏 値をゲージ本体内の Y へ写す（純粋関数）。スケール外の値は
 * 本体の端へクランプし、clamped に方向（"above" = 上限超え、
 * "below" = 下限未満）を返す。クランプしてもラベルは実値を
 * 出すため、ここでは座標だけを丸める。
 */
export function gaugeMarkerY(
  spec: PanelGaugeSpec,
  value: number,
  bodyTop: number,
): { y: number; clamped: "above" | "below" | null } {
  const bodyH = gaugeBodyH(spec);
  const t = (spec.max - value) / (spec.max - spec.min);
  if (t < 0) return { y: bodyTop, clamped: "above" };
  if (t > 1) return { y: bodyTop + bodyH, clamped: "below" };
  return { y: bodyTop + t * bodyH, clamped: null };
}

/**
 * 📏 境界ラベルの Y 配置を計画する（純粋関数）。境界の Y
 * （desired、入力順）を、最小間隔 GAUGE_LABEL_GAP を保ちながら
 * [top, bottom] の内側へ寄せる。前方パスで間隔を確保し、
 * 下端からはみ出す場合は後方パスで引き上げる。戻り値は入力と
 * 同じ順序のラベル中心 Y。
 */
export function planGaugeLabelYs(desired: number[], top: number, bottom: number): number[] {
  const half = 6;
  const lo = top + half;
  const hi = bottom - half;
  const order = desired.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const ys = order.map((o) => Math.min(hi, Math.max(lo, o.y)));
  for (let i = 1; i < ys.length; i++) {
    ys[i] = Math.max(ys[i], ys[i - 1] + GAUGE_LABEL_GAP);
  }
  if (ys.length > 0 && ys[ys.length - 1] > hi) {
    ys[ys.length - 1] = hi;
    for (let i = ys.length - 2; i >= 0; i--) {
      ys[i] = Math.min(ys[i], ys[i + 1] - GAUGE_LABEL_GAP);
    }
  }
  const result = new Array<number>(desired.length);
  order.forEach((o, k) => {
    result[o.i] = ys[k];
  });
  return result;
}

// ------------------------------------------
// 🪜 レベルラダーのジオメトリ（項目内の相対座標）
// ------------------------------------------
// 📐 本体は項目見出しの下（+28、ゲージと同じ）から置く。
// 段は最上位レベルを一番上に積む（階段として昇る見え方）
export const LADDER_BODY_TOP = 28;
export const LADDER_ROW_H = 15;
export const LADDER_ROW_GAP = 1;

// 📏 ラダー本体の高さ（段数から決まる純粋計算）
export function ladderBodyH(stepCount: number): number {
  if (stepCount <= 0) return 0;
  return stepCount * LADDER_ROW_H + (stepCount - 1) * LADDER_ROW_GAP;
}

// ------------------------------------------
// 📋 右パネルを描く
// ------------------------------------------
// 📏 水位ゲージを描く（パネル項目 kind="gauge" の本体）。
// 帯は下端（baseColor）から境界ごとの状態色で積み、境界には
// 区切り線と目盛り、左に数値ラベル（重なる場合は引き出し線で
// ずらす）、右に現在値のラベルを出す
function drawGauge(ctx: SKRSContext2D, spec: PanelGaugeSpec, x: number, y: number): void {
  const bodyTop = y + GAUGE_BODY_TOP;
  const bodyH = gaugeBodyH(spec);
  const bodyBottom = bodyTop + bodyH;
  const barX = x + GAUGE_BAR_X;
  // 🎨 帯: [min, 境界1, …, max] の区間を下から順に塗る
  const cuts = [spec.min, ...spec.boundaries.map((b) => b.value), spec.max];
  const colors = [spec.baseColor, ...spec.boundaries.map((b) => b.color)];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const yTop = gaugeMarkerY(spec, cuts[i + 1], bodyTop).y;
    const yBottom = gaugeMarkerY(spec, cuts[i], bodyTop).y;
    if (yBottom - yTop <= 0) continue;
    ctx.fillStyle = colors[i];
    ctx.fillRect(barX, yTop, GAUGE_BAR_W, yBottom - yTop);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, bodyTop, GAUGE_BAR_W, bodyH);
  // 📏 境界の区切り線と目盛り。ラベルは planGaugeLabelYs で
  // 重ならない位置へ寄せ、ずれた分は引き出し線で結ぶ
  const bounds = spec.boundaries.map((b) => ({ b, y: gaugeMarkerY(spec, b.value, bodyTop).y }));
  const labelYs = planGaugeLabelYs(
    bounds.map((d) => d.y),
    bodyTop,
    bodyBottom,
  );
  bounds.forEach((d, i) => {
    ctx.strokeStyle = "rgba(11,15,20,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(barX, d.y);
    ctx.lineTo(barX + GAUGE_BAR_W, d.y);
    ctx.stroke();
    ctx.strokeStyle = d.b.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barX - 6, d.y);
    ctx.lineTo(barX, d.y);
    ctx.stroke();
    if (Math.abs(labelYs[i] - d.y) > 2) {
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(barX - 6, d.y);
      ctx.lineTo(x + GAUGE_LABEL_RIGHT + 4, labelYs[i]);
      ctx.stroke();
    }
  });
  ctx.font = `12px ${FONT}`;
  ctx.fillStyle = "#dfe9f5";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  bounds.forEach((d, i) => {
    ctx.fillText(d.b.label, x + GAUGE_LABEL_RIGHT, labelYs[i]);
  });
  // 📍 現在値: 白いマーカー線。スケール外なら端へクランプし、
  // 帯の内側に三角の印を付ける（ラベルは実値のまま出す）
  const marker = gaugeMarkerY(spec, spec.current, bodyTop);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(barX - 8, marker.y);
  ctx.lineTo(barX + GAUGE_BAR_W + 8, marker.y);
  ctx.stroke();
  if (marker.clamped) {
    const cx = barX + GAUGE_BAR_W / 2;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    if (marker.clamped === "above") {
      ctx.moveTo(cx, bodyTop + 1);
      ctx.lineTo(cx - 6, bodyTop + 9);
      ctx.lineTo(cx + 6, bodyTop + 9);
    } else {
      ctx.moveTo(cx, bodyBottom - 1);
      ctx.lineTo(cx - 6, bodyBottom - 9);
      ctx.lineTo(cx + 6, bodyBottom - 9);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.font = `bold 14px ${FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  const labelY = Math.min(bodyBottom - 7, Math.max(bodyTop + 7, marker.y));
  ctx.fillText(spec.currentLabel, barX + GAUGE_BAR_W + 10, labelY);
  // 📏 副マーカー: 破線で示し、ラベルは現在値ラベルと重なる
  // 場合は本体の内側で上下へずらす（収まらなければ線だけ）
  for (const sub of spec.markers ?? []) {
    const sm = gaugeMarkerY(spec, sub.value, bodyTop);
    const color = sub.color ?? "#4dd0e1";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(barX - 6, sm.y);
    ctx.lineTo(barX + GAUGE_BAR_W + 6, sm.y);
    ctx.stroke();
    ctx.setLineDash([]);
    let subY = Math.min(bodyBottom - 6, Math.max(bodyTop + 6, sm.y));
    if (Math.abs(subY - labelY) < 13) {
      const below = subY + 14 <= bodyBottom - 6 ? subY + 14 : subY - 14;
      if (below >= bodyTop + 6 && Math.abs(below - labelY) >= 13) subY = below;
      else continue;
    }
    ctx.font = `12px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(sub.label, barX + GAUGE_BAR_W + 10, subY);
  }
  ctx.textBaseline = "alphabetic";
}

// 🪜 レベルラダーを描く（パネル項目 kind="ladder" の本体）。
// 最上位の段を一番上に置き、現在の段は段の色で全面を塗って
// 白枠と「現在」で示す。非現在の段は暗地に段色の左帯を付け、
// 強調段（公式スキームで色自体が強調になる段）だけはラベルも
// 段色で出す。数値・名称の文字項目は呼び出し側が別に残す前提
// （ラダーは置き換えではなく補完）
function drawLadder(ctx: SKRSContext2D, spec: PanelLadderSpec, x: number, y: number): void {
  const bodyTop = y + LADDER_BODY_TOP;
  const w = PANEL_W - 40;
  const n = spec.steps.length;
  for (let r = 0; r < n; r++) {
    const s = n - 1 - r;
    const step = spec.steps[s];
    const rowY = bodyTop + r * (LADDER_ROW_H + LADDER_ROW_GAP);
    const current = s === spec.currentIndex;
    if (current) {
      ctx.fillStyle = step.color;
      ctx.fillRect(x, rowY, w, LADDER_ROW_H);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.75, rowY + 0.75, w - 1.5, LADDER_ROW_H - 1.5);
    } else {
      ctx.fillStyle = "#141e2a";
      ctx.fillRect(x, rowY, w, LADDER_ROW_H);
      ctx.fillStyle = step.color;
      ctx.fillRect(x, rowY, 5, LADDER_ROW_H);
    }
    ctx.font = current || step.emphasized ? `bold 12px ${FONT}` : `12px ${FONT}`;
    ctx.fillStyle = current ? (step.darkText ? "#0b0f14" : "#ffffff") : step.emphasized ? (step.labelColor ?? step.color) : PANEL_SUB_COLOR;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(step.label, x + 10, rowY + LADDER_ROW_H / 2 + 1);
    if (current) {
      ctx.font = `bold 11px ${FONT}`;
      ctx.fillStyle = step.darkText ? "#0b0f14" : "#ffffff";
      ctx.textAlign = "right";
      ctx.fillText("現在", x + w - 8, rowY + LADDER_ROW_H / 2 + 1);
      ctx.textAlign = "left";
    }
  }
  ctx.textBaseline = "alphabetic";
}

export function drawPanel(ctx: SKRSContext2D, items: ReportPanelItem[], ys: number[]): void {
  ctx.fillStyle = PANEL_BG;
  ctx.fillRect(PANEL_X, 0, PANEL_W, H);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(PANEL_X, 0, 4, H);
  const x = PANEL_X + 20;
  const maxW = PANEL_W - 40;
  items.forEach((item, i) => {
    const y = ys[i] ?? 24;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillText(item.label, x, y + 16);
    const labelW = ctx.measureText(item.label).width;
    ctx.fillStyle = PANEL_SUB_COLOR;
    ctx.font = `11px ${FONT}`;
    ctx.fillText(item.sub, x + labelW + 8, y + 16);
    switch (item.kind) {
      case "big": {
        ctx.fillStyle = item.color ?? "#ffffff";
        ctx.font = `bold 62px ${FONT}`;
        ctx.fillText(item.values[0] ?? "", x, y + 16 + 62);
        break;
      }
      case "grade": {
        ctx.fillStyle = item.color ?? "#64b5f6";
        const gw = Math.min(maxW, 220);
        ctx.beginPath();
        ctx.roundRect(x, y + 26, gw, 46);
        ctx.fill();
        ctx.fillStyle = "#0b0f14";
        ctx.font = `bold 26px ${FONT}`;
        ctx.textAlign = "center";
        ctx.fillText(item.values[0] ?? "", x + gw / 2, y + 26 + 33);
        ctx.textAlign = "left";
        break;
      }
      case "date": {
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold 22px ${FONT}`;
        ctx.fillText(item.values[0] ?? "", x, y + 16 + 30);
        if (item.values[1]) ctx.fillText(item.values[1], x, y + 16 + 58);
        break;
      }
      case "epicenter": {
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold 23px ${FONT}`;
        const lines = wrapText(ctx, item.values[0] ?? "", maxW, item.maxLines ?? 2);
        lines.forEach((line, li) => ctx.fillText(line, x, y + 16 + 30 + li * 29));
        // 📝 注記も値と同じくパネル幅で折り返す（従来は1行で
        // 描いており、長い注記が右端で切れていた）
        const noteLines = panelNoteLines(item, ctx);
        ctx.fillStyle = PANEL_SUB_COLOR;
        ctx.font = `${NOTE_FONT_SIZE}px ${FONT}`;
        noteLines.forEach((line, li) =>
          ctx.fillText(line, x, y + 16 + 30 + lines.length * 29 + 6 + li * NOTE_LINE_H),
        );
        break;
      }
      case "value": {
        ctx.fillStyle = "#ffffff";
        // 📐 長い値はフォントを縮めてパネル幅に収める（基準の
        // ベースライン位置は変えないため配置モデルと矛盾しない）
        const size = fitValueFontSize(ctx, item.values[0] ?? "", maxW);
        ctx.font = `bold ${size}px ${FONT}`;
        ctx.fillText(item.values[0] ?? "", x, y + 16 + 34);
        // 📝 注記（市区町村の列挙など）もパネル幅で折り返す
        const noteLines = panelNoteLines(item, ctx);
        ctx.fillStyle = PANEL_SUB_COLOR;
        ctx.font = `${NOTE_FONT_SIZE}px ${FONT}`;
        noteLines.forEach((line, li) => ctx.fillText(line, x, y + 16 + 34 + 22 + li * NOTE_LINE_H));
        break;
      }
      case "gauge": {
        if (item.gauge) drawGauge(ctx, item.gauge, x, y);
        break;
      }
      case "ladder": {
        if (item.ladder) drawLadder(ctx, item.ladder, x, y);
        break;
      }
    }
  });
}

// 📝 パネル注記の寸法（14px で描き、行間 18px で折り返す）
// 📐 行間は、注記が複数行になっても従来は収まっていた項目構成
// （火山のラダー＋対象市町村など）が概観図ガードを超えて項目
// ごと落ちないよう、14px のキャプションとして読める範囲で
// 詰めた値にする
export const NOTE_FONT_SIZE = 14;
// 📏 パネル注記の行間
export const NOTE_LINE_H = 18;
// 📐 パネル注記の折り返し最大行数（既定。項目側で上書き可）
export const NOTE_MAX_LINES = 3;

/**
 * 📝 項目の注記をパネル幅で折り返した行列を返す（注記が無ければ
 * 空配列）。描画（drawPanel）と配置モデル（panelItemContentBottom）
 * の双方が同じ条件で数えるための共通関数。コンテキストのフォントは
 * 注記サイズへ切り替える。
 * 📌 従来、注記は drawPanel が1行で描いており、長い注記（停電の
 * 市区町村列挙、地震の「N地点は位置を特定できず」等）がパネル右端で
 * 無言に切れていた。値側と同じく折り返し、上限を超える残りは
 * wrapText の「…」で省略を明示する。
 */
export function panelNoteLines(item: ReportPanelItem, ctx: SKRSContext2D): string[] {
  if (!item.note) return [];
  ctx.font = `${NOTE_FONT_SIZE}px ${FONT}`;
  return wrapText(ctx, item.note, PANEL_W - 40, item.noteMaxLines ?? NOTE_MAX_LINES);
}

// 📝 折り返しのトークン分割（純粋関数）。英数字と記号の連続
// （半角の印字可能文字の列）は1トークンとし、その途中では割ら
// ない。「3.7km」「M5.0」「2026/11/27」のような数値＋単位・
// 日付が「3.7k / m」の形に割れるのを防ぐため（2026-12-09 の
// 利用者目視: 台湾の地震で震源地名の km が割れた）。日本語の
// 文字は従来どおり1文字ずつのトークンで、どこでも割れる。
// 空白も独立したトークンとし、文字単位だった従来どおり保持する
function wrapTokens(text: string): string[] {
  const tokens: string[] = [];
  let run = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x21 && code <= 0x7e) {
      run += ch;
      continue;
    }
    if (run) {
      tokens.push(run);
      run = "";
    }
    tokens.push(ch);
  }
  if (run) tokens.push(run);
  return tokens;
}

// 📝 文字列を最大幅で折り返した全行を返す（行数上限なし）。
// トークン単体が行幅を超える場合（長い英字列など）だけ、その
// トークンの内部を文字単位で割る
function splitWrappedLines(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  const pushLine = (): void => {
    lines.push(line);
    line = "";
  };
  for (const token of wrapTokens(text)) {
    if (ctx.measureText(line + token).width <= maxWidth) {
      line += token;
      continue;
    }
    if (line) pushLine();
    if (ctx.measureText(token).width <= maxWidth) {
      line = token;
      continue;
    }
    for (const ch of token) {
      if (ctx.measureText(line + ch).width > maxWidth && line) pushLine();
      line += ch;
    }
  }
  if (line) pushLine();
  return lines;
}

// 📝 文字列を最大幅で折り返す（最大 maxLines 行）
// 📌 行数に収まらない場合は最終行の末尾を「…」に置き換え、
// 省略されたことが見た目で分かるようにする（従来は残りが
// 無言で落ち、見出しや基準水位が途中で切れて見えた）
export function wrapText(ctx: SKRSContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const all = splitWrappedLines(ctx, text, maxWidth);
  if (all.length <= maxLines) return all;
  const lines = all.slice(0, maxLines);
  if (lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 0 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

// 📐 wrapText と同じ折り返し規則で行数だけを数える（切り捨てない）
function wrappedLineCount(ctx: SKRSContext2D, text: string, maxWidth: number): number {
  if (!text) return 0;
  return splitWrappedLines(ctx, text, maxWidth).length;
}

/**
 * 📝 リスト項目（警報名・区域名・河川名など）を、パネル幅
 * （epicenter の書体・幅）で maxLines 行に収まる文字列へ整形
 * する。全項目が収まれば区切りで連結した全文を返し、収まら
 * なければ項目の境界で落として末尾に「ほかN件」を付ける。
 * 📌 従来は連結文字列をそのまま values へ渡し、drawPanel の
 * wrapText が行数超過分を単語の途中で「…」にしていたため、
 * 落ちた項目が何かも件数も読めなかった（2026-12-07 日高地方
 * の警報地図で「着雪注…」と切れたのが実例）。項目単位で
 * 落とせば、欠落の有無と件数が見た目で分かる。
 */
export function fitPanelListText(
  segments: string[],
  maxLines: number,
  separator = "、",
  ctx: SKRSContext2D = measureCtx(),
): string {
  const list = segments.filter((s) => typeof s === "string" && s !== "");
  if (list.length === 0) return "";
  ctx.font = `bold 23px ${FONT}`;
  const maxW = PANEL_W - 40;
  const fits = (text: string): boolean => wrappedLineCount(ctx, text, maxW) <= maxLines;
  const full = list.join(separator);
  if (fits(full)) return full;
  for (let keep = list.length - 1; keep >= 1; keep--) {
    const candidate = `${list.slice(0, keep).join(separator)}${separator}ほか${list.length - keep}件`;
    if (fits(candidate)) return candidate;
  }
  // 📌 1項目だけなら項目自体を返す（省略は従来どおり描画側の
  // wrapText に委ねる）。複数項目で1件も残せなければ、欠落を
  // 件数だけで明示する
  return list.length === 1 ? list[0] : `ほか${list.length}件`;
}

// 📐 値（value 種別）のフォントサイズを、パネル幅に収まる範囲で
// 決める（純粋関数）。既定 29px で収まらなければ 1px ずつ下げ、
// 下限 15px まで試す。従来は幅を見ずに描いていたため、長い値
// （例: 津波の「若干の海面変動（心配なし）」）がパネルの右端を
// 突き抜けてキャンバス外へはみ出していた
export function fitValueFontSize(ctx: SKRSContext2D, text: string, maxWidth: number): number {
  for (let size = 29; size > 15; size--) {
    ctx.font = `bold ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  return 15;
}

// ------------------------------------------
// 📋 パネル配置（項目の高さモデル）
// ------------------------------------------
// 📌 従来は地震・EEW が固定の開始 Y 列（PANEL_YS）、津波だけが
// 種別の高さ表で積み上げる方式で、方式が分かれていた。EEW で
// 項目数が多い場合に最終項目の注記（第N報）が固定位置の全国
// 概観図（OVERVIEW_Y〜）の下に隠れる問題があったため（Issue
// #15）、配置計算をここへ統一した: 各項目の開始 Y は、前の項目の
// 「中身の高さ＋余白」（スロット高さ）で積み上げる。
// 📐 中身の下端は drawPanel の描画ジオメトリ（ベースライン位置）
// と、同梱フォント（Noto Sans JP）のディセンダント実測から
// 求める。スロット高さは従来の固定間隔（地震・EEW・津波）を
// ほぼ再現しつつ、震源地の折り返し行数と注記の有無で伸縮する。

// 📌 パネル先頭項目の開始 Y
export const PANEL_TOP = 24;

// 📏 レイアウト計測用の使い回しコンテキスト（登録済みの同梱
// フォントを使うため、実描画と同じ寸法になる）
let panelMeasureCtx: SKRSContext2D | null = null;
function measureCtx(): SKRSContext2D {
  panelMeasureCtx ??= createCanvas(1, 1).getContext("2d");
  return panelMeasureCtx;
}

// 📐 震源地項目の折り返し行数（drawPanel と同じ条件で数える）
function epicenterLineCount(item: ReportPanelItem, ctx: SKRSContext2D): number {
  ctx.font = `bold 23px ${FONT}`;
  return Math.max(1, wrapText(ctx, item.values[0] ?? "", PANEL_W - 40, item.maxLines ?? 2).length);
}

/**
 * 📐 項目の「中身の下端」を、項目先頭からの相対 px で返す。
 * drawPanel のベースライン位置に、同梱フォントのディセンダント
 * 実測（62px で最大 7、22px で最大 5、23px で 3、29px で最大 3、
 * 14px で 1）を加えたもの。概観図へ重ならないことの保証と、
 * スロット高さの基礎になる。
 */
export function panelItemContentBottom(item: ReportPanelItem, ctx: SKRSContext2D = measureCtx()): number {
  switch (item.kind) {
    case "big":
      // 📌 値のベースライン +78
      return 85;
    case "grade":
      // 📌 区分バンドの矩形下端（+26 から高さ 46）
      return 72;
    case "date": {
      // 📌 行ベースライン +46 / +74（行間 28）
      const lines = Math.min(2, Math.max(1, item.values.length));
      return 51 + 28 * (lines - 1);
    }
    case "epicenter": {
      // 📌 値のベースライン +46（行間 29）。注記がある場合は
      // 注記の最終行のベースライン（+52+29×値行数+20×(注記行数-1)）
      // が下端になる
      const lines = epicenterLineCount(item, ctx);
      const noteLines = panelNoteLines(item, ctx).length;
      return noteLines > 0
        ? 53 + 29 * lines + NOTE_LINE_H * (noteLines - 1)
        : 49 + 29 * (lines - 1);
    }
    case "value": {
      // 📌 値のベースライン +50。注記がある場合は注記の最終行の
      // ベースライン（+72+20×(注記行数-1)）が下端になる
      const noteLines = panelNoteLines(item, ctx).length;
      return noteLines > 0 ? 73 + NOTE_LINE_H * (noteLines - 1) : 53;
    }
    case "gauge":
      // 📌 ゲージ本体の下端（見出しの下 +28 から本体の高さ）
      return GAUGE_BODY_TOP + (item.gauge ? gaugeBodyH(item.gauge) : GAUGE_BODY_H);
    case "ladder":
      // 📌 ラダー本体の下端（見出しの下 +28 から段数分の高さ）
      return LADDER_BODY_TOP + ladderBodyH(item.ladder?.steps.length ?? 0);
  }
}

/**
 * 📐 項目のスロット高さ（次の項目の開始位置までの距離）。
 * 中身の下端に、次項目の見出しとの間の余白を加えたもの。
 */
export function panelItemHeight(item: ReportPanelItem, ctx: SKRSContext2D = measureCtx()): number {
  switch (item.kind) {
    case "big":
      return 108;
    case "grade":
      return 96;
    case "date": {
      const lines = Math.min(2, Math.max(1, item.values.length));
      return 54 + 28 * (lines - 1);
    }
    case "epicenter":
      // 📌 中身の下端 + 10（折り返し行数と注記の有無で伸縮）
      return panelItemContentBottom(item, ctx) + 10;
    case "value": {
      // 📌 中身の下端 + 9（注記の折り返し行数で伸縮）
      const noteLines = panelNoteLines(item, ctx).length;
      return noteLines > 0 ? 82 + NOTE_LINE_H * (noteLines - 1) : 60;
    }
    case "gauge":
      // 📌 中身の下端 + 8
      return GAUGE_BODY_TOP + (item.gauge ? gaugeBodyH(item.gauge) : GAUGE_BODY_H) + 8;
    case "ladder":
      // 📌 中身の下端 + 8
      return LADDER_BODY_TOP + ladderBodyH(item.ladder?.steps.length ?? 0) + 8;
  }
}

export interface PanelLayout {
  // 📋 各項目の開始 Y 座標
  ys: number[];
  // 📋 各項目の中身の下端（絶対 Y）
  bottoms: number[];
  // 📋 最終項目の中身の下端（絶対 Y。項目が無ければ PANEL_TOP）
  bottom: number;
}

// 📋 パネル項目の配置を計算する（先頭は PANEL_TOP、以後は前項目の
// スロット高さで積み上げる）
export function panelLayout(items: ReportPanelItem[], ctx: SKRSContext2D = measureCtx()): PanelLayout {
  const ys: number[] = [];
  const bottoms: number[] = [];
  let y = PANEL_TOP;
  for (const item of items) {
    ys.push(y);
    bottoms.push(y + panelItemContentBottom(item, ctx));
    y += panelItemHeight(item, ctx);
  }
  return { ys, bottoms, bottom: bottoms[bottoms.length - 1] ?? PANEL_TOP };
}

// 📋 パネル項目の開始 Y 座標列（panelLayout の Y だけが要る場合）
export function panelYsFor(items: ReportPanelItem[], ctx: SKRSContext2D = measureCtx()): number[] {
  return panelLayout(items, ctx).ys;
}

// 📐 パネル全体を全国概観図の上端（OVERVIEW_Y）までに必ず収める
// ための開始 Y の調整（純粋関数）。配置モデル（panelLayout）の
// 下端が OVERVIEW_Y を超える場合に、(1) パネル全体を上へずらし
// （先頭の余白 PANEL_TOP を最小 PANEL_MIN_TOP まで使う）、
// (2) それでも収まらなければ項目間の余白だけを一律の比率で
// 圧縮する（項目の中身の高さには触れない）。項目を落とす判断
// は種別側（dropPanelItemsToFit 等）に残し、ここでは「描いた
// 項目が概観図の下に隠れる」ことだけを全種別で防ぐ。
// 📌 背景: 収まりの強制が種別ごとの任意呼び出しだった頃、
// EEW（第N報の注記）と交通量異常（観測時刻）が概観図に最大
// 9px 上書きされていた（2026-12-09 の利用者目視）
export const PANEL_MIN_TOP = 8;
// 📐 圧縮時の項目間の最小余白
const PANEL_MIN_GAP = 2;
// 📐 調整の目標: 最終項目の下端は概観図の上端からこの分だけ
// 手前で止める。下端が上端と一致すると、後から描かれる
// 概観図の枠に最終項目の末端（ゲージの下端など）が触れて
// 切れたように見えるため
const PANEL_FIT_CLEARANCE = 6;

export function fitPanelYs(
  items: ReportPanelItem[],
  ctx: SKRSContext2D = measureCtx(),
): number[] {
  const limit = OVERVIEW_Y - PANEL_FIT_CLEARANCE;
  const layout = panelLayout(items, ctx);
  const ys = [...layout.ys];
  if (items.length === 0 || layout.bottom <= limit) return ys;
  // (1) 全体を上へずらす
  const shift = Math.min(layout.bottom - limit, ys[0] - PANEL_MIN_TOP);
  if (shift > 0) {
    for (let i = 0; i < ys.length; i++) ys[i] -= shift;
    if (layout.bottom - shift <= limit) return ys;
  }
  // (2) 項目間の余白を一律に圧縮する
  const contentH = items.map((item, i) => layout.bottoms[i] - layout.ys[i]);
  const gaps: number[] = [];
  for (let i = 0; i + 1 < items.length; i++) {
    gaps.push(layout.ys[i + 1] - layout.bottoms[i]);
  }
  const gapSum = gaps.reduce((s, g) => s + g, 0);
  const contentSum = contentH.reduce((s, h) => s + h, 0);
  const avail = limit - PANEL_MIN_TOP;
  let f = 0;
  if (gapSum > 0) {
    f = Math.max(0, Math.min(1, (avail - contentSum - PANEL_MIN_GAP * gaps.length) / gapSum));
  }
  const out: number[] = [];
  let y = PANEL_MIN_TOP;
  for (let i = 0; i < items.length; i++) {
    out.push(y);
    y += contentH[i];
    if (i < gaps.length) y += Math.max(PANEL_MIN_GAP, Math.floor(gaps[i] * f));
  }
  return out;
}

// 📐 fitPanelYs で調整した後の最終項目の下端（純粋関数）。
// 種別側が「ゲージを入れるとあふれる場合は文字表示へ倒す」等の
// 判断をするときは、生の配置（panelLayout）の下端ではなく
// こちらを見ること（組み立て側の調整で吸収できるあふれを、
// 種別側が先回りして情報を落とさないため）
export function fittedPanelBottom(
  items: ReportPanelItem[],
  ctx: SKRSContext2D = measureCtx(),
): number {
  if (items.length === 0) return PANEL_TOP;
  const ys = fitPanelYs(items, ctx);
  const last = items.length - 1;
  return ys[last] + panelItemContentBottom(items[last], ctx);
}

/**
 * 📐 パネル項目が全国概観図（OVERVIEW_Y）の上端までに収まるよう、
 * あふれる場合は「落としてよい」項目を後ろ（情報価値が低い側）
 * から順に落とす汎用の安全弁。収まるかの判定は組み立て側の
 * 調整後（fittedPanelBottom）で見る: ずらし・余白圧縮で収まる
 * あふれでは項目を落とさず、本当に収まらない場合だけ落とす。
 * 地震の fitPanelItems（quake-map.ts）は種別固有の優先順位を
 * 持つため別に残し、こちらは項目の並び順（後ろほど落とし
 * やすい）だけに依存する種別向け。
 */
export function dropPanelItemsToFit(
  items: ReportPanelItem[],
  droppable: (item: ReportPanelItem) => boolean,
): ReportPanelItem[] {
  let result = items;
  while (fittedPanelBottom(result) > OVERVIEW_Y) {
    let idx = -1;
    for (let i = result.length - 1; i >= 0; i--) {
      if (droppable(result[i])) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return result;
    result = result.filter((_, i) => i !== idx);
  }
  return result;
}

// ------------------------------------------
// 🗾 地域ごとの描画
// ------------------------------------------
export interface MapRegion {
  x: number;
  y: number;
  w: number;
  h: number;
  view: MapView;
  label?: string;
  points: MapPoint[];
  hypo: { lat: number; lon: number } | null;
  // 📍 震源マーカーの形（任意。既定は × 印）
  hypoMarker?: HypoMarkerKind;
  // 📝 震源マーカーのラベル（任意。既定は「震源」）
  hypoLabel?: string;
  // 📝 震源ラベルが震源マーカー自体に被らないようにする（任意）
  hypoLabelAvoidsMarker?: boolean;
  // 🚫 ラベルを置かない範囲（緯度経度の多角形列。任意）
  labelAvoidPolygons?: { lat: number; lon: number }[][];
}

export interface DrawRegionOptions {
  labelMode: "plan" | "choose";
  // 海底地形の陰影を下地に重ねるか（任意。海が主役の地図だけが
  // 有効化する。津波・地震のビルダーが assembleReportMap 経由で渡す）
  seafloor?: boolean;
  // 🌋 海溝線を下地に重ねるか（任意。海が主役の地図だけが
  // 有効化する。assembleReportMap 経由で渡す）
  trenches?: boolean;
  underlay?: (ctx: SKRSContext2D, toPx: (lat: number, lon: number) => { x: number; y: number }) => void;
  // 🗺️ 細分区域の塗り（任意。下地の上、マーカーの下に描く）
  regionFill?: RegionFillSpec | null;
  // 🏙️ 市区町村境界の下敷き（任意。市区町村ポリゴンを塗る地図
  // が、塗りの対象以外の市区町村の境界も薄く引くために渡す）
  municipalityBoundaries?: MunicipalityPolygonsMaster["municipalities"] | null;
}

// 📝 区域ポリゴンの出典クレジット（EEW 細分区域ポリゴンの
// 既定）。区域を塗った場合だけクレジットへ追記する。
// 📌 地図フッターはライセンスで必須の出典を短い名前だけで示す
// 家族ルール（2026-12-02 決定、COMMON-SPEC §7）のため、ここも
// 短名だけにする。正式な帰属表示（『気象庁防災情報発表区域
// データセット』Geoshape リポジトリ、国立情報学研究所作成、
// CC BY 4.0 等）は CREDITS.md が正
export const EEW_REGION_CREDIT_SUFFIX = "／区域：NII Geoshape";

// 🗺️ 細分区域の塗りの指定（区域ポリゴンと区域名→震度の対応）
export interface RegionFillSpec {
  // 📦 区域名 → 区域ポリゴン
  regions: RegionPolygons;
  // 📌 塗る区域名 → 震度
  scaleByName: ReadonlyMap<string, number>;
  // 🎨 区域名 → 塗り色の上書き（任意。震度以外の深刻度で塗る
  // 種別向け。無い区域は震度色で塗る）
  colorByName?: ReadonlyMap<string, string>;
  // 📝 区域ポリゴンの出典クレジットの追記分（任意。一次細分区域
  // ポリゴン・市区町村ポリゴンなど EEW 細分区域以外の出典で
  // 塗る場合に、その出典の表記へ差し替える。未指定なら
  // EEW_REGION_CREDIT_SUFFIX）
  creditSuffix?: string;
  // 🗺️ 塗り形状の差し替え（任意。区域名→市区町村ポリゴンの
  // リング列。region-geometry が組み立てる。区域ポリゴンは
  // 海岸線の一般化が粗いため、形状だけを差し替える）
  geometryByName?: ReadonlyMap<string, [number, number][][]> | null;
}

// 📍 マーカーの重なり回避（描画位置のみをずらす）
function separateMarkers(items: { point: MapPoint; x: number; y: number }[]): { point: MapPoint; x: number; y: number }[] {
  const sorted = [...items].sort((a, b) => b.point.rank - a.point.rank);
  const placed: { point: MapPoint; x: number; y: number }[] = [];
  const overlaps = (x: number, y: number, r: number): boolean =>
    placed.some((p) => Math.hypot(p.x - x, p.y - y) < (p.point.radius + r) * 0.55);
  for (const item of sorted) {
    let { x, y } = item;
    if (overlaps(x, y, item.point.radius)) {
      let found = false;
      for (const d of [8, 12, 14]) {
        for (let i = 0; i < 8 && !found; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const nx = item.x + Math.cos(ang) * d;
          const ny = item.y + Math.sin(ang) * d;
          if (!overlaps(nx, ny, item.point.radius)) {
            x = nx;
            y = ny;
            found = true;
          }
        }
        if (found) break;
      }
    }
    placed.push({ point: item.point, x, y });
  }
  return placed;
}

// 🌋 火山マーカー (drawVolcanoMark, s=13) の実描画範囲 (地域内の
// 相対座標)。白い下地は s*1.3 倍で描かれるため、その外形で取る:
// 横 ±17px、縦は頂点 -0.9 倍〜底辺 +0.7 倍で -16〜+12px
export function volcanoMarkRect(x: number, y: number): LabelRect {
  return { x: x - 17, y: y - 16, w: 34, h: 28 };
}

// 🚫 ラベル配置で火山マーカーを避けるための障害物矩形。実描画
// 範囲に 6px の間隔を足したもの。これを障害物に加えると、
// ラベルはマーカーに触れない候補だけから選ばれる
export function volcanoMarkBlockRect(x: number, y: number): LabelRect {
  const r = volcanoMarkRect(x, y);
  return { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 };
}

// 🚫 緯度経度の多角形をビューへ投影した外接矩形 (地域内の相対
// 座標)。頂点が1つも無ければ null
export function polygonBlockRect(
  view: MapView,
  polygon: { lat: number; lon: number }[],
): LabelRect | null {
  if (polygon.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of polygon) {
    const { x, y } = projectInView(view, p.lat, p.lon);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

// 🏙️ 市区町村境界の下敷きの線（下地の単位境界線と同じ色系で、
// 塗りの下に敷いても主張しない控えめな値にする）
export const MUNICIPALITY_BOUNDARY_STROKE = "rgba(133,122,110,0.5)";
export const MUNICIPALITY_BOUNDARY_WIDTH = 1;

/**
 * 🏙️ 表示範囲内の全市区町村の境界線を、塗りの下に薄く引く。
 * 市区町村ポリゴンを塗る地図（停電・避難・土砂）では、従来は
 * 対象の市区町村の塗りしか無く、それ以外の陸地は境界が無く一枚
 * に見えた。データは塗りと同じ市区町村ポリゴンマスター
 * （N03-2024）をそのまま使い、外接矩形が表示範囲と重なる市区
 * 町村だけを描く（呼び出し側で地域矩形にクリップされる）。
 * 📌 二重描きの回避: 下地（street-map）は表示幅が
 * ACCURATE_UNIT_STROKE_MAX_SPAN（4度）以下のときに高精度の単位
 * 境界線を既に引いているため、その範囲では引かない。単位境界線
 * が無くなる広い範囲（都道府県規模など）だけを本関数が担う。
 * 戻り値は実際に描いた市区町村数（クレジット追記と検証用）。
 */
export function drawMunicipalityBoundaryUnderlay(
  ctx: SKRSContext2D,
  view: MapView,
  ox: number,
  oy: number,
  w: number,
  h: number,
  polygons: MunicipalityPolygonsMaster["municipalities"] | null,
): number {
  if (!polygons) return 0;
  const minLon = worldXToLon(view.left, view.zoom);
  const maxLon = worldXToLon(view.left + w, view.zoom);
  // 📐 狭い範囲では下地が単位境界線を引いている（二重描き回避）
  if (maxLon - minLon <= ACCURATE_UNIT_STROKE_MAX_SPAN) return 0;
  const maxLat = worldYToLat(view.top, view.zoom);
  const minLat = worldYToLat(view.top + h, view.zoom);
  ctx.save();
  ctx.strokeStyle = MUNICIPALITY_BOUNDARY_STROKE;
  ctx.lineWidth = MUNICIPALITY_BOUNDARY_WIDTH;
  ctx.beginPath();
  let drawn = 0;
  for (const entry of Object.values(polygons)) {
    if (!entry || !Array.isArray(entry.polygons) || entry.polygons.length === 0) continue;
    const bbox = regionPolygonsBbox(entry.polygons);
    if (!bbox) continue;
    if (bbox.lonMax < minLon || bbox.lonMin > maxLon || bbox.latMax < minLat || bbox.latMin > maxLat) continue;
    drawn++;
    for (const polygon of entry.polygons) {
      for (const ring of polygon) {
        ring.forEach(([lon, lat], i) => {
          const p = projectInView(view, lat, lon);
          if (i === 0) ctx.moveTo(ox + p.x, oy + p.y);
          else ctx.lineTo(ox + p.x, oy + p.y);
        });
        ctx.closePath();
      }
    }
  }
  ctx.stroke();
  ctx.restore();
  return drawn;
}

// 📌 戻り値: filled=この地域で実際に描いた区域塗りの件数
// （クレジットへの区域出典の追記要否に使う）、sources=この地域の
// 下地で実際に描いた境界データの出典名（クレジット用）、
// boundaries=市区町村境界の下敷きを描いた市区町村数
async function drawRegion(
  ctx: SKRSContext2D,
  region: MapRegion,
  opts: DrawRegionOptions,
): Promise<{ filled: number; sources: string[]; boundaries: number }> {
  ctx.save();
  ctx.beginPath();
  ctx.rect(region.x, region.y, region.w, region.h);
  ctx.clip();
  const baseSources = drawBase(ctx, region.view, region.x, region.y, region.w, region.h, opts.seafloor ?? false, opts.trenches ?? false);
  if (opts.underlay) {
    opts.underlay(ctx, (lat, lon) => {
      const p = projectInView(region.view, lat, lon);
      return { x: region.x + p.x, y: region.y + p.y };
    });
  }
  // 🏙️ 市区町村境界の下敷きは塗りより下に敷く
  const boundaryCount = opts.municipalityBoundaries
    ? drawMunicipalityBoundaryUnderlay(
        ctx,
        region.view,
        region.x,
        region.y,
        region.w,
        region.h,
        opts.municipalityBoundaries,
      )
    : 0;
  // 🗺️ 区域の塗りは下地の上、マーカーより下に描く
  let filledCount = 0;
  if (opts.regionFill && opts.regionFill.scaleByName.size > 0) {
    filledCount = drawRegionFill(
      ctx,
      region.view,
      region.x,
      region.y,
      region.w,
      region.h,
      opts.regionFill.regions,
      opts.regionFill.scaleByName,
      opts.regionFill.colorByName,
      opts.regionFill.geometryByName,
    );
  }
  const inRegion = (x: number, y: number, margin: number): boolean =>
    x >= -margin && y >= -margin && x <= region.w + margin && y <= region.h + margin;
  const items: { point: MapPoint; x: number; y: number }[] = [];
  for (const p of region.points) {
    const pos = projectInView(region.view, p.lat, p.lon);
    if (inRegion(pos.x, pos.y, p.radius)) items.push({ point: p, x: pos.x, y: pos.y });
  }
  const placed = separateMarkers(items);
  for (const m of [...placed].sort((a, b) => a.point.rank - b.point.rank)) {
    const cx = region.x + m.x;
    const cy = region.y + m.y;
    ctx.beginPath();
    ctx.arc(cx, cy, m.point.radius, 0, Math.PI * 2);
    ctx.fillStyle = m.point.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    if (m.point.markerLabel) {
      ctx.font = `bold ${m.point.radius >= 15 ? 15 : 12}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = m.point.darkLabel ? "#212121" : "#ffffff";
      ctx.fillText(m.point.markerLabel, cx, cy + 1);
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";
    }
  }
  // 📍 震源位置のマーカー（既定は × 印。火山は三角形、台風は ◎ で描き分け、
  // ラベルも「震源」ではなく火山名にする）
  let hypoPos: { x: number; y: number } | null = null;
  if (region.hypo) {
    const pos = projectInView(region.view, region.hypo.lat, region.hypo.lon);
    if (inRegion(pos.x, pos.y, 20)) {
      hypoPos = pos;
      if (region.hypoMarker === "triangle") {
        drawVolcanoMark(ctx, region.x + pos.x, region.y + pos.y, 13);
      } else if (region.hypoMarker === "typhoon") {
        drawTyphoonMark(ctx, region.x + pos.x, region.y + pos.y, 13);
      } else {
        drawHypocenterMark(ctx, region.x + pos.x, region.y + pos.y, 13);
      }
    }
  }
  // 📝 ラベル（最上位の点と震源位置）
  const jobs: PointLabelJob[] = [];
  const top = [...placed].sort((a, b) => b.point.rank - a.point.rank)[0];
  if (top) jobs.push({ x: top.x, y: top.y, r: top.point.radius, text: top.point.name });
  if (hypoPos) {
    jobs.push({ x: hypoPos.x, y: hypoPos.y, r: 10, text: region.hypoLabel ?? "震源", isHypo: true });
  }
  // 📝 マーカー脇の詳細ラベル（labelText を持つ点。優先度の高い
  // 点から計画し、名前・震源ラベルと同じ配置規則で置く）
  const detailJobs = placed
    .filter((m) => typeof m.point.labelText === "string" && m.point.labelText !== "")
    .sort((a, b) => b.point.rank - a.point.rank);
  for (const m of detailJobs) {
    jobs.push({
      x: m.x,
      y: m.y,
      r: m.point.radius,
      text: m.point.labelText!,
      dropIfBlocked: m.point.labelDropIfBlocked ?? false,
    });
  }
  if (jobs.length > 0) {
    const hardRects: LabelRect[] = placed.map((m) => ({
      x: m.x - m.point.radius,
      y: m.y - m.point.radius,
      w: m.point.radius * 2,
      h: m.point.radius * 2,
    }));
    // 🌋 火山マーカー自体も障害物にする (任意指定)。▲ は塗り
    // つぶしで、ラベルの第一候補 (右隣) がマーカーの大部分を
    // 覆ってしまうため (震源の × は線画なので対象外)
    if (region.hypoLabelAvoidsMarker && hypoPos) {
      hardRects.push(volcanoMarkBlockRect(hypoPos.x, hypoPos.y));
    }
    // 🚫 避ける範囲 (噴煙ウェッジ等) の外接矩形も障害物にする。
    // 地域の半分を超える大きな矩形はラベル置き場を奪いすぎる
    // ため加えない
    for (const polygon of region.labelAvoidPolygons ?? []) {
      const block = polygonBlockRect(region.view, polygon);
      if (block && block.w * block.h <= region.w * region.h * 0.5) hardRects.push(block);
    }
    const labels = planPointLabels(ctx, jobs, region.w, region.h, hardRects, opts.labelMode);
    for (const label of labels) drawLabelRect(ctx, label, region.x, region.y);
  }
  ctx.restore();
  if (region.label) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(region.x, region.y, region.w, region.h);
    ctx.font = `14px ${FONT}`;
    const tw = Math.ceil(ctx.measureText(region.label).width) + 12;
    ctx.fillStyle = "rgba(4,10,16,0.78)";
    ctx.fillRect(region.x, region.y, tw, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(region.label, region.x + 6, region.y + 16);
  }
  return { filled: filledCount, sources: baseSources, boundaries: boundaryCount };
}

// 📍 震源の × 印を描く（白の下地＋赤の本線）。s は半辺の長さ、
// 線幅は大きさに比例させる（s=13 で従来の 6 / 3.5 と一致）
export function drawHypocenterMark(ctx: SKRSContext2D, cx: number, cy: number, s: number): void {
  for (const [color, width] of [
    ["#ffffff", s * 0.46],
    ["#d32f2f", s * 0.27],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(cx - s, cy - s);
    ctx.lineTo(cx + s, cy + s);
    ctx.moveTo(cx + s, cy - s);
    ctx.lineTo(cx - s, cy + s);
    ctx.stroke();
  }
}

// 🌋 火山の ▲ 印を描く（白の下地＋オレンジ赤の塗り）。
// 震源の × 印と形で区別し、火口位置を示す。s は三角形の半幅、
// 高さは 1.6s（頂点が上）。概観図では小さい s で呼ばれる
export function drawVolcanoMark(ctx: SKRSContext2D, cx: number, cy: number, s: number): void {
  const triangle = (half: number): void => {
    ctx.beginPath();
    ctx.moveTo(cx, cy - half * 0.9);
    ctx.lineTo(cx + half, cy + half * 0.7);
    ctx.lineTo(cx - half, cy + half * 0.7);
    ctx.closePath();
  };
  // 📌 白の下地（少し大きく塗って縁取りにする）
  triangle(s * 1.3);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  // 📌 本体は噴火を思わせるオレンジ赤の塗り
  triangle(s);
  ctx.fillStyle = "#e64a19";
  ctx.fill();
}

// 🌀 台風の ◎ 印を描く（白の縁取り＋青緑の二重円）。震源の × 印・
// 火山の ▲ と形で区別し、中心位置を示す。s は外円の半径。
// 概観図では小さい s で呼ばれる
export function drawTyphoonMark(ctx: SKRSContext2D, cx: number, cy: number, s: number): void {
  const circle = (r: number, color: string): void => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  // 📌 白の縁取り（下地）→ 青緑の外円 → 白の内円 → 青緑の中心
  circle(s * 1.3, "#ffffff");
  circle(s, "#00838f");
  circle(s * 0.55, "#ffffff");
  circle(s * 0.27, "#00838f");
}

// 🗺️ 全国概観図に描く線群の指定（河川線など）。概観図は通常、
// 描画点（小さい丸）と震源マーカーしか描かないため、点を持たない
// 種別（河川・ダム・洪水予報は河川線が地理アンカー）は概観図に
// 何も出なかった。対象の線を概観図にもなぞり、全国との位置関係
// の中でも対象が見えるようにするための指定（判断記録: 全種別の
// 画像生成の見直しの判断反映）
export interface OverviewLineSpec {
  // 🗺️ 線群（各線は緯度経度の列）
  lines: { lat: number; lon: number }[][];
  // 🎨 線色（メイン図の下地と同じ色）
  color: string;
}

export interface OverviewPlan {
  // 🗾 概観図のビュー
  view: MapView;
  // 📌 広域ビューへ切り替えたかどうか
  wide: boolean;
  // 📍 描くべき震源（経度は日付変更線を跨ぐ場合に日本の中心へ
  // 寄せて正規化済み）。無ければ null
  hypo: { lat: number; lon: number } | null;
}

// 📐 概観図の標準ビュー（日本全域、原点は自由）。
// 📌 旧方式は日本範囲の中心をズーム4で置いていたが、メルカトル
// の高さ方向は日本範囲（緯度24–46）で約309pxあり、枠の高さ
// 216pxを超えて北海道北部（約42.4度以北）が構造的に切れて
// いた（2026-12-09 の利用者目視: 上川・日高の警報図）。日本
// 範囲に余白を取って収まる最大ズームを選ぶ方式に改める
// （実質ズーム3で全域が収まる）
function standardOverviewView(): MapView {
  const margin = 8;
  for (let z = OVERVIEW_ZOOM; z >= 0; z--) {
    const w = lonToWorldX(JAPAN_EXTENT.lonMax, z) - lonToWorldX(JAPAN_EXTENT.lonMin, z);
    const h = latToWorldY(JAPAN_EXTENT.latMin, z) - latToWorldY(JAPAN_EXTENT.latMax, z);
    if (w > OVERVIEW_W - margin * 2 || h > OVERVIEW_H - margin * 2) continue;
    const cx = (lonToWorldX(JAPAN_EXTENT.lonMin, z) + lonToWorldX(JAPAN_EXTENT.lonMax, z)) / 2;
    const cy = (latToWorldY(JAPAN_EXTENT.latMin, z) + latToWorldY(JAPAN_EXTENT.latMax, z)) / 2;
    return { zoom: z, left: cx - OVERVIEW_W / 2, top: cy - OVERVIEW_H / 2 };
  }
  const center = {
    lat: (JAPAN_EXTENT.latMin + JAPAN_EXTENT.latMax) / 2,
    lon: (JAPAN_EXTENT.lonMin + JAPAN_EXTENT.lonMax) / 2,
  };
  return {
    zoom: 0,
    left: lonToWorldX(center.lon, 0) - OVERVIEW_W / 2,
    top: latToWorldY(center.lat, 0) - OVERVIEW_H / 2,
  };
}

/**
 * 📌 全国概観図のビューを決める（純粋関数）。
 * 震源が日本範囲の内側なら標準ビュー（震源もそのまま描く。
 * 標準ビューは日本全域が必ず収まる画角のため、範囲内の震源は
 * 必ず枠内に出る）。範囲外（国外地震）なら、日本全域と震源の
 * 両方が収まる広域ビューへ切り替える: 日本の中心経度へ寄せて
 * 震源経度を正規化し（日付変更線の短い側で結ぶ）、両者を含む
 * 範囲が概観図に収まる最大ズームを選ぶ（Issue #30: 概観図でも
 * 震源の位置が日本との関係で分かるようにする）。
 */
export function overviewViewFor(hypo: { lat: number; lon: number } | null): OverviewPlan {
  const standard = standardOverviewView();
  if (!hypo) return { view: standard, wide: false, hypo: null };
  if (
    hypo.lat >= JAPAN_EXTENT.latMin &&
    hypo.lat <= JAPAN_EXTENT.latMax &&
    hypo.lon >= JAPAN_EXTENT.lonMin &&
    hypo.lon <= JAPAN_EXTENT.lonMax
  ) {
    return { view: standard, wide: false, hypo };
  }
  const centerLon = (JAPAN_EXTENT.lonMin + JAPAN_EXTENT.lonMax) / 2;
  let lon = hypo.lon;
  while (lon - centerLon > 180) lon -= 360;
  while (lon - centerLon < -180) lon += 360;
  const latMin = Math.min(JAPAN_EXTENT.latMin, hypo.lat);
  const latMax = Math.max(JAPAN_EXTENT.latMax, hypo.lat);
  const lonMin = Math.min(JAPAN_EXTENT.lonMin, lon);
  const lonMax = Math.max(JAPAN_EXTENT.lonMax, lon);
  const margin = 8;
  for (let z = OVERVIEW_ZOOM; z >= 0; z--) {
    const w = lonToWorldX(lonMax, z) - lonToWorldX(lonMin, z);
    const h = latToWorldY(latMin, z) - latToWorldY(latMax, z);
    if (w > OVERVIEW_W - margin * 2 || h > OVERVIEW_H - margin * 2) continue;
    const cx = (lonToWorldX(lonMin, z) + lonToWorldX(lonMax, z)) / 2;
    const cy = (latToWorldY(latMin, z) + latToWorldY(latMax, z)) / 2;
    return {
      view: { zoom: z, left: cx - OVERVIEW_W / 2, top: cy - OVERVIEW_H / 2 },
      wide: true,
      hypo: { lat: hypo.lat, lon },
    };
  }
  // 📌 ズーム0でも収まらない場合は最も広いビューで返す
  return { view: standard, wide: true, hypo: { lat: hypo.lat, lon } };
}

// 🗾 全国概観図を描く。震源が枠内ならマーカーも描き、枠外なら
// 日本と震源の両方が入る広域ビューへ切り替える（Issue #30）。
// マーカーの形はメイン図と揃える（火山は三角形、台風は ◎）。
// 線群の指定（overviewLines）があれば、点・マーカーに先立って
// 対象の線（河川線など）もなぞる
async function drawOverview(
  ctx: SKRSContext2D,
  points: MapPoint[],
  hypo: { lat: number; lon: number } | null,
  hypoMarker: HypoMarkerKind = "cross",
  overviewLines: OverviewLineSpec | null = null,
  overviewDraw: AssembleReportMapOptions["overviewDraw"] = undefined,
  seafloor = false,
  trenches = false,
): Promise<void> {
  // 🌏 自前描画の指定があれば、通常の概観図の代わりにそちらを
  // 描く（枠線だけ共通。クレジットは描画側が担う）
  if (overviewDraw) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H);
    ctx.clip();
    overviewDraw(ctx, { x: OVERVIEW_X, y: OVERVIEW_Y, w: OVERVIEW_W, h: OVERVIEW_H }, hypo);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H);
    return;
  }
  const plan = overviewViewFor(hypo);
  const view = plan.view;
  ctx.save();
  ctx.beginPath();
  ctx.rect(OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H);
  ctx.clip();
  const sources = drawBase(ctx, view, OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H, seafloor, trenches);
  // 🗺️ 対象の線（河川線など）は点・マーカーより先に引く。
  // 枠外へ出る部分はクリップで切り落とされる
  if (overviewLines && overviewLines.lines.length > 0) {
    ctx.strokeStyle = overviewLines.color;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const line of overviewLines.lines) {
      line.forEach((c, i) => {
        const pos = projectInView(view, c.lat, c.lon);
        if (i === 0) ctx.moveTo(OVERVIEW_X + pos.x, OVERVIEW_Y + pos.y);
        else ctx.lineTo(OVERVIEW_X + pos.x, OVERVIEW_Y + pos.y);
      });
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const p of points) {
    const pos = projectInView(view, p.lat, p.lon);
    if (pos.x < 0 || pos.y < 0 || pos.x > OVERVIEW_W || pos.y > OVERVIEW_H) continue;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(OVERVIEW_X + pos.x, OVERVIEW_Y + pos.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (plan.hypo) {
    const pos = projectInView(view, plan.hypo.lat, plan.hypo.lon);
    if (pos.x >= 0 && pos.y >= 0 && pos.x <= OVERVIEW_W && pos.y <= OVERVIEW_H) {
      if (hypoMarker === "triangle") {
        drawVolcanoMark(ctx, OVERVIEW_X + pos.x, OVERVIEW_Y + pos.y, 6);
      } else if (hypoMarker === "typhoon") {
        drawTyphoonMark(ctx, OVERVIEW_X + pos.x, OVERVIEW_Y + pos.y, 6);
      } else {
        drawHypocenterMark(ctx, OVERVIEW_X + pos.x, OVERVIEW_Y + pos.y, 6);
      }
    }
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 1;
  ctx.strokeRect(OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H);
  // 📝 クレジットは下地の上に直接描くと読みにくいため、
  // 背後にヘッダーと同じ半透明の濃色パネルを敷く（Issue #34）。
  // 📌 家族のクレジット方式（COMMON-SPEC §7）に従い、実際に
  // 描いたライセンス必須の出典だけを出す。何も描かれていない
  // 場合（Natural Earth のみ）は出典行自体を出さない
  if (sources.length > 0) {
    const overviewCredit = `出典：${sources.join("・")}`;
    ctx.font = `11px ${FONT}`;
    const creditTextW = ctx.measureText(overviewCredit).width;
    drawOverviewCreditPanel(ctx, creditTextW);
    ctx.fillStyle = "#dfe9f5";
    // 📐 文字はパネルの左端＋内側余白から左寄せで描く。右寄せで
    // パネルの右端に揃えると余白が左側へ全て寄り、最後の文字が
    // パネルの右端（角丸）に重なってはみ出して見えるため
    ctx.textAlign = "left";
    const creditPos = overviewCreditTextPos(
      creditTextW,
      OVERVIEW_X + OVERVIEW_W - 6,
      OVERVIEW_Y + OVERVIEW_H,
    );
    ctx.fillText(overviewCredit, creditPos.x, creditPos.baselineY);
  }
}

// ------------------------------------------
// 🗾 レポート形式マップの組み立て（メイン入口）
// ------------------------------------------
// 📐 凡例ボックスの高さ
const LEGEND_H = 26;

/**
 * 📐 凡例ボックスの上端 Y を返す（純粋関数）。
 * 差し込み図が無い場合は地図左下（MAP_H-40）。差し込み図がある
 * 場合は、その上に INSET_MARGIN の余白を空けて逃がす（左下固定
 * のままだと凡例が差し込み図の上に描かれてしまうため。Issue #15）。
 * insetCount は積み重なる差し込み図の段数（0〜2）。
 */
export function legendTopFor(insetCount: number, mapH: number = MAP_H): number {
  if (insetCount <= 0) return mapH - 40;
  const topInsetY = mapH - INSET_MARGIN - insetCount * INSET_H - (insetCount - 1) * INSET_MARGIN;
  return topInsetY - INSET_MARGIN - LEGEND_H;
}

// 🎨 ヘッダーバックパネルの色。左下の凡例（0.72）より少し薄いのは、
// パネルの面積が大きく、下の地図を残すため（Issue #8、DESIGN.md §8）
const HEADER_PANEL_BG = "rgba(4,10,16,0.62)";
// 📐 ヘッダーバックパネルの配置（ヘッダー文字は x=24 始まり）
const HEADER_PANEL_X = 12;
const HEADER_PANEL_Y = 10;
// 📐 パネルの高さ。タイトル（ベースライン 42）と発行時刻（同 68）の
// 2 行を上下の余白つきで覆う固定値
const HEADER_PANEL_H = 74;
// 📐 パネル内側の左右の余白（文字の左右に取る）
const HEADER_PANEL_PAD_X = 12;

/**
 * 📐 ヘッダーバックパネルの矩形を返す（純粋関数）。
 * 幅はタイトル行の実描画幅と発行時刻の実測幅の広い方に合わせ、
 * 文字の左右に HEADER_PANEL_PAD_X の余白を取る。
 */
export function headerPanelRect(
  titleLineW: number,
  issueTimeW: number,
): { x: number; y: number; w: number; h: number } {
  const contentW = Math.max(titleLineW, issueTimeW);
  return {
    x: HEADER_PANEL_X,
    y: HEADER_PANEL_Y,
    w: contentW + HEADER_PANEL_PAD_X * 2,
    h: HEADER_PANEL_H,
  };
}

// ------------------------------------------
// 📝 クレジットの背景（帯・パネル）
// ------------------------------------------
// 📌 クレジットは下地の上に直接描くと、陸地などの busy な
// 下地の上で読みにくくなる。ヘッダーと同じ半透明の濃色
// （HEADER_PANEL_BG）を背後に敷いて可読性を確保する
// （Issue #34、DESIGN.md §8）。クレジットを描く箇所はメイン
// クレジットと概観図クレジットの2か所だけで、どちらもこの
// 節のヘルパーを通す。

// 📐 メインクレジットのフォントサイズと、ベースラインから
// キャンバス下端までの余白（描画側の fillText 位置と揃える）
const CREDIT_FONT_PX = 13;
const CREDIT_BASELINE_BOTTOM = 14;
// 📐 クレジット帯の上余白（文字の上に取る）
const CREDIT_BAND_PAD_TOP = 7;
// 📐 クレジット帯の高さ（= creditBandRect の h）。地図下部に
// 帯を置くビルダーが、メイン図を縮める量の算出に使う
export const CREDIT_BAND_H = CREDIT_BASELINE_BOTTOM + CREDIT_FONT_PX + CREDIT_BAND_PAD_TOP;

/**
 * 📐 メインクレジット帯の矩形を返す（純粋関数）。
 * キャンバス下端に全幅で敷き、クレジット行（ベースライン =
 * canvasH - CREDIT_BASELINE_BOTTOM）を上下の余白つきで覆う。
 */
export function creditBandRect(
  canvasW: number,
  canvasH: number,
): { x: number; y: number; w: number; h: number } {
  return { x: 0, y: canvasH - CREDIT_BAND_H, w: canvasW, h: CREDIT_BAND_H };
}

// 📐 概観図クレジットのフォントサイズと、ベースラインから
// 概観図の下端までの余白（描画側の fillText 位置と揃える）
const OVERVIEW_CREDIT_FONT_PX = 11;
const OVERVIEW_CREDIT_BASELINE_BOTTOM = 6;
// 📐 概観図クレジットパネルの内側の余白
const OVERVIEW_CREDIT_PAD_X = 6;
const OVERVIEW_CREDIT_PAD_TOP = 4;

/**
 * 📐 概観図クレジットのパネル矩形を返す（純粋関数）。
 * パネルは右端（right）と概観図の下端（bottom）を基準に置き、
 * 幅は文字の実測幅へ左右の余白を足したものにする。文字は
 * overviewCreditTextPos の位置（パネルの左端＋余白）から
 * 左寄せで描くため、左右対称の余白で文字を覆う。
 */
export function overviewCreditPanelRect(
  textW: number,
  right: number,
  bottom: number,
): { x: number; y: number; w: number; h: number } {
  const h = OVERVIEW_CREDIT_BASELINE_BOTTOM + OVERVIEW_CREDIT_FONT_PX + OVERVIEW_CREDIT_PAD_TOP;
  const w = Math.ceil(textW) + OVERVIEW_CREDIT_PAD_X * 2;
  return { x: right - w, y: bottom - h, w, h };
}

/**
 * 📐 概観図クレジット文字の描画位置を返す（純粋関数）。
 * パネルの左端に内側余白（OVERVIEW_CREDIT_PAD_X）を足した
 * 位置から左寄せで描く。文字の右端は、パネルの右端から
 * 内側余白以上（実測幅の切り上げ分を含む）内側に収まる。
 */
export function overviewCreditTextPos(
  textW: number,
  right: number,
  bottom: number,
): { x: number; baselineY: number } {
  const panel = overviewCreditPanelRect(textW, right, bottom);
  return {
    x: panel.x + OVERVIEW_CREDIT_PAD_X,
    baselineY: bottom - OVERVIEW_CREDIT_BASELINE_BOTTOM,
  };
}

// 🎨 メインクレジットの帯を描く（クレジット文字の前に呼ぶ）
function drawCreditBand(ctx: SKRSContext2D): void {
  const band = creditBandRect(W, H);
  ctx.fillStyle = HEADER_PANEL_BG;
  ctx.fillRect(band.x, band.y, band.w, band.h);
}

// 🎨 概観図クレジットのパネルを描く（クレジット文字の前に呼ぶ）
function drawOverviewCreditPanel(ctx: SKRSContext2D, textW: number): void {
  const panel = overviewCreditPanelRect(textW, OVERVIEW_X + OVERVIEW_W - 6, OVERVIEW_Y + OVERVIEW_H);
  ctx.fillStyle = HEADER_PANEL_BG;
  ctx.beginPath();
  ctx.roundRect(panel.x, panel.y, panel.w, panel.h, 4);
  ctx.fill();
}

export interface AssembleReportMapOptions {
  // 📝 タイトル（日本語）
  titleMain: string;
  // 📝 タイトル（英語サブ）
  titleSub: string;
  // 🕐 発行時刻の表記
  issueTime: string;
  // 📍 描く点群
  points: MapPoint[];
  // 📍 震源（×印）。無ければ null
  hypo: { lat: number; lon: number } | null;
  // 📍 震源マーカーの形（任意。既定は × 印。火山は三角形、台風は ◎）
  hypoMarker?: HypoMarkerKind;
  // 📝 震源マーカーのラベル（任意。既定は「震源」）
  hypoLabel?: string;
  // 📍 ビュー決定だけに使う座標（任意。区域塗りのみの地図で
  // 塗り範囲へメイン図を寄せるために使う）
  viewCoords?: { lat: number; lon: number }[];
  // 📍 メインビューの原点をタイル境界に吸着させない（任意。台風用）
  freeOrigin?: boolean;
  // 📝 震源ラベルが震源マーカー自体に被らないようにする（任意。火山用）
  hypoLabelAvoidsMarker?: boolean;
  // 🚫 ラベルを置かない範囲（緯度経度の多角形列。任意。火山の
  // 噴煙ウェッジ用）
  labelAvoidPolygons?: { lat: number; lon: number }[][];
  // 📋 パネルの項目
  panelItems: ReportPanelItem[];
  // 📋 パネル項目の開始 Y 座標列
  panelYs: number[];
  // 📝 地図右下のクレジット表記
  credit: string;
  // 📝 ラベルの配置モード
  labelMode: "plan" | "choose";
  // 📝 地図左下の凡例（任意）
  legend?: string;
  // 📍 南西諸島インセットのラベル上書き（任意）
  southwestLabel?: string;
  // 📍 メイン図に収まらなかった点のインセットのラベル上書き（任意）
  overflowLabel?: string;
  // 🗾 下地の上に重ねる描画の工場（任意。地域ごとに呼ばれる）
  underlayFor?: () => (ctx: SKRSContext2D, toPx: (lat: number, lon: number) => { x: number; y: number }) => void;
  // 海底地形の陰影（ETOPO1 由来）を下地の海へ重ねるか（任意）。
  // 海が主役の地図（津波・地震）だけが有効化する。メイン図・
  // 差し込み図・概観図の全ての下地に効く
  seafloorRelief?: boolean;
  // 🌋 海溝線（PB2002 由来）を下地の海へ重ねるか（任意）。
  // 海が主役の地図（津波・地震・EEW・台風・火山・海上系）だけが
  // 有効化する。メイン図・差し込み図・概観図の全ての下地に効く
  trenches?: boolean;
  // 🗺️ 全国概観図に描く線群（任意。河川線など、点を持たない
  // 種別が概観図でも対象を示すために使う）
  overviewLines?: OverviewLineSpec | null;
  // 🌏 概観図の自前描画（任意。通常の概観図の代わりに使う。
  // 世界地図など、行政地図で表せない概観に使う。クレジット表記は
  // 描画側が担う）
  overviewDraw?: (
    ctx: SKRSContext2D,
    rect: { x: number; y: number; w: number; h: number },
    hypo: { lat: number; lon: number } | null,
  ) => void;
  // 🗺️ 細分区域の塗り（任意。実際に塗れた場合だけクレジットへ
  // 区域データの出典を追記する）
  regionFill?: RegionFillSpec | null;
  // 🏙️ 市区町村境界の下敷き（任意。市区町村ポリゴンを塗る地図
  // が渡す。実際に描けた場合だけクレジットへ市区町村ポリゴンの
  // 出典を追記する）
  municipalityBoundaries?: MunicipalityPolygonsMaster["municipalities"] | null;
  // 📊 地図下部の帯（任意。地震の震度別地点数ストリップ用）。
  // 指定がある場合、メイン図の高さは帯＋クレジット帯の分だけ
  // 縮み（地図の内容に帯が被ることはない）、帯はメイン図の
  // 直下・クレジット帯の直上に、地図幅（MAP_W）いっぱいで
  // 描かれる。右パネルと概観図の配置は変わらない
  bottomStrip?: {
    // 📐 帯の高さ（px）
    height: number;
    // 🎨 帯の描画（矩形は x=0・幅 MAP_W・高さ height）
    draw: (ctx: SKRSContext2D, rect: { x: number; y: number; w: number; h: number }) => void;
  } | null;
  // 🕐 現在時刻（任意。テスト用）
  now?: Date;
}

export async function assembleReportMap(opts: AssembleReportMapOptions): Promise<Buffer> {
  const canvas: Canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = FALLBACK_BG;
  ctx.fillRect(0, 0, W, H);

  // 📊 下部の帯がある場合、メイン図は帯＋クレジット帯の分だけ
  // 縮める（帯を指定しない地図の画は従来と完全に同じ）
  const stripH = opts.bottomStrip ? opts.bottomStrip.height : 0;
  const mapH = opts.bottomStrip ? MAP_H - stripH - CREDIT_BAND_H : MAP_H;

  // 🗾 地域構成（メイン図＋差し込み図）の計画は純粋関数へ切り出した
  const regions = planReportRegions(opts.points, opts.hypo, {
    southwestLabel: opts.southwestLabel,
    overflowLabel: opts.overflowLabel,
    hypoMarker: opts.hypoMarker,
    hypoLabel: opts.hypoLabel,
    viewCoords: opts.viewCoords,
    freeOrigin: opts.freeOrigin,
    hypoLabelAvoidsMarker: opts.hypoLabelAvoidsMarker,
    labelAvoidPolygons: opts.labelAvoidPolygons,
    mapH,
  });

  const underlay = opts.underlayFor?.();
  let filledRegions = 0;
  let boundaryRegions = 0;
  // 🗾 クレジットの地図帰属は、全地域（メイン図＋差し込み図）の
  // 下地で実際に描いた境界データの出典の和集合で決める
  const baseSources: string[] = [];
  for (const region of regions) {
    const drawn = await drawRegion(ctx, region, {
      labelMode: opts.labelMode,
      seafloor: opts.seafloorRelief ?? false,
      trenches: opts.trenches ?? false,
      underlay,
      regionFill: opts.regionFill ?? null,
      municipalityBoundaries: opts.municipalityBoundaries ?? null,
    });
    filledRegions += drawn.filled;
    boundaryRegions += drawn.boundaries;
    for (const s of drawn.sources) if (!baseSources.includes(s)) baseSources.push(s);
  }
  // 📝 区域を実際に塗った場合だけ、クレジットへ区域データの出典
  // （表示義務）を追記する。出典は塗りの指定が持つ表記に従う。
  // 市区町村の塗りが無く境界の下敷きだけを描いた場合も、同じ
  // マスターの出典を追記する（塗りの追記と重複させない）
  const creditWithRegions =
    filledRegions > 0
      ? `${opts.credit}${opts.regionFill?.creditSuffix ?? EEW_REGION_CREDIT_SUFFIX}`
      : boundaryRegions > 0
        ? `${opts.credit}${MUNICIPALITY_POLYGON_CREDIT_SUFFIX}`
        : opts.credit;
  const credit = mapCreditForSources(creditWithRegions, baseSources);

  // 📝 タイトルと発行時刻（地図左上）。白文字＋薄い影だけでは明るい
  // 下地（海・陸地）の上で洗い出されるため、背後に半透明の濃色
  // パネルを敷いて可読性を確保する（Issue #8、DESIGN.md §8）
  ctx.font = `bold 28px ${FONT}`;
  const titleMainW = ctx.measureText(opts.titleMain).width;
  ctx.font = `15px ${FONT}`;
  const titleSubW = ctx.measureText(opts.titleSub).width;
  ctx.font = `16px ${FONT}`;
  const issueTimeW = ctx.measureText(opts.issueTime).width;
  // 📐 タイトル行の実描画幅（タイトル実測＋間隔 12＋サブタイトル
  // 実測）。旧方式の titleWidth（呼び出し側の見積り 288/348）は
  // 実測（224〜308）を 40〜68px 上回り、サブタイトルとの間に
  // 不自然な空きができていたため、実測に一本化した（Issue #15）。
  // サブタイトルもタイトル実測幅の直後に描く
  const titleLineW = titleMainW + 12 + titleSubW;
  const headerPanel = headerPanelRect(titleLineW, issueTimeW);
  ctx.fillStyle = HEADER_PANEL_BG;
  ctx.beginPath();
  ctx.roundRect(headerPanel.x, headerPanel.y, headerPanel.w, headerPanel.h, 6);
  ctx.fill();
  // 📝 パネルを敷いたのでヘッダー文字に影は付けない
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 28px ${FONT}`;
  ctx.fillText(opts.titleMain, 24, 42);
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = "#cfe3f5";
  ctx.fillText(opts.titleSub, 24 + titleMainW + 12, 42);
  ctx.fillStyle = "#ffffff";
  ctx.font = `16px ${FONT}`;
  ctx.fillText(opts.issueTime, 24, 68);

  // 📊 地図下部の帯（メイン図の直下・クレジット帯の直上）。
  // クレジット帯より先に描く（帯同士は重ならない）
  if (opts.bottomStrip) {
    opts.bottomStrip.draw(ctx, { x: 0, y: mapH, w: MAP_W, h: stripH });
  }

  // 📝 クレジットの帯（キャンバス下端・全幅）。クレジット文字と
  // 凡例より先に敷く。凡例は自前の濃色背景を持つため、帯の上に
  // 重なっても従来どおり読める（Issue #34）
  drawCreditBand(ctx);

  // 📝 凡例（地図左下）とクレジット（地図右下）
  // 📐 差し込み図がある場合、凡例は差し込み図の上へ逃がす
  const insetCount = regions.length - 1;
  // 📐 クレジットの実測幅。凡例（左寄せ）とクレジット（右寄せ）が
  // 同じ帯で重なる場合は、凡例を1段上へ逃がす（2026-12-09 の
  // 利用者目視: 台風図で凡例とクレジットの文字が中ほどで重なり、
  // 帯の両端も切れて見えた）
  ctx.font = `13px ${FONT}`;
  const creditW = ctx.measureText(credit).width;
  if (opts.legend) {
    ctx.font = `14px ${FONT}`;
    const lw = Math.ceil(ctx.measureText(opts.legend).width) + 16;
    let legendTop = legendTopFor(insetCount, mapH);
    if (16 + lw > MAP_W - 16 - creditW - 8) {
      legendTop -= LEGEND_H + 8;
    }
    ctx.fillStyle = "rgba(4,10,16,0.72)";
    ctx.fillRect(16, legendTop, lw, LEGEND_H);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(opts.legend, 24, legendTop + 18);
  }
  ctx.fillStyle = "#dfe9f5";
  ctx.font = `13px ${FONT}`;
  ctx.textAlign = "right";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 3;
  ctx.fillText(credit, MAP_W - 16, MAP_H - 14);
  ctx.shadowBlur = 0;
  ctx.textAlign = "left";

  // 📋 パネルと概観図
  // 📐 パネルの開始 Y は組み立て側で一律に fitPanelYs を通し、
  // 最終項目が概観図の下へ隠れないことを全種別で保証する
  drawPanel(ctx, opts.panelItems, fitPanelYs(opts.panelItems));
  await drawOverview(ctx, opts.points, opts.hypo, opts.hypoMarker ?? "cross", opts.overviewLines ?? null, opts.overviewDraw, opts.seafloorRelief ?? false, opts.trenches ?? false);

  return canvas.toBuffer("image/png");
}
