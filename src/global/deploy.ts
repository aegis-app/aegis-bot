// ==========================================
// 🚀 英語プロファイルのコマンド登録
// ==========================================
// 📌 Global Aegis Bot（global-aegis-bot/src/deploy.ts）の移植。
// 登録は起動のたびに行うため、新規デプロイがコマンド0件のまま
// 立ち上がることはない。アプリケーション ID はトークンから
// /applications/@me で解決する（英語プロファイルはギルド登録を
// 使わない）。

import { REST, Routes } from "discord.js";
import { buildCommandsJson } from "./commands.js";

// 📣 コマンド一式を PUT し、登録件数を返す
export async function registerGlobalCommands(token: string): Promise<number> {
  const rest = new REST({ version: "10" }).setToken(token);
  const app = (await rest.get(Routes.currentApplication())) as { id: string };
  const body = buildCommandsJson();
  await rest.put(Routes.applicationCommands(app.id), { body });
  return body.length;
}
