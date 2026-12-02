// ==========================================
// 📌 スラッシュコマンドの定義とハンドラ
// ==========================================
import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type SlashCommandOptionsOnlyBuilder,
} from "discord.js";
import type { A2sClient } from "./a2s/client.js";
import { masterCountLines, type MasterData } from "./master.js";
import { SubscriptionStore, kindEnabled, NOTIFY_KINDS, type NotifyKind } from "./store.js";
import { scaleLabel } from "./scale.js";
import type { MasterDatasetInfo, QuakeEvent } from "./types.js";
import { buildQuakeEmbed } from "./embeds/quake.js";
import { describeError } from "./log.js";
import { aggregateQuakes, scaleCountsLine } from "./stats.js";
import { isoToJstLabel } from "./embeds/common.js";
import type { ChannelSender, MapProvider, OutgoingAttachment } from "./notify.js";
import { buildTestEmbed, sampleEvents } from "./samples.js";

// 📌 スラッシュコマンドの定義とハンドラ。
// 購読の変更（subscribe / unsubscribe）はチャンネル管理権限を要求する。

export interface CommandContext {
  // 🗄️ 購読ストア
  store: SubscriptionStore;
  // 📡 A.A.S クライアント
  a2s: A2sClient;
  // 📦 起動時に取得したマスターデータを返す関数
  getMaster: () => MasterData;
  // 🕐 Bot の起動時刻（/monitor の稼働時間表示用）
  startedAt: number;
  // 🔢 有効集合型の現在件数（/monitor 用）
  getActiveCounts: () => { warning: number; sediment: number; heat: number };
  // 📡 /test 用の送信境界と地図生成（実際のパイプラインを通すため）
  sender: ChannelSender;
  // 📍 地図生成（任意。実際のパイプラインを通すため）
  maps?: MapProvider;
  // 📝 ログ出力（任意）
  log?: (message: string) => void;
}

// 📝 最小震度の選択肢（表示名 → 震度コード）
const MIN_SCALE_CHOICES: { name: string; value: number }[] = [
  { name: "震度1以上", value: 10 },
  { name: "震度2以上", value: 20 },
  { name: "震度3以上", value: 30 },
  { name: "震度4以上", value: 40 },
  { name: "震度5弱以上", value: 45 },
  { name: "震度5強以上", value: 50 },
  { name: "震度6弱以上", value: 55 },
  { name: "震度6強以上", value: 60 },
  { name: "震度7", value: 70 },
];

// 📝 種別オプションの表示名
export const KIND_LABELS: Record<string, string> = {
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
  evacuation: "避難情報",
  "quake-advisory": "地震関連の臨時・解説情報",
  "weather-info": "気象情報",
  "power-outage": "停電情報",
  "telecom-outage": "通信障害情報",
};

// 📌 /subscribe から切り替えられる種別（A2S の全19種別）
const SUBSCRIBABLE_KINDS: NotifyKind[] = [...NOTIFY_KINDS];

function buildSubscribeCommand(): SlashCommandOptionsOnlyBuilder {
  const cmd = new SlashCommandBuilder()
    .setName("subscribe")
    .setDescription("このチャンネルで防災情報の通知を受け取る")
    // 📌 定義側でも「チャンネルの管理」で守る（実行時の canManage 再確認と二重化）
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption((o) =>
      o
        .setName("min_scale")
        .setDescription("通知する最小震度（地震情報のみ）")
        .addChoices(...MIN_SCALE_CHOICES),
    );
  for (const kind of SUBSCRIBABLE_KINDS) {
    cmd.addBooleanOption((o) =>
      o.setName(kind).setDescription(`${KIND_LABELS[kind]}を受け取るか`),
    );
  }
  return cmd;
}

// ------------------------------------------
// 📌 コマンド定義
// ------------------------------------------
export const commandDefinitions = [
  buildSubscribeCommand(),
  new SlashCommandBuilder()
    .setName("unsubscribe")
    .setDescription("このチャンネルの防災情報の通知を止める")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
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
  new SlashCommandBuilder()
    .setName("test")
    .setDescription("テスト通知をこのチャンネルに投稿する（通知の表示確認用）")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption((o) =>
      o
        .setName("kind")
        .setDescription("投稿するテスト通知の種類")
        .addChoices(
          { name: "すべて", value: "all" },
          { name: "地震", value: "quake" },
          { name: "EEW", value: "eew" },
          { name: "津波", value: "tsunami" },
        ),
    ),
];

export function canManage(interaction: ChatInputCommandInteraction): boolean {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ?? false;
}

async function handleSubscribe(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  if (!canManage(interaction)) {
    await interaction.reply({ content: "購読の変更には「チャンネルの管理」権限が必要です。", ephemeral: true });
    return;
  }
  if (!interaction.guildId || interaction.channel?.type !== ChannelType.GuildText) {
    await interaction.reply({ content: "サーバーのテキストチャンネルで実行してください。", ephemeral: true });
    return;
  }
  const notifyKinds: Partial<Record<NotifyKind, boolean>> = {};
  for (const kind of SUBSCRIBABLE_KINDS) {
    const v = interaction.options.getBoolean(kind);
    if (v !== null) notifyKinds[kind] = v;
  }
  const minScale = interaction.options.getInteger("min_scale") ?? undefined;
  const sub = ctx.store.upsert({
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    minScale,
    notifyKinds,
  });
  const offKinds = SUBSCRIBABLE_KINDS.filter((k) => !kindEnabled(sub, k));
  const stateLine =
    offKinds.length === 0
      ? "全種別: ON"
      : `OFF の種別: ${offKinds.map((k) => KIND_LABELS[k]).join("、")}（他は ON）`;
  await interaction.reply(
    `このチャンネルで防災情報の通知を開始しました。\n${stateLine}\n地震の最小震度: ${scaleLabel(sub.minScale)}`,
  );
}

async function handleUnsubscribe(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  if (!canManage(interaction)) {
    await interaction.reply({ content: "購読の変更には「チャンネルの管理」権限が必要です。", ephemeral: true });
    return;
  }
  const removed = ctx.store.remove(interaction.channelId);
  await interaction.reply(
    removed ? "このチャンネルの通知を停止しました。" : "このチャンネルは通知を受け取っていません。",
  );
}

// ⚠️ マスターデータの索引を実行時点の最新で取得する。
// 失敗したら起動時スナップショットにフォールバックする
export async function fetchMasterIndex(ctx: CommandContext): Promise<MasterDatasetInfo[]> {
  try {
    return await ctx.a2s.getMasterIndex();
  } catch {
    return ctx.getMaster().index;
  }
}

async function handleStatus(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  await interaction.deferReply();
  let a2sLine = `接続状態: ${ctx.a2s.connected ? "接続中" : "再接続中"}`;
  try {
    const status = await ctx.a2s.getStatus();
    const total = status.counts?.total ?? Object.values(status.counts ?? {}).reduce((a, b) => a + b, 0);
    a2sLine += `\nA.A.S バージョン: ${status.version} / 保持イベント: ${total} 件 / EEW 配信: ${status.eewDelivery ? "あり" : "なし"}`;
  } catch {
    a2sLine += "\nA.A.S の状態取得に失敗しました";
  }
  const sub = ctx.store.get(interaction.channelId);
  const subLine = sub
    ? (() => {
        const off = SUBSCRIBABLE_KINDS.filter((k) => !kindEnabled(sub, k));
        const kinds =
          off.length === 0 ? "全種別 ON" : `OFF: ${off.map((k) => KIND_LABELS[k]).join("、")}`;
        return `購読: あり（${kinds}、最小震度 ${scaleLabel(sub.minScale)}）`;
      })()
    : "購読: なし（/subscribe で開始できます）";
  const masterIndex = await fetchMasterIndex(ctx);
  const embed = new EmbedBuilder()
    .setTitle("A.E.G.I.S 状態")
    .setColor(0x42a5f5)
    .setDescription(`${a2sLine}\n${subLine}`)
    .addFields({
      name: "マスターデータ件数（A.A.S 配信）",
      value: masterCountLines(masterIndex).join("\n"),
    });
  await interaction.editReply({ embeds: [embed] });
}

async function handleHelp(interaction: ChatInputCommandInteraction): Promise<void> {
  const embed = new EmbedBuilder()
    .setTitle("A.E.G.I.S の使い方")
    .setColor(0x42a5f5)
    .setDescription(
      [
        "A.E.G.I.S は、A.A.S（Aegis Alert System）から受け取った防災情報を Discord に届ける Bot です。",
        "",
        "**コマンド**",
        "`/subscribe` — このチャンネルで通知を開始する（種別ごとの ON/OFF と最小震度を指定できます）",
        "`/unsubscribe` — このチャンネルの通知を止める",
        "`/status` — A.A.S との接続状態と購読状態を表示する",
        "`/quake` — 最新の地震情報を表示する",
        "`/monitor` — A.A.S の稼働状態と Bot の状態を表示する",
        "`/stats` — 保持期間内の地震の集計を表示する",
        "`/test` — テスト通知をこのチャンネルに投稿する（通知の表示確認用。要「チャンネルの管理」権限）",
        "`/help` — このヘルプを表示する",
        "",
        "通知される情報: 地震情報 / 緊急地震速報 / 津波情報 / 気象警報・注意報 / 台風情報 / 洪水予報 / 土砂災害警戒情報 / 竜巻注意情報 / 記録的短時間大雨情報 / 線状降水帯 / 火山情報 / 河川観測値 / ダム諸量 / 熱中症警戒アラート / 避難情報 / 地震関連の臨時・解説情報 / 気象情報 / 停電情報 / 通信障害情報",
        "全種別の通知に、対象地域や河川・座標などの位置情報を特定できる場合は地図画像（レポート形式）が付きます。位置を特定できない場合はテキストのみで通知します。毎朝7時に前日分の地震まとめを投稿します（地震情報が有効なチャンネル）。",
        "出典: 気象庁・P2P地震情報｜A.A.S 編集電文",
      ].join("\n"),
    );
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleQuake(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  await interaction.deferReply();
  try {
    const events = await ctx.a2s.getEvents({ kind: "quake", limit: 1 });
    const latest = events[0] as QuakeEvent | undefined;
    if (!latest) {
      await interaction.editReply("保持されている地震情報がありません。");
      return;
    }
    await interaction.editReply({ embeds: [buildQuakeEmbed(latest)] });
  } catch {
    await interaction.editReply("地震情報の取得に失敗しました。");
  }
}

// 🕐 稼働時間の表示（"2日 3時間" / "3時間 12分" / "12分"）
export function uptimeLabel(startedAt: number, now: number): string {
  const totalMin = Math.max(0, Math.floor((now - startedAt) / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}日 ${hours}時間`;
  if (hours > 0) return `${hours}時間 ${mins}分`;
  return `${mins}分`;
}

// 📝 取り込み経路の表示名
export const SOURCE_LABELS: Record<string, string> = {
  p2p551: "P2P地震情報",
  jmaWarning: "気象庁 警報",
  jmaTyphoon: "気象庁 台風",
  jmaXmlExtra: "気象庁防災情報XML（気象）",
  jmaXmlEqvol: "気象庁防災情報XML（地震火山）",
  river: "川の防災情報",
  heat: "環境省 WBGT",
  "evac-portal": "自治体防災ポータル",
  "evac-yahoo": "Yahoo!天気・災害",
  dmdss: "DMDSS",
  wolfx: "Wolfx",
};

async function handleMonitor(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  await interaction.deferReply();
  const embed = new EmbedBuilder().setTitle("A.E.G.I.S モニター").setColor(0x42a5f5);
  const active = ctx.getActiveCounts();
  embed.addFields(
    { name: "A2S 接続", value: ctx.a2s.connected ? "接続中" : "再接続中", inline: true },
    { name: "Bot 稼働時間", value: uptimeLabel(ctx.startedAt, Date.now()), inline: true },
    { name: "購読チャンネル", value: `${ctx.store.size} 件`, inline: true },
    {
      name: "現在有効な警報等（Bot 把握分）",
      value: `警報・注意報 ${active.warning} 区域 / 土砂 ${active.sediment} 市町村 / 熱中症 ${active.heat} 区域`,
    },
  );
  try {
    const status = await ctx.a2s.getStatus();
    const total =
      status.counts?.total ?? Object.values(status.counts ?? {}).reduce((a, b) => a + b, 0);
    embed.addFields(
      { name: "A.A.S バージョン", value: status.version, inline: true },
      { name: "EEW 配信", value: status.eewDelivery ? "あり" : "なし", inline: true },
      { name: "SSE クライアント", value: `${status.sseClients}`, inline: true },
      { name: "保持イベント", value: `${total} 件`, inline: true },
    );
    const kindCounts = Object.entries(status.counts ?? {})
      .filter(([k, v]) => k !== "total" && typeof v === "number" && v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${KIND_LABELS[k] ?? k} ${v}`)
      .join(" / ");
    if (kindCounts) embed.addFields({ name: "種別ごとの保持件数", value: kindCounts });
    const sourceLines = Object.entries(status.sources ?? {}).map(([name, s]) => {
      const label = SOURCE_LABELS[name] ?? name;
      const last = s.lastSuccessAt ? isoToJstLabel(s.lastSuccessAt) : "―";
      return `${label}: 最終成功 ${last}`;
    });
    if (sourceLines.length > 0) {
      embed.addFields({ name: "取り込み経路", value: sourceLines.join("\n") });
    }
  } catch {
    embed.addFields({ name: "A.A.S 状態", value: "取得に失敗しました" });
  }
  const masterIndex = await fetchMasterIndex(ctx);
  embed.addFields({
    name: "マスターデータ件数",
    value: masterCountLines(masterIndex).join(" / "),
  });
  await interaction.editReply({ embeds: [embed] });
}

async function handleStats(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  await interaction.deferReply();
  try {
    const events = (await ctx.a2s.getEvents({ kind: "quake", limit: 1000 })) as QuakeEvent[];
    const stats = aggregateQuakes(events);
    const embed = new EmbedBuilder()
      .setTitle("地震の集計")
      .setColor(0x42a5f5)
      .setDescription(
        "A.A.S の保持期間（最大72時間）内に記録された地震の集計です。保持期間より前の地震は含まれません。",
      );
    if (stats.count === 0) {
      embed.addFields({ name: "件数", value: "0件（保持されている地震情報がありません）" });
    } else {
      embed.addFields(
        { name: "件数", value: `${stats.count}件`, inline: true },
        { name: "震度5弱以上", value: `${stats.strongCount}件`, inline: true },
        { name: "M5.0以上", value: `${stats.bigMagnitudeCount}件`, inline: true },
        { name: "震度別の件数", value: scaleCountsLine(stats) },
      );
      if (stats.maxEvent) {
        const e = stats.maxEvent;
        embed.addFields({
          name: "最大震度の地震",
          value: `${e.hypocenter}（最大震度 ${scaleLabel(e.maxScale)} / ${e.time}）`,
        });
      }
      if (stats.latest) {
        embed.addFields({
          name: "最新の地震",
          value: `${stats.latest.hypocenter}（${stats.latest.time}）`,
        });
      }
    }
    await interaction.editReply({ embeds: [embed] });
  } catch {
    await interaction.editReply("集計の取得に失敗しました。");
  }
}

// ⚠️ テスト通知。購読チャンネルで「通知が実際にどう届くか」を確認する
// ためのもので、実際のパイプライン（Embed 変換＋地図生成＋送信）を
// 通す。権限は /subscribe と同じ「チャンネルの管理」を必須とし、
// 投稿先は実行したチャンネルに限る。サンプルは架空の日時・内容で、
// Embed には必ずテスト表記が付く（src/samples.ts）
async function handleTest(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  if (!canManage(interaction)) {
    await interaction.reply({
      content: "テスト通知の投稿には「チャンネルの管理」権限が必要です。",
      ephemeral: true,
    });
    return;
  }
  if (!interaction.guildId || interaction.channel?.type !== ChannelType.GuildText) {
    await interaction.reply({ content: "サーバーのテキストチャンネルで実行してください。", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const events = sampleEvents(interaction.options.getString("kind"));
  let sent = 0;
  for (const event of events) {
    const embed = buildTestEmbed(event);
    let attachment: OutgoingAttachment | undefined;
    if (ctx.maps) {
      try {
        attachment = (await ctx.maps.generate(event)) ?? undefined;
      } catch (err) {
        ctx.log?.(
          `テスト通知の地図生成に失敗しました (kind=${event.kind}): ${describeError(err)}`,
        );
      }
      if (attachment) embed.setImage(`attachment://${attachment.name}`);
    }
    try {
      await ctx.sender.send(interaction.channelId, { embed, attachment });
      sent++;
    } catch (err) {
      ctx.log?.(
        `テスト通知の送信に失敗しました (kind=${event.kind}): ${describeError(err)}`,
      );
    }
  }
  await interaction.editReply(
    sent > 0
      ? `テスト通知を ${sent} 件、このチャンネルに投稿しました。いずれも架空のサンプルで、実際の防災情報ではありません。`
      : "テスト通知の投稿に失敗しました。",
  );
}

// ------------------------------------------
// 📌 コマンドの振り分け
// ------------------------------------------
export async function handleInteraction(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  switch (interaction.commandName) {
    case "subscribe":
      return handleSubscribe(interaction, ctx);
    case "unsubscribe":
      return handleUnsubscribe(interaction, ctx);
    case "status":
      return handleStatus(interaction, ctx);
    case "help":
      return handleHelp(interaction);
    case "quake":
      return handleQuake(interaction, ctx);
    case "monitor":
      return handleMonitor(interaction, ctx);
    case "stats":
      return handleStats(interaction, ctx);
    case "test":
      return handleTest(interaction, ctx);
    default:
      return;
  }
}

// 📝 購読種別の一覧（テスト・表示用）
export function subscribableKinds(): readonly NotifyKind[] {
  return SUBSCRIBABLE_KINDS;
}

export { NOTIFY_KINDS };
