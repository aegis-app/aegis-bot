// ==========================================
// 📌 英語プロファイルのプレゼンス表示
// ==========================================
// 📌 Global Aegis Bot（global-aegis-bot/src/presence.ts）の移植。
// プレゼンス自体が A.A.S 接続状態の表示で、書式は
// 「A.G.A.S | {ping}ms | Connected」（提供名 Aegis Global
// Alert Service の略称を名乗る）。接続状態を表示に
// 担わせているため、フリート共通のプレゼンスサイクルの対象外
// （global-aegis-bot DESIGN.md の判断記録）。

import { ActivityType, type Client } from "discord.js";

export function presenceText(pingMs: number, a2sConnected: boolean): string {
  return `A.G.A.S | ${pingMs}ms | ${a2sConnected ? "Connected" : "Reconnecting"}`;
}

export function startPresence(client: Client, isConnected: () => boolean, intervalMs = 60000): NodeJS.Timeout {
  const update = () => {
    if (!client.user) return;
    client.user.setActivity(presenceText(Math.max(0, Math.round(client.ws.ping)), isConnected()), {
      type: ActivityType.Watching,
    });
  };
  update();
  const timer = setInterval(update, intervalMs);
  timer.unref();
  return timer;
}
