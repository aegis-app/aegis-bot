// ==========================================
// 🧪 カバレッジ拡張（18種別・長周期地震動・津波観測値）のテスト
// ==========================================
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EVENT_KINDS, NOTIFIABLE_KINDS, isNotifiableEvent } from "../src/types.js";
import type { PowerOutageEvent, QuakeAdvisoryEvent, WeatherInfoEvent } from "../src/types.js";
import { buildQuakeAdvisoryEmbed, quakeAdvisoryColor } from "../src/embeds/quake-advisory.js";
import { buildWeatherInfoEmbed } from "../src/embeds/weather-info.js";
import { buildPowerOutageEmbed, powerOutageMunicipalityLines } from "../src/embeds/power-outage.js";
import { buildEewEmbed, areaScaleLine } from "../src/embeds/eew.js";
import { buildQuakeEmbed } from "../src/embeds/quake.js";
import { buildTsunamiEmbed, tsunamiObservationLines } from "../src/embeds/tsunami.js";
import { lgClassLabel, lgRangeLabel } from "../src/embeds/lg.js";
import { buildNotificationEmbed, Notifier, powerOutageShouldNotify, type ChannelSender } from "../src/notify.js";
import { SubscriptionStore } from "../src/store.js";
import { subscribableKinds, KIND_LABELS } from "../src/commands.js";
import type { EewEvent, QuakeEvent, TsunamiEvent } from "../src/types.js";

const BASE = {
  source: "test",
  sources: ["test"],
  receivedAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

test("種別列挙: 18種別が EVENT_KINDS / NOTIFIABLE / 購読に揃う", () => {
  assert.equal(EVENT_KINDS.length, 18);
  assert.equal(NOTIFIABLE_KINDS.length, 18);
  assert.equal(subscribableKinds().length, 18);
  for (const kind of ["quake-advisory", "weather-info", "power-outage"] as const) {
    assert.ok(EVENT_KINDS.includes(kind), kind);
    assert.ok(subscribableKinds().includes(kind), kind);
    assert.ok(KIND_LABELS[kind], kind);
    assert.ok(isNotifiableEvent({ ...BASE, kind, key: "k" }), kind);
  }
});

function advisory(over: Partial<QuakeAdvisoryEvent> = {}): QuakeAdvisoryEvent {
  return {
    ...BASE, kind: "quake-advisory", key: "qa1", category: "nankai-temporary", keyword: "巨大地震注意",
    office: "気象庁", title: "南海トラフ地震臨時情報（巨大地震注意）", headline: "見出し", text: "本文",
    reportDatetime: "2026-11-28T07:00:00+09:00", time: "2026-11-28T07:00:00+09:00", ...over,
  } as QuakeAdvisoryEvent;
}

test("quake-advisory Embed: 系統・キーワード・色", () => {
  const json = buildQuakeAdvisoryEmbed(advisory()).toJSON();
  assert.equal(json.title, "南海トラフ地震臨時情報（巨大地震注意）");
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["種別"], "南海トラフ地震臨時情報");
  assert.equal(fields["キーワード"], "**巨大地震注意**");
  assert.equal(quakeAdvisoryColor(advisory({ keyword: "巨大地震警戒" })), 0xd32f2f);
  assert.equal(quakeAdvisoryColor(advisory({ keyword: null, category: "nankai-commentary" })), 0x42a5f5);
});

function weatherInfo(over: Partial<WeatherInfoEvent> = {}): WeatherInfoEvent {
  return {
    ...BASE, kind: "weather-info", key: "wi1", office: "前橋地方気象台", title: "大雨に関する気象情報",
    category: "大雨", areas: ["群馬県"], reportDatetime: "2026-11-28T07:00:00+09:00",
    time: "2026-11-28T07:00:00+09:00", headline: "見出し", text: "本文", ...over,
  } as WeatherInfoEvent;
}

test("weather-info Embed: 分類・対象地域", () => {
  const json = buildWeatherInfoEmbed(weatherInfo()).toJSON();
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["分類"], "大雨");
  assert.equal(fields["対象地域"], "群馬県");
});

function outage(over: Partial<PowerOutageEvent> = {}): PowerOutageEvent {
  return {
    ...BASE, kind: "power-outage", key: "po1", utilityId: "tepco-pg", utilityName: "東京電力パワーグリッド",
    prefCode: "10", prefName: "群馬県", status: "ongoing",
    municipalities: [
      { name: "高崎市", households: 1200, householdsLabel: "約1,200軒", lessThan: false },
      { name: "前橋市", households: 300, householdsLabel: "約300軒", lessThan: false },
    ],
    totalHouseholds: 1500, totalHouseholdsLabel: "約1,500軒", reportedAt: "2026-11-28T07:00:00+09:00",
    time: "2026-11-28T07:00:00+09:00", sourceUrl: "https://example.com/outage", transition: "occurred", ...over,
  } as PowerOutageEvent;
}

test("power-outage Embed: 合計・市区町村・復旧", () => {
  const json = buildPowerOutageEmbed(outage()).toJSON();
  assert.equal(json.title, "停電情報 群馬県");
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["停電戸数（合計）"], "約1,500軒");
  assert.deepEqual(powerOutageMunicipalityLines(outage()), ["高崎市: 約1,200軒", "前橋市: 約300軒"]);
  const recovered = buildPowerOutageEmbed(outage({ status: "recovered", transition: "recovered" })).toJSON();
  assert.equal(recovered.title, "停電復旧 群馬県");
  assert.equal(recovered.description, "県内の停電は復旧しました。");
});

test("power-outage 通知方針: occurred/grew/recovered は通知、shrank/changed は抑制", () => {
  assert.equal(powerOutageShouldNotify(outage({ transition: "occurred" })), true);
  assert.equal(powerOutageShouldNotify(outage({ transition: "grew" })), true);
  assert.equal(powerOutageShouldNotify(outage({ transition: "recovered", status: "recovered" })), true);
  assert.equal(powerOutageShouldNotify(outage({ transition: "shrank" })), false);
  assert.equal(powerOutageShouldNotify(outage({ transition: "changed" })), false);
  assert.equal(powerOutageShouldNotify(outage({ transition: undefined })), true);
});

test("Notifier: power-outage の shrank は送らず grew は送る", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aegis-coverage-"));
  try {
    const store = new SubscriptionStore(join(dir, "subscriptions.json"));
    store.load();
    store.upsert({ guildId: "g", channelId: "c1" });
    const sent: string[] = [];
    const sender: ChannelSender = {
      send: async (channelId) => { sent.push(channelId); return "m1"; },
      edit: async () => {},
    };
    const notifier = new Notifier(store, sender);
    await notifier.handleEvent(outage({ transition: "shrank" }), { replay: false });
    assert.equal(sent.length, 0);
    await notifier.handleEvent(outage({ transition: "grew", updatedAt: "2026-11-28T00:01:00.000Z" }), { replay: false });
    assert.equal(sent.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("長周期地震動ラベル: 震度表を使わず素の整数、階級3以上は太字", () => {
  assert.equal(lgClassLabel(2), "階級2");
  assert.equal(lgClassLabel(3), "**階級3**");
  assert.equal(lgRangeLabel(2, 3), "階級2〜**3**");
  assert.equal(lgRangeLabel(4, null), "**階級4**");
});

function eew(over: Partial<EewEvent> = {}): EewEvent {
  return {
    ...BASE, kind: "eew", key: "e1", baseKey: "e1", time: "2026/11/28 07:31:10", originTime: "2026/11/28 07:31:00",
    cancel: false, isWarn: true, isFinal: false, serial: 1, eventId: null, isAssumption: false,
    hypocenter: "群馬県南部", estScale: 50, estMagnitude: 5.4, prefs: ["群馬県"], lat: 36.32, lon: 139.02, depthKm: 40,
    areaArrivals: [], areaScales: [{ pref: "群馬県", name: "群馬県南部", scale: 50, scaleTo: null, lgFrom: 2, lgTo: 3 }],
    lgForecast: { from: 2, to: 3 }, ...over,
  } as EewEvent;
}

test("EEW Embed: 予想長周期地震動（イベント最大＋区域別）", () => {
  const json = buildEewEmbed(eew()).toJSON();
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["予想長周期地震動"], "階級2〜**3**");
  assert.ok(areaScaleLine(eew()).includes("長周期 階級2〜**3**"));
  // 📌 lgForecast が無い経路では項目を出さない
  const noLg = buildEewEmbed(eew({ lgForecast: undefined, areaScales: [{ pref: "群馬県", name: "群馬県南部", scale: 50, scaleTo: null }] })).toJSON();
  assert.ok(!(noLg.fields ?? []).some((f) => f.name === "予想長周期地震動"));
});

function quake(over: Partial<QuakeEvent> = {}): QuakeEvent {
  return {
    ...BASE, kind: "quake", key: "q1", telegramId: "t1", time: "2026/11/28 07:31:00", announcedTime: "2026/11/28 07:33:00",
    originTime: null, hypocenter: "群馬県南部", magnitude: 5.4, depthKm: 40, maxScale: 50, tsunamiKind: "None",
    tsunamiText: null, foreign: false, issueType: "DetailScale", issueCorrect: "", lat: 36.32, lon: 139.02,
    topPoint: null, topPointIsArea: false, prefScales: [], points: [],
    lg: { maxLgInt: 3, category: 1, areas: [{ pref: "群馬県", name: "群馬県南部", maxLgInt: 3 }, { pref: "埼玉県", name: "埼玉県北部", maxLgInt: 2 }], stations: [] },
    ...over,
  } as QuakeEvent;
}

test("地震 Embed: 観測長周期地震動（最大＋区域別）、無い場合は出さない", () => {
  const json = buildQuakeEmbed(quake()).toJSON();
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["最大長周期地震動"], "**階級3**");
  assert.equal(fields["各地の長周期地震動"], "群馬県南部 **階級3** / 埼玉県北部 階級2");
  const noLg = buildQuakeEmbed(quake({ lg: null })).toJSON();
  assert.ok(!(noLg.fields ?? []).some((f) => f.name.includes("長周期")));
});

function tsunami(over: Partial<TsunamiEvent> = {}): TsunamiEvent {
  return {
    ...BASE, kind: "tsunami", key: "ts1", time: "2026/11/28 07:35:00", cancelled: false, grade: "Warning",
    areas: [{ name: "千葉県九十九里・外房", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: "08:10", firstHeightCondition: null }],
    observations: [
      { station: "館山", observedAt: "2026/11/28 08:12:00", height: 0.5, heightLabel: "0.5m", offshore: false },
      { station: "千葉沖GPS波浪計", observedAt: "2026/11/28 07:58:00", height: 0.8, heightLabel: "0.8m", offshore: true },
    ],
    ...over,
  } as TsunamiEvent;
}

test("津波 Embed: 観測値（沿岸/沖合・高さ・時刻）", () => {
  assert.deepEqual(tsunamiObservationLines(tsunami()), [
    "館山（沿岸）: 0.5m / 2026/11/28 08:12:00",
    "千葉沖GPS波浪計（沖合）: 0.8m / 2026/11/28 07:58:00",
  ]);
  const json = buildTsunamiEmbed(tsunami()).toJSON();
  const obs = (json.fields ?? []).find((f) => f.name === "観測値");
  assert.ok(obs?.value.includes("館山（沿岸）"));
  const none = buildTsunamiEmbed(tsunami({ observations: undefined })).toJSON();
  assert.ok(!(none.fields ?? []).some((f) => f.name === "観測値"));
});

test("buildNotificationEmbed: 新3種別を振り分けられる", () => {
  for (const event of [advisory(), weatherInfo(), outage()]) {
    const json = buildNotificationEmbed(event).toJSON();
    assert.ok(json.title, event.kind);
  }
});

import { buildAlertEmbed } from "../src/global/embeds.js";

test("A.G.A.S Embed: lg がある場合のみ Long-Period Ground Motion を出す", () => {
  const withLg = buildAlertEmbed(quake({ foreign: true })).toJSON();
  const field = (withLg.fields ?? []).find((f) => f.name === "Long-Period Ground Motion");
  assert.equal(field?.value, "Max Class 3 — 群馬県南部 Class 3 / 埼玉県北部 Class 2");
  const without = buildAlertEmbed(quake({ foreign: true, lg: null })).toJSON();
  assert.ok(!(without.fields ?? []).some((f) => f.name === "Long-Period Ground Motion"));
});
