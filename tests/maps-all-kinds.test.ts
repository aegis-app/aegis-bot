// ==========================================
// 🧪 全種別マップ追加（停電・通信障害・気象情報）のテスト
// ==========================================
// 📌 地図が無かった3種別へ種別特化の地図を足したことの固定:
// - 停電: 市区町村×戸数の濃淡（帯色・解決・生成）
// - 通信障害: 対象エリアの都道府県単位の状態表示（表記の解決・
//   県ごとの状態・生成）
// - 気象情報: 対象地域の範囲塗り（生成・解決できない場合は
//   地図を付けない）
// 📌 あわせて MapService が3種別へ添付を返すことも固定する。
import assert from "node:assert/strict";
import test from "node:test";
import { MapService } from "../src/maps/service.js";
import type { MasterCache, MasterData } from "../src/master.js";
import {
  buildPowerOutageMapPng,
  powerOutageBandColor,
  resolvePowerOutageMunicipalities,
  POWER_OUTAGE_RECOVERED_FILL,
} from "../src/maps/power-outage-map.js";
import {
  buildTelecomOutageMapPng,
  resolvePrefectureName,
  resolveTelecomPrefs,
  telecomViewAnchors,
} from "../src/maps/telecom-outage-map.js";
import { buildWeatherInfoMapPng } from "../src/maps/weather-info-map.js";
import type { MunicipalitiesMaster } from "../src/maps/municipalities.js";
import type { MunicipalityPolygonsMaster } from "../src/maps/municipality-polygons.js";
import type { RegionPolygons } from "../src/maps/region-fill.js";
import type { PowerOutageEvent, TelecomOutageEvent, WeatherInfoEvent } from "../src/types.js";

// 📐 PNG の IHDR から寸法を読む
function pngSize(png: Buffer): { w: number; h: number } {
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
}

// 🗺️ テスト用の正方形ポリゴン（[経度, 緯度]）
function square(lon0: number, lat0: number, size = 1): [number, number][][][] {
  return [
    [
      [
        [lon0, lat0],
        [lon0 + size, lat0],
        [lon0 + size, lat0 + size],
        [lon0, lat0 + size],
        [lon0, lat0],
      ],
    ],
  ];
}

const REGIONS: RegionPolygons = {
  群馬県南部: { code: 1, pref: "群馬県", polygons: square(138.8, 36.2) },
  群馬県北部: { code: 2, pref: "群馬県", polygons: square(138.8, 36.7) },
  東京地方: { code: 3, pref: "東京都", polygons: square(139.3, 35.6) },
  神奈川県東部: { code: 4, pref: "神奈川県", polygons: square(139.5, 35.4) },
  神奈川県西部: { code: 5, pref: "神奈川県", polygons: square(139.0, 35.3) },
};

const MUNICIPALITIES: MunicipalitiesMaster["municipalities"] = {
  "10201": { code: "10201", name: "前橋市", prefCode: "10", prefName: "群馬県", lat: 36.39, lon: 139.06 },
  "10202": { code: "10202", name: "高崎市", prefCode: "10", prefName: "群馬県", lat: 36.32, lon: 139.0 },
};

const MUNI_POLYGONS: MunicipalityPolygonsMaster["municipalities"] = {
  "10201": { name: "前橋市", pref: "群馬県", polygons: square(138.95, 36.35, 0.25) },
  "10202": { name: "高崎市", pref: "群馬県", polygons: square(138.9, 36.25, 0.25) },
};

const BASE = {
  source: "sample",
  sources: ["sample"],
  receivedAt: "2026-12-03T00:00:00.000Z",
  updatedAt: "2026-12-03T00:00:00.000Z",
};

function powerEvent(patch: Partial<PowerOutageEvent> = {}): PowerOutageEvent {
  return {
    ...BASE,
    kind: "power-outage",
    key: "power-outage:tepco-pg:10",
    utilityId: "tepco-pg",
    utilityName: "東京電力パワーグリッド",
    prefCode: "10",
    prefName: "群馬県",
    status: "ongoing",
    municipalities: [
      { name: "高崎市", households: 1200, householdsLabel: "約1,200軒", lessThan: false },
      { name: "前橋市", households: 30, householdsLabel: "約30軒", lessThan: false },
    ],
    totalHouseholds: 1230,
    totalHouseholdsLabel: "約1,230軒",
    reportedAt: "2026-12-03T01:00:00+09:00",
    time: "2026-12-03T01:00:00+09:00",
    sourceUrl: "https://example.com/",
    ...patch,
  };
}

function telecomEvent(patch: Partial<TelecomOutageEvent> = {}): TelecomOutageEvent {
  return {
    ...BASE,
    kind: "telecom-outage",
    key: "telecom-outage:rakuten",
    carrier: "rakuten",
    carrierName: "楽天モバイル",
    status: "degraded",
    areas: [{ name: "東京都の一部" }, { name: "神奈川県の一部" }, { name: "群馬県の一部" }],
    startedAt: "2026-12-03T00:30:00+09:00",
    endedAt: null,
    detail: "",
    reportedAt: "2026-12-03T01:05:00+09:00",
    time: "2026-12-03T00:30:00+09:00",
    sourceUrl: "https://example.com/",
    ...patch,
  };
}

function weatherEvent(patch: Partial<WeatherInfoEvent> = {}): WeatherInfoEvent {
  return {
    ...BASE,
    kind: "weather-info",
    key: "weather-info:1",
    office: "前橋地方気象台",
    title: "大雨に関する気象情報",
    category: "大雨",
    areas: ["群馬県"],
    reportDatetime: "2026-12-03T01:00:00+09:00",
    time: "2026-12-03T01:00:00+09:00",
    headline: "",
    text: "",
    ...patch,
  };
}

// ------------------------------------------
// 🔌 停電
// ------------------------------------------
test("power-outage band colors follow the household ladder", () => {
  assert.equal(powerOutageBandColor({ households: 5000, lessThan: false }), "#d32f2f");
  assert.equal(powerOutageBandColor({ households: 500, lessThan: false }), "#ef6c00");
  assert.equal(powerOutageBandColor({ households: 150, lessThan: false }), "#f9a825");
  assert.equal(powerOutageBandColor({ households: 30, lessThan: false }), "#fdd835");
  // 📌 数値が無い・未満表記は最も淡い帯（数値があるふりをしない）
  assert.equal(powerOutageBandColor({ households: null, lessThan: true }), "#fff59d");
  assert.equal(powerOutageBandColor({ households: null, lessThan: false }), "#fff59d");
});

test("power-outage resolves municipalities within the event prefecture only", () => {
  const resolved = resolvePowerOutageMunicipalities(powerEvent(), MUNICIPALITIES);
  assert.deepEqual(resolved.map((r) => r.entry.name), ["高崎市", "前橋市"]);
  // 📌 他県の同名市区町村は引かない（都道府県の手がかりが必須）
  const other = resolvePowerOutageMunicipalities(
    powerEvent({ prefCode: "11", prefName: "埼玉県" }),
    MUNICIPALITIES,
  );
  assert.equal(other.length, 0);
});

test("power-outage map renders 1280x720 and returns null when nothing resolves", async () => {
  const png = await buildPowerOutageMapPng(powerEvent(), MUNICIPALITIES, MUNI_POLYGONS);
  assert.ok(png);
  assert.deepEqual(pngSize(png), { w: 1280, h: 720 });
  const none = await buildPowerOutageMapPng(
    powerEvent({ municipalities: [{ name: "存在しない市", households: 10, householdsLabel: "約10軒", lessThan: false }] }),
    MUNICIPALITIES,
    MUNI_POLYGONS,
  );
  assert.equal(none, null);
});

test("power-outage recovered map uses the recovered fill", () => {
  const resolved = resolvePowerOutageMunicipalities(powerEvent({ status: "recovered" }), MUNICIPALITIES);
  assert.ok(resolved.length > 0);
  assert.ok(resolved.every((r) => r.color === POWER_OUTAGE_RECOVERED_FILL));
});

// ------------------------------------------
// 📶 通信障害
// ------------------------------------------
test("telecom area names resolve to prefectures only when unambiguous", () => {
  assert.equal(resolvePrefectureName("東京都の一部"), "東京都");
  assert.equal(resolvePrefectureName("群馬県全域"), "群馬県");
  assert.equal(resolvePrefectureName("京都府"), "京都府");
  assert.equal(resolvePrefectureName("京都"), "京都府");
  // 📌 地方名・複合表記は都道府県を1つに決められないため引かない
  assert.equal(resolvePrefectureName("関東地方"), null);
  assert.equal(resolvePrefectureName("東京都、神奈川県"), null);
});

test("telecom per-prefecture status wins over the event status (docomo form)", () => {
  const e = telecomEvent({
    carrier: "docomo",
    status: "degraded",
    areas: [
      { name: "東京都", status: "down" },
      { name: "群馬県", status: "degraded" },
      { name: "関東地方" },
    ],
  });
  const { resolved, unresolved } = resolveTelecomPrefs(e, REGIONS);
  const byPref = new Map(resolved.map((r) => [r.prefName, r.status]));
  assert.equal(byPref.get("東京都"), "down");
  assert.equal(byPref.get("群馬県"), "degraded");
  assert.deepEqual(unresolved, ["関東地方"]);
});

test("telecom view anchors exclude far island regions for local events only", () => {
  const withIslands: RegionPolygons = {
    ...REGIONS,
    小笠原: { code: 9, pref: "東京都", polygons: square(142, 27, 0.5) },
  };
  const names = ["群馬県南部", "群馬県北部", "東京地方", "神奈川県東部", "神奈川県西部", "小笠原"];
  // 📌 少数県では島嶼区域を画角から外し、緯度幅が 5.5 度以内に収まる
  const local = telecomViewAnchors(withIslands, names, 3);
  const lats = local.map((a) => a.lat);
  assert.ok(Math.max(...lats) - Math.min(...lats) <= 5.5 + 1);
  // 📌 全国規模（7県超）では絞り込みを働かせない
  const wide = telecomViewAnchors(withIslands, names, 10);
  const wideLats = wide.map((a) => a.lat);
  assert.ok(Math.max(...wideLats) - Math.min(...wideLats) > 5.5);
});

test("telecom map renders 1280x720 and returns null when no area resolves", async () => {
  const png = await buildTelecomOutageMapPng(telecomEvent(), REGIONS);
  assert.ok(png);
  assert.deepEqual(pngSize(png), { w: 1280, h: 720 });
  const none = await buildTelecomOutageMapPng(
    telecomEvent({ areas: [{ name: "関東地方の一部" }] }),
    REGIONS,
  );
  assert.equal(none, null);
});

// ------------------------------------------
// 🌦️ 気象情報
// ------------------------------------------
test("weather-info map renders 1280x720 for a prefecture area", async () => {
  const png = await buildWeatherInfoMapPng(weatherEvent(), REGIONS, null);
  assert.ok(png);
  assert.deepEqual(pngSize(png), { w: 1280, h: 720 });
});

test("weather-info map is not fabricated for unresolvable areas", async () => {
  const png = await buildWeatherInfoMapPng(weatherEvent({ areas: ["全国"] }), REGIONS, null);
  assert.equal(png, null);
});

// ------------------------------------------
// 📡 MapService の配線
// ------------------------------------------
test("MapService attaches maps for the three newly covered kinds", async () => {
  const fixtures: Record<string, unknown> = {
    "eew-polygons": { regions: REGIONS },
    municipalities: { municipalities: MUNICIPALITIES },
    "municipality-polygons": { municipalities: MUNI_POLYGONS },
    "primary-areas": null,
  };
  const cache = {
    get: async (name: string) => fixtures[name] ?? null,
  } as unknown as MasterCache;
  const startup: MasterData = { index: [], stations: [], stationPrefs: {}, loadedAt: null };
  const service = new MapService(cache, () => startup);
  const power = await service.generate(powerEvent());
  assert.equal(power?.name, "power-outage-map.png");
  const telecom = await service.generate(telecomEvent());
  assert.equal(telecom?.name, "telecom-outage-map.png");
  const weather = await service.generate(weatherEvent());
  assert.equal(weather?.name, "weather-info-map.png");
});
