// ==========================================
// 📚 A.E.G.I.S エントリポイント
// ==========================================
import {
  AttachmentBuilder,
  Client,
  Events,
  GatewayIntentBits,
  type TextChannel,
} from "discord.js";
import { loadConfig } from "./config.js";
import { A2sClient } from "./a2s/client.js";
import { SubscriptionStore } from "./store.js";
import { Notifier, type ChannelSender, type OutgoingMessage } from "./notify.js";
import { loadMasterData, MasterCache, type MasterData } from "./master.js";
import { MapService } from "./maps/service.js";
import { DailySummaryScheduler, summaryStatePath } from "./summary.js";
import { handleInteraction } from "./commands.js";
import { registerCommands } from "./deploy.js";
import { startPresence } from "./presence.js";
import { createLogger } from "./log.js";

// 🌊 A.E.G.I.S のエントリポイント。
// Discord にログインし、A.A.S（A2S）へ SSE で接続して、防災情報の
// 通知を購読チャンネルへ届ける。情報源は A.A.S のみ。
// フェーズ2: 全14種別の通知、地震・EEW・津波への地図添付、
// /monitor・/stats、日刊地震サマリー（毎朝7時）。

// 📝 ログはコンポーネント付き（Aegis Bot 共通仕様 §8）。本体は main、
// 注入先ごとに a2s / notify / master / summary / commands を割り当てる
const log = createLogger("main");
const commandLog = createLogger("commands");

// ------------------------------------------
// 📚 起動処理
// ------------------------------------------
async function main(): Promise<void> {
  const startedAt = Date.now();
  const config = loadConfig();

  const store = new SubscriptionStore(config.subscriptionsFile);
  store.load();
  log(`購読を ${store.size} 件読み込みました`);

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  const sender: ChannelSender = {
    async send(channelId: string, message: OutgoingMessage): Promise<void> {
      const channel = await client.channels.fetch(channelId);
      if (!channel || !("send" in channel)) {
        throw new Error(`チャンネル ${channelId} に送信できません`);
      }
      const files = message.attachment
        ? [new AttachmentBuilder(message.attachment.data, { name: message.attachment.name })]
        : undefined;
      await (channel as TextChannel).send({ embeds: [message.embed], files });
    },
  };

  // 📍 A2S クライアントと Notifier は相互参照になる（A2S の受信を
  // Notifier が処理し、Notifier の地図生成が A2S のマスター取得を
  // 使う）ため、Notifier は let で受けてから配線する。A2S の
  // start() は配線後にだけ呼ばれる
  let notifier: Notifier;
  const a2s = new A2sClient({
    baseUrl: config.a2sBaseUrl,
    token: config.a2sToken,
    onEvent: (event, opts) => notifier.handleEvent(event, opts),
    log: createLogger("a2s"),
  });

  // 📍 マスターデータ: 起動時に索引＋観測点を取得し、地図用の追加
  // データセットは MasterCache で遅延取得する
  let master: MasterData = { index: [], stations: [], stationPrefs: {}, loadedAt: null };
  const masterCache = new MasterCache(a2s, createLogger("master"));
  const mapService = new MapService(masterCache, () => master, createLogger("notify"));
  notifier = new Notifier(store, sender, createLogger("notify"), mapService);

  const summary = new DailySummaryScheduler({
    a2s,
    store,
    sender,
    log: createLogger("summary"),
    stateFile: summaryStatePath(config.subscriptionsFile),
  });

  const ctx = {
    store,
    a2s,
    getMaster: () => master,
    startedAt,
    getActiveCounts: () => notifier.state.activeCounts,
    // 📡 /test は実際のパイプライン（送信境界＋地図生成）を通す
    sender,
    maps: mapService,
    log: commandLog,
  };

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    try {
      await handleInteraction(interaction, ctx);
    } catch (err) {
      commandLog(`コマンド処理に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
      // 📣 未応答なら利用者にも一般的なエラー文を返す（Aegis Bot
      // 共通仕様 §6）。deferred 済みなら editReply で返す
      if (!interaction.replied) {
        const content = "コマンドの処理中にエラーが発生しました。時間をおいて再試行してください。";
        try {
          if (interaction.deferred) {
            await interaction.editReply(content);
          } else {
            await interaction.reply({ content, ephemeral: true });
          }
        } catch {
          // ⚠️ エラー応答にも失敗した場合はログのみ（上記で記録済み）
        }
      }
    }
  });

  client.once(Events.ClientReady, async () => {
    log(`Discord にログインしました: ${client.user?.tag ?? ""}`);
    // 📣 コマンド登録は起動時に1回行う。失敗しても Bot は落とさない
    // （通知の配信を止めないため。単独スクリプト npm run deploy でも
    // 登録できる）
    void registerCommands(config)
      .then((count) => commandLog(`スラッシュコマンドを ${count} 件登録しました`))
      .catch((err) =>
        commandLog(
          `スラッシュコマンドの登録に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    startPresence(client, a2s);
    master = await loadMasterData(a2s, createLogger("master"));
    masterCache.seed("stations", { stations: master.stations });
    masterCache.seed("station-prefs", { prefs: master.stationPrefs });
    a2s.start();
    summary.start();
  });

  const shutdown = () => {
    log("終了します");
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
