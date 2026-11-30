// ==========================================
// 🧪 火山レポートマップのテスト
// ==========================================
// 📌 座標解決の順序（イベント座標 → マスター完全一致 → 山名
// 一致）と、レベル有無によるヒーローの切替、生成の成否を固定
// する。
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildVolcanoMapPng,
  resolveVolcanoCoord,
  volcanoPanelItems,
  type VolcanoesMaster,
} from "../src/maps/volcano-map.js";
import type { VolcanoEvent } from "../src/types.js";

// 📐 PNG の IHDR から寸法を読む
function pngSize(png: Buffer): { w: number; h: number } {
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
}

const VOLCANOES: VolcanoesMaster["volcanoes"] = [
  { name: "霧島山（新燃岳）", lat: 31.934, lon: 130.763 },
  { name: "桜島", lat: 31.593, lon: 130.657 },
  { name: "浅間山", lat: 36.406, lon: 138.523 },
];

function volcanoEvent(patch: Partial<VolcanoEvent> = {}): VolcanoEvent {
  return {
    kind: "volcano",
    key: "volcano:霧島山（新燃岳）:降灰予報:2026-11-30T11:00:00+09:00",
    source: "jma-xml",
    sources: ["jma-xml"],
    receivedAt: "2026-11-30T02:00:00.000Z",
    updatedAt: "2026-11-30T02:00:00.000Z",
    volcanoName: "霧島山（新燃岳）",
    category: "降灰予報",
    level: 2,
    levelName: "火口周辺規制",
    areas: ["宮崎県宮崎市", "宮崎県都城市", "鹿児島県霧島市"],
    reportDatetime: "2026-11-30T11:00:00+09:00",
    time: "2026-11-30T11:00:00+09:00",
    title: "火山名　霧島山（新燃岳）　降灰予報（定時）",
    headline: "現在、霧島山（新燃岳）は噴火警戒レベル２（火口周辺規制）です。",
    text: "",
    ...patch,
  } as VolcanoEvent;
}

test("resolveVolcanoCoord: イベントの座標が最優先、(0,0) は欠測として扱う", () => {
  const withCoord = volcanoEvent({ lat: 31.9, lon: 130.7 });
  assert.deepEqual(resolveVolcanoCoord(withCoord, VOLCANOES), { lat: 31.9, lon: 130.7 });
  const zero = volcanoEvent({ lat: 0, lon: 0 });
  assert.deepEqual(resolveVolcanoCoord(zero, VOLCANOES), { lat: 31.934, lon: 130.763 });
});

test("resolveVolcanoCoord: マスター完全一致と山名一致（括弧を落とす）", () => {
  assert.deepEqual(resolveVolcanoCoord(volcanoEvent(), VOLCANOES), { lat: 31.934, lon: 130.763 });
  // 📌 イベント側が山名だけ（火口の限定なし）でも引ける
  const baseOnly = volcanoEvent({ volcanoName: "霧島山" });
  assert.deepEqual(resolveVolcanoCoord(baseOnly, VOLCANOES), { lat: 31.934, lon: 130.763 });
  const sakurajima = volcanoEvent({ volcanoName: "桜島" });
  assert.deepEqual(resolveVolcanoCoord(sakurajima, VOLCANOES), { lat: 31.593, lon: 130.657 });
});

test("resolveVolcanoCoord: 未知の火山・マスターなしは null", () => {
  const unknown = volcanoEvent({ volcanoName: "存在しない火山" });
  assert.equal(resolveVolcanoCoord(unknown, VOLCANOES), null);
  assert.equal(resolveVolcanoCoord(volcanoEvent(), null), null);
  assert.equal(resolveVolcanoCoord(volcanoEvent(), []), null);
});

test("volcanoPanelItems: レベルがある場合は数字がヒーロー、名称が続く", () => {
  const items = volcanoPanelItems(volcanoEvent());
  assert.equal(items[0].kind, "big");
  assert.equal(items[0].values[0], "2");
  assert.equal(items[1].label, "レベル名称");
  assert.equal(items[1].values[0], "火口周辺規制");
  const areas = items.find((i) => i.label === "対象市町村");
  assert.equal(areas?.values[0], "3市町村");
});

test("volcanoPanelItems: レベルが無い種別（噴火速報）は種別名がヒーロー", () => {
  const items = volcanoPanelItems(
    volcanoEvent({ category: "噴火速報", level: null, levelName: null }),
  );
  assert.equal(items[0].kind, "grade");
  assert.equal(items[0].values[0], "噴火速報");
});

test("buildVolcanoMapPng: 実イベント相当で 1280×720 の PNG を返す", async () => {
  const png = await buildVolcanoMapPng(volcanoEvent(), VOLCANOES);
  assert.ok(png);
  assert.deepEqual(pngSize(png), { w: 1280, h: 720 });
});

test("buildVolcanoMapPng: 座標を解決できなければ null", async () => {
  const png = await buildVolcanoMapPng(volcanoEvent({ volcanoName: "存在しない火山" }), VOLCANOES);
  assert.equal(png, null);
});
