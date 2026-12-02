import assert from "node:assert/strict";
import test from "node:test";
import { buildStreetMapPng, elevationAt, loadStreetData, streetDataCounts } from "../src/maps/street-map.js";
import { placeNameJa } from "../src/maps/place-names-ja.js";

test("street data: 全データセットが読み込める", () => {
  const counts = streetDataCounts();
  assert.ok(counts.land > 100, `land=${counts.land}`);
  assert.ok(counts.lakes > 100, `lakes=${counts.lakes}`);
  assert.ok(counts.admin1 > 1000, `admin1=${counts.admin1}`);
  assert.ok(counts.admin2 > 1000, `admin2=${counts.admin2}`);
  assert.ok(counts.places > 1000, `places=${counts.places}`);
  assert.ok(counts.marineLabels > 100, `marineLabels=${counts.marineLabels}`);
  assert.ok(counts.regionLabels > 100, `regionLabels=${counts.regionLabels}`);
});

test("street data: 行政界は日本語名付きで、日本は都道府県・台湾は県市が最細", () => {
  const d = loadStreetData();
  // 📌 NE 10m の admin_2 は米国の郡のみで日本・台湾には無い。
  // 日本の最細は admin_1 の都道府県、台湾は admin_1 の県・市
  const nagano = d.admin1.find((u) => u.v.n === "長野県");
  assert.ok(nagano, "長野県が見つからない");
  assert.ok(nagano.v.p.length > 0, "長野県に境界リングが無い");
  const taipei = d.admin1.find((u) => u.v.n === "台北市");
  assert.ok(taipei, "台北市が見つからない");
  const la = d.admin2.find((u) => u.v.n === "ロサンゼルス郡");
  assert.ok(la, "ロサンゼルス郡が見つからない");
});

test("placeNameJa: 主要都市は日本語表記、同名都市は緯度で判別", () => {
  assert.equal(placeNameJa("Taipei"), "台北");
  assert.equal(placeNameJa("New York"), "ニューヨーク");
  assert.equal(placeNameJa("Beijing"), "北京");
  assert.equal(placeNameJa("Busan"), "釜山");
  assert.equal(placeNameJa("Kochi", 33.5), "高知");
  assert.equal(placeNameJa("Kochi", 9.97), "コーチ");
  assert.equal(placeNameJa("Nowhere Town"), "Nowhere Town");
});

test("elevationAt: 富士山は 2500m 超、太平洋は 0", () => {
  // 📌 0.05° (約5km) グリッドでは独立峰の山頂はセル平均で低く
  // 出る (実標高 3776m に対し約2700m)。桁が合うことの確認に留める
  const fuji = elevationAt(35.36, 138.73);
  assert.ok(fuji > 2500, `fuji=${fuji}`);
  assert.equal(elevationAt(30.0, 160.0), 0);
});

test("street data: 地名に首都と大都市が含まれる", () => {
  const d = loadStreetData();
  const tokyo = d.places.find((p) => p.n === "Tokyo");
  assert.ok(tokyo, "Tokyo が見つからない");
  assert.equal(tokyo.cap, 1);
});

test("buildStreetMapPng: PNG が返る", async () => {
  const png = await buildStreetMapPng({
    centerLat: 25.05, centerLon: 121.55, spanLonDeg: 1.2,
    hypo: { lat: 25.0, lon: 121.9 }, title: "テスト",
  });
  assert.ok(png.length > 10000);
  assert.equal(png.subarray(0, 4).toString("hex"), "89504e47");
});
