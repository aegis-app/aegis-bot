// 🧪 設定読み込み（プロファイル・配信ゲート・検証）のテスト
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config/config.js";

const REQUIRED = { DISCORD_TOKEN: "dummy-discord", A2S_TOKEN: "dummy-a2s" };

test("defaults: ja profile, delivery disabled (dry-run), log level info", () => {
  const config = loadConfig({ ...REQUIRED });
  assert.equal(config.profile, "ja");
  assert.equal(config.deliveryEnabled, false);
  assert.equal(config.dryRun, false);
  assert.equal(config.logLevel, "info");
  assert.equal(config.assetsDir, null);
});

test("delivery requires explicit opt-in and dry-run overrides it", () => {
  assert.equal(
    loadConfig({ ...REQUIRED, AEGIS_DELIVERY_ENABLED: "1" }).deliveryEnabled,
    true,
  );
  const dry = loadConfig({
    ...REQUIRED,
    AEGIS_DELIVERY_ENABLED: "true",
    AEGIS_DRY_RUN: "1",
  });
  assert.equal(dry.deliveryEnabled, false);
  assert.equal(dry.dryRun, true);
  assert.throws(
    () => loadConfig({ ...REQUIRED, AEGIS_DELIVERY_ENABLED: "maybe" }),
    /AEGIS_DELIVERY_ENABLED/,
  );
});

test("profiles: global and bosai resolve from env or entrypoint override", () => {
  assert.equal(loadConfig({ ...REQUIRED, AEGIS_PROFILE: "global" }).profile, "global");
  assert.equal(
    loadConfig({ ...REQUIRED }, { profile: "global" }).profile,
    "global",
  );
  const bosai = loadConfig({
    ...REQUIRED,
    AEGIS_PROFILE: "bosai",
    AEGIS_GUILD_ID: "111111111111111111",
  });
  assert.equal(bosai.profile, "bosai");
  assert.equal(bosai.dedicatedGuildId, "111111111111111111");
});

test("bosai requires a dedicated guild; global rejects one", () => {
  assert.throws(
    () => loadConfig({ ...REQUIRED, AEGIS_PROFILE: "bosai" }),
    /AEGIS_GUILD_ID/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...REQUIRED,
        AEGIS_PROFILE: "global",
        AEGIS_GUILD_ID: "111111111111111111",
      }),
    /AEGIS_GUILD_ID/,
  );
  assert.throws(
    () => loadConfig({ ...REQUIRED, AEGIS_PROFILE: "unknown" }),
    /AEGIS_PROFILE/,
  );
});

test("unknown AEGIS_* keys are rejected as likely typos", () => {
  assert.throws(
    () => loadConfig({ ...REQUIRED, AEGIS_DELIVERY_ENABLE: "1" }),
    /AEGIS_DELIVERY_ENABLE/,
  );
});

test("invalid IDs, URLs and log levels fail fast with the variable name", () => {
  assert.throws(
    () => loadConfig({ ...REQUIRED, DISCORD_GUILD_ID: "not-an-id" }),
    /DISCORD_GUILD_ID/,
  );
  assert.throws(
    () => loadConfig({ ...REQUIRED, A2S_BASE_URL: "not a url" }),
    /A2S_BASE_URL/,
  );
  assert.throws(
    () => loadConfig({ ...REQUIRED, A2S_BASE_URL: "ftp://hub.example" }),
    /A2S_BASE_URL/,
  );
  assert.throws(() => loadConfig({ ...REQUIRED, LOG_LEVEL: "loud" }), /LOG_LEVEL/);
  assert.equal(loadConfig({ ...REQUIRED, LOG_LEVEL: "DEBUG" }).logLevel, "debug");
});
