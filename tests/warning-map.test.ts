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
import type { PrimaryAreasMaster } from "../src/maps/area-fill.js";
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
  鹿児島県薩摩: { code: 7, pref: "鹿児島県", polygons: square(130.5, 31.5) },
  鹿児島県大隅: { code: 8, pref: "鹿児島県", polygons: square(131, 31) },
  鹿児島県種子島: { code: 9, pref: "鹿児島県", polygons: square(130.9, 30.6, 0.4) },
  鹿児島県屋久島: { code: 10, pref: "鹿児島県", polygons: square(130.5, 30.3, 0.3) },
  奈良県: { code: 11, pref: "奈良県", polygons: square(135.8, 34.3, 0.8) },
  福岡県福岡: { code: 12, pref: "福岡県", polygons: square(130.3, 33.5) },
  福岡県北九州: { code: 13, pref: "福岡県", polygons: square(130.8, 33.8) },
  福岡県筑豊: { code: 14, pref: "福岡県", polygons: square(130.7, 33.6) },
  福岡県筑後: { code: 15, pref: "福岡県", polygons: square(130.5, 33.2) },
  熊本県熊本: { code: 16, pref: "熊本県", polygons: square(130.7, 32.8) },
  熊本県阿蘇: { code: 17, pref: "熊本県", polygons: square(131, 32.9) },
  熊本県球磨: { code: 18, pref: "熊本県", polygons: square(130.8, 32.3) },
  熊本県天草・芦北: { code: 19, pref: "熊本県", polygons: square(130.2, 32.5) },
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

test("warningFillPlan: 実イベント（種子島・屋久島地方の霜注意報）は2区域へ解決する", () => {
  // 📌 2026-11-30 14:05 のハブ移行直後に配信された実イベントの形
  // （VPWW53 由来、areaCode 460030）。移行前（class10 名）でも
  // areaName は同一で、複合名を分解できず都道府県表示へ縮退していた
  const e = warningEvent({
    key: "warning:460100:460030",
    officeCode: "460100",
    prefName: "鹿児島県",
    areaCode: "460030",
    areaName: "種子島・屋久島地方",
    reportDatetime: "2026-11-30T04:58:00+09:00",
    time: "2026-11-30T04:58:00+09:00",
    headline: "薩摩、大隅、種子島・屋久島地方では、霜に対する農作物の管理に注意してください。",
    warnings: [{ code: "24", name: "霜注意報", status: "継続", severity: 2 }],
    source: "jma-xml",
    sources: ["jma-xml"],
  });
  const plan = warningFillPlan(e, REGIONS);
  assert.ok(plan);
  assert.equal(plan.prefFallback, false);
  assert.deepEqual(plan.matched.sort(), ["鹿児島県屋久島", "鹿児島県種子島"]);
  const area = warningPanelItems(e, plan).find((i) => i.label === "対象地域");
  assert.equal(area?.note, undefined);
});

test("warningFillPlan: 実イベント（奈良県南部の濃霧注意報）は県の単一区域へ解決する", () => {
  // 📌 2026-11-30 14:05 の実イベントの形（areaCode 290020）。
  // 奈良県は EEW 区域が都道府県全体の1区域しか無いため、その区域
  // が区域粒度になる
  const e = warningEvent({
    key: "warning:290000:290020",
    officeCode: "290000",
    prefName: "奈良県",
    areaCode: "290020",
    areaName: "南部",
    reportDatetime: "2026-11-30T04:58:00+09:00",
    time: "2026-11-30T04:58:00+09:00",
    headline: "奈良県では、濃霧による視程障害に注意してください。",
    warnings: [{ code: "20", name: "濃霧注意報", status: "継続", severity: 2 }],
    source: "jma-xml",
    sources: ["jma-xml"],
  });
  const plan = warningFillPlan(e, REGIONS);
  assert.ok(plan);
  assert.equal(plan.prefFallback, false);
  assert.deepEqual(plan.matched, ["奈良県"]);
});

test("warningFillPlan: 実イベント（福岡地方の強風注意報）は福岡県福岡だけへ解決する", () => {
  // 📌 2026-11-30 の実イベントの形（VPWW53 由来、areaCode 400010）。
  // 「地方」を落とした「福岡」が県名の接頭辞でもあるため、前方一致
  // で同県4区域すべてを塗っていた（塗りすぎ）。末尾一致で福岡県
  // 福岡だけに確定する
  const e = warningEvent({
    key: "warning:400000:400010",
    officeCode: "400000",
    prefName: "福岡県",
    areaCode: "400010",
    areaName: "福岡地方",
    reportDatetime: "2026-11-30T07:55:00+09:00",
    time: "2026-11-30T07:55:00+09:00",
    headline: "福岡、北九州地方では、強風に注意してください。",
    warnings: [{ code: "15", name: "強風注意報", status: "継続", severity: 2 }],
    source: "jma-xml",
    sources: ["jma-xml"],
  });
  const plan = warningFillPlan(e, REGIONS);
  assert.ok(plan);
  assert.equal(plan.prefFallback, false);
  assert.deepEqual(plan.matched, ["福岡県福岡"]);
});

test("warningFillPlan: 実イベント（熊本地方の濃霧注意報）は熊本県熊本だけへ解決する", () => {
  // 📌 2026-11-30 の実イベントの形（VPWW53 由来、areaCode 430010）。
  // 福岡地方と同じ塗りすぎ（同県4区域すべて）が起きていた
  const e = warningEvent({
    key: "warning:430000:430010",
    officeCode: "430000",
    prefName: "熊本県",
    areaCode: "430010",
    areaName: "熊本地方",
    reportDatetime: "2026-11-30T04:58:00+09:00",
    time: "2026-11-30T04:58:00+09:00",
    headline: "熊本県では、濃霧による視程障害に注意してください。",
    warnings: [{ code: "20", name: "濃霧注意報", status: "継続", severity: 2 }],
    source: "jma-xml",
    sources: ["jma-xml"],
  });
  const plan = warningFillPlan(e, REGIONS);
  assert.ok(plan);
  assert.equal(plan.prefFallback, false);
  assert.deepEqual(plan.matched, ["熊本県熊本"]);
});

test("buildWarningMapPng: 都道府県が引けなければ null", async () => {
  const png = await buildWarningMapPng(warningEvent({ prefName: "存在しない県" }), REGIONS);
  assert.equal(png, null);
  assert.equal(await buildWarningMapPng(warningEvent(), null), null);
});

// ------------------------------------------
// 🗾 一次細分区域ポリゴン (最終段) のテスト
// ------------------------------------------
// 📌 宮城県東部・西部は EEW 区域に名前で対応付けられないため、
// マスターがある場合に限り区域コードで塗る。マスターが無い
// 場合と、名前解決できる区域の挙動は従来どおりであること
const PRIMARY: PrimaryAreasMaster = {
  areas: {
    "040010": { name: "東部", pref: "宮城県", polygons: square(140.8, 38) },
    "040020": { name: "西部", pref: "宮城県", polygons: square(140.3, 37.9) },
    "012010": { name: "上川地方", pref: "北海道", polygons: square(142, 41) },
  },
};

test("warningFillPlan: 宮城県東部はマスターがあれば区域コードで塗る", () => {
  const plan = warningFillPlan(
    warningEvent({ prefName: "宮城県", areaName: "東部", areaCode: "040010" }),
    REGIONS,
    PRIMARY,
  );
  assert.ok(plan);
  assert.deepEqual(plan.matched, ["宮城県東部"]);
  assert.equal(plan.prefFallback, false);
  assert.equal(plan.usedPrimary, true);
  assert.equal(plan.anchors.length, 4);
  assert.ok(plan.fillRegions["宮城県東部"]);
});

test("warningFillPlan: 宮城県西部も区域コードで塗る", () => {
  const plan = warningFillPlan(
    warningEvent({ prefName: "宮城県", areaName: "西部", areaCode: "040020" }),
    REGIONS,
    PRIMARY,
  );
  assert.ok(plan);
  assert.deepEqual(plan.matched, ["宮城県西部"]);
  assert.equal(plan.prefFallback, false);
  assert.equal(plan.usedPrimary, true);
});

test("warningFillPlan: 名前解決できる区域はマスターがあっても最終段を使わない", () => {
  // 📌 既定フィクスチャ (上川地方, areaCode 012010) には
  // マスター側にも同コードの区域があるが、名前解決が優先する
  const plan = warningFillPlan(warningEvent(), REGIONS, PRIMARY);
  assert.ok(plan);
  assert.deepEqual(plan.matched.sort(), ["上川地方中部", "上川地方北部", "上川地方南部"]);
  assert.equal(plan.usedPrimary, false);
  assert.equal(plan.fillRegions, REGIONS);
});

test("buildWarningMapPng: 宮城県東部はマスター併用で画像が生成される", async () => {
  const png = await buildWarningMapPng(
    warningEvent({ prefName: "宮城県", areaName: "東部", areaCode: "040010" }),
    REGIONS,
    PRIMARY,
  );
  assert.ok(png);
  assert.deepEqual(pngSize(png), { w: 1280, h: 720 });
});
