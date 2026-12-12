// ==========================================
// 🧪 設定読み込みのテスト（英語プロファイル互換）
// ==========================================
// 📌 global-aegis-bot tests/config.test.ts の移植。本体の
// loadConfig は DISCORD_CLIENT_ID も必須のため必須集合は本体
// 側に合わせ、SUBSCRIPTIONS_PATH エイリアス（B-5）の期待値は
// そのまま引き継ぐ。
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config/config.js";

const REQUIRED = { DISCORD_TOKEN: "d-token", DISCORD_CLIENT_ID: "111111111111111111", A2S_TOKEN: "a-token" };

test("optional variables fall back to their defaults", () => {
  const config = loadConfig({ ...REQUIRED });
  assert.equal(config.a2sBaseUrl, "http://localhost:8730");
  assert.equal(config.subscriptionsFile, "data/subscriptions.json");
});

test("explicit values are used and A2S_BASE_URL trailing slashes are stripped", () => {
  const config = loadConfig({ ...REQUIRED, A2S_BASE_URL: "http://hub.example:8730///", SUBSCRIPTIONS_FILE: "/var/lib/ga/subs.json" });
  assert.equal(config.a2sBaseUrl, "http://hub.example:8730");
  assert.equal(config.subscriptionsFile, "/var/lib/ga/subs.json");
});

test("SUBSCRIPTIONS_PATH is honoured as a deprecated alias, SUBSCRIPTIONS_FILE wins (B-5)", () => {
  const aliasOnly = loadConfig({ ...REQUIRED, SUBSCRIPTIONS_PATH: "legacy/subs.json" });
  assert.equal(aliasOnly.subscriptionsFile, "legacy/subs.json");
  const both = loadConfig({ ...REQUIRED, SUBSCRIPTIONS_FILE: "new/subs.json", SUBSCRIPTIONS_PATH: "legacy/subs.json" });
  assert.equal(both.subscriptionsFile, "new/subs.json");
});

test("missing required variables are reported by name", () => {
  assert.throws(() => loadConfig({}), /DISCORD_TOKEN/);
  assert.throws(() => loadConfig({ DISCORD_TOKEN: "x", DISCORD_CLIENT_ID: "111111111111111111" }), /A2S_TOKEN/);
});
