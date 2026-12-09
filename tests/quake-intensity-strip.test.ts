// ==========================================
// 🧪 震度別ストリップ（地震レポート図の下部帯）の回帰テスト
// ==========================================
// 📌 帯の件数はペイロードの points を震度階級ごとに数えた値
// そのもので、地図マーカーの都道府県代表点への寄せや座標解決
// の成否に依らない。ここでは集計（純粋関数）の規則と、実描画
// で帯のセルが公式色で塗られることを固定する。
import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { buildStationCoordIndex } from "../src/master.js";
import {
  buildQuakeMapPng,
  INTENSITY_STRIP_H,
  intensityStripTitle,
  quakeIntensityStrip,
} from "../src/maps/quake-map.js";
import { CREDIT_BAND_H, MAP_H, scaleColor } from "../src/maps/core.js";
import type { QuakeEvent } from "../src/types.js";

// 📍 群馬県の実在観測点（tests/map-golden.test.ts と同じ実地点列）
const GUNMA_STATIONS = [
  { addr: "前橋市大手町", lat: 36.39, lon: 139.06 },
  { addr: "前橋市堀越町", lat: 36.42, lon: 139.1 },
  { addr: "高崎市高松町", lat: 36.32, lon: 139.0 },
  { addr: "桐生市元宿町", lat: 36.41, lon: 139.33 },
  { addr: "沼田市下久屋町", lat: 36.63, lon: 139.18 },
  { addr: "藤岡市中栗須", lat: 36.26, lon: 139.07 },
  { addr: "渋川市北橘町", lat: 36.55, lon: 139.03 },
  { addr: "富岡市七日市", lat: 36.26, lon: 138.89 },
];

function quakeEvent(points: QuakeEvent["points"]): QuakeEvent {
  return {
    source: "sample",
    sources: ["sample"],
    receivedAt: "2026-11-27T01:00:00.000Z",
    updatedAt: "2026-11-27T01:00:00.000Z",
    kind: "quake",
    key: "q",
    telegramId: "t",
    time: "2026/11/27 10:00:00",
    announcedTime: "2026/11/27 10:02:00",
    originTime: null,
    hypocenter: "群馬県南部",
    magnitude: 4.0,
    depthKm: 40,
    maxScale: 50,
    tsunamiKind: "None",
    tsunamiText: null,
    foreign: false,
    issueType: "DetailScale",
    issueCorrect: "",
    lat: 36.3,
    lon: 139.0,
    topPoint: null,
    topPointIsArea: false,
    prefScales: [{ pref: "群馬県", scale: 50 }],
    points,
  } as QuakeEvent;
}

test("震度別ストリップ: 階級ごとに数え、間の階級は0件でセルを出す", () => {
  const strip = quakeIntensityStrip(
    quakeEvent([
      { pref: "群馬県", name: "前橋市大手町", scale: 50, isArea: false },
      { pref: "群馬県", name: "高崎市高松町", scale: 50, isArea: false },
      { pref: "群馬県", name: "桐生市元宿町", scale: 10, isArea: false },
    ]),
  );
  assert.ok(strip);
  // 📐 震度1から最大（5強）まで連続して並び、間は0件
  assert.deepEqual(
    strip.cells.map((c) => [c.scale, c.count]),
    [
      [10, 1],
      [20, 0],
      [30, 0],
      [40, 0],
      [45, 0],
      [50, 2],
    ],
  );
  assert.equal(strip.unit, "stations");
});

test("震度別ストリップ: 単位は点の種別で決まる（区域のみ／混在）", () => {
  const areas = quakeIntensityStrip(
    quakeEvent([{ pref: "熊本県", name: "熊本県天草・芦北", scale: 30, isArea: true }]),
  );
  assert.equal(areas?.unit, "areas");
  const mixed = quakeIntensityStrip(
    quakeEvent([
      { pref: "熊本県", name: "熊本県天草・芦北", scale: 30, isArea: true },
      { pref: "群馬県", name: "前橋市大手町", scale: 30, isArea: false },
    ]),
  );
  assert.equal(mixed?.unit, "mixed");
  // 📝 標題は単位に追随し、英語サブも併記する
  assert.deepEqual(intensityStripTitle("stations"), {
    main: "震度別 観測地点数",
    sub: "Stations by Intensity",
  });
  assert.deepEqual(intensityStripTitle("areas"), { main: "震度別 区域数", sub: "Areas by Intensity" });
  assert.deepEqual(intensityStripTitle("mixed"), {
    main: "震度別 観測地点・区域数",
    sub: "Stations & Areas by Intensity",
  });
});

test("震度別ストリップ: 数えられない点だけなら帯を出さない", () => {
  // 📌 階級として読めないコード（0 や未知の値）は数えない
  const unknown = quakeIntensityStrip(
    quakeEvent([
      { pref: "群馬県", name: "前橋市大手町", scale: 0, isArea: false },
      { pref: "群馬県", name: "高崎市高松町", scale: 25, isArea: false },
    ]),
  );
  assert.equal(unknown, null);
  assert.equal(quakeIntensityStrip(quakeEvent([])), null);
});

// 🖼️ PNG を復号して1画素の色を読む
async function pixelAt(png: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const img = await loadImage(png);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function hexToRgb(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

test("震度別ストリップ: 実描画で帯のセルが公式色で塗られ、寸法は 1280×720 のまま", async () => {
  // 📌 全点が震度5強（50）の実地点列。帯は震度1〜5強の6セルで、
  // 5強のセルだけが件数8、他は0件になる
  const e = quakeEvent(
    GUNMA_STATIONS.map((s) => ({ name: s.addr, pref: "群馬県", scale: 50, isArea: false })),
  );
  const png = await buildQuakeMapPng(e, buildStationCoordIndex(GUNMA_STATIONS));
  assert.ok(png);
  assert.equal(png.readUInt32BE(16), 1280);
  assert.equal(png.readUInt32BE(20), 720);
  // 📐 帯の上端 = キャンバス下端 − クレジット帯 − 帯の高さ。
  // セルの左上隅の内側（文字に触れない位置）を探色する
  const stripTop = MAP_H - CREDIT_BAND_H - INTENSITY_STRIP_H;
  const cellY = stripTop + 9;
  // 📐 セル列の幾何（quake-map の配置規則と同じ式）
  const cellsX = 150;
  const cellsW = 960 - 8 - cellsX;
  const cellW = (cellsW - 4 * 5) / 6;
  const firstCell = await pixelAt(png, Math.floor(cellsX + 3), cellY);
  assert.deepEqual(firstCell, hexToRgb(scaleColor(10)), "震度1（0件）のセルが公式色で塗られる");
  const lastCellX = Math.floor(cellsX + 5 * (cellW + 4) + 3);
  const lastCell = await pixelAt(png, lastCellX, cellY);
  assert.deepEqual(lastCell, hexToRgb(scaleColor(50)), "震度5強（8件）のセルが公式色で塗られる");
});

test("震度別ストリップ: 観測点が無い震源のみの図では帯を付けない", async () => {
  // 📌 国外地震で国内の震度観測が無い形（points 空・震源あり）。
  // 帯の集計が null になり、図は従来どおり震源情報として描かれる
  const e = { ...quakeEvent([]), foreign: true, maxScale: -1 };
  assert.equal(quakeIntensityStrip(e), null);
  const png = await buildQuakeMapPng(e, new Map());
  assert.ok(png);
  assert.equal(png.readUInt32BE(16), 1280);
  assert.equal(png.readUInt32BE(20), 720);
});
