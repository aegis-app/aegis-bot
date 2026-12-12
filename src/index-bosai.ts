// ==========================================
// 🔒 A.E.G.I.S エントリポイント（bosai プロファイル）
// ==========================================
// 📌 専用ギルド固定の日本語プロファイル。ja と同一コードベース
// （src/discord/ja-profile.ts）で、差分は env だけ:
// AEGIS_PROFILE=bosai と AEGIS_GUILD_ID（対象ギルド、必須）を
// 設定し、対象ギルド以外からは退出して応答も購読も閉じる。
// 起動: node --env-file=.env.bosai dist/src/index-bosai.js
import { loadConfig } from "./config/config.js";
import { runJaBot } from "./discord/ja-profile.js";
import { createErrorLogger, describeError } from "./platform/log.js";
import { bootstrap } from "./platform/bootstrap.js";
import { installProcessHandlers } from "./platform/shutdown.js";

async function main(): Promise<void> {
  const config = loadConfig(process.env, { profile: "bosai" });
  bootstrap(config);
  const shutdown = await runJaBot(config);
  installProcessHandlers(shutdown);
}

main().catch((err) => {
  createErrorLogger("main")(`起動に失敗しました: ${describeError(err)}`);
  process.exit(1);
});
