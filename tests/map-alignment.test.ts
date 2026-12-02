// ==========================================
// 🧭 地図の位置合わせ（ズレ）回帰テスト
// ==========================================
// 2026-12-03 の実測で判明した不整合の再発防止:
// - 射影そのもの（Web メルカトル / 正距円筒）に系統的なずれは無い
//   （基準点の内包・描画ピクセル照合で確認済み）
// - 一方、下地の NE 10m 行政界は公式データ（国土数値情報・
//   Geoshape 等）由来の正確な境界から、県境で中央値 0.32km /
//   p90 1.43km / 最大 6.9km ずれており、中ズーム（幅 5〜11°）
//   のレポート図では重畳する塗り（正確な地理に従う）が県境を
//   越えて見えた。修正は street-map の高精度レイヤー適用範囲を
//   12° まで広げ、下地の陸地・県境を正確な境界に一致させた。
// このファイルは (1) 基準点が正しい行政区画に入ること、
// (2) 中ズームで高精度レイヤーが効くこと、(3) 描画された県境線が
// 高精度の線データと一致すること、を固定する。
import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import {
  ACCURATE_MAX_SPAN,
  drawStreetMap,
  loadAccurateAdmin,
  loadAccurateCountry,
  loadStreetData,
} from "../src/maps/street-map.js";
import { computeMapView, projectInView, MAP_H, MAP_W } from "../src/maps/core.js";
import { countryAt } from "../src/maps/region-maps.js";
import { worldMaskAt } from "../src/maps/world-map.js";

// 📍 リング列（[lon, lat] 列）への点の内包判定（偶奇規則）
function pointInRings(lon: number, lat: number, rings: [number, number][][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

// 🏛️ 都道府県コード（JIS 順）→ 正式名
const PREF_NAMES = [
  "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県",
  "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府", "兵庫県",
  "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県",
  "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
];

// 🏛️ 県庁所在地（市役所・都庁の所在地）
const CAPITALS: { pref: string; lat: number; lon: number }[] = [
  { pref: "北海道", lat: 43.0642, lon: 141.3469 },
  { pref: "青森県", lat: 40.8246, lon: 140.7400 },
  { pref: "岩手県", lat: 39.7036, lon: 141.1527 },
  { pref: "宮城県", lat: 38.2682, lon: 140.8694 },
  { pref: "秋田県", lat: 39.7186, lon: 140.1024 },
  { pref: "山形県", lat: 38.2554, lon: 140.3396 },
  { pref: "福島県", lat: 37.7503, lon: 140.4676 },
  { pref: "茨城県", lat: 36.3418, lon: 140.4468 },
  { pref: "栃木県", lat: 36.5551, lon: 139.8828 },
  { pref: "群馬県", lat: 36.3895, lon: 139.0634 },
  { pref: "埼玉県", lat: 35.8617, lon: 139.6455 },
  { pref: "千葉県", lat: 35.6074, lon: 140.1065 },
  { pref: "東京都", lat: 35.6895, lon: 139.6917 },
  { pref: "神奈川県", lat: 35.4437, lon: 139.6380 },
  { pref: "新潟県", lat: 37.9022, lon: 139.0236 },
  { pref: "富山県", lat: 36.6959, lon: 137.2137 },
  { pref: "石川県", lat: 36.5613, lon: 136.6562 },
  { pref: "福井県", lat: 36.0652, lon: 136.2216 },
  { pref: "山梨県", lat: 35.6642, lon: 138.5684 },
  { pref: "長野県", lat: 36.6513, lon: 138.1810 },
  { pref: "岐阜県", lat: 35.4233, lon: 136.7607 },
  { pref: "静岡県", lat: 34.9769, lon: 138.3831 },
  { pref: "愛知県", lat: 35.1815, lon: 136.9066 },
  { pref: "三重県", lat: 34.7303, lon: 136.5086 },
  { pref: "滋賀県", lat: 35.0045, lon: 135.8686 },
  { pref: "京都府", lat: 35.0116, lon: 135.7681 },
  { pref: "大阪府", lat: 34.6937, lon: 135.5023 },
  { pref: "兵庫県", lat: 34.6901, lon: 135.1956 },
  { pref: "奈良県", lat: 34.6851, lon: 135.8049 },
  { pref: "和歌山県", lat: 34.2261, lon: 135.1675 },
  { pref: "鳥取県", lat: 35.5011, lon: 134.2351 },
  { pref: "島根県", lat: 35.4723, lon: 133.0505 },
  { pref: "岡山県", lat: 34.6551, lon: 133.9195 },
  { pref: "広島県", lat: 34.3853, lon: 132.4553 },
  { pref: "山口県", lat: 34.1861, lon: 131.4705 },
  { pref: "徳島県", lat: 34.0703, lon: 134.5548 },
  { pref: "香川県", lat: 34.3401, lon: 134.0434 },
  { pref: "愛媛県", lat: 33.8392, lon: 132.7657 },
  { pref: "高知県", lat: 33.5597, lon: 133.5311 },
  { pref: "福岡県", lat: 33.5904, lon: 130.4017 },
  { pref: "佐賀県", lat: 33.2635, lon: 130.3009 },
  { pref: "長崎県", lat: 32.7503, lon: 129.8779 },
  { pref: "熊本県", lat: 32.8062, lon: 130.7058 },
  { pref: "大分県", lat: 33.2382, lon: 131.6126 },
  { pref: "宮崎県", lat: 31.9111, lon: 131.4202 },
  { pref: "鹿児島県", lat: 31.5602, lon: 130.5581 },
  { pref: "沖縄県", lat: 26.2124, lon: 127.6809 },
];

test("位置合わせ: 県庁所在地は自県の高精度ポリゴン（市区町村の和集合）内にある", () => {
  const jp = loadAccurateCountry("JPN");
  assert.ok(jp, "JPN の高精度データが読めない");
  const ringsByPref = new Map<string, [number, number][][]>();
  for (const u of jp.units) {
    const code = Number(u.v.pr);
    if (!Number.isFinite(code) || code < 1 || code > 47) continue;
    const name = PREF_NAMES[code - 1];
    const list = ringsByPref.get(name) ?? [];
    list.push(...u.v.p);
    ringsByPref.set(name, list);
  }
  assert.equal(ringsByPref.size, 47, "47 都道府県ぶんの和集合が作れない");
  for (const c of CAPITALS) {
    const rings = ringsByPref.get(c.pref)!;
    assert.ok(
      pointInRings(c.lon, c.lat, rings),
      `${c.pref} の県庁所在地 (${c.lat}, ${c.lon}) が自県の外にある`,
    );
  }
});

test("位置合わせ: 東京駅は千代田区内、大阪駅は大阪市北区内にある", () => {
  const jp = loadAccurateCountry("JPN");
  assert.ok(jp);
  const chiyoda = jp.units.find((u) => u.v.n === "千代田区");
  assert.ok(chiyoda, "千代田区が見つからない");
  assert.ok(pointInRings(139.7671, 35.6812, chiyoda.v.p), "東京駅が千代田区の外");
  const kita = jp.units.find((u) => u.v.n === "大阪市北区");
  assert.ok(kita, "大阪市北区が見つからない");
  assert.ok(pointInRings(135.4959, 34.7025, kita.v.p), "大阪駅が大阪市北区の外");
});

test("位置合わせ: 高精度レイヤーは中ズーム（幅 10.5°）でも効き、全国表示では効かない", () => {
  // 📐 ズーム7相当（幅 10.5°）の関東表示 → 日本の高精度データが有効
  const mid = loadAccurateAdmin(
    { minLon: 136.0, minLat: 34.0, maxLon: 146.5, maxLat: 39.5 },
    10.5,
  );
  assert.ok(mid.usedJp && mid.countries.has("JPN"), "中ズームで JPN が有効にならない");
  assert.ok(mid.units.length > 0 && mid.prefLines.length > 0, "中ズームで境界データが空");
  // 📐 適用上限ちょうどは有効、上限超は無効（全国表示は NE のまま）
  assert.ok(ACCURATE_MAX_SPAN >= 10.5 && ACCURATE_MAX_SPAN < 21, "適用範囲が想定外");
  const wide = loadAccurateAdmin(
    { minLon: 129.0, minLat: 31.0, maxLon: 150.0, maxLat: 46.0 },
    21,
  );
  assert.equal(wide.units.length, 0, "全国表示で高精度レイヤーが出てしまう");
});

test("位置合わせ: 地域・世界図の国判定は基準点で正しい", () => {
  assert.equal(countryAt(35.6812, 139.7671)?.name, "Japan", "東京駅");
  assert.equal(countryAt(34.7025, 135.4959)?.name, "Japan", "大阪駅");
  assert.equal(countryAt(43.0686, 141.3508)?.name, "Japan", "札幌駅");
  assert.equal(countryAt(33.5897, 130.4207)?.name, "Japan", "博多駅");
  assert.equal(countryAt(26.2124, 127.6809)?.name, "Japan", "那覇市役所");
  assert.equal(countryAt(37.5, 137.3)?.name, "Japan", "能登半島");
  assert.equal(countryAt(25.0329, 121.5654)?.name, "Taiwan", "台北");
  assert.equal(countryAt(37.5665, 126.978)?.name, "South Korea", "ソウル");
  assert.equal(countryAt(35.55, 139.85), null, "東京湾は海（国なし）");
  // 🗾 ドットマトリクス世界図の陸地マスク
  assert.equal(worldMaskAt("land", 37.5, 137.3), true, "能登半島は陸地");
  assert.equal(worldMaskAt("land", 35.55, 139.85), false, "東京湾は海");
});

// 📐 線分列が経度 lon と交わる緯度のうち、帯 [latLo, latHi] 内で
// 最も北のものを返す（県境の横断線測定用）
function northernmostCrossing(
  lines: [number, number][][],
  lon: number,
  latLo: number,
  latHi: number,
): number | null {
  let best: number | null = null;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const [x1, y1] = line[i];
      const [x2, y2] = line[i + 1];
      if ((x1 - lon) * (x2 - lon) > 0 || x1 === x2) continue;
      const t = (lon - x1) / (x2 - x1);
      const lat = y1 + t * (y2 - y1);
      if (lat >= latLo && lat <= latHi && (best === null || lat > best)) best = lat;
    }
  }
  return best;
}

test("位置合わせ: 中ズームで描画した県境線は高精度の県境と一致する（群馬県北端）", () => {
  // 🎯 群馬県北端（経度 139.10°）は NE admin_1 の境界が正確な
  // 境界より約 0.02°（約 2.2km）南にずれる代表地点。修正前は
  // この緯度に線が引かれ、塗りが県境を越えて見えた
  const LON = 139.1;
  const view = computeMapView(
    [
      { lat: 37.058, lon: LON },
      { lat: 36.6, lon: 138.8 },
    ],
    MAP_W,
    MAP_H,
    256,
    false,
    8, // ズーム8相当（幅 5.27°）を強制する
  );
  const spanLonDeg = (MAP_W / (256 * 2 ** view.zoom)) * 360;
  assert.ok(
    spanLonDeg > 4.0 && spanLonDeg <= ACCURATE_MAX_SPAN,
    `前提の表示幅でない: span=${spanLonDeg}`,
  );
  // 🌐 ビューの緯度経度範囲（ワールド座標から逆算）
  const worldSize = 256 * 2 ** view.zoom;
  const latOfWorldY = (y: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / worldSize))) * 180) / Math.PI;
  const bbox = {
    minLon: (view.left / worldSize) * 360 - 180,
    maxLon: ((view.left + MAP_W) / worldSize) * 360 - 180,
    minLat: latOfWorldY(view.top + MAP_H),
    maxLat: latOfWorldY(view.top),
  };
  const acc = loadAccurateAdmin(bbox, spanLonDeg);
  const expected = northernmostCrossing(
    acc.prefLines.map((l) => l.v),
    LON,
    37.0,
    37.15,
  );
  assert.ok(expected !== null, "高精度の県境が横断線と交わらない");
  // 📏 判別力の確認: NE 側の同地点の境界は 0.012° 以上ずれている
  const data = loadStreetData();
  const gunmaNe = data.admin1.find((u) => u.v.n === "群馬県" && u.v.cc === "JPN");
  assert.ok(gunmaNe, "NE の群馬県が見つからない");
  const neCross = northernmostCrossing(gunmaNe.v.p, LON, 37.0, 37.15);
  assert.ok(neCross !== null, "NE の県境が横断線と交わらない");
  assert.ok(
    Math.abs(expected - neCross) >= 0.012,
    `横断地点の判別力が不足: 高精度=${expected} NE=${neCross}`,
  );

  // 🖌️ 実投影（core の Web メルカトル）で下地だけを描画する
  const canvas = createCanvas(MAP_W, MAP_H);
  const ctx = canvas.getContext("2d");
  drawStreetMap(ctx, { x: 0, y: 0, w: MAP_W, h: MAP_H }, {
    centerLat: 0,
    centerLon: 0,
    spanLonDeg,
    labels: false,
    relief: false,
    credit: false,
    projector: {
      project: (lat, lon) => projectInView(view, lat, lon),
      inverse: (x, y) => {
        // 🔍 projectInView の逆算（緯度は二分探索、経度は線形）
        let lo = -85,
          hi = 85;
        for (let i = 0; i < 40; i++) {
          const midLat = (lo + hi) / 2;
          if (projectInView(view, midLat, LON).y > y) lo = midLat;
          else hi = midLat;
        }
        return { lat: (lo + hi) / 2, lon: LON };
      },
      bbox,
      lonSpanDeg: spanLonDeg,
    },
  });
  // 🔍 横断線の列で、期待緯度付近の暗い境界ピクセルを探す
  const img = ctx.getImageData(0, 0, MAP_W, MAP_H).data;
  const px = Math.round(projectInView(view, 37.05, LON).x);
  const yExp = projectInView(view, expected, LON).y;
  let found = false;
  for (let y = Math.floor(yExp) - 2; y <= Math.ceil(yExp) + 2 && !found; y++) {
    if (y < 0 || y >= MAP_H) continue;
    const o = (y * MAP_W + px) * 4;
    const r = img[o],
      g = img[o + 1],
      b = img[o + 2];
    // 🖌️ 県境線は rgba(105,95,88,0.8) を陸色に重ねた暖色グレー
    if (r < 190 && Math.abs(r - g) < 30 && Math.abs(g - b) < 30) found = true;
  }
  assert.ok(found, `描画した県境線が高精度の緯度 ${expected.toFixed(3)} 付近に無い`);
  // 🔍 NE の緯度付近には線が無いこと（古い境界が残っていない）
  const yNe = projectInView(view, neCross, LON).y;
  let foundNe = false;
  for (let y = Math.floor(yNe) - 1; y <= Math.ceil(yNe) + 1 && !foundNe; y++) {
    if (y < 0 || y >= MAP_H) continue;
    const o = (y * MAP_W + px) * 4;
    const r = img[o],
      g = img[o + 1],
      b = img[o + 2];
    if (r < 190 && Math.abs(r - g) < 30 && Math.abs(g - b) < 30) foundNe = true;
  }
  assert.ok(!foundNe, `NE の古い緯度 ${neCross.toFixed(3)} にも線が残っている`);
});
