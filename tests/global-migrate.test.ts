// ==========================================
// 🧪 Global Aegis 購読ファイルの移行変換のテスト
// ==========================================
// 📌 フィクスチャは global-aegis-bot の実スキーマ（store.ts の
// Subscription: guildId / channelId / minMagnitude / region /
// createdAt / updatedAt）に合わせる。変換規則は Global 側の
// 読み込み規則と等価であること（移行で意味が変わらないこと）を
// 検証する。
import assert from "node:assert/strict";
import test from "node:test";
import { convertGlobalSubscriptions } from "../src/domain/global/migrate.js";

// 🌍 Global 側の実ファイル形状のフィクスチャ
function globalFile(): unknown {
  return {
    subscriptions: [
      {
        guildId: "111",
        channelId: "aaa",
        minMagnitude: 5.5,
        region: "taiwan",
        createdAt: "2026-11-20T00:00:00.000Z",
        updatedAt: "2026-11-21T00:00:00.000Z",
      },
      {
        guildId: "111",
        channelId: "bbb",
        minMagnitude: 5.0,
        region: "all",
        createdAt: "2026-11-20T00:00:00.000Z",
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
      {
        guildId: "222",
        channelId: "ccc",
        minMagnitude: 6.5,
        region: "kamchatka-kuril",
        createdAt: "2026-11-22T00:00:00.000Z",
        updatedAt: "2026-11-22T00:00:00.000Z",
      },
    ],
  };
}

test("移行: 実スキーマの全項目が統合スキーマへ写る", () => {
  const { subscriptions, dropped } = convertGlobalSubscriptions(globalFile());
  assert.equal(dropped, 0);
  assert.equal(subscriptions.length, 3);
  const aaa = subscriptions.find((s) => s.channelId === "aaa");
  assert.equal(aaa?.guildId, "111");
  assert.equal(aaa?.minMagnitude, 5.5);
  assert.equal(aaa?.region, "taiwan");
  assert.equal(aaa?.createdAt, "2026-11-20T00:00:00.000Z");
  assert.equal(aaa?.updatedAt, "2026-11-21T00:00:00.000Z");
  // 📌 統合側の必須項目は既定で埋まる（震度3・全種別有効）
  assert.equal(aaa?.minScale, 30);
  assert.deepEqual(aaa?.notifyKinds, {});
});

test("移行: minMagnitude が無い・不正な記録は既定 5.0 になる", () => {
  const { subscriptions, dropped } = convertGlobalSubscriptions({
    subscriptions: [
      { guildId: "g", channelId: "c1", region: "all" },
      { guildId: "g", channelId: "c2", minMagnitude: "high", region: "all" },
    ],
  });
  assert.equal(dropped, 0);
  assert.equal(subscriptions[0].minMagnitude, 5.0);
  assert.equal(subscriptions[1].minMagnitude, 5.0);
  // 📌 時刻が無い記録は変換時刻で補われる（1970 にはならない）
  assert.ok(Date.parse(subscriptions[0].createdAt) > Date.UTC(2020, 0, 1));
});

test("移行: 未知の地域 ID と同一性欠落の記録は捨てて数える", () => {
  const { subscriptions, dropped } = convertGlobalSubscriptions({
    subscriptions: [
      { guildId: "g", channelId: "c-ok", minMagnitude: 5.0, region: "taiwan" },
      { guildId: "g", channelId: "c-bad", minMagnitude: 5.0, region: "atlantis" },
      { channelId: "c-noguild", minMagnitude: 5.0, region: "all" },
      { guildId: "g", minMagnitude: 5.0, region: "all" },
      "not-a-record",
    ],
  });
  assert.equal(subscriptions.length, 1);
  assert.equal(subscriptions[0].channelId, "c-ok");
  assert.equal(dropped, 4);
});

test("移行: 同一チャンネルは後勝ち", () => {
  const { subscriptions } = convertGlobalSubscriptions({
    subscriptions: [
      { guildId: "g", channelId: "c1", minMagnitude: 5.0, region: "all" },
      { guildId: "g", channelId: "c1", minMagnitude: 7.0, region: "taiwan" },
    ],
  });
  assert.equal(subscriptions.length, 1);
  assert.equal(subscriptions[0].minMagnitude, 7.0);
  assert.equal(subscriptions[0].region, "taiwan");
});

test("移行: 配列そのものの入力と、壊れた入力も受ける", () => {
  const fromArray = convertGlobalSubscriptions([
    { guildId: "g", channelId: "c1", minMagnitude: 5.0, region: "all" },
  ]);
  assert.equal(fromArray.subscriptions.length, 1);
  const fromJunk = convertGlobalSubscriptions({ nope: true });
  assert.equal(fromJunk.subscriptions.length, 0);
  assert.equal(fromJunk.dropped, 0);
  const fromNull = convertGlobalSubscriptions(null);
  assert.equal(fromNull.subscriptions.length, 0);
});
