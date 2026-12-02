import assert from "node:assert/strict";
import test from "node:test";
import { buildStreetMapPng, loadStreetData, streetDataCounts } from "../src/maps/street-map.js";

test("street data: 全データセットが読み込める", () => {
  const counts = streetDataCounts();
  assert.ok(counts.land > 100, `land=${counts.land}`);
  assert.ok(counts.roads > 1000, `roads=${counts.roads}`);
  assert.ok(counts.railroads > 1000, `railroads=${counts.railroads}`);
  assert.ok(counts.rivers > 1000, `rivers=${counts.rivers}`);
  assert.ok(counts.lakes > 100, `lakes=${counts.lakes}`);
  assert.ok(counts.urban > 100, `urban=${counts.urban}`);
  assert.ok(counts.places > 1000, `places=${counts.places}`);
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
