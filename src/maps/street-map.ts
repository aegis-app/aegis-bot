// ==========================================
// 🗺️ OSM 風ストリートマップ（自前描画）
// ==========================================
// 📌 OpenStreetMap の標準レイヤーのような見た目（淡い陸色・
// 水色の水域・色分けされた道路・地名ラベル）を、同梱データ
// から自前で描く。データはすべて Natural Earth 10m
// （パブリックドメイン。assets/osmstyle/）で、OSM のデータ
// 自体は使わない（スタイルの模倣のみ）。陸地ポリゴンは
// 世界地図と同じ countries-50m を使う。
// 🎨 配色は OSM 標準レイヤーの慣例に寄せる: 陸 #f2efe9、
// 水 #aad3df、市街地 #e3ddd3、高速/幹線 #e990a0、
// 主要道路 #fdd7a1、一般主要道路は白＋グレーの縁取り。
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
export interface StreetRoad { c: number; l: [number, number][] }
export interface StreetRiver { w: number; l: [number, number][] }
export interface StreetPlace { n: string; lat: number; lon: number; pop: number; cap: number; rank: number }
export interface StreetLabel { n: string; lat: number; lon: number; rank: number; cla?: string }
export interface StreetAirport { n: string; lat: number; lon: number; iata: string }

interface BBoxed<T> { v: T; minX: number; minY: number; maxX: number; maxY: number }

interface StreetData {
  land: BBoxed<[number, number][][]>[];
  roads: BBoxed<StreetRoad>[];
  railroads: BBoxed<[number, number][]>[];
  rivers: BBoxed<StreetRiver>[];
  lakes: BBoxed<[number, number][][]>[];
  urban: BBoxed<[number, number][][]>[];
  parks: BBoxed<[number, number][][]>[];
  glaciers: BBoxed<[number, number][][]>[];
  places: StreetPlace[];
  marineLabels: StreetLabel[];
  regionLabels: StreetLabel[];
  airports: StreetAirport[];
}

let cached: StreetData | null = null;

function bboxOfLine(l: [number, number][]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of l) {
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
export function loadStreetData(): StreetData {
  if (cached) return cached;
  const empty: StreetData = {
    land: [], roads: [], railroads: [], rivers: [], lakes: [], urban: [],
    parks: [], glaciers: [], places: [], marineLabels: [], regionLabels: [], airports: [],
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
      roads: readAll<StreetRoad>("roads").map((v) => ({ v, ...bboxOfLine(v.l) })),
      railroads: readAll<[number, number][]>("railroads").map((v) => ({ v, ...bboxOfLine(v) })),
      rivers: readAll<StreetRiver>("rivers").map((v) => ({ v, ...bboxOfLine(v.l) })),
      lakes: readAll<[number, number][][]>("lakes").map((v) => ({ v, ...bboxOfPoly(v) })),
      urban: readAll<[number, number][][]>("urban").map((v) => ({ v, ...bboxOfPoly(v) })),
      parks: readAll<[number, number][][]>("parks").map((v) => ({ v, ...bboxOfPoly(v) })),
      glaciers: readAll<[number, number][][]>("glaciers").map((v) => ({ v, ...bboxOfPoly(v) })),
      places: readAll<StreetPlace>("places"),
      marineLabels: readAll<StreetLabel>("marine-labels"),
      regionLabels: readAll<StreetLabel>("region-labels"),
      airports: readAll<StreetAirport>("airports"),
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
    roads: d.roads.length, railroads: d.railroads.length, rivers: d.rivers.length,
    lakes: d.lakes.length, urban: d.urban.length, places: d.places.length,
    parks: d.parks.length, glaciers: d.glaciers.length,
    marineLabels: d.marineLabels.length, regionLabels: d.regionLabels.length,
    airports: d.airports.length,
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
const URBAN = "#e0d9cb";
const ROAD_STYLE: Record<number, { fill: string; casing: string }> = {
  0: { fill: "#e87f95", casing: "#bd4f68" },
  1: { fill: "#f7c873", casing: "#cf9f45" },
  2: { fill: "#ffffff", casing: "#989898" },
};

// 🖌️ rect 内に OSM 風ストリートマップを描く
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

  // 🏙️ 市街地
  ctx.beginPath();
  for (const u of data.urban) if (hits(u)) tracePoly(u.v);
  ctx.fillStyle = URBAN;
  ctx.fill("evenodd");

  // 🌳 公園・保護区（緑地）
  ctx.beginPath();
  for (const p of data.parks) if (hits(p)) tracePoly(p.v);
  ctx.fillStyle = "#aed69b";
  ctx.fill("evenodd");

  // 🧊 氷河・氷原
  ctx.beginPath();
  for (const g of data.glaciers) if (hits(g)) tracePoly(g.v);
  ctx.fillStyle = "#f4f8fa";
  ctx.fill("evenodd");
  ctx.strokeStyle = "rgba(150,180,200,0.7)";
  ctx.lineWidth = Math.max(1, 1.2 * scale);
  ctx.stroke();

  // ⛰️ 陰影起伏（標高グリッドから。平地は中立グレー＝変化なしに
  // なるよう overlay 合成する。海（標高0以下）は陰影を付けない）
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
        // 平地 (flat) からの偏差を拡大して尾根・谷の向きが読める
        // コントラストにする
        v = Math.max(0, Math.min(1, 0.5 + (v - flat) * 4.2));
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
    const alpha = 0.6;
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

  // 🏞️ 河川
  for (const w of [1, 2]) {
    ctx.beginPath();
    for (const r of data.rivers) if (r.v.w === w && hits(r)) traceLine(r.v.l);
    ctx.strokeStyle = "#7fb6d5";
    ctx.lineWidth = Math.max(1.2, (w === 2 ? 4.4 : 2.6) * scale);
    ctx.stroke();
  }

  // 🚃 鉄道（白の下地＋濃グレーの破線）
  ctx.beginPath();
  for (const r of data.railroads) if (hits(r)) traceLine(r.v);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(1.8, 4.2 * scale);
  ctx.stroke();
  ctx.beginPath();
  for (const r of data.railroads) if (hits(r)) traceLine(r.v);
  ctx.strokeStyle = "#5f5f5f";
  ctx.lineWidth = Math.max(1.2, 2.2 * scale);
  ctx.setLineDash([9 * scale, 6 * scale]);
  ctx.stroke();
  ctx.setLineDash([]);

  // 🛣️ 道路（縁取り→塗りの順、一般→主要→幹線の順に重ねる）
  // 📐 表示幅が狭い（拡大）ほど線を太くして、くっきり読めるように
  // する（幅は px 固定だと縮小表示で埋もれるため）
  const widthBoost = Math.min(2.2, Math.max(0.85, 1.7 / Math.max(0.3, lonSpan)));
  for (const pass of ["casing", "fill"] as const) {
    for (const cls of [2, 1, 0]) {
      const st = ROAD_STYLE[cls];
      ctx.beginPath();
      for (const r of data.roads) if (r.v.c === cls && hits(r)) traceLine(r.v.l);
      ctx.strokeStyle = pass === "casing" ? st.casing : st.fill;
      const base = cls === 0 ? 10.5 : cls === 1 ? 7.5 : 5;
      ctx.lineWidth = Math.max(1.2, base * scale * widthBoost * (pass === "casing" ? 1.4 : 1));
      ctx.lineCap = "round";
      ctx.stroke();
    }
  }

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
      // 🏷️ ラベル（白のハロー付き＝OSM 風）
      ctx.lineWidth = Math.max(2.6, 4.5 * scale);
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = "#1f1f1f";
      ctx.fillText(label, lx, ly);
    }

    // ✈️ 空港（拡大表示のときだけ。地名ラベルとの重なりを避ける）
    if (lonSpan <= 3) {
      const fontSize = Math.max(13, 20 * scale);
      ctx.font = `${fontSize}px ${FONT}`;
      ctx.textAlign = "left";
      for (const a of data.airports) {
        if (a.lon < view.minLon || a.lon > view.maxLon || a.lat < view.minLat || a.lat > view.maxLat) continue;
        const pt = project(a.lat, a.lon);
        const label = a.iata ? `${placeNameJa(a.n, a.lat)} (${a.iata})` : placeNameJa(a.n, a.lat);
        const tw = ctx.measureText(label).width;
        const lx = pt.x + fontSize * 0.6;
        const ly = pt.y + fontSize * 0.35;
        const box = { x0: lx - 2, y0: ly - fontSize, x1: lx + tw + 2, y1: ly + 4 };
        if (box.x1 > rect.x + rect.w || box.x0 < rect.x) continue;
        if (placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue;
        placed.push(box);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(2.4, 4.6 * scale), 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.strokeStyle = "#666666";
        ctx.lineWidth = Math.max(1.2, 2 * scale);
        ctx.stroke();
        ctx.lineWidth = Math.max(2.2, 3.6 * scale);
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = "#444444";
        ctx.fillText(label, lx, ly);
      }
    }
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

// 🖼️ 単体確認用: 見出し付き 2560×1440 のストリートマップ画像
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
  ctx.fillText(opts.title ?? "ストリートマップ", 48, 92);
  if (opts.subtitle) {
    const tw = ctx.measureText(opts.title ?? "ストリートマップ").width;
    ctx.font = `30px ${FONT}`;
    ctx.fillStyle = "rgba(200,220,235,0.85)";
    ctx.fillText(opts.subtitle, 48 + tw + 28, 92);
  }
  drawStreetMap(ctx, { x: 48, y: 130, w: W - 96, h: H - 178 }, opts);
  return canvas.encode("png");
}
