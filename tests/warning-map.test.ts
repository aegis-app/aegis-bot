// ==========================================
// 🧪 気象警報・注意報レポートマップのテスト
// ==========================================
// 📌 塗り計画（区域解決・重要度色・解除の淡色・都道府県表示へ
// の縮退）とヒーロー選定、生成の成否を固定する。
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWarningMapPng,
  warningFillPlan,
  warningPanelItems,
  warningTopName,
  WARNING_RELEASED_COLOR,
  WARNING_SEVERITY_COLORS,
} from "../src/maps/warning-map.js";
import type { RegionPolygons } from "../src/maps/region-fill.js";
import type { WarningEvent } from "../src/types.js";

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
  上川地方北部: { code: 1, pref: "北海道", polygons: square(142, 44) },
  上川地方中部: { code: 2, pref: "北海道", polygons: square(142, 43) },
  上川地方南部: { code: 3, pref: "北海道", polygons: square(142, 42) },
  宮城県北部: { code: 4, pref: "宮城県", polygons: square(141, 39) },
  宮城県中部: { code: 5, pref: "宮城県", polygons: square(141, 38.3) },
  宮城県南部: { code: 6, pref: "宮城県", polygons: square(141, 37.8) },
};

function warningEvent(patch: Partial<WarningEvent> = {}): WarningEvent {
  return {
    kind: "warning",
    key: "warning:012000:012010",
    source: "jma",
    sources: ["jma"],
    receivedAt: "2026-11-26T02:02:13.973Z",
    updatedAt: "2026-11-26T02:02:13.973Z",
    officeCode: "012000",
    prefName: "北海道",
    areaCode: "012010",
    areaName: "上川地方",
    reportDatetime: "2026-05-28T04:01:00+09:00",
    headline: "上川、留萌地方では、濃霧による視程障害に注意してください。",
    warnings: [
      { code: "20", name: "濃霧注意報", status: "継続", severity: 2 },
      { code: "14", name: "雷注意報", status: "発表", severity: 2 },
    ],
    maxSeverity: 2,
    time: "2026-05-28T04:01:00+09:00",
    released: false,
    ...patch,
  } as WarningEvent;
}

test("warningFillPlan: 細分区域へ解決し、重要度の色で塗る", () => {
  const plan = warningFillPlan(warningEvent(), REGIONS);
  assert.ok(plan);
  assert.deepEqual(plan.matched.sort(), ["上川地方中部", "上川地方北部", "上川地方南部"]);
  assert.equal(plan.color, WARNING_SEVERITY_COLORS[2]);
  assert.equal(plan.prefFallback, false);
  assert.equal(plan.anchors.length, 4);
});

test("warningFillPlan: 特別警報は紫、警報は赤", () => {
  const special = warningFillPlan(warningEvent({ maxSeverity: 4 }), REGIONS);
  assert.equal(special?.color, "#8e24aa");
  const warning = warningFillPlan(warningEvent({ maxSeverity: 3 }), REGIONS);
  assert.equal(warning?.color, "#d32f2f");
});

test("warningFillPlan: 解除は淡色で塗る", () => {
  const plan = warningFillPlan(
    warningEvent({ released: true, maxSeverity: 0, warnings: [] }),
    REGIONS,
  );
  assert.ok(plan);
  assert.equal(plan.color, WARNING_RELEASED_COLOR);
  assert.equal(plan.matched.length, 3);
});

test("warningFillPlan: 解決できない区域は都道府県表示へ縮退する", () => {
  // 📌 宮城県「東部」は EEW 細分区域に存在しない（実測でも同じ）
  const plan = warningFillPlan(
    warningEvent({ prefName: "宮城県", areaName: "東部" }),
    REGIONS,
  );
  assert.ok(plan);
  assert.equal(plan.prefFallback, true);
  assert.deepEqual(plan.matched, []);
  assert.equal(plan.anchors.length, 4);
});

test("warningFillPlan: 都道府県自体が引けなければ null", () => {
  const plan = warningFillPlan(warningEvent({ prefName: "存在しない県" }), REGIONS);
  assert.equal(plan, null);
});

test("warningTopName: 最大重要度の先頭の警報名を返す", () => {
  const e = warningEvent({
    warnings: [
      { code: "14", name: "雷注意報", status: "発表", severity: 2 },
      { code: "03", name: "大雨特別警報", status: "発表", severity: 4 },
    ],
    maxSeverity: 4,
  });
  assert.equal(warningTopName(e), "大雨特別警報");
  assert.equal(warningTopName(warningEvent({ warnings: [] })), null);
});

test("warningPanelItems: ヒーローは最も強い警報名、縮退時は注記が付く", () => {
  const plan = warningFillPlan(warningEvent(), REGIONS);
  assert.ok(plan);
  const items = warningPanelItems(warningEvent(), plan);
  assert.equal(items[0].kind, "grade");
  assert.equal(items[0].values[0], "濃霧注意報");
  const area = items.find((i) => i.label === "対象地域");
  assert.equal(area?.note, undefined);

  const fbPlan = warningFillPlan(warningEvent({ prefName: "宮城県", areaName: "東部" }), REGIONS);
  assert.ok(fbPlan);
  const fbItems = warningPanelItems(warningEvent({ prefName: "宮城県", areaName: "東部" }), fbPlan);
  const fbArea = fbItems.find((i) => i.label === "対象地域");
  assert.ok(fbArea?.note?.includes("都道府県範囲"));
});

test("buildWarningMapPng: 通常・縮退のどちらでも PNG を返す", async () => {
  const png = await buildWarningMapPng(warningEvent(), REGIONS);
  assert.ok(png);
  assert.deepEqual(pngSize(png), { w: 1280, h: 720 });
  const fb = await buildWarningMapPng(warningEvent({ prefName: "宮城県", areaName: "東部" }), REGIONS);
  assert.ok(fb);
  assert.deepEqual(pngSize(fb), { w: 1280, h: 720 });
});

test("buildWarningMapPng: 都道府県が引けなければ null", async () => {
  const png = await buildWarningMapPng(warningEvent({ prefName: "存在しない県" }), REGIONS);
  assert.equal(png, null);
  assert.equal(await buildWarningMapPng(warningEvent(), null), null);
});
