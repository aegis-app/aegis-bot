import assert from "node:assert/strict";
import test from "node:test";
import { buildStreetMapPng, elevationAt, loadStreetData, streetDataCounts } from "../src/maps/street-map.js";
import { placeNameJa } from "../src/maps/place-names-ja.js";

test("street data: 全データセットが読み込める", () => {
  const counts = streetDataCounts();
  assert.ok(counts.land > 100, `land=${counts.land}`);
  assert.ok(counts.roads > 1000, `roads=${counts.roads}`);
  assert.ok(counts.railroads > 1000, `railroads=${counts.railroads}`);
  assert.ok(counts.rivers > 1000, `rivers=${counts.rivers}`);
  assert.ok(counts.lakes > 100, `lakes=${counts.lakes}`);
  assert.ok(counts.urban > 100, `urban=${counts.urban}`);
  assert.ok(counts.places > 1000, `places=${counts.places}`);
  assert.ok(counts.parks > 10, `parks=${counts.parks}`);
  assert.ok(counts.glaciers > 100, `glaciers=${counts.glaciers}`);
  assert.ok(counts.marineLabels > 100, `marineLabels=${counts.marineLabels}`);
  assert.ok(counts.regionLabels > 100, `regionLabels=${counts.regionLabels}`);
  assert.ok(counts.airports > 100, `airports=${counts.airports}`);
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
