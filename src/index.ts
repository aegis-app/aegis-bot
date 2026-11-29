// ==========================================
// 📌 A.E.G.I.S エントリポイント
// ==========================================
// 📌 Discord へログインし、A.A.S（A2S）へ接続して防災情報を
// 購読チャンネルへ届ける。
// 構成: A2sClient（SSE + REST 補完）→ Notifier（重複排除・
// 状態遷移・配送）→ Discord チャンネル。
// 起動時にマスターデータを読み込み、地図生成に使う。

import {
  Client,
  Events,
  GatewayIntentBits,
  type EmbedBuilder,
  type TextChannel,
} from "discord.js";
import { loadConfig } from "./config.js";
import { A2sClient } from "./a2s/client.js";
import { SubscriptionStore } from "./store.js";
import { Notifier, toAttachmentBuilder, type OutgoingAttachment } from "./notify.js";
import { MasterCache, loadMasterData, type MasterData } from "./master.js";
import { MapService } from "./maps/service.js";
import { DailySummaryScheduler } from "./summary.js";
import { startPresence } from "./presence.js";
import { handleInteraction } from "./commands.js";

// 📝 ログ（ISO タイムスタンプ付き）
function log(message: string): void {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const startedAt = Date.now();

  const store = new SubscriptionStore(config.subscriptionsFile);
  log(`購読を ${store.all().length} 件読み込みました`);

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  // 📤 送信実装（チャンネルを取得して埋め込み＋添付を送る）
  const sender = async (
    channelId: string,
    embed: EmbedBuilder,
    attachment?: OutgoingAttachment,
  ): Promise<void> => {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !("send" in channel)) {
      throw new Error(`チャンネル ${channelId} へ送信できません`);
    }
    await (channel as TextChannel).send({
      embeds: [embed],
      files: attachment ? [toAttachmentBuilder(attachment)] : [],
    });
  };

  // 📦 マスターデータ（ready 後に読み込む。地図サービスと共有する参照）
  const masterRef: MasterData = { index: [], stations: [], stationPrefs: {}, loadedAt: null };

  let notifier: Notifier | null = null;
  const a2s = new A2sClient({
    baseUrl: config.a2sBaseUrl,
    token: config.a2sToken,
    onEvent: (event, meta) => {
      void notifier?.handle(event, meta);
    },
    log,
    onConnectionChange: (connected) => {
      log(connected ? "A2S に接続しました" : "A2S から切断されました");
    },
  });

  const masterCache = new MasterCache(a2s);
  const maps = new MapService({ cache: masterCache, master: masterRef, log });
  notifier = new Notifier({ store, dedupe: a2s.dedupe, sender, log, maps });

  const summary = new DailySummaryScheduler({
    client: a2s,
    store,
    sender,
    subscriptionsFile: config.subscriptionsFile,
    log,
  });

  client.once(Events.ClientReady, (readyClient) => {
    log(`Discord にログインしました: ${readyClient.user.tag}`);
    startPresence(readyClient, () => a2s.isConnected);
    void (async () => {
      const loaded = await loadMasterData(a2s, log);
      Object.assign(masterRef, loaded);
      masterCache.seed("stations", { stations: loaded.stations });
      masterCache.seed("station-prefs", { prefs: loaded.stationPrefs });
      log(
        `マスターデータを読み込みました（観測点 ${loaded.stations.length} 件）`,
      );
    })();
    a2s.start();
    summary.start();
  });

  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    void handleInteraction(interaction, {
      store,
      a2s,
      masterData: masterRef,
      startedAt,
      sender,
      maps,
      log,
    }).catch((err: unknown) => {
      log(`コマンド処理でエラーが発生しました: ${err instanceof Error ? err.message : String(err)}`);
    });
  });

  const shutdown = (): void => {
    summary.stop();
    a2s.stop();
    void client.destroy();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await client.login(config.discordToken);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
