// ==========================================
// 🗾 レポート形式マップ描画エンジン
// ==========================================
// 📌 地震・EEW・津波の通知に添付する「レポート形式」の地図画像
// （1280×720）の共通描画エンジン。
// 構成: 左に詳細地図（960×720）、右に黒パネル（320px）へ
// 項目表示、その下に全国概観図を置く。
// 🗾 地図タイルは国土地理院の淡色地図（pale）を使い、取得できない
// 環境では濃紺＋緯線経線のフォールバック背景で描画を継続する。
// 📍 遠方地域（南西諸島・小笠原）は、対象が本土と混在する場合に
// だけ左下へ差し込み図（インセット）を分離する。全て遠方なら分離
// しない。
// ⚠️ マーカーの重なり回避は「描画位置」だけをずらすもので、
// 座標データそのものは一切変更しない（座標の改変は誤情報になる）。

import { createCanvas, loadImage, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { FONT_FAMILY } from "../fonts.js";

// ------------------------------------------
// 🗾 寸法とレイアウト
// ------------------------------------------
// 📌 レポート画像の幅
export const REPORT_W = 1280;
// 📌 レポート画像の高さ
export const REPORT_H = 720;
// 📌 詳細地図の幅
export const MAP_W = 960;
// 📌 詳細地図の高さ
export const MAP_H = 720;
// 📌 右パネルの左端
export const PANEL_X = 960;
// 📌 右パネルの幅
export const PANEL_W = 320;
// 📌 パネルの背景色
export const PANEL_BG = "#0b0f14";
// 📌 アクセント色（パネル左端の帯など）
export const ACCENT = "#f57c00";
// 📌 概観図の左端
export const OVERVIEW_X = PANEL_X + 16;
// 📌 概観図の上端
export const OVERVIEW_Y = 452;
// 📌 概観図の幅
export const OVERVIEW_W = PANEL_W - 32;
// 📌 概観図の高さ
export const OVERVIEW_H = 216;
// 📌 日本全体の範囲（概観図の対象）
export const JAPAN_EXTENT = { minLat: 24, maxLat: 46, minLon: 124, maxLon: 146.5 };

// ------------------------------------------
// 🌐 タイル取得の設定
// ------------------------------------------
const TILE_SIZE = 256;
const TILE_URL_BASE = "https://cyberjapandata.gsi.go.jp/xyz/pale";
const TILE_TIMEOUT_MS = 4000;
const TILE_USER_AGENT = "aegis-bot/0.2 (+https://github.com/aegis-app/aegis-bot)";
const SEA_COLOR = "#bed2ff";
const FALLBACK_BG = "#0d2138";
const GRID_COLOR = "#26436b";
// 📌 1地域あたりのタイル上限（超えたらズームを下げる）
const MAX_TILES_PER_REGION = 24;
// 📌 ズームを下げて再試行する回数
const TILE_ZOOM_FALLBACK_STEPS = 2;
const ZOOM_MIN = 5;
const ZOOM_MAX = 9;

// ------------------------------------------
// 📍 差し込み図（インセット）の設定
// ------------------------------------------
const INSET_W = 330;
const INSET_H = 250;
const INSET_MARGIN = 12;
// 📌 南西諸島とみなす境界（緯度・経度）
const SOUTHWEST = { maxLat: 31.5, maxLon: 132.0 };
// 📌 小笠原・伊豆諸島とみなす境界（緯度・経度）
const OGASAWARA = { maxLat: 33.5, minLon: 139.5 };
const INSET_LABEL_SOUTHWEST = "沖縄・奄美地方";
const INSET_LABEL_OGASAWARA = "小笠原・伊豆諸島";

// ------------------------------------------
// 📍 座標とビューの型
// ------------------------------------------
export interface LatLon {
  // 📍 緯度
  lat: number;
  // 📍 経度
  lon: number;
}

export interface ViewBounds {
  // 📍 南端の緯度
  minLat: number;
  // 📍 北端の緯度
  maxLat: number;
  // 📍 西端の経度
  minLon: number;
  // 📍 東端の経度
  maxLon: number;
}

// 📍 描画対象の点（マーカー）
export interface PlottedPoint extends LatLon {
  // 📍 点の名称（ラベル用）
  name: string;
  // 📌 マーカーの塗り色
  color: string;
  // 📌 マーカーの半径（px）
  radius: number;
  // 📌 優先度（大きいほど後に描き、ラベルを取りやすい）
  rank: number;
  // 📝 マーカー内に描く短い文字列（任意）
  markerText?: string;
  // 📝 横に描くテキストラベル（任意。最上位の点に付ける想定）
  textLabel?: string;
}

// ------------------------------------------
// 🌐 Web メルカトルの射影
// ------------------------------------------
export function lonToWorldX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * 2 ** zoom;
}

export function latToWorldY(lat: number, zoom: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE_SIZE * 2 ** zoom;
}

export function worldXToLon(x: number, zoom: number): number {
  return (x / (TILE_SIZE * 2 ** zoom)) * 360 - 180;
}

export function worldYToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * 2 ** zoom);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

// ------------------------------------------
// 🗾 地図ビュー（中心＋ズーム＋描画サイズ）
// ------------------------------------------
export class MapView {
  constructor(
    // 📍 中心座標
    readonly center: LatLon,
    // 🔢 ズームレベル
    readonly zoom: number,
    // 📌 描画幅（px）
    readonly width: number,
    // 📌 描画高さ（px）
    readonly height: number,
  ) {}

  // 📍 座標をビュー内のピクセル位置へ変換する
  project(p: LatLon): { x: number; y: number } {
    const cx = lonToWorldX(this.center.lon, this.zoom);
    const cy = latToWorldY(this.center.lat, this.zoom);
    return {
      x: lonToWorldX(p.lon, this.zoom) - cx + this.width / 2,
      y: latToWorldY(p.lat, this.zoom) - cy + this.height / 2,
    };
  }

  // 📍 ビューがカバーする地理範囲
  get bounds(): ViewBounds {
    const cx = lonToWorldX(this.center.lon, this.zoom);
    const cy = latToWorldY(this.center.lat, this.zoom);
    return {
      minLon: worldXToLon(cx - this.width / 2, this.zoom),
      maxLon: worldXToLon(cx + this.width / 2, this.zoom),
      minLat: worldYToLat(cy + this.height / 2, this.zoom),
      maxLat: worldYToLat(cy - this.height / 2, this.zoom),
    };
  }

  // 🔢 ズームだけを変えたビューを返す
  withZoom(zoom: number): MapView {
    return new MapView(this.center, zoom, this.width, this.height);
  }
}

// 📍 点群が収まるビューを計算する（点が無ければ日本全体）
export function computeView(
  points: LatLon[],
  width: number,
  height: number,
  opts: { minZoom?: number; maxZoom?: number; padding?: number } = {},
): MapView {
  const minZoom = opts.minZoom ?? ZOOM_MIN;
  const maxZoom = opts.maxZoom ?? ZOOM_MAX;
  const padding = opts.padding ?? 0.3;
  let minLat: number, maxLat: number, minLon: number, maxLon: number;
  if (points.length === 0) {
    ({ minLat, maxLat, minLon, maxLon } = JAPAN_EXTENT);
  } else {
    minLat = Math.min(...points.map((p) => p.lat));
    maxLat = Math.max(...points.map((p) => p.lat));
    minLon = Math.min(...points.map((p) => p.lon));
    maxLon = Math.max(...points.map((p) => p.lon));
    // 📌 1点だけ・同緯度経度のときは最小の広がりを持たせる
    if (maxLat - minLat < 1.0) {
      const c = (maxLat + minLat) / 2;
      minLat = c - 0.5;
      maxLat = c + 0.5;
    }
    if (maxLon - minLon < 1.0) {
      const c = (maxLon + minLon) / 2;
      minLon = c - 0.5;
      maxLon = c + 0.5;
    }
    const latPad = (maxLat - minLat) * padding;
    const lonPad = (maxLon - minLon) * padding;
    minLat -= latPad;
    maxLat += latPad;
    minLon -= lonPad;
    maxLon += lonPad;
  }
  const center = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
  let zoom = minZoom;
  for (let z = maxZoom; z >= minZoom; z--) {
    const dx = lonToWorldX(maxLon, z) - lonToWorldX(minLon, z);
    const dy = latToWorldY(minLat, z) - latToWorldY(maxLat, z);
    if (dx <= width && dy <= height) {
      zoom = z;
      break;
    }
  }
  return new MapView(center, zoom, width, height);
}

// ------------------------------------------
// 🌐 タイルの取得（キャッシュ付き）
// ------------------------------------------
const tileCache = new Map<string, Promise<Image | null>>();

function fetchTile(z: number, x: number, y: number): Promise<Image | null> {
  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) return cached;
  const promise = (async (): Promise<Image | null> => {
    try {
      const res = await fetch(`${TILE_URL_BASE}/${z}/${x}/${y}.png`, {
        headers: { "User-Agent": TILE_USER_AGENT },
        signal: AbortSignal.timeout(TILE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return await loadImage(buf);
    } catch {
      return null;
    }
  })();
  tileCache.set(key, promise);
  return promise;
}

// 📌 ビューのタイル範囲を数える
function tileRangeOf(view: MapView): { x0: number; x1: number; y0: number; y1: number; count: number } {
  const cx = lonToWorldX(view.center.lon, view.zoom);
  const cy = latToWorldY(view.center.lat, view.zoom);
  const x0 = Math.floor((cx - view.width / 2) / TILE_SIZE);
  const x1 = Math.floor((cx + view.width / 2) / TILE_SIZE);
  const y0 = Math.floor((cy - view.height / 2) / TILE_SIZE);
  const y1 = Math.floor((cy + view.height / 2) / TILE_SIZE);
  return { x0, x1, y0, y1, count: (x1 - x0 + 1) * (y1 - y0 + 1) };
}

// 📌 タイル枚数が上限を超える場合はズームを下げたビューを返す
function viewWithTileBudget(view: MapView): MapView {
  let current = view;
  for (let step = 0; step <= TILE_ZOOM_FALLBACK_STEPS; step++) {
    if (tileRangeOf(current).count <= MAX_TILES_PER_REGION) return current;
    if (current.zoom <= ZOOM_MIN) return current;
    current = current.withZoom(current.zoom - 1);
  }
  return current;
}

// ------------------------------------------
// 🗾 地図の下地（タイル or フォールバック）を描く
// ------------------------------------------
async function drawBase(ctx: SKRSContext2D, view: MapView, ox: number, oy: number): Promise<void> {
  const v = viewWithTileBudget(view);
  const range = tileRangeOf(v);
  const jobs: Promise<{ img: Image | null; tx: number; ty: number }>[] = [];
  const maxTile = 2 ** v.zoom - 1;
  for (let tx = range.x0; tx <= range.x1; tx++) {
    for (let ty = range.y0; ty <= range.y1; ty++) {
      if (tx < 0 || ty < 0 || tx > maxTile || ty > maxTile) continue;
      jobs.push(fetchTile(v.zoom, tx, ty).then((img) => ({ img, tx, ty })));
    }
  }
  const tiles = await Promise.all(jobs);
  const loaded = tiles.filter((t) => t.img !== null);
  if (loaded.length === 0) {
    drawFallbackBase(ctx, v, ox, oy);
    return;
  }
  ctx.fillStyle = SEA_COLOR;
  ctx.fillRect(ox, oy, v.width, v.height);
  const cx = lonToWorldX(v.center.lon, v.zoom);
  const cy = latToWorldY(v.center.lat, v.zoom);
  for (const t of loaded) {
    const dx = ox + t.tx * TILE_SIZE - (cx - v.width / 2);
    const dy = oy + t.ty * TILE_SIZE - (cy - v.height / 2);
    ctx.drawImage(t.img as Image, dx, dy);
  }
}

// 📌 タイルが1枚も取れない場合の背景（濃紺＋緯線経線）
function drawFallbackBase(ctx: SKRSContext2D, view: MapView, ox: number, oy: number): void {
  ctx.fillStyle = FALLBACK_BG;
  ctx.fillRect(ox, oy, view.width, view.height);
  const b = view.bounds;
  ctx.strokeStyle = GRID_COLOR;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let lon = Math.ceil(b.minLon); lon <= Math.floor(b.maxLon); lon++) {
    const { x } = view.project({ lat: b.minLat, lon });
    ctx.moveTo(ox + x, oy);
    ctx.lineTo(ox + x, oy + view.height);
  }
  for (let lat = Math.ceil(b.minLat); lat <= Math.floor(b.maxLat); lat++) {
    const { y } = view.project({ lat, lon: b.minLon });
    ctx.moveTo(ox, oy + y);
    ctx.lineTo(ox + view.width, oy + y);
  }
  ctx.stroke();
}

// ------------------------------------------
// 📍 地域の分割（メイン＋差し込み図）
// ------------------------------------------
export interface RegionPlan {
  // 📌 描画位置（左）
  x: number;
  // 📌 描画位置（上）
  y: number;
  // 📌 描画幅
  w: number;
  // 📌 描画高さ
  h: number;
  // 🗾 この地域のビュー
  view: MapView;
  // 📝 差し込み図のラベル（メインには無い）
  label?: string;
  // 📌 地域の種別
  kind: "main" | "southwest" | "ogasawara";
}

// 📍 南西諸島かどうか
export function isSouthwest(p: LatLon): boolean {
  return p.lat < SOUTHWEST.maxLat && p.lon < SOUTHWEST.maxLon;
}

// 📍 小笠原・伊豆諸島かどうか
export function isOgasawara(p: LatLon): boolean {
  return p.lat < OGASAWARA.maxLat && p.lon >= OGASAWARA.minLon;
}

// 📌 点群をメイン＋差し込み図に分割する計画を立てる。
// 遠方地域だけの場合は分離せず、全体を1つのビューで描く。
export function planRegions(
  points: LatLon[],
  width: number,
  height: number,
  opts: { southwestLabel?: string } = {},
): RegionPlan[] {
  const sw = points.filter(isSouthwest);
  const og = points.filter(isOgasawara);
  const main = points.filter((p) => !isSouthwest(p) && !isOgasawara(p));
  const hasRemote = (sw.length > 0 || og.length > 0) && main.length > 0;
  if (!hasRemote) {
    return [{ x: 0, y: 0, w: width, h: height, view: computeView(points, width, height), kind: "main" }];
  }
  const plans: RegionPlan[] = [
    { x: 0, y: 0, w: width, h: height, view: computeView(main, width, height), kind: "main" },
  ];
  let insetY = height - INSET_MARGIN - INSET_H;
  if (sw.length > 0) {
    plans.push({
      x: INSET_MARGIN,
      y: insetY,
      w: INSET_W,
      h: INSET_H,
      view: computeView(sw, INSET_W, INSET_H),
      label: opts.southwestLabel ?? INSET_LABEL_SOUTHWEST,
      kind: "southwest",
    });
    insetY -= INSET_H + INSET_MARGIN;
  }
  if (og.length > 0) {
    plans.push({
      x: INSET_MARGIN,
      y: insetY,
      w: INSET_W,
      h: INSET_H,
      view: computeView(og, INSET_W, INSET_H),
      label: INSET_LABEL_OGASAWARA,
      kind: "ogasawara",
    });
  }
  return plans;
}

// ------------------------------------------
// 📍 マーカーの重なり回避（描画位置のみ）
// ------------------------------------------
export interface PlacedMarker {
  // 📍 対象の点
  point: PlottedPoint;
  // 📌 描画位置（x）
  x: number;
  // 📌 描画位置（y）
  y: number;
}

// 📌 優先度の高い順に置き、重なる場合は周囲8方向へずらす。
// ⚠️ ずらすのは描画位置だけで、座標データは変更しない。
export function separateMarkers(items: { point: PlottedPoint; x: number; y: number }[]): PlacedMarker[] {
  const sorted = [...items].sort((a, b) => b.point.rank - a.point.rank);
  const placed: PlacedMarker[] = [];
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

// ------------------------------------------
// 📝 テキストラベルの配置計画
// ------------------------------------------
export interface Rect {
  // 📌 左
  x: number;
  // 📌 上
  y: number;
  // 📌 幅
  w: number;
  // 📌 高さ
  h: number;
}

export interface PlannedLabel {
  // 📍 対象マーカー
  marker: PlacedMarker;
  // 📝 ラベル文字列
  text: string;
  // 📌 ラベルの矩形
  rect: Rect;
  // 📌 引き出し線が必要か
  leader: boolean;
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function insideRect(r: Rect, w: number, h: number): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h;
}

// 📌 choose モードの候補（上→下→右→左）
export function chooseLabelRect(
  marker: PlacedMarker,
  w: number,
  h: number,
  regionW: number,
  regionH: number,
  blocked: Rect[],
): Rect | null {
  const gap = marker.point.radius + 6;
  const candidates: Rect[] = [
    { x: marker.x - w / 2, y: marker.y - gap - h, w, h },
    { x: marker.x - w / 2, y: marker.y + gap, w, h },
    { x: marker.x + gap, y: marker.y - h / 2, w, h },
    { x: marker.x - gap - w, y: marker.y - h / 2, w, h },
  ];
  for (const c of candidates) {
    if (insideRect(c, regionW, regionH) && !blocked.some((b) => rectsIntersect(c, b))) return c;
  }
  return null;
}

// 📌 ラベルの配置を計画する。
// mode="place": 近傍8方向→遠方8方向（52/80/112/152px）の順に探す。
// mode="choose": 上下左右の chooseLabelRect で探す。
export function planPointLabels(
  ctx: SKRSContext2D,
  requests: { marker: PlacedMarker; text: string }[],
  regionW: number,
  regionH: number,
  hardRects: Rect[],
  mode: "place" | "choose" = "place",
): PlannedLabel[] {
  const planned: PlannedLabel[] = [];
  const blocked: Rect[] = [...hardRects];
  for (const req of requests) {
    ctx.font = `15px "${FONT_FAMILY}", sans-serif`;
    const w = Math.ceil(ctx.measureText(req.text).width) + 14;
    const h = 24;
    const gap = req.marker.point.radius + 6;
    let rect: Rect | null = null;
    let leader = false;
    if (mode === "choose") {
      rect = chooseLabelRect(req.marker, w, h, regionW, regionH, blocked);
    } else {
      const near: Rect[] = [];
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        near.push({
          x: req.marker.x + Math.cos(ang) * gap - w / 2,
          y: req.marker.y + Math.sin(ang) * gap - h / 2,
          w,
          h,
        });
      }
      rect = near.find((c) => insideRect(c, regionW, regionH) && !blocked.some((b) => rectsIntersect(c, b))) ?? null;
      if (!rect) {
        for (const dist of [52, 80, 112, 152]) {
          const far: Rect[] = [];
          for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * Math.PI * 2;
            far.push({
              x: req.marker.x + Math.cos(ang) * dist - w / 2,
              y: req.marker.y + Math.sin(ang) * dist - h / 2,
              w,
              h,
            });
          }
          const hit = far.find(
            (c) => insideRect(c, regionW, regionH) && !blocked.some((b) => rectsIntersect(c, b)),
          );
          if (hit) {
            rect = hit;
            const centerDist = Math.hypot(hit.x + w / 2 - req.marker.x, hit.y + h / 2 - req.marker.y);
            leader = centerDist > gap + 28;
            break;
          }
        }
      }
    }
    if (!rect) continue;
    planned.push({ marker: req.marker, text: req.text, rect, leader });
    blocked.push(rect);
  }
  return planned;
}

// ------------------------------------------
// 📋 右パネルの項目
// ------------------------------------------
export type PanelItem =
  | { kind: "big"; label: string; value: string; color?: string }
  | { kind: "date"; label: string; value: string }
  | { kind: "epicenter"; label: string; value: string; note?: string }
  | { kind: "grade"; label: string; value: string; color: string }
  | { kind: "value"; label: string; value: string; note?: string };

// 📌 パネル項目ごとの占有高さ（津波マップのパネル位置計算で使う）
export const PANEL_ITEM_HEIGHTS: Record<PanelItem["kind"], number> = {
  grade: 96,
  date: 80,
  value: 68,
  epicenter: 100,
  big: 116,
};

// 📌 パネル項目の開始 Y 座標列を計算する
export function panelYsFor(items: PanelItem[], startY = 24): number[] {
  const ys: number[] = [];
  let y = startY;
  for (const item of items) {
    ys.push(y);
    y += PANEL_ITEM_HEIGHTS[item.kind];
  }
  return ys;
}

const PANEL_SUB_COLOR = "#9fb4c8";
const PANEL_TEXT_COLOR = "#ffffff";

// 📝 パネル内に文字列を折り返して描く（最大2行）。描いた行数を返す
function drawWrappedText(
  ctx: SKRSContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2,
): number {
  let line = "";
  let lines = 0;
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines++;
      if (lines >= maxLines) return lines;
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) {
    ctx.fillText(line, x, y + lines * lineHeight);
    lines++;
  }
  return lines;
}

// ------------------------------------------
// 📋 右パネルを描く
// ------------------------------------------
export function drawPanel(ctx: SKRSContext2D, items: PanelItem[], ys: number[]): void {
  ctx.fillStyle = PANEL_BG;
  ctx.fillRect(PANEL_X, 0, PANEL_W, REPORT_H);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(PANEL_X, 0, 4, REPORT_H);
  const x = PANEL_X + 20;
  const maxW = PANEL_W - 40;
  items.forEach((item, i) => {
    const y = ys[i] ?? 24;
    ctx.fillStyle = PANEL_SUB_COLOR;
    ctx.font = `15px "${FONT_FAMILY}", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(item.label, x, y + 16);
    switch (item.kind) {
      case "big": {
        ctx.fillStyle = item.color ?? PANEL_TEXT_COLOR;
        ctx.font = `bold 62px "${FONT_FAMILY}", sans-serif`;
        ctx.fillText(item.value, x, y + 16 + 62);
        break;
      }
      case "grade": {
        ctx.fillStyle = item.color;
        const gw = Math.min(maxW, 220);
        ctx.beginPath();
        ctx.roundRect(x, y + 26, gw, 46);
        ctx.fill();
        ctx.fillStyle = "#0b0f14";
        ctx.font = `bold 26px "${FONT_FAMILY}", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(item.value, x + gw / 2, y + 26 + 33);
        ctx.textAlign = "left";
        break;
      }
      case "date": {
        ctx.fillStyle = PANEL_TEXT_COLOR;
        ctx.font = `24px "${FONT_FAMILY}", sans-serif`;
        ctx.fillText(item.value, x, y + 16 + 32);
        break;
      }
      case "epicenter": {
        ctx.fillStyle = PANEL_TEXT_COLOR;
        ctx.font = `bold 23px "${FONT_FAMILY}", sans-serif`;
        const lines = drawWrappedText(ctx, item.value, x, y + 16 + 30, maxW, 29);
        if (item.note) {
          ctx.fillStyle = PANEL_SUB_COLOR;
          ctx.font = `14px "${FONT_FAMILY}", sans-serif`;
          ctx.fillText(item.note, x, y + 16 + 30 + lines * 29 + 6);
        }
        break;
      }
      case "value": {
        ctx.fillStyle = PANEL_TEXT_COLOR;
        ctx.font = `bold 29px "${FONT_FAMILY}", sans-serif`;
        ctx.fillText(item.value, x, y + 16 + 34);
        if (item.note) {
          ctx.fillStyle = PANEL_SUB_COLOR;
          ctx.font = `14px "${FONT_FAMILY}", sans-serif`;
          ctx.fillText(item.note, x, y + 16 + 34 + 22);
        }
        break;
      }
    }
  });
}

// ------------------------------------------
// 🗾 全国概観図を描く
// ------------------------------------------
async function drawOverview(ctx: SKRSContext2D, points: PlottedPoint[]): Promise<void> {
  const view = new MapView(
    { lat: (JAPAN_EXTENT.minLat + JAPAN_EXTENT.maxLat) / 2, lon: (JAPAN_EXTENT.minLon + JAPAN_EXTENT.maxLon) / 2 },
    4,
    OVERVIEW_W,
    OVERVIEW_H,
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H);
  ctx.clip();
  await drawBase(ctx, view, OVERVIEW_X, OVERVIEW_Y);
  for (const p of points) {
    const { x, y } = view.project(p);
    if (x < 0 || y < 0 || x > OVERVIEW_W || y > OVERVIEW_H) continue;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(OVERVIEW_X + x, OVERVIEW_Y + y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 1;
  ctx.strokeRect(OVERVIEW_X, OVERVIEW_Y, OVERVIEW_W, OVERVIEW_H);
  ctx.fillStyle = "#dfe9f5";
  ctx.font = `11px "${FONT_FAMILY}", sans-serif`;
  ctx.textAlign = "right";
  ctx.fillText("出典：国土地理院", OVERVIEW_X + OVERVIEW_W - 6, OVERVIEW_Y + OVERVIEW_H - 6);
  ctx.textAlign = "left";
}

// ------------------------------------------
// 🗾 レポート形式マップの描画（メイン入口）
// ------------------------------------------
export interface ReportMapOptions {
  // 📍 描く点群
  points: PlottedPoint[];
  // 📍 震源（×印）。無ければ null
  hypocenter?: LatLon | null;
  // 📝 右下のクレジット表記
  credit: string;
  // 📋 パネルの項目
  panelItems: PanelItem[];
  // 📋 パネル項目の開始 Y 座標列
  panelYs: number[];
  // 📝 地図左上のタイトル
  title: string;
  // 📌 タイトルの想定幅（レイアウト記録用）
  titleWidth: number;
  // 🕐 発行時刻の表記（任意）
  issueTime?: string;
  // 📝 地図左下の凡例（任意）
  legend?: string;
  // 📍 南西諸島インセットのラベル上書き（任意）
  southwestLabel?: string;
  // 📝 ラベルの配置モード
  labelMode?: "place" | "choose";
  // 🗾 下地の上に重ねる描画（海岸線など。地域ごとに呼ばれる）
  underlay?: (ctx: SKRSContext2D, region: RegionPlan) => void;
  // 🗾 概観図に描く点群（省略時は points と同じ）
  overviewPoints?: PlottedPoint[];
}

export async function renderReportMap(opts: ReportMapOptions): Promise<Buffer> {
  const canvas: Canvas = createCanvas(REPORT_W, REPORT_H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = FALLBACK_BG;
  ctx.fillRect(0, 0, REPORT_W, REPORT_H);

  const viewPoints: LatLon[] = [...opts.points];
  if (opts.hypocenter) viewPoints.push(opts.hypocenter);
  const regions = planRegions(viewPoints, MAP_W, MAP_H, { southwestLabel: opts.southwestLabel });

  for (const region of regions) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(region.x, region.y, region.w, region.h);
    ctx.clip();
    await drawBase(ctx, region.view, region.x, region.y);
    opts.underlay?.(ctx, region);

    // 📍 この地域に収まる点を射影する
    const inRegion = (x: number, y: number, margin: number): boolean =>
      x >= -margin && y >= -margin && x <= region.w + margin && y <= region.h + margin;
    const items: { point: PlottedPoint; x: number; y: number }[] = [];
    for (const p of opts.points) {
      const pos = region.view.project(p);
      if (inRegion(pos.x, pos.y, p.radius)) items.push({ point: p, x: pos.x, y: pos.y });
    }
    const placed = separateMarkers(items);

    // 📍 マーカー本体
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
      if (m.point.markerText) {
        ctx.font = `bold ${m.point.radius >= 15 ? 15 : 12}px "${FONT_FAMILY}", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = isLightColor(m.point.color) ? "#212121" : "#ffffff";
        ctx.fillText(m.point.markerText, cx, cy + 1);
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
      }
    }

    // 📍 震源の × 印（白の下地＋赤の本線）
    let hypoPos: { x: number; y: number } | null = null;
    if (opts.hypocenter) {
      const pos = region.view.project(opts.hypocenter);
      if (inRegion(pos.x, pos.y, 20)) {
        hypoPos = pos;
        const cx = region.x + pos.x;
        const cy = region.y + pos.y;
        const s = 13;
        for (const [color, width] of [
          ["#ffffff", 6],
          ["#d32f2f", 3.5],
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
    }

    // 📝 ラベル（最上位の点と震源）
    const requests: { marker: PlacedMarker; text: string }[] = [];
    const top = [...placed].sort((a, b) => b.point.rank - a.point.rank)[0];
    if (top?.point.textLabel) requests.push({ marker: top, text: top.point.textLabel });
    if (hypoPos) {
      requests.push({
        marker: { point: { ...topOrDummy(top), name: "震源" }, x: hypoPos.x, y: hypoPos.y },
        text: "震源",
      });
    }
    if (requests.length > 0) {
      const hardRects: Rect[] = placed.map((m) => ({
        x: m.x - m.point.radius,
        y: m.y - m.point.radius,
        w: m.point.radius * 2,
        h: m.point.radius * 2,
      }));
      const labels = planPointLabels(ctx, requests, region.w, region.h, hardRects, opts.labelMode ?? "place");
      for (const label of labels) {
        const isHypo = label.text === "震源";
        if (label.leader) {
          ctx.strokeStyle = "rgba(255,255,255,0.7)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(region.x + label.marker.x, region.y + label.marker.y);
          ctx.lineTo(region.x + label.rect.x + label.rect.w / 2, region.y + label.rect.y + label.rect.h / 2);
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(4,10,16,0.78)";
        ctx.beginPath();
        ctx.roundRect(region.x + label.rect.x, region.y + label.rect.y, label.rect.w, label.rect.h);
        ctx.fill();
        ctx.fillStyle = isHypo ? "#ff8a80" : "#ffffff";
        ctx.font = `15px "${FONT_FAMILY}", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label.text, region.x + label.rect.x + label.rect.w / 2, region.y + label.rect.y + label.rect.h / 2 + 1);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
      }
    }
    ctx.restore();

    // 📌 差し込み図の枠とラベル
    if (region.kind !== "main") {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.strokeRect(region.x, region.y, region.w, region.h);
      if (region.label) {
        ctx.font = `14px "${FONT_FAMILY}", sans-serif`;
        const tw = Math.ceil(ctx.measureText(region.label).width) + 12;
        ctx.fillStyle = "rgba(4,10,16,0.78)";
        ctx.fillRect(region.x, region.y, tw, 22);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(region.label, region.x + 6, region.y + 16);
      }
    }
  }

  // 📝 タイトルと発行時刻（地図左上）
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 4;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 28px "${FONT_FAMILY}", sans-serif`;
  ctx.fillText(opts.title, 24, 42, Math.max(opts.titleWidth, 200));
  if (opts.issueTime) {
    ctx.font = `17px "${FONT_FAMILY}", sans-serif`;
    ctx.fillText(opts.issueTime, 24, 70);
  }
  ctx.shadowBlur = 0;

  // 📝 凡例（地図左下）とクレジット（地図右下）
  if (opts.legend) {
    ctx.font = `14px "${FONT_FAMILY}", sans-serif`;
    const lw = Math.ceil(ctx.measureText(opts.legend).width) + 16;
    ctx.fillStyle = "rgba(4,10,16,0.72)";
    ctx.fillRect(16, MAP_H - 40, lw, 26);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(opts.legend, 24, MAP_H - 22);
  }
  ctx.fillStyle = "#dfe9f5";
  ctx.font = `13px "${FONT_FAMILY}", sans-serif`;
  ctx.textAlign = "right";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 3;
  ctx.fillText(opts.credit, MAP_W - 16, MAP_H - 14);
  ctx.shadowBlur = 0;
  ctx.textAlign = "left";

  // 📋 パネルと概観図
  drawPanel(ctx, opts.panelItems, opts.panelYs);
  await drawOverview(ctx, opts.overviewPoints ?? opts.points);

  return canvas.toBuffer("image/png");
}

// 📌 明るい色かどうか（マーカー内文字の色の判定）
function isLightColor(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

// 📍 震源ラベル用のダミー点（最上位点が無い場合）
function topOrDummy(top: PlacedMarker | undefined): PlottedPoint {
  if (top) return top.point;
  return { lat: 0, lon: 0, name: "", color: "#d32f2f", radius: 10, rank: 0 };
}
