// ==========================================
// 🧪 カバレッジ拡張（19種別・長周期地震動・津波観測値）のテスト
// ==========================================
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EVENT_KINDS, NOTIFIABLE_KINDS, isNotifiableEvent } from "../src/types.js";
import type { PowerOutageEvent, QuakeAdvisoryEvent, TelecomOutageEvent, WeatherInfoEvent } from "../src/types.js";
import { buildQuakeAdvisoryEmbed, quakeAdvisoryColor } from "../src/embeds/quake-advisory.js";
import { buildWeatherInfoEmbed } from "../src/embeds/weather-info.js";
import { buildPowerOutageEmbed, powerOutageMunicipalityLines } from "../src/embeds/power-outage.js";
import {
  buildTelecomOutageEmbed,
  telecomOutageAreaLines,
  telecomOutageColor,
  telecomOutageStatusLabel,
  TELECOM_OUTAGE_AREA_LIMIT,
} from "../src/embeds/telecom-outage.js";
import { buildEewEmbed, areaScaleLine } from "../src/embeds/eew.js";
import { buildQuakeEmbed } from "../src/embeds/quake.js";
import { buildTsunamiEmbed, tsunamiObservationLines } from "../src/embeds/tsunami.js";
import { lgClassLabel, lgRangeLabel } from "../src/embeds/lg.js";
import { buildNotificationEmbed, Notifier, powerOutageShouldNotify, telecomOutageShouldNotify, type ChannelSender } from "../src/notify.js";
import { SubscriptionStore } from "../src/store.js";
import { subscribableKinds, KIND_LABELS } from "../src/commands.js";
import type { EewEvent, QuakeEvent, TsunamiEvent } from "../src/types.js";

const BASE = {
  source: "test",
  sources: ["test"],
  receivedAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

test("種別列挙: 19種別が EVENT_KINDS / NOTIFIABLE / 購読に揃う", () => {
  assert.equal(EVENT_KINDS.length, 19);
  assert.equal(NOTIFIABLE_KINDS.length, 19);
  assert.equal(subscribableKinds().length, 19);
  for (const kind of ["quake-advisory", "weather-info", "power-outage", "telecom-outage"] as const) {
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

function telecom(over: Partial<TelecomOutageEvent> = {}): TelecomOutageEvent {
  return {
    ...BASE, kind: "telecom-outage", key: "to1", carrier: "docomo", carrierName: "NTTドコモ",
    status: "degraded",
    areas: [
      { name: "東京都", status: "down" },
      { name: "神奈川県", status: "degraded" },
    ],
    startedAt: "2026-11-28T08:30:00+09:00", endedAt: null,
    detail: "一部のエリアで通信サービスがご利用しづらい状況が発生しています。",
    reportedAt: null, time: "2026-11-28T08:30:00+09:00",
    sourceUrl: "https://www.docomo.ne.jp/info/status/", ...over,
  } as TelecomOutageEvent;
}

test("telecom-outage Embed: 事業者・状態ラベル・エリア別状態・概要・出典", () => {
  const json = buildTelecomOutageEmbed(telecom()).toJSON();
  assert.equal(json.title, "通信障害情報 NTTドコモ");
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["事業者"], "NTTドコモ");
  assert.equal(fields["状態"], "利用しづらい");
  assert.deepEqual(telecomOutageAreaLines(telecom()), ["東京都（利用不可）", "神奈川県（利用しづらい）"]);
  assert.ok(fields["影響エリア（2件）"].includes("東京都（利用不可）"));
  assert.ok(fields["概要"].includes("ご利用しづらい状況"));
  assert.equal(fields["発生時刻"], "2026/11/28 08:30");
  assert.ok(!("出典時点" in fields), "reportedAt が null の docomo では出典時点を出さない");
  assert.ok(fields["出典"].includes("https://www.docomo.ne.jp/info/status/"));
  assert.equal(json.footer?.text, "出典: NTTドコモ 通信障害情報｜A.A.S 編集電文");
  // 📌 ハブの英語状態値をそのまま出さない
  assert.ok(!JSON.stringify(json).includes("degraded"));
});

test("telecom-outage Embed: 復旧（最終内容・復旧時刻・掲載時刻つき）", () => {
  const json = buildTelecomOutageEmbed(telecom({
    carrier: "rakuten", carrierName: "楽天モバイル", status: "recovered",
    areas: [{ name: "東京都の一部" }, { name: "神奈川県の一部" }],
    endedAt: "2026-11-28T10:15:00+09:00", reportedAt: "2026-11-28T10:20:00+09:00",
  })).toJSON();
  assert.equal(json.title, "通信障害復旧 楽天モバイル");
  assert.equal(json.description, "通信障害は復旧しました。");
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.equal(fields["状態"], "復旧");
  assert.equal(fields["復旧時刻"], "2026/11/28 10:15");
  assert.equal(fields["出典時点"], "2026/11/28 10:20");
  assert.deepEqual(
    telecomOutageAreaLines(telecom({ areas: [{ name: "東京都の一部" }] })),
    ["東京都の一部"],
  );
});

test("telecom-outage 色の正典: down は赤、degraded は橙、recovered は緑", () => {
  assert.equal(telecomOutageColor(telecom({ status: "down" })), 0xd32f2f);
  assert.equal(telecomOutageColor(telecom({ status: "degraded" })), 0xef6c00);
  assert.equal(telecomOutageColor(telecom({ status: "recovered" })), 0x43a047);
  assert.equal(telecomOutageStatusLabel("down"), "利用不可");
  assert.equal(telecomOutageStatusLabel("degraded"), "利用しづらい");
  assert.equal(telecomOutageStatusLabel("recovered"), "復旧");
});

test("telecom-outage Embed: エリアは上限で打ち切り、ほかN件を出す", () => {
  const areas = Array.from({ length: TELECOM_OUTAGE_AREA_LIMIT + 2 }, (_, i) => ({ name: `エリア${i + 1}` }));
  const json = buildTelecomOutageEmbed(telecom({ areas })).toJSON();
  const field = (json.fields ?? []).find((f) => f.name === `影響エリア（${areas.length}件）`);
  assert.ok(field?.value.includes("ほか2件"));
  assert.equal(telecomOutageAreaLines(telecom({ areas })).length, TELECOM_OUTAGE_AREA_LIMIT);
});

test("telecom-outage 通知方針: 発生・悪化・復旧は通知、状態不変と改善は抑制", () => {
  // 📌 発生（前回状態なし）
  assert.equal(telecomOutageShouldNotify(telecom({ status: "degraded" }), undefined), true);
  assert.equal(telecomOutageShouldNotify(telecom({ status: "down" }), null), true);
  // 📌 悪化 degraded → down
  assert.equal(telecomOutageShouldNotify(telecom({ status: "down" }), "degraded"), true);
  // 📌 復旧は常に通知
  assert.equal(telecomOutageShouldNotify(telecom({ status: "recovered" }), "down"), true);
  assert.equal(telecomOutageShouldNotify(telecom({ status: "recovered" }), "degraded"), true);
  // 📌 状態不変（エリアだけの変動を含む日常の更新）は抑制
  assert.equal(telecomOutageShouldNotify(telecom({ status: "degraded" }), "degraded"), false);
  assert.equal(telecomOutageShouldNotify(telecom({ status: "down" }), "down"), false);
  // 📌 復旧に届かない改善 down → degraded は抑制
  assert.equal(telecomOutageShouldNotify(telecom({ status: "degraded" }), "down"), false);
  // 📌 復旧後に同じキーで再び現れたら新規の発生として通知
  assert.equal(telecomOutageShouldNotify(telecom({ status: "degraded" }), "recovered"), true);
});

test("Notifier: telecom-outage は発生・悪化・復旧だけ送り、状態不変と改善は送らない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aegis-telecom-"));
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
    let seq = 0;
    const at = () => `2026-11-28T00:0${seq++}:00.000Z`;
    // 📌 発生（degraded）は送る
    await notifier.handleEvent(telecom({ updatedAt: at() }), { replay: false });
    assert.equal(sent.length, 1);
    // 📌 状態不変・エリアだけの変動は送らない
    await notifier.handleEvent(telecom({ updatedAt: at(), areas: [{ name: "千葉県", status: "degraded" }] }), { replay: false });
    assert.equal(sent.length, 1);
    // 📌 悪化（down）は送る
    await notifier.handleEvent(telecom({ updatedAt: at(), status: "down" }), { replay: false });
    assert.equal(sent.length, 2);
    // 📌 改善（down → degraded）は送らない
    await notifier.handleEvent(telecom({ updatedAt: at(), status: "degraded" }), { replay: false });
    assert.equal(sent.length, 2);
    // 📌 復旧は送る
    await notifier.handleEvent(telecom({ updatedAt: at(), status: "recovered", endedAt: "2026-11-28T10:15:00+09:00" }), { replay: false });
    assert.equal(sent.length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Notifier: telecom-outage の再生分は通知せず、前回状態の構築だけに使う", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aegis-telecom-replay-"));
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
    // 📌 再生で degraded を取り込む（送らない）
    await notifier.handleEvent(telecom(), { replay: true });
    assert.equal(sent.length, 0);
    // 📌 再起動後に届く状態不変の再配信は、再生で構築した前回状態で抑える
    await notifier.handleEvent(telecom({ updatedAt: "2026-11-28T00:01:00.000Z" }), { replay: false });
    assert.equal(sent.length, 0);
    // 📌 悪化は送る
    await notifier.handleEvent(telecom({ updatedAt: "2026-11-28T00:02:00.000Z", status: "down" }), { replay: false });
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

test("buildNotificationEmbed: 新種別を振り分けられる", () => {
  for (const event of [advisory(), weatherInfo(), outage(), telecom()]) {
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
