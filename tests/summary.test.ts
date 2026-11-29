// ==========================================
// 🧪 日刊サマリーの状態管理のテスト
// ==========================================
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SubscriptionStore } from "../src/store.js";
import {
  DailySummaryScheduler,
  loadLastPostedDate,
  saveLastPostedDate,
  summaryStatePath,
  type DailySummaryDeps,
} from "../src/summary.js";
import type { QuakeEvent } from "../src/types.js";

function quake(key: string, time: string): QuakeEvent {
  return {
    kind: "quake",
    key,
    source: "test",
    sources: ["test"],
    receivedAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
    telegramId: "t",
    time,
    announcedTime: time,
    originTime: null,
    hypocenter: "群馬県南部",
    magnitude: 4.0,
    depthKm: 40,
    maxScale: 40,
    tsunamiKind: "None",
    tsunamiText: null,
    foreign: false,
    issueType: "ScalePromptReport",
    issueCorrect: "",
    lat: 36.3,
    lon: 139.0,
    topPoint: null,
    topPointIsArea: false,
    prefScales: [],
    points: [],
  } as QuakeEvent;
}

function makeScheduler(dir: string, nowIso: string, events: QuakeEvent[]): { scheduler: DailySummaryScheduler; sent: unknown[]; stateFile: string } {
  const store = new SubscriptionStore(join(dir, "subscriptions.json"));
  store.load();
  store.upsert({ guildId: "g", channelId: "c1" });
  const sent: unknown[] = [];
  const stateFile = join(dir, "summary-state.json");
  const deps: DailySummaryDeps = {
    a2s: {
      getEvents: async () => events,
    } as unknown as DailySummaryDeps["a2s"],
    store,
    sender: {
      send: async (_channelId, message) => {
        sent.push(message);
        return "m1";
      },
      edit: async () => {},
    },
    now: () => new Date(nowIso),
    stateFile,
  };
  return { scheduler: new DailySummaryScheduler(deps), sent, stateFile };
}

test("投稿済み日付の保存と読み戻し", () => {
  const dir = mkdtempSync(join(tmpdir(), "aegis-summary-"));
  try {
    const file = join(dir, "summary-state.json");
    assert.equal(loadLastPostedDate(file), null);
    saveLastPostedDate(file, "2026/11/27");
    assert.equal(loadLastPostedDate(file), "2026/11/27");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("summaryStatePath は購読ファイルと同じ場所に置く", () => {
  assert.equal(summaryStatePath("/data/subscriptions.json"), "/data/summary-state.json");
  assert.equal(summaryStatePath("data/subscriptions.json"), "data/summary-state.json");
});

test("再起動しても同じ日は再送しない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aegis-summary-"));
  try {
    // 🕐 2026-11-28 08:00 JST（= 2026-11-27T23:00Z）。昨日は 2026/11/27
    const events = [quake("q1", "2026/11/27 10:00:00")];
    const first = makeScheduler(dir, "2026-11-27T23:00:00.000Z", events);
    await first.scheduler.tick();
    assert.equal(first.sent.length, 1);
    // 📌 新しいスケジューラ（= 再起動相当）でも同日は送らない
    const second = makeScheduler(dir, "2026-11-27T23:30:00.000Z", events);
    await second.scheduler.tick();
    assert.equal(second.sent.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("07:00 JST より前は投稿しない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aegis-summary-"));
  try {
    // 🕐 2026-11-28 06:30 JST（= 2026-11-27T21:30Z）
    const events = [quake("q1", "2026/11/27 10:00:00")];
    const { scheduler, sent } = makeScheduler(dir, "2026-11-27T21:30:00.000Z", events);
    await scheduler.tick();
    assert.equal(sent.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
