// ==========================================
// 🌏 オリジナル世界地図（自前描画）
// ==========================================
// 📌 レポート図の概観図はタイル地図（OSM／国土地理院）を使って
// きたが、遠方の国外地震では「世界のどこか」が伝わらない。
// 本モジュールは同梱の国別ポリゴン（Natural Earth 110m、
// パブリックドメイン。assets/world/countries-110m.json）から
// 世界地図を自前で描く。タイル取得が不要で、出典も自前表記に
// 統一できる。
// 📐 投影は日本中心（中心経度 140°E）の正距円筒図法。大陸の
// 切れ目は大西洋（西経40°）に来るため、ロシア・アラスカも
// 分断されない。
// 🎨 配色はレポート図のパネルに合わせた暗色基調: 海は濃紺、
// 陸は淡色、日本だけをアクセント色で塗る。
import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drawHypocenterMark, FONT } from "./core.js";

// 🌏 世界地図の中心経度（日本中心）
export const WORLD_CENTER_LON = 140;
// 🎌 ハイライトする国（日本）の Natural Earth 数値コード
const JAPAN_ID = "392";

// 📍 概観図を世界地図に切り替える震源の範囲。日本周辺の広域
// ビュー（従来の概観図）で位置関係が伝わる範囲はそちらを使い、
// 範囲外の遠方だけ世界地図にする
export const WORLD_OVERVIEW_BOX = { latMin: -10, latMax: 60, lonMin: 115, lonMax: 170 };
export function useWorldOverview(hypo: { lat: number; lon: number } | null): boolean {
  if (!hypo) return false;
  const b = WORLD_OVERVIEW_BOX;
  return hypo.lat < b.latMin || hypo.lat > b.latMax || hypo.lon < b.lonMin || hypo.lon > b.lonMax;
}

// ------------------------------------------
// 🗂️ 国別ポリゴンの読み込み
// ------------------------------------------
export interface WorldCountry {
  id: string | null;
  name: string;
  // 📍 ポリゴン列（ポリゴン＝リング列、リング＝[lon, lat] 列）
  polys: [number, number][][][];
}

interface WorldDataFile {
  source: string;
  // 📌 id は Natural Earth の数値コード（JSON では数値で届く）
  countries: { id: string | number | null; name: string; polys: [number, number][][][] }[];
}

let cachedCountries: WorldCountry[] | null = null;

// 📂 同梱データを読む（モジュール位置からリポジトリルート基準で
// 解決。フォントと同じ作法）。失敗したら空配列（地図を止めない）
export function loadWorldCountries(): WorldCountry[] {
  if (cachedCountries) return cachedCountries;
  try {
    // 📐 本モジュールは src/maps/ 配下のため、ルートまでは3階層
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
    const raw = readFileSync(join(root, "assets", "world", "countries-110m.json"), "utf8");
    const data = JSON.parse(raw) as WorldDataFile;
    cachedCountries = Array.isArray(data.countries)
      ? data.countries.map((c) => ({ ...c, id: c.id == null ? null : String(c.id) }))
      : [];
  } catch {
    cachedCountries = [];
  }
  return cachedCountries;
}

// ------------------------------------------
// 📐 投影（日本中心の正距円筒図法）
// ------------------------------------------
export interface WorldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// 📐 描画矩形に対する投影パラメータ。経度 360° を矩形幅に
// 割り付け、緯度は同縮尺で上下中央に置く（矩形が横長なら
// 緯度方向は余り、縦長なら経度方向が余る）
export function worldProjection(rect: WorldRect): {
  scale: number;
  x0: number;
  y0: number;
  project: (lat: number, lon: number) => { x: number; y: number };
} {
  const scale = Math.min(rect.w / 360, rect.h / 180);
  const mapW = 360 * scale;
  const mapH = 180 * scale;
  const x0 = rect.x + (rect.w - mapW) / 2;
  const y0 = rect.y + (rect.h - mapH) / 2;
  const project = (lat: number, lon: number): { x: number; y: number } => {
    const shifted = ((lon - WORLD_CENTER_LON + 540) % 360) / 360;
    return { x: x0 + shifted * mapW, y: y0 + ((90 - lat) / 180) * mapH };
  };
  return { scale, x0, y0, project };
}

// ------------------------------------------
// 🎨 世界地図の描画
// ------------------------------------------
const SEA_COLOR = "#12242f";
const LAND_FILL = "#d7dfcc";
const LAND_STROKE = "#7d8f74";
const JAPAN_FILL = "#f0a13c";
const GRATICULE_COLOR = "rgba(255,255,255,0.10)";

/**
 * 🌏 世界地図を指定矩形へ描く（概観図サイズ・全画面のどちらでも
 * 使える）。震源があれば × 印、日本はアクセント色で塗る。
 */
export function drawWorldMap(
  ctx: SKRSContext2D,
  rect: WorldRect,
  hypo: { lat: number; lon: number } | null,
  opts: { credit?: boolean } = {},
): void {
  const proj = worldProjection(rect);
  const { project } = proj;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  // 🌊 海
  ctx.fillStyle = SEA_COLOR;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  // 🧭 経緯線（30°ごと）
  ctx.strokeStyle = GRATICULE_COLOR;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let lon = -180; lon < 180; lon += 30) {
    const a = project(90, lon);
    const b = project(-90, lon);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const a = project(lat, WORLD_CENTER_LON - 180);
    const b = project(lat, WORLD_CENTER_LON + 180);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  // 🗺️ 陸地（国別ポリゴン）。日本だけ後からアクセント色で塗り直す
  // 📌 切れ目（西経40°）をまたぐ国（グリーンランド・ブラジル等）
  // は、包み直した座標どうしを結ぶと帯状に化ける。包まない
  // 生の投影で描き、±地図幅ずらした複製も重ねて、切れ目で
  // 分かれた部分同士がクリップ範囲内で正しく塗られるようにする
  const mapW = 360 * proj.scale;
  const rawX = (lon: number): number => proj.x0 + (lon - WORLD_CENTER_LON + 180) * proj.scale;
  const rawY = (lat: number): number => proj.y0 + ((90 - lat) / 180) * 180 * proj.scale;
  const countries = loadWorldCountries();
  const drawCountry = (c: WorldCountry, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = LAND_STROKE;
    ctx.lineWidth = 0.6;
    // 📌 日付変更線をまたぐリング（ロシア極東・フィジー等）は、
    // 経度を連続化（アンラップ）してから描かないと、反対側へ
    // 横断する直線が出る
    const unwrapped = c.polys.map((poly) =>
      poly.map((ring) => {
        const out: [number, number][] = [];
        let prev = 0;
        ring.forEach(([lon, lat], i) => {
          let l = lon;
          if (i > 0) {
            while (l - prev > 180) l -= 360;
            while (l - prev < -180) l += 360;
          }
          out.push([l, lat]);
          prev = l;
        });
        return out;
      }),
    );
    for (const dx of [-mapW, 0, mapW]) {
      for (const poly of unwrapped) {
        for (const ring of poly) {
          ctx.beginPath();
          ring.forEach(([lon, lat], i) => {
            const x = rawX(lon) + dx;
            const y = rawY(lat);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  };
  for (const c of countries) {
    if (c.id !== JAPAN_ID) drawCountry(c, LAND_FILL);
  }
  const japan = countries.find((c) => c.id === JAPAN_ID);
  if (japan) drawCountry(japan, JAPAN_FILL);
  // 📍 震源
  if (hypo) {
    const p = project(hypo.lat, hypo.lon);
    drawHypocenterMark(ctx, p.x, p.y, Math.max(6, Math.min(10, rect.w / 36)));
  }
  // 📝 出典（自前描画のため、自前表記にする）
  if (opts.credit !== false) {
    ctx.font = `10px ${FONT}`;
    ctx.fillStyle = "rgba(223,233,245,0.75)";
    ctx.textAlign = "left";
    const base = project(-90, WORLD_CENTER_LON - 180);
    ctx.fillText("出典: Natural Earth より作成", rect.x + 5, Math.min(rect.y + rect.h - 5, base.y - 4));
  }
  ctx.restore();
}

/**
 * 🖼️ 世界地図だけの PNG（1280×720）を生成する。サンプル確認や
 * 将来の単独利用のための入口で、暗色の背景に世界地図を大きく
 * 描き、震源 × と日本ハイライトを示す。
 */
export async function buildWorldMapPng(
  hypo: { lat: number; lon: number } | null,
  opts: { title?: string; subtitle?: string } = {},
): Promise<Buffer> {
  const W = 1280;
  const H = 720;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0b141b";
  ctx.fillRect(0, 0, W, H);
  drawWorldMap(ctx, { x: 24, y: 84, w: W - 48, h: H - 120 }, hypo, {});
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.font = `bold 30px ${FONT}`;
  const title = opts.title ?? "世界地図";
  ctx.fillText(title, 24, 48);
  if (opts.subtitle) {
    // 📐 サブタイトルの開始位置は、タイトルのフォントのまま測る
    const titleW = ctx.measureText(title).width;
    ctx.font = `16px ${FONT}`;
    ctx.fillStyle = "#b9c9d6";
    ctx.fillText(opts.subtitle, 24 + titleW + 16, 48);
  }
  return canvas.toBuffer("image/png");
}
