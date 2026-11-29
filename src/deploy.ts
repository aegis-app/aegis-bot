// ==========================================
// 📌 スラッシュコマンドの登録
// ==========================================
// 📌 Discord へスラッシュコマンドを登録する単独スクリプト。
// DISCORD_GUILD_ID があればギルドコマンド（即時反映）、
// 無ければグローバルコマンドとして登録する。

import { REST, Routes } from "discord.js";
import { loadConfig } from "./config.js";
import { commandDefinitions } from "./commands.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const body = commandDefinitions.map((c) => c.toJSON());
  if (config.discordGuildId) {
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
      { body },
    );
    console.log(`ギルド ${config.discordGuildId} にコマンドを ${body.length} 件登録しました`);
  } else {
    await rest.put(Routes.applicationCommands(config.discordClientId), { body });
    console.log(`グローバルコマンドを ${body.length} 件登録しました`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
