// ==========================================
// 📡 プレゼンス（接続状態の表示）
// ==========================================
// 📌 Discord 上のプレゼンスに A2S との接続状態を表示する。
// この Bot のプレゼンスは A2S 接続状態の表示そのものであるため、
// フリート共通のプレゼンスサイクルの対象外（DESIGN.md の判断記録）。

import { ActivityType, type Client } from "discord.js";

// 📝 プレゼンスの表示文
export function presenceText(pingMs: number, connected: boolean): string {
  return `A.A.S | ${pingMs}ms | ${connected ? "接続中" : "再接続中"}`;
}

// ------------------------------------------
// 📡 プレゼンスの定期更新
// ------------------------------------------
// 📌 1分ごとに ping と接続状態を反映する。戻り値は停止関数
export function startPresence(
  client: Client,
  isConnected: () => boolean,
): () => void {
  const update = () => {
    const ping = Math.max(0, Math.round(client.ws.ping));
    client.user?.setActivity(presenceText(ping, isConnected()), {
      type: ActivityType.Watching,
    });
  };
  update();
  const timer = setInterval(update, 60_000);
  timer.unref?.();
  return () => clearInterval(timer);
}
