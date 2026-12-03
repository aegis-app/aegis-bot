// ==========================================
// 📌 スラッシュコマンドの定義とハンドラ
// ==========================================
import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type SlashCommandSubcommandBuilder,
} from "discord.js";
import type { A2sClient } from "./a2s/client.js";
import { masterCountLines, type MasterData } from "./master.js";
import {
  SubscriptionStore,
  kindEnabled,
  NOTIFY_KINDS,
  type NotifyKind,
  type Subscription,
} from "./store.js";
import { scaleLabel } from "./scale.js";
import { EVENT_KINDS, type MasterDatasetInfo, type QuakeEvent } from "./types.js";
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

// 📝 最小震度の選択肢（表示名 → 震度コード）。設定コマンド面は
// 英語のみとする方針（2026-12-03）のため、選択肢名も英語にする
const MIN_SCALE_CHOICES: { name: string; value: number }[] = [
  { name: "Intensity 1 or higher", value: 10 },
  { name: "Intensity 2 or higher", value: 20 },
  { name: "Intensity 3 or higher", value: 30 },
  { name: "Intensity 4 or higher", value: 40 },
  { name: "Intensity 5- or higher", value: 45 },
  { name: "Intensity 5+ or higher", value: 50 },
  { name: "Intensity 6- or higher", value: 55 },
  { name: "Intensity 6+ or higher", value: 60 },
  { name: "Intensity 7", value: 70 },
];

// 📝 種別オプションの表示名
export const KIND_LABELS: Record<string, string> = {
  quake: "地震情報",
  eew: "緊急地震速報",
  tsunami: "津波情報",
  warning: "気象警報・注意報",
  typhoon: "台風情報",
  flood: "指定河川洪水予報",
  sediment: "土砂災害警戒情報",
  tornado: "竜巻注意情報",
  "record-rain": "記録的短時間大雨情報",
  "linear-rain": "顕著な大雨に関する情報",
  volcano: "火山情報",
  river: "河川情報",
  dam: "ダム諸量",
  heat: "熱中症警戒アラート",
  evacuation: "避難情報",
  "quake-advisory": "地震関連の臨時・解説情報",
  "weather-info": "気象情報",
  "power-outage": "停電情報",
  "telecom-outage": "通信障害情報",
};

// 📝 種別オプションの表示名（英語）。設定コマンド（/subscribe）の
// 定義と応答文に使う。設定コマンド面は英語のみ（2026-12-03、
// DESIGN.md §8）。通知や他コマンドの表示名は KIND_LABELS（日本語）
// を使う
export const KIND_LABELS_EN: Record<string, string> = {
  quake: "Earthquake information",
  eew: "Earthquake Early Warning",
  tsunami: "Tsunami information",
  warning: "Weather warnings",
  typhoon: "Typhoon information",
  flood: "Flood Forecasts for Designated Rivers",
  sediment: "Landslide Alert Information",
  tornado: "Tornado advisories",
  "record-rain": "Record-breaking Short-term Heavy Rain Information",
  "linear-rain": "Information on Heavy Rain (Linear Rainbands)",
  volcano: "Volcano information",
  river: "River observations",
  dam: "Dam observations",
  heat: "Heatstroke alerts",
  evacuation: "Evacuation information",
  "quake-advisory": "Earthquake Extra Information & Commentary",
  "weather-info": "Weather information",
  "power-outage": "Power outage information",
  "telecom-outage": "Telecom outage information",
};

// 📌 /subscribe から切り替えられる種別（Bot が通知する全19種別）
const SUBSCRIBABLE_KINDS: NotifyKind[] = [...NOTIFY_KINDS];

// 📌 /subscribe のカテゴリ（サブコマンドグループ）と種別の対応。
// Discord の上限（サブコマンド25件/階層）のため、種別はカテゴリ
// 別のグループへ分ける。全種別がちょうど1つのグループに属する
// ことはテストで固定する。ハブ専用種別（Bot が描画しない種別）は
// ここに含めない（DESIGN.md §5）。グループ名・表示名は設定コマンド
// 面の英語方針に合わせて英語にする（2026-12-03）
export const SUBSCRIBE_GROUPS: {
  // 📌 グループ名（Discord の名前規則に合う短い英語）
  name: string;
  // 📌 表示名（グループの説明と一覧表示の見出しに使う、英語）
  label: string;
  kinds: NotifyKind[];
}[] = [
  { name: "earthquake", label: "Earthquake & Volcano", kinds: ["quake", "eew", "quake-advisory", "volcano"] },
  { name: "tsunami", label: "Tsunami", kinds: ["tsunami"] },
  {
    name: "weather",
    label: "Weather",
    kinds: ["warning", "weather-info", "typhoon", "heat", "tornado", "linear-rain", "record-rain"],
  },
  { name: "water", label: "Water & Rivers", kinds: ["flood", "sediment", "river", "dam"] },
  { name: "infrastructure", label: "Infrastructure", kinds: ["power-outage", "telecom-outage", "evacuation"] },
];

function buildKindSubcommand(kind: NotifyKind): (sub: SlashCommandSubcommandBuilder) => SlashCommandSubcommandBuilder {
  return (sub) => {
    sub
      .setName(kind)
      .setDescription(`Toggle notifications for ${KIND_LABELS_EN[kind]}`)
      .addBooleanOption((o) =>
        o.setName("enabled").setDescription("Whether to receive these notifications (default: ON)"),
      );
    if (kind === "quake") {
      sub.addIntegerOption((o) =>
        o
          .setName("min_scale")
          .setDescription("Minimum seismic intensity to notify (quake only)")
          .addChoices(...MIN_SCALE_CHOICES),
      );
    }
    return sub;
  };
}

function buildSubscribeCommand(): SlashCommandBuilder {
  const cmd = new SlashCommandBuilder()
    .setName("subscribe")
    .setDescription("Receive disaster alerts in this channel (toggle per kind)")
    // 📌 定義側でも「チャンネルの管理」で守る（実行時の canManage 再確認と二重化）
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);
  for (const group of SUBSCRIBE_GROUPS) {
    cmd.addSubcommandGroup((g) => {
      g.setName(group.name).setDescription(`${group.label} alerts`);
      for (const kind of group.kinds) g.addSubcommand(buildKindSubcommand(kind));
      return g;
    });
  }
  // 📌 購読状態の表示はグループに属さない素のサブコマンドにする
  cmd.addSubcommand((sub) =>
    sub.setName("list").setDescription("Show this channel's subscription state (per-kind ON/OFF)"),
  );
  return cmd;
}

// ------------------------------------------
// 📌 コマンド定義
// ------------------------------------------
export const commandDefinitions = [
  buildSubscribeCommand(),
  new SlashCommandBuilder()
    .setName("unsubscribe")
    .setDescription("Stop disaster alert notifications in this channel")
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
          ...EVENT_KINDS.map((kind) => ({ name: KIND_LABELS[kind], value: kind })),
        ),
    ),
];

export function canManage(interaction: ChatInputCommandInteraction): boolean {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ?? false;
}

// 📝 購読状態の要約（OFF の種別と最小震度）。/subscribe の応答専用
// （/status は独自の日本語要約を持つ）。設定コマンドの応答は英語で
// 統一する（2026-12-03）
function scaleLabelEn(scale: number): string {
  const label = scaleLabel(scale);
  return label === "不明" ? "unknown" : label;
}

function subscriptionStateLine(sub: Subscription): string {
  const offKinds = SUBSCRIBABLE_KINDS.filter((k) => !kindEnabled(sub, k));
  const stateLine =
    offKinds.length === 0
      ? "All kinds: ON"
      : `Kinds OFF: ${offKinds.map((k) => KIND_LABELS_EN[k]).join(", ")} (all others ON)`;
  return `${stateLine}\nMinimum quake intensity: ${scaleLabelEn(sub.minScale)}`;
}

// 📌 /subscribe list: このチャンネルの種別ごとの ON/OFF を
// カテゴリ別に ephemeral で表示する（文言は英語）
async function handleSubscribeList(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  const sub = ctx.store.get(interaction.channelId);
  if (!sub) {
    await interaction.reply({
      content: "This channel is not subscribed. Use a /subscribe kind subcommand to start.",
      ephemeral: true,
    });
    return;
  }
  const lines = ["**Subscription state for this channel**"];
  for (const group of SUBSCRIBE_GROUPS) {
    const items = group.kinds.map(
      (k) => `${KIND_LABELS_EN[k]}: ${kindEnabled(sub, k) ? "ON" : "OFF"}`,
    );
    lines.push(`[${group.label}] ${items.join(" / ")}`);
  }
  lines.push(`Minimum quake intensity: ${scaleLabelEn(sub.minScale)}`);
  await interaction.reply({ content: lines.join("\n"), ephemeral: true });
}

async function handleSubscribe(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  if (!canManage(interaction)) {
    await interaction.reply({ content: "You need the Manage Channels permission to use this command.", ephemeral: true });
    return;
  }
  if (!interaction.guildId || interaction.channel?.type !== ChannelType.GuildText) {
    await interaction.reply({ content: "This command can only be used in a server text channel.", ephemeral: true });
    return;
  }
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "list") {
    return handleSubscribeList(interaction, ctx);
  }
  // 📌 サブコマンド名 = 種別 ID。定義に無い名前は想定外として無視する
  const kind = subcommand as NotifyKind;
  if (!(SUBSCRIBABLE_KINDS as readonly string[]).includes(kind)) return;
  // 📌 enabled の解決: 明示値が正。省略時は ON とする。したがって
  // quake で min_scale だけを指定した場合も地震情報は ON になる
  // （min_scale の指定は有効化を含意する）。OFF のまま震度だけ
  // 変えたい場合は enabled=false を明示する（その場合も min_scale
  // は更新される）。DESIGN.md §5 に記録
  const enabled = interaction.options.getBoolean("enabled") ?? true;
  const minScale =
    kind === "quake" ? (interaction.options.getInteger("min_scale") ?? undefined) : undefined;
  const isNew = ctx.store.get(interaction.channelId) === undefined;
  const sub = ctx.store.upsert({
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    minScale,
    notifyKinds: { [kind]: enabled },
  });
  const head = isNew
    ? `Subscribed this channel to disaster alerts (${KIND_LABELS_EN[kind]}: ${enabled ? "ON" : "OFF"}).`
    : `${KIND_LABELS_EN[kind]} is now ${enabled ? "ON" : "OFF"}.`;
  // 📌 設定コマンドの応答は実行した人だけに見せる（ephemeral、2026-12-03）
  await interaction.reply({ content: `${head}\n${subscriptionStateLine(sub)}`, ephemeral: true });
}

async function handleUnsubscribe(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
): Promise<void> {
  if (!canManage(interaction)) {
    await interaction.reply({ content: "You need the Manage Channels permission to use this command.", ephemeral: true });
    return;
  }
  const removed = ctx.store.remove(interaction.channelId);
  // 📌 設定コマンドの応答は実行した人だけに見せる（ephemeral、2026-12-03）
  await interaction.reply({
    content: removed
      ? "Removed this channel's subscription."
      : "This channel has no subscription.",
    ephemeral: true,
  });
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
    // 🕐 稼働時間は /monitor と同じ表記（uptimeLabel）で /status
    // にも載せる（共通仕様 §9-6。2026-12-03 に利用者承認で寄せた）
    .addFields(
      { name: "Bot 稼働時間", value: uptimeLabel(ctx.startedAt, Date.now()), inline: true },
      {
        name: "マスターデータ件数（A.A.S 配信）",
        value: masterCountLines(masterIndex).join("\n"),
      },
    );
  await interaction.editReply({ embeds: [embed] });
}

async function handleHelp(interaction: ChatInputCommandInteraction): Promise<void> {
  const embed = new EmbedBuilder()
    .setTitle("A.E.G.I.S の使い方")
    .setColor(0x42a5f5)
    .setDescription(
      [
        "A.E.G.I.S は、A.A.S（Aegis Alert Service）から受け取った防災情報を Discord に届ける Bot です。",
        "",
        "**コマンド**",
        "`/subscribe` — Toggle notifications per kind (one subcommand per kind, grouped by category; e.g. `/subscribe earthquake quake`. Quakes also accept a minimum intensity. Requires the Manage Channels permission)",
        "`/subscribe list` — Show this channel's subscription state (per-kind ON/OFF). Replies are only visible to you",
        "`/unsubscribe` — Stop notifications in this channel (requires the Manage Channels permission)",
        "`/status` — A.A.S との接続状態と購読状態を表示する",
        "`/quake` — 最新の地震情報を表示する",
        "`/monitor` — A.A.S の稼働状態と Bot の状態を表示する",
        "`/stats` — 保持期間内の地震の集計を表示する",
        "`/test` — テスト通知をこのチャンネルに投稿する（通知の表示確認用。要「チャンネルの管理」権限）",
        "`/help` — このヘルプを表示する",
        "",
        "通知される情報: 地震情報 / 緊急地震速報 / 津波情報 / 気象警報・注意報 / 台風情報 / 指定河川洪水予報 / 土砂災害警戒情報 / 竜巻注意情報 / 記録的短時間大雨情報 / 顕著な大雨に関する情報 / 火山情報 / 河川情報 / ダム諸量 / 熱中症警戒アラート / 避難情報 / 地震関連の臨時・解説情報 / 気象情報 / 停電情報 / 通信障害情報",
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
