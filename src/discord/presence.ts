// ==========================================
// 📌 プレゼンス表示
// ==========================================
import { ActivityType, type Client } from "discord.js";
import type { A2sClient } from "../domain/a2s/client.js";

// ------------------------------------------
// 📌 プレゼンス表示
// ------------------------------------------
// 🔄 プレゼンス表示。確立書式「A.A.S | {ping}ms | 接続中」。
// A2S との接続が切れている間は状態語を「再接続中」にする。
// 📌 この Bot のプレゼンスは A2S 接続状態の表示そのものであるため、
// フリート共通のプレゼンスサイクルの対象外（DESIGN.md の判断記録）。
export function presenceText(pingMs: number, a2sConnected: boolean): string {
  return `ATLAS | ${pingMs}ms | ${a2sConnected ? "接続中" : "再接続中"}`;
}

export function startPresence(client: Client, a2s: A2sClient, intervalMs = 60000): NodeJS.Timeout {
  const update = () => {
    if (!client.user) return;
    client.user.setActivity(presenceText(Math.max(0, Math.round(client.ws.ping)), a2s.connected), {
      type: ActivityType.Watching,
    });
  };
  update();
  const timer = setInterval(update, intervalMs);
  timer.unref();
  return timer;
}
