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
import { drawHypocenterMark, FONT } from "./core.js";
import { loadWorldCountries } from "./world-map.js";

// ------------------------------------------
// 🗂️ データ読み込み（index.json の分割ファイル群）
// ------------------------------------------
export interface StreetRoad { c: number; l: [number, number][] }
export interface StreetRiver { w: number; l: [number, number][] }
export interface StreetPlace { n: string; lat: number; lon: number; pop: number; cap: number; rank: number }

interface BBoxed<T> { v: T; minX: number; minY: number; maxX: number; maxY: number }

interface StreetData {
  land: BBoxed<[number, number][][]>[];
  roads: BBoxed<StreetRoad>[];
  railroads: BBoxed<[number, number][]>[];
  rivers: BBoxed<StreetRiver>[];
  lakes: BBoxed<[number, number][][]>[];
  urban: BBoxed<[number, number][][]>[];
  places: StreetPlace[];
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
  const empty: StreetData = { land: [], roads: [], railroads: [], rivers: [], lakes: [], urban: [], places: [] };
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
      places: readAll<StreetPlace>("places"),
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
  };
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
      const tw = ctx.measureText(p.n).width;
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
      ctx.strokeText(p.n, lx, ly);
      ctx.fillStyle = "#1f1f1f";
      ctx.fillText(p.n, lx, ly);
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
  ctx.fillText("出典: Natural Earth より作成", rect.x + 10 * scale, rect.y + rect.h - 10 * scale);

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
