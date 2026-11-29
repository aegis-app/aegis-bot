// ==========================================
// 📌 スラッシュコマンド
// ==========================================
// 📌 コマンド定義とインタラクションの処理。
// コマンド: /subscribe /unsubscribe /status /help /quake /monitor
// /stats /test の8つ。
// 購読の変更（subscribe / unsubscribe / test）はチャンネル管理
// 権限（ManageChannels）を持つメンバーだけが実行できる。

import {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { A2sClient } from "./a2s/client.js";
import type { SubscriptionStore } from "./store.js";
import { SubscriptionStore as Store } from "./store.js";
import { EVENT_KINDS, type EventKind, type MasterDatasetInfo, type QuakeEvent } from "./types.js";
import { masterCountLines, type MasterData } from "./master.js";
import { scaleLabel } from "./scale.js";
import { buildNotificationEmbed, type MapProvider, type Sender } from "./notify.js";
import { buildQuakeEmbed } from "./embeds/quake.js";
import { QUAKE_FOOTER, isoToJstLabel } from "./embeds/common.js";
import { aggregateQuakes, scaleCountsLine } from "./stats.js";
import { markAsTest, sampleEvents } from "./samples.js";

// ------------------------------------------
// 📌 種別の表示名
// ------------------------------------------
export const KIND_LABELS: Record<EventKind, string> = {
  quake: "地震情報",
  eew: "緊急地震速報",
  tsunami: "津波情報",
  warning: "気象警報・注意報",
  typhoon: "台風情報",
  flood: "洪水予報",
  sediment: "土砂災害警戒情報",
  tornado: "竜巻注意情報",
  "record-rain": "記録的短時間大雨情報",
  "linear-rain": "線状降水帯",
  volcano: "火山情報",
  river: "河川観測値",
  dam: "ダム諸量",
  heat: "熱中症警戒アラート",
};

// 📡 取り込み経路の表示名（/monitor 用）
export const SOURCE_LABELS: Record<string, string> = {
  p2p551: "P2P地震情報",
  jmaWarning: "気象庁（警報・注意報）",
  jmaTyphoon: "気象庁（台風）",
  jmaXmlExtra: "気象庁 XML（その他）",
  jmaXmlEqvol: "気象庁 XML（地震・火山）",
  river: "川の防災情報",
  heat: "環境省（熱中症）",
  dmdss: "DMDSS",
  wolfx: "Wolfx",
};

// ------------------------------------------
// 📌 コマンド定義
// ------------------------------------------
function buildSubscribeCommand(): SlashCommandBuilder {
  const builder = new SlashCommandBuilder()
    .setName("subscribe")
    .setDescription("このチャンネルで防災情報の通知を受け取る");
  builder.addIntegerOption((o) =>
    o
      .setName("min_scale")
      .setDescription("通知する最小震度（地震情報のみ）")
      .setRequired(false)
      .addChoices(
        { name: "震度1以上", value: 10 },
        { name: "震度2以上", value: 20 },
        { name: "震度3以上", value: 30 },
        { name: "震度4以上", value: 40 },
        { name: "震度5弱以上", value: 45 },
        { name: "震度5強以上", value: 50 },
        { name: "震度6弱以上", value: 55 },
        { name: "震度6強以上", value: 60 },
        { name: "震度7", value: 70 },
      ),
  );
  for (const kind of EVENT_KINDS) {
    builder.addBooleanOption((o) =>
      o.setName(kind).setDescription(`${KIND_LABELS[kind]}を受け取るか`).setRequired(false),
    );
  }
  return builder;
}

function buildTestCommand(): SlashCommandBuilder {
  const builder = new SlashCommandBuilder()
    .setName("test")
    .setDescription("テスト通知をこのチャンネルに投稿する（通知の表示確認用）");
  builder.addStringOption((o) =>
    o
      .setName("kind")
      .setDescription("投稿するテスト通知の種類")
      .setRequired(false)
      .addChoices(
        { name: "すべて", value: "all" },
        { name: "地震", value: "quake" },
        { name: "EEW", value: "eew" },
        { name: "津波", value: "tsunami" },
      ),
  );
  return builder;
}

export const commandDefinitions: SlashCommandBuilder[] = [
  buildSubscribeCommand(),
  new SlashCommandBuilder()
    .setName("unsubscribe")
    .setDescription("このチャンネルの防災情報の通知を止める"),
  new SlashCommandBuilder()
    .setName("status")
    .setDescription("A.A.S との接続状態と、このチャンネルの購読状態を表示する"),
  new SlashCommandBuilder().setName("help").setDescription("A.E.G.I.S の使い方を表示する"),
  new SlashCommandBuilder().setName("quake").setDescription("最新の地震情報を表示する"),
  new SlashCommandBuilder()
    .setName("monitor")
    .setDescription("A.A.S の稼働状態（バージョン・取り込み経路・保持件数）と Bot の状態を表示する"),
  new SlashCommandBuilder()
    .setName("stats")
    .setDescription("保持期間内の地震の集計（件数・最大震度など）を表示する"),
  buildTestCommand(),
];

// ------------------------------------------
// 📌 コマンド処理の依存関係
// ------------------------------------------
export interface CommandDeps {
  // 📦 購読ストア
  store: SubscriptionStore;
  // 📡 A2S クライアント
  a2s: A2sClient;
  // 📦 起動時に読み込んだマスターデータ
  masterData: MasterData;
  // 🕐 Bot の起動時刻（epoch ミリ秒）
  startedAt: number;
  // 📤 送信関数（/test の投稿に使う）
  sender: Sender;
  // 🗾 地図プロバイダ（任意）
  maps?: MapProvider;
  // 📝 ログ出力（任意）
  log?: (message: string) => void;
}

// 🔍 チャンネル管理権限を持つかどうか
export function canManage(interaction: ChatInputCommandInteraction): boolean {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ?? false;
}

// 🕐 稼働時間の表示（日・時間・分）
export function uptimeLabel(ms: number): string {
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}日 ${hours}時間`;
  if (hours > 0) return `${hours}時間 ${minutes}分`;
  return `${minutes}分`;
}

// 📦 マスターデータ索引の取得（失敗時は起動時スナップショット）
async function fetchMasterIndex(deps: CommandDeps): Promise<MasterDatasetInfo[]> {
  try {
    return await deps.a2s.getMasterIndex();
  } catch {
    return deps.masterData.index;
  }
}

// ------------------------------------------
// 📌 各コマンドの処理
// ------------------------------------------
async function handleSubscribe(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  if (!interaction.inGuild() || !interaction.guildId || !interaction.channelId) {
    await interaction.reply({ content: "サーバーのテキストチャンネルで実行してください。", ephemeral: true });
    return;
  }
  if (!canManage(interaction)) {
    await interaction.reply({
      content: "このコマンドはチャンネルの管理権限を持つメンバーだけが実行できます。",
      ephemeral: true,
    });
    return;
  }
  const minScale = interaction.options.getInteger("min_scale");
  const notifyKinds: Partial<Record<EventKind, boolean>> = {};
  for (const kind of EVENT_KINDS) {
    const v = interaction.options.getBoolean(kind);
    if (v !== null) notifyKinds[kind] = v;
  }
  const sub = deps.store.upsert({
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    minScale: minScale ?? undefined,
    notifyKinds,
  });
  const enabled = EVENT_KINDS.filter((k) => Store.kindEnabled(sub, k)).map((k) => KIND_LABELS[k]);
  const disabled = EVENT_KINDS.filter((k) => !Store.kindEnabled(sub, k)).map((k) => KIND_LABELS[k]);
  const embed = new EmbedBuilder()
    .setTitle("購読を設定しました")
    .setColor(0x43a047)
    .addFields(
      { name: "最小震度（地震情報）", value: `震度${scaleLabel(sub.minScale)}以上`, inline: true },
      { name: "通知する種別", value: enabled.length > 0 ? enabled.join("、") : "なし" },
    );
  if (disabled.length > 0) {
    embed.addFields({ name: "通知しない種別", value: disabled.join("、") });
  }
  await interaction.reply({ embeds: [embed] });
}

async function handleUnsubscribe(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  if (!interaction.inGuild() || !interaction.channelId) {
    await interaction.reply({ content: "サーバーのテキストチャンネルで実行してください。", ephemeral: true });
    return;
  }
  if (!canManage(interaction)) {
    await interaction.reply({
      content: "このコマンドはチャンネルの管理権限を持つメンバーだけが実行できます。",
      ephemeral: true,
    });
    return;
  }
  const removed = deps.store.remove(interaction.channelId);
  await interaction.reply(
    removed ? "このチャンネルの購読を解除しました。" : "このチャンネルは購読していません。",
  );
}

async function handleStatus(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  let version = "―";
  let eewDelivery = "―";
  try {
    const status = await deps.a2s.getStatus();
    version = status.version;
    eewDelivery = status.eewDelivery ? "有効" : "無効";
  } catch {
    // ⚠️ 状態取得に失敗しても接続表示は続ける
  }
  const sub = interaction.channelId ? deps.store.get(interaction.channelId) : null;
  const index = await fetchMasterIndex(deps);
  const embed = new EmbedBuilder()
    .setTitle("A.E.G.I.S 状態")
    .setColor(deps.a2s.isConnected ? 0x43a047 : 0xe53935)
    .addFields(
      { name: "A.A.S 接続", value: deps.a2s.isConnected ? "接続中" : "再接続中", inline: true },
      { name: "A.A.S バージョン", value: version, inline: true },
      { name: "EEW 配信", value: eewDelivery, inline: true },
      {
        name: "このチャンネルの購読",
        value: sub
          ? `購読中（最小震度 震度${scaleLabel(sub.minScale)}以上）`
          : "購読していません",
      },
      { name: "マスターデータ", value: masterCountLines(index).join("\n") },
    );
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleHelp(interaction: ChatInputCommandInteraction): Promise<void> {
  const embed = new EmbedBuilder()
    .setTitle("A.E.G.I.S の使い方")
    .setDescription(
      "A.E.G.I.S は、防災情報ハブ A.A.S（A2S）からの防災情報を Discord に届ける Bot です。",
    )
    .setColor(0x42a5f5)
    .addFields(
      { name: "/subscribe", value: "このチャンネルで通知を受け取ります。最小震度と種別ごとの ON/OFF を指定できます（チャンネル管理権限が必要）。" },
      { name: "/unsubscribe", value: "このチャンネルの通知を止めます（チャンネル管理権限が必要）。" },
      { name: "/status", value: "A.A.S との接続状態と、このチャンネルの購読状態を表示します。" },
      { name: "/quake", value: "最新の地震情報を表示します。" },
      { name: "/monitor", value: "A.A.S の稼働状態と Bot の状態を表示します。" },
      { name: "/stats", value: "保持期間内の地震の集計を表示します。" },
      { name: "/test", value: "テスト通知を投稿して表示を確認できます（チャンネル管理権限が必要）。" },
    );
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleQuake(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  let events: QuakeEvent[];
  try {
    events = (await deps.a2s.getEvents({ kind: "quake", limit: 1 })) as QuakeEvent[];
  } catch {
    await interaction.reply({ content: "地震情報の取得に失敗しました。", ephemeral: true });
    return;
  }
  const latest = events[0];
  if (!latest) {
    await interaction.reply({ content: "保持されている地震情報がありません。", ephemeral: true });
    return;
  }
  const embed = buildQuakeEmbed(latest);
  let attachment;
  if (deps.maps) {
    try {
      attachment = (await deps.maps.generate(latest)) ?? undefined;
    } catch {
      attachment = undefined;
    }
    if (attachment) embed.setImage(`attachment://${attachment.name}`);
  }
  await interaction.reply({
    embeds: [embed],
    files: attachment
      ? [{ attachment: attachment.data, name: attachment.name }]
      : [],
  });
}

async function handleMonitor(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  const embed = new EmbedBuilder().setTitle("A.E.G.I.S モニター").setColor(0x42a5f5);
  try {
    const status = await deps.a2s.getStatus();
    const counts = status.counts ?? {};
    const total = typeof counts.total === "number" ? counts.total : Object.values(counts).reduce((a, b) => a + b, 0);
    embed.addFields(
      { name: "A.A.S バージョン", value: status.version, inline: true },
      { name: "EEW 配信", value: status.eewDelivery ? "有効" : "無効", inline: true },
      { name: "保持件数", value: `${total}件`, inline: true },
    );
    const sourceLines = Object.entries(SOURCE_LABELS)
      .filter(([key]) => status.sources && key in status.sources)
      .map(([key, label]) => {
        const s = status.sources[key];
        const last = s?.lastSuccessAt ? isoToJstLabel(s.lastSuccessAt) : "―";
        return `${label}: 最終成功 ${last}`;
      });
    if (sourceLines.length > 0) {
      embed.addFields({ name: "取り込み経路", value: sourceLines.join("\n") });
    }
  } catch {
    embed.addFields({ name: "A.A.S", value: "状態を取得できませんでした" });
  }
  embed.addFields(
    { name: "Bot 稼働時間", value: uptimeLabel(Date.now() - deps.startedAt), inline: true },
    { name: "購読数", value: `${deps.store.all().length}件`, inline: true },
    { name: "A.A.S 接続", value: deps.a2s.isConnected ? "接続中" : "再接続中", inline: true },
  );
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleStats(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  let events: QuakeEvent[];
  try {
    events = (await deps.a2s.getEvents({ kind: "quake", limit: 1000 })) as QuakeEvent[];
  } catch {
    await interaction.reply({ content: "地震情報の取得に失敗しました。", ephemeral: true });
    return;
  }
  const agg = aggregateQuakes(events);
  const embed = new EmbedBuilder()
    .setTitle("地震の集計")
    .setDescription("A.A.S の保持期間（72時間）内に保持されている地震の集計です。")
    .setColor(0x42a5f5)
    .setFooter({ text: QUAKE_FOOTER })
    .addFields(
      { name: "地震の件数", value: `${agg.total}件`, inline: true },
      { name: "震度5弱以上", value: `${agg.strongCount}件`, inline: true },
      { name: "M5.0以上", value: `${agg.bigMagnitudeCount}件`, inline: true },
      { name: "震度別の件数", value: scaleCountsLine(agg.scaleCounts) },
    );
  if (agg.maxEvent) {
    embed.addFields({
      name: "最大震度の地震",
      value: `${agg.maxEvent.hypocenter}（最大震度 ${scaleLabel(agg.maxEvent.maxScale)} / ${agg.maxEvent.time}）`,
    });
  }
  if (agg.latest) {
    embed.addFields({
      name: "最新の地震",
      value: `${agg.latest.hypocenter}（最大震度 ${scaleLabel(agg.latest.maxScale)} / ${agg.latest.time}）`,
    });
  }
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleTest(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  if (!interaction.inGuild() || !interaction.channelId) {
    await interaction.reply({ content: "サーバーのテキストチャンネルで実行してください。", ephemeral: true });
    return;
  }
  if (!canManage(interaction)) {
    await interaction.reply({
      content: "このコマンドはチャンネルの管理権限を持つメンバーだけが実行できます。",
      ephemeral: true,
    });
    return;
  }
  const kind = interaction.options.getString("kind") ?? "all";
  const events = sampleEvents(kind);
  await interaction.reply({
    content: `テスト通知を${events.length}件投稿します。`,
    ephemeral: true,
  });
  for (const event of events) {
    const embed = markAsTest(buildNotificationEmbed(event));
    let attachment;
    if (deps.maps) {
      try {
        attachment = (await deps.maps.generate(event)) ?? undefined;
      } catch {
        attachment = undefined;
      }
      if (attachment) embed.setImage(`attachment://${attachment.name}`);
    }
    await deps.sender(interaction.channelId, embed, attachment);
  }
}

// ------------------------------------------
// 📌 インタラクションの振り分け
// ------------------------------------------
export async function handleInteraction(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps,
): Promise<void> {
  switch (interaction.commandName) {
    case "subscribe":
      return handleSubscribe(interaction, deps);
    case "unsubscribe":
      return handleUnsubscribe(interaction, deps);
    case "status":
      return handleStatus(interaction, deps);
    case "help":
      return handleHelp(interaction);
    case "quake":
      return handleQuake(interaction, deps);
    case "monitor":
      return handleMonitor(interaction, deps);
    case "stats":
      return handleStats(interaction, deps);
    case "test":
      return handleTest(interaction, deps);
    default:
      return;
  }
}
