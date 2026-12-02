// ==========================================
// 🗺️ シンプル地図（行政界＋地名、自前描画）
// ==========================================
// 📌 詳細なストリートマップは廃止し、行政界（都道府県・郡）と
// 行政名・地名だけを淡く描くシンプルな様式に統一した。
// 道路・鉄道・河川などの線引きは一切描かない。残すのは
// 海・陸・湖沼の塗り、陰影起伏、行政界の線、行政名と地名、
// 海域名・地域名、震源マーカー、出典のみ。
// データはすべて Natural Earth 10m（パブリックドメイン。
// assets/osmstyle/）で、OSM のデータ自体は使わない。
// 行政界は admin_1（州・県・都道府県）と admin_2（郡）。
// ⚠️ NE 10m の admin_2 は米国の郡のみ収録で、日本・台湾には
// 無い。日本は admin_1 の 47 都道府県、台湾は admin_1 の
// 県・市（21）が最細レベルになる。
import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { MARINE_NAME_JA, REGION_NAME_JA, placeNameJa } from "./place-names-ja.js";
import { drawHypocenterMark, FONT } from "./core.js";
import { loadWorldCountries } from "./world-map.js";

// ------------------------------------------
// 🗂️ データ読み込み（index.json の分割ファイル群）
// ------------------------------------------
export interface StreetPlace { n: string; lat: number; lon: number; pop: number; cap: number; rank: number }
export interface StreetLabel { n: string; lat: number; lon: number; rank: number; cla?: string }
// 🏛️ 行政単位: 名前（日本語優先）＋ラベル点＋境界リング群
// （リングは塗りではなく境界線のストローク専用に平坦化してある）
export interface StreetAdminUnit { n: string; lat: number; lon: number; rank: number; p: [number, number][][] }

interface BBoxed<T> { v: T; minX: number; minY: number; maxX: number; maxY: number }

interface StreetData {
  land: BBoxed<[number, number][][]>[];
  lakes: BBoxed<[number, number][][]>[];
  admin1: BBoxed<StreetAdminUnit>[];
  admin2: BBoxed<StreetAdminUnit>[];
  places: StreetPlace[];
  marineLabels: StreetLabel[];
  regionLabels: StreetLabel[];
}

let cached: StreetData | null = null;

function bboxOfAdmin(u: StreetAdminUnit): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ring of u.p) for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function bboxOfPoly(p: [number, number][][]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ring of p) for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

// 📂 同梱データを読む（失敗したら空データ。地図を止めない）
// 📌 道路・鉄道・河川・市街地・緑地・氷河・空港のデータファイルは
// assets に残してあるが、シンプル様式では読み込まない（描かない）
export function loadStreetData(): StreetData {
  if (cached) return cached;
  const empty: StreetData = {
    land: [], lakes: [], admin1: [], admin2: [],
    places: [], marineLabels: [], regionLabels: [],
  };
  try {
    const base = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "assets", "osmstyle");
    const index = JSON.parse(readFileSync(join(base, "index.json"), "utf8")) as Record<string, string[]>;
    const readAll = <T>(key: string): T[] => {
      const out: T[] = [];
      for (const f of index[key] ?? []) out.push(...(JSON.parse(readFileSync(join(base, f), "utf8")) as T[]));
      return out;
    };
    cached = {
      land: readAll<[number, number][][]>("land").map((v) => ({ v, ...bboxOfPoly(v) })),
      lakes: readAll<[number, number][][]>("lakes").map((v) => ({ v, ...bboxOfPoly(v) })),
      admin1: readAll<StreetAdminUnit>("admin1").map((v) => ({ v, ...bboxOfAdmin(v) })),
      admin2: readAll<StreetAdminUnit>("admin2").map((v) => ({ v, ...bboxOfAdmin(v) })),
      places: readAll<StreetPlace>("places"),
      marineLabels: readAll<StreetLabel>("marine-labels"),
      regionLabels: readAll<StreetLabel>("region-labels"),
    };
  } catch {
    cached = empty;
  }
  return cached;
}

// 📊 テスト・診断用: データ件数
export function streetDataCounts(): Record<string, number> {
  const d = loadStreetData();
  return {
    land: d.land.length,
    lakes: d.lakes.length,
    admin1: d.admin1.length, admin2: d.admin2.length,
    places: d.places.length,
    marineLabels: d.marineLabels.length, regionLabels: d.regionLabels.length,
  };
}

// ------------------------------------------
// ⛰️ 標高グリッド（0.05°、terrarium 由来）と陰影起伏
// ------------------------------------------
interface ElevGrid { latMax: number; step: number; cols: number; rows: number; data: Int16Array }
let cachedElev: ElevGrid | null | undefined;

export function loadElevationGrid(): ElevGrid | null {
  if (cachedElev !== undefined) return cachedElev;
  try {
    const base = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "assets", "osmstyle");
    const meta = JSON.parse(readFileSync(join(base, "elev.json"), "utf8")) as {
      latMax: number; step: number; cols: number; rows: number; chunks: string[];
    };
    const buf = Buffer.concat(meta.chunks.map((f) => readFileSync(join(base, f))));
    const raw = gunzipSync(buf);
    const data = new Int16Array(raw.buffer, raw.byteOffset, meta.cols * meta.rows);
    cachedElev = { latMax: meta.latMax, step: meta.step, cols: meta.cols, rows: meta.rows, data };
  } catch {
    cachedElev = null;
  }
  return cachedElev;
}

// 📏 標高 (m)。グリッド範囲外と海は 0。双線形補間
export function elevationAt(lat: number, lon: number): number {
  const g = loadElevationGrid();
  if (!g) return 0;
  const fx = (lon + 180) / g.step - 0.5;
  const fy = (g.latMax - lat) / g.step - 0.5;
  if (fx < -1 || fy < -1 || fx > g.cols || fy > g.rows) return 0;
  const x0 = Math.max(0, Math.min(g.cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(g.rows - 1, Math.floor(fy)));
  const x1 = Math.min(g.cols - 1, x0 + 1);
  const y1 = Math.min(g.rows - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const v00 = g.data[y0 * g.cols + x0], v10 = g.data[y0 * g.cols + x1];
  const v01 = g.data[y1 * g.cols + x0], v11 = g.data[y1 * g.cols + x1];
  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}


// ------------------------------------------
// 🎨 描画
// ------------------------------------------
export interface StreetMapOptions {
  centerLat: number;
  centerLon: number;
  // 📐 横方向の表示幅（経度°）
  spanLonDeg: number;
  hypo?: { lat: number; lon: number } | null;
  labels?: boolean;
  // ⛰️ 陰影起伏を重ねるか（既定 true、標高グリッドがある場合のみ）
  relief?: boolean;
}

export interface StreetRect { x: number; y: number; w: number; h: number }

const SEA = "#aad3df";
const LAND = "#f7f4ee";

// 🖌️ rect 内にシンプル地図（行政界＋地名）を描く
export function drawStreetMap(ctx: SKRSContext2D, rect: StreetRect, opts: StreetMapOptions): void {
  const data = loadStreetData();
  const cosLat = Math.max(0.2, Math.cos((opts.centerLat * Math.PI) / 180));
  // 📐 1km あたりの px を両軸で揃える（正距円筒の局地版）
  const pxPerKm = rect.w / (opts.spanLonDeg * 111.32 * cosLat);
  const project = (lat: number, lon: number): { x: number; y: number } => ({
    x: rect.x + rect.w / 2 + (lon - opts.centerLon) * 111.32 * cosLat * pxPerKm,
    y: rect.y + rect.h / 2 - (lat - opts.centerLat) * 110.57 * pxPerKm,
  });
  const lonSpan = opts.spanLonDeg;
  const latSpan = rect.h / (110.57 * pxPerKm);
  const view = {
    minLon: opts.centerLon - lonSpan / 2 - 0.1, maxLon: opts.centerLon + lonSpan / 2 + 0.1,
    minLat: opts.centerLat - latSpan / 2 - 0.1, maxLat: opts.centerLat + latSpan / 2 + 0.1,
  };
  const hits = <T>(b: BBoxed<T>): boolean =>
    b.maxX >= view.minLon && b.minX <= view.maxLon && b.maxY >= view.minLat && b.minY <= view.maxLat;
  const scale = rect.w / 2560;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();

  // 🌊 海
  ctx.fillStyle = SEA;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  const traceLine = (l: [number, number][]): void => {
    l.forEach(([lon, lat], i) => {
      const p = project(lat, lon);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
  };
  const tracePoly = (poly: [number, number][][]): void => {
    for (const ring of poly) {
      ring.forEach(([lon, lat], i) => {
        const p = project(lat, lon);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
    }
  };

  // 🏝️ 陸地（10m の陸地ポリゴンで海岸線を細かく。無ければ国別
  // ポリゴンにフォールバック）
  ctx.beginPath();
  if (data.land.length > 0) {
    for (const l of data.land) if (hits(l)) tracePoly(l.v);
  } else {
    for (const c of loadWorldCountries()) for (const poly of c.polys) tracePoly(poly);
  }
  ctx.fillStyle = LAND;
  ctx.fill("evenodd");
  ctx.strokeStyle = "rgba(96,138,163,0.95)";
  ctx.lineWidth = Math.max(1.2, 2 * scale);
  ctx.stroke();

  // ⛰️ 陰影起伏（標高グリッドから。線引きではなく陰影のみ。
  // 平地は中立グレー＝変化なしになるよう overlay 合成する。
  // 海（標高0以下）は陰影を付けない）
  if (opts.relief !== false && loadElevationGrid()) {
    const step = 2;
    const sw = Math.max(2, Math.floor(rect.w / step));
    const sh = Math.max(2, Math.floor(rect.h / step));
    const shade = createCanvas(sw, sh);
    const sctx = shade.getContext("2d");
    const sImg = sctx.createImageData(sw, sh);
    // 📐 勾配のサンプリング距離はグリッド解像度 (0.05°≒5km) に
    // 合わせる (細かく取りすぎると補間で勾配が消えてしまう)
    const sampleKm = 5.0;
    const dLat = sampleKm / 110.57;
    const dLon = sampleKm / (111.32 * cosLat);
    const AZ = (315 * Math.PI) / 180;
    const ALT = (45 * Math.PI) / 180;
    const flat = Math.sin(ALT);
    for (let py = 0; py < sh; py++) {
      const latC = opts.centerLat + latSpan / 2 - ((py + 0.5) / sh) * latSpan;
      for (let px = 0; px < sw; px++) {
        const lonC = opts.centerLon - lonSpan / 2 + ((px + 0.5) / sw) * lonSpan;
        const o = (py * sw + px) * 4;
        if (elevationAt(latC, lonC) <= 0) {
          sImg.data[o] = sImg.data[o + 1] = sImg.data[o + 2] = 128;
          sImg.data[o + 3] = 255;
          continue;
        }
        const dzdx = (elevationAt(latC, lonC + dLon) - elevationAt(latC, lonC - dLon)) / (2 * sampleKm * 1000);
        const dzdy = (elevationAt(latC + dLat, lonC) - elevationAt(latC - dLat, lonC)) / (2 * sampleKm * 1000);
        const slope = Math.atan(Math.hypot(dzdx, dzdy) * 3.2);
        const aspect = Math.atan2(dzdy, -dzdx);
        let v = Math.sin(ALT) * Math.cos(slope) + Math.cos(ALT) * Math.sin(slope) * Math.cos(AZ - aspect);
        // 📌 5km グリッドでは勾配が補間で均され陰影が弱くなるため、
        // 平地 (flat) からの偏差を少し拡大する。ただしシンプル様式
        // では陰影は控えめに留める（主役は行政界と地名）
        v = Math.max(0, Math.min(1, 0.5 + (v - flat) * 3.4));
        const g = Math.round(v * 255);
        sImg.data[o] = sImg.data[o + 1] = sImg.data[o + 2] = g;
        sImg.data[o + 3] = 255;
      }
    }
    sctx.putImageData(sImg, 0, 0);
    // 📌 @napi-rs/canvas は "overlay" 合成を実装しておらず素の
    // alpha 合成に落ちてしまう (実測)。そのため ImageData を
    // 直接読み書きして overlay 式で自前ブレンドする
    const base = ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
    const bd = base.data;
    const sd = sImg.data;
    const alpha = 0.32;
    for (let y = 0; y < rect.h; y++) {
      const sy = Math.min(sh - 1, Math.floor(y / step));
      for (let x = 0; x < rect.w; x++) {
        const sx = Math.min(sw - 1, Math.floor(x / step));
        const sv = sd[(sy * sw + sx) * 4] / 255;
        const o = (y * rect.w + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const b = bd[o + ch] / 255;
          const ov = b < 0.5 ? 2 * b * sv : 1 - 2 * (1 - b) * (1 - sv);
          bd[o + ch] = Math.round((b * (1 - alpha) + ov * alpha) * 255);
        }
      }
    }
    ctx.putImageData(base, rect.x, rect.y);
  }

  // 🌊 湖沼
  ctx.beginPath();
  for (const l of data.lakes) if (hits(l)) tracePoly(l.v);
  ctx.fillStyle = SEA;
  ctx.fill("evenodd");

  // 🏛️ 行政界（境界線のみ。塗りはしない）。細かい階層（admin_2）
  // を細く薄く、先に描き、admin_1 を少し強く重ねる。隣接単位同士
  // で共有する境界は二重に描かれるが同色なので見た目は変わらない
  const traceAdmin = (units: BBoxed<StreetAdminUnit>[]): void => {
    ctx.beginPath();
    for (const u of units) {
      if (!hits(u)) continue;
      for (const ring of u.v.p) {
        traceLine(ring);
        ctx.closePath();
      }
    }
  };
  traceAdmin(data.admin2);
  ctx.strokeStyle = "rgba(133,122,110,0.55)";
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.stroke();
  traceAdmin(data.admin1);
  ctx.strokeStyle = "rgba(105,95,88,0.8)";
  ctx.lineWidth = Math.max(1.3, 2.3 * scale);
  ctx.stroke();

  // 🌊⛰️ 海域名・地域名ラベル（広域表示のときだけ。斜体で
  // 水域名は青、地域名はグレー）
  if (opts.labels !== false && lonSpan >= 1.2) {
    const maxRank = lonSpan > 15 ? 4 : lonSpan > 6 ? 6 : 8;
    const placedL: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const drawAreaLabels = (
      labels: StreetLabel[], dict: Record<string, string>, color: string, baseSize: number,
    ): void => {
      ctx.textAlign = "center";
      for (const l of labels) {
        if (l.rank > maxRank) continue;
        if (l.lon < view.minLon || l.lon > view.maxLon || l.lat < view.minLat || l.lat > view.maxLat) continue;
        const p = project(l.lat, l.lon);
        const fontSize = Math.max(14, baseSize * scale);
        ctx.font = `italic ${fontSize}px ${FONT}`;
        const text = dict[l.n] ?? l.n;
        const tw = ctx.measureText(text).width;
        const box = { x0: p.x - tw / 2 - 3, y0: p.y - fontSize, x1: p.x + tw / 2 + 3, y1: p.y + 4 };
        if (box.x0 < rect.x || box.x1 > rect.x + rect.w) continue;
        if (box.y0 < rect.y || box.y1 > rect.y + rect.h) continue;
        if (placedL.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue;
        placedL.push(box);
        ctx.lineWidth = Math.max(2.4, 4 * scale);
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.strokeText(text, p.x, p.y);
        ctx.fillStyle = color;
        ctx.fillText(text, p.x, p.y);
      }
    };
    drawAreaLabels(data.marineLabels, MARINE_NAME_JA, "rgba(64,105,140,0.95)", 27);
    drawAreaLabels(data.regionLabels, REGION_NAME_JA, "rgba(105,105,98,0.95)", 25);
  }

  // 📍 地名（人口の多い順。表示幅に応じて下限を変える）
  if (opts.labels !== false) {
    const minPop = lonSpan > 6 ? 500_000 : lonSpan > 3 ? 100_000 : lonSpan > 1.5 ? 30_000 : 10_000;
    const places = data.places
      .filter((p) => p.lon >= view.minLon && p.lon <= view.maxLon && p.lat >= view.minLat && p.lat <= view.maxLat && (p.pop >= minPop || p.cap === 1))
      .sort((a, b) => b.cap - a.cap || b.pop - a.pop)
      .slice(0, 60);
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    ctx.textAlign = "left";
    for (const p of places) {
      const pt = project(p.lat, p.lon);
      const big = p.cap === 1 || p.pop >= 1_000_000;
      const fontSize = Math.max(15, (big ? 36 : p.pop >= 100_000 ? 29 : 23) * scale);
      ctx.font = `${big ? "bold " : ""}${fontSize}px ${FONT}`;
      const label = placeNameJa(p.n, p.lat);
        const tw = ctx.measureText(label).width;
      const lx = pt.x + fontSize * 0.55;
      const ly = pt.y + fontSize * 0.35;
      const box = { x0: lx - 2, y0: ly - fontSize, x1: lx + tw + 2, y1: ly + 4 };
      if (box.x1 > rect.x + rect.w || box.x0 < rect.x) continue;
      if (placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue;
      placed.push(box);
      // 📍 地点ドット
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(2.6, (big ? 6.5 : 4.5) * scale), 0, Math.PI * 2);
      ctx.fillStyle = "#3d3d3d";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(1.4, 2.2 * scale);
      ctx.stroke();
      // 🏷️ ラベル（白のハロー付き）
      ctx.lineWidth = Math.max(2.6, 4.5 * scale);
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = "#1f1f1f";
      ctx.fillText(label, lx, ly);
    }

    // 🏛️ 行政名（ラベル点に小さく控えめに。表示幅が小さい
    // ときだけ出す: admin_1 は概ね都道府県スケール、admin_2 は
    // 郡スケール。地名ラベルとの重なりは placed で回避する）
    const drawAdminLabels = (
      units: BBoxed<StreetAdminUnit>[], maxSpan: number, baseSize: number,
    ): void => {
      if (lonSpan > maxSpan) return;
      const fontSize = Math.max(13, baseSize * scale);
      ctx.font = `${fontSize}px ${FONT}`;
      ctx.textAlign = "center";
      for (const u of units) {
        if (u.v.lon < view.minLon || u.v.lon > view.maxLon || u.v.lat < view.minLat || u.v.lat > view.maxLat) continue;
        const pt = project(u.v.lat, u.v.lon);
        const tw = ctx.measureText(u.v.n).width;
        const box = { x0: pt.x - tw / 2 - 2, y0: pt.y - fontSize, x1: pt.x + tw / 2 + 2, y1: pt.y + 4 };
        if (box.x0 < rect.x || box.x1 > rect.x + rect.w) continue;
        if (box.y0 < rect.y || box.y1 > rect.y + rect.h) continue;
        if (placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue;
        placed.push(box);
        ctx.lineWidth = Math.max(2.4, 4 * scale);
        ctx.strokeStyle = "rgba(255,255,255,0.8)";
        ctx.strokeText(u.v.n, pt.x, pt.y);
        ctx.fillStyle = "rgba(92,84,76,0.95)";
        ctx.fillText(u.v.n, pt.x, pt.y);
      }
    };
    drawAdminLabels(data.admin1, 6, 21);
    drawAdminLabels(data.admin2, 1.6, 18);
  }

  // 📌 震源マーカー（ファミリー共通の様式）
  if (opts.hypo) {
    const p = project(opts.hypo.lat, opts.hypo.lon);
    if (p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h) {
      drawHypocenterMark(ctx, p.x, p.y, Math.max(13, 22 * scale));
    }
  }

  // 🏷️ 出典
  ctx.font = `${Math.max(11, 17 * scale)}px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(70,90,100,0.9)";
  ctx.fillText("出典: Natural Earth・標高データ より作成", rect.x + 10 * scale, rect.y + rect.h - 10 * scale);

  ctx.restore();
}

// 🖼️ 単体確認用: 見出し付き 2560×1440 のシンプル地図画像
export async function buildStreetMapPng(
  opts: StreetMapOptions & { title?: string; subtitle?: string },
): Promise<Buffer> {
  const W = 2560;
  const H = 1440;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0b141b";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 58px ${FONT}`;
  ctx.fillText(opts.title ?? "周辺地図", 48, 92);
  if (opts.subtitle) {
    const tw = ctx.measureText(opts.title ?? "周辺地図").width;
    ctx.font = `30px ${FONT}`;
    ctx.fillStyle = "rgba(200,220,235,0.85)";
    ctx.fillText(opts.subtitle, 48 + tw + 28, 92);
  }
  drawStreetMap(ctx, { x: 48, y: 130, w: W - 96, h: H - 178 }, opts);
  return canvas.encode("png");
}
