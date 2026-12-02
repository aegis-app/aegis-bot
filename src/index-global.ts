// ==========================================
// 🌍 Global Aegis エントリポイント（英語プロファイル）
// ==========================================
// 📌 薄いエントリ: 設定→Discord ログイン→GlobalBot（プロファイル
// 本体）→終了処理、だけを担う。プロファイルの実体は
// src/global/profile.ts に自己完結しており、将来は本体プロセス
// 内の第2クライアントとして載せることもできる。
// 起動: node --env-file=.env dist/src/index-global.js
// （日本語プロファイルとは別の .env＝別の DISCORD_TOKEN /
// A2S_TOKEN / SUBSCRIPTIONS_FILE を使う）

import { Client, Events, GatewayIntentBits } from "discord.js";
import { loadConfig } from "./config.js";
import { GlobalBot } from "./global/profile.js";
import { createErrorLogger, createLogger } from "./log.js";

const log = createLogger("main");
const errorLog = createErrorLogger("main");

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const bot = new GlobalBot(client, config);

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    await bot.handleInteraction(interaction);
  });

  // 🛑 終了処理: 取り込みを止め、Discord から切断し、監視側の
  // 再起動が清浄な状態から始まるよう exit 0 で終える
  const shutdown = () => {
    log("shutting down");
    bot.stop();
    void client.destroy();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await client.login(config.discordToken);
  log(`logged in as ${client.user?.tag ?? "unknown"}`);
  await bot.start();
}

main().catch((err) => {
  errorLog(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
