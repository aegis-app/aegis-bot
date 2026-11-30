// ==========================================
// 🧪 クレジット背景の回帰テスト（Issue #34）
// ==========================================
// 📌 クレジット（出典表記）はタイルの上に直接描かれ、市街地
// などの busy なタイル上で読みにくかった。ヘッダーと同じ
// 半透明の濃色を背後に敷く処理が全レンダラーに効くことを、
// 共有ヘルパーの形状（純粋関数）と、各ビルダーが共有の
// assembleReportMap を通ること（＝クレジット描画経路は
// 1本だけ）で固定する。
import assert from "node:assert/strict";
import test from "node:test";
import {
  creditBandRect,
  H,
  MAP_H,
  OVERVIEW_H,
  OVERVIEW_W,
  OVERVIEW_X,
  OVERVIEW_Y,
  overviewCreditPanelRect,
  W,
} from "../src/maps/core.js";
import { buildEewMapPng } from "../src/maps/eew-map.js";
import { buildPrefStationIndex } from "../src/maps/eew-area-coords.js";
import { buildStationCoordIndex } from "../src/master.js";
import { buildQuakeMapPng } from "../src/maps/quake-map.js";
import { buildTsunamiMapPng } from "../src/maps/tsunami-map.js";
import { sampleEewEvent, sampleQuakeEvent, sampleTsunamiEvent } from "../src/samples.js";

// 📐 PNG の IHDR から寸法を読む（帯でキャンバスが伸びていない
// ことの確認用。ピクセル比較はしない）
function pngSize(png: Buffer): { w: number; h: number } {
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
}

test("creditBandRect: キャンバス下端の全幅帯でクレジット行を覆う", () => {
  const band = creditBandRect(W, H);
  assert.deepEqual(band, { x: 0, y: 686, w: 1280, h: 34 });
  // 📌 クレジット行（13px・ベースライン = MAP_H - 14）の
  // 上端から下端までが帯の中に入る
  const baseline = MAP_H - 14;
  assert.ok(band.y <= baseline - 13, "帯の上端が文字の上端より上");
  assert.equal(band.y + band.h, H, "帯の下端がキャンバス下端と一致");
});

test("overviewCreditPanelRect: 概観図クレジットの文字を余白つきで覆う", () => {
  // 📌 描画側の基準: 右端 = 概観図の右端 - 6、下端 = 概観図の下端
  const right = OVERVIEW_X + OVERVIEW_W - 6;
  const bottom = OVERVIEW_Y + OVERVIEW_H;
  const panel = overviewCreditPanelRect(100, right, bottom);
  assert.deepEqual(panel, { x: 1146, y: 647, w: 112, h: 21 });
  // 📌 クレジット行（11px・ベースライン = 下端 - 6）を覆い、
  // パネルが概観図の枠内に収まる
  const baseline = bottom - 6;
  assert.ok(panel.y <= baseline - 11, "パネルの上端が文字の上端より上");
  assert.ok(panel.x >= OVERVIEW_X, "パネルが概観図の左端からはみ出さない");
  // 📌 実測幅が小数でも幅は切り上げて文字を取りこぼさない
  assert.equal(overviewCreditPanelRect(100.2, right, bottom).w, 113);
});

test("全ビルダー: クレジット帯を敷いてもキャンバス寸法は 1280×720 のまま", async () => {
  // 📌 地震・EEW・津波の全ビルダーは assembleReportMap を共有し、
  // クレジット描画はその1経路だけ。帯の追加で寸法が変わらない
  // ことを各ビルダーの実描画で固定する（タイル取得は失敗して
  // フォールバック背景になる環境でも描画は完走する）
  const quake = await buildQuakeMapPng(sampleQuakeEvent(), buildStationCoordIndex([]));
  assert.ok(quake);
  assert.deepEqual(pngSize(quake), { w: W, h: H });

  const eew = await buildEewMapPng(sampleEewEvent(), buildPrefStationIndex([], {}));
  assert.ok(eew);
  assert.deepEqual(pngSize(eew), { w: W, h: H });

  const zones = {
    "岩手県沿岸": { code: 1, lat: 39.0, lon: 141.9, stations: 5 },
    "宮城県沿岸": { code: 2, lat: 38.3, lon: 141.0, stations: 6 },
    "福島県沿岸": { code: 3, lat: 37.5, lon: 141.0, stations: 4 },
    "茨城県沿岸": { code: 4, lat: 36.5, lon: 140.7, stations: 3 },
    "千葉県九十九里・外房": { code: 5, lat: 35.3, lon: 140.4, stations: 3 },
    "相模湾・三浦半島": { code: 6, lat: 35.2, lon: 139.6, stations: 2 },
    "静岡県沿岸": { code: 7, lat: 34.9, lon: 138.9, stations: 4 },
  };
  const tsunami = await buildTsunamiMapPng(sampleTsunamiEvent(), zones, null);
  assert.ok(tsunami);
  assert.deepEqual(pngSize(tsunami), { w: W, h: H });
});
