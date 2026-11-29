// ==========================================
// 📡 通知の調停（イベントから Embed・送信へ）
// ==========================================
import type { EmbedBuilder } from "discord.js";
import type { A2sEventBase, NotifiableEvent } from "./types.js";
import { isNotifiableEvent } from "./types.js";
import { DedupeTracker } from "./a2s/dedupe.js";
import { SubscriptionStore } from "./store.js";
import { EventStateTracker, type TrackDecision } from "./state.js";
import { buildQuakeEmbed } from "./embeds/quake.js";
import { buildEewEmbed } from "./embeds/eew.js";
import { buildTsunamiEmbed } from "./embeds/tsunami.js";
import { buildWarningEmbed, buildWarningAllReleasedEmbed } from "./embeds/warning.js";
import { buildTyphoonEmbed } from "./embeds/typhoon.js";
import { buildFloodEmbed } from "./embeds/flood.js";
import { buildSedimentEmbed, buildSedimentAllReleasedEmbed } from "./embeds/sediment.js";
import { buildTornadoEmbed } from "./embeds/tornado.js";
import { buildRecordRainEmbed } from "./embeds/record-rain.js";
import { buildLinearRainEmbed } from "./embeds/linear-rain.js";
import { buildVolcanoEmbed } from "./embeds/volcano.js";
import { buildRiverEmbed } from "./embeds/river.js";
import { buildDamEmbed } from "./embeds/dam.js";
import { buildHeatEmbed, buildHeatAllReleasedEmbed } from "./embeds/heat.js";

// 🔄 イベントを Embed に変換する（全14種別）。
// warning は発表/切替の区別をタイトルに反映するため change を受ける
export function buildNotificationEmbed(
  event: NotifiableEvent,
  change: "publish" | "change" = "publish",
): EmbedBuilder {
  switch (event.kind) {
    case "quake":
      return buildQuakeEmbed(event);
    case "eew":
      return buildEewEmbed(event);
    case "tsunami":
      return buildTsunamiEmbed(event);
    case "warning":
      return buildWarningEmbed(event, change);
    case "typhoon":
      return buildTyphoonEmbed(event);
    case "flood":
      return buildFloodEmbed(event);
    case "sediment":
      return buildSedimentEmbed(event);
    case "tornado":
      return buildTornadoEmbed(event);
    case "record-rain":
      return buildRecordRainEmbed(event);
    case "linear-rain":
      return buildLinearRainEmbed(event);
    case "volcano":
      return buildVolcanoEmbed(event);
    case "river":
      return buildRiverEmbed(event);
    case "dam":
      return buildDamEmbed(event);
    case "heat":
      return buildHeatEmbed(event);
  }
}

// ------------------------------------------
// 📦 送信メッセージの形
// ------------------------------------------
// 📡 送信する添付ファイル（地図画像）
export interface OutgoingAttachment {
  // 📌 添付ファイル名
  name: string;
  // 📦 添付ファイルのデータ（地図画像）
  data: Buffer;
}

// 📡 送信メッセージ（Embed＋任意の添付）
export interface OutgoingMessage {
  // 📝 送信する Embed
  embed: EmbedBuilder;
  // 📦 添付ファイル（任意）
  attachment?: OutgoingAttachment;
}

// 📡 Discord への送信境界。テストではフェイクに差し替える
export interface ChannelSender {
  send(channelId: string, message: OutgoingMessage): Promise<void>;
}

// ⚠️ 地図画像の生成境界（maps/ 側の実装を注入する。生成失敗や対象外は
// null を返し、通知はテキストのみで送る）
export interface MapProvider {
  generate(event: NotifiableEvent): Promise<OutgoingAttachment | null>;
}

// 📌 全解除のまとめ通知の Embed（種別ごと）
function allReleasedEmbed(kind: "warning" | "sediment" | "heat"): EmbedBuilder {
  switch (kind) {
    case "warning":
      return buildWarningAllReleasedEmbed();
    case "sediment":
      return buildSedimentAllReleasedEmbed();
    case "heat":
      return buildHeatAllReleasedEmbed();
  }
}

// ------------------------------------------
// 📡 通知の調停役
// ------------------------------------------
// ⚠️ イベント受信 → 状態判定 → 重複排除 → 購読フィルタ → 送信、の調停役。
// 初回接続時の再生分（replay）は通知せず、既見として取り込むだけに
// する（起動直後に過去72時間分が一斉通知されるのを防ぐ）。ただし
// 有効集合型の状態（warning 等）は再生分からも構築する（起動時点で
// 発表中かどうかを正しく把握するため）。
export class Notifier {
  readonly dedupe = new DedupeTracker();
  readonly state: EventStateTracker;
  private log: (message: string) => void;

  constructor(
    private readonly store: SubscriptionStore,
    private readonly sender: ChannelSender,
    log?: (message: string) => void,
    private readonly maps?: MapProvider,
    // 🕐 現在時刻の供給元（地震の古さガード用。テストで固定できる）
    now: () => number = () => Date.now(),
  ) {
    this.state = new EventStateTracker(now);
    this.log = log ?? (() => {});
  }

  // 📌 有効集合型・遷移型の種別はトラッカーで通知可否を決める。
  // 地震も古さガードのためトラッカーで判定する。それ以外の種別は
  // 常に通知対象（重複排除は別途かかる）
  private track(event: NotifiableEvent, replay: boolean): TrackDecision {
    switch (event.kind) {
      case "quake":
        return this.state.applyQuake(event, replay);
      case "warning":
        return this.state.applyWarning(event, replay);
      case "sediment":
        return this.state.applySediment(event, replay);
      case "heat":
        return this.state.applyHeat(event, replay);
      case "river":
        return this.state.applyRiver(event, replay);
      default:
        return { type: "notify", change: "publish" };
    }
  }

  async handleEvent(event: A2sEventBase, opts: { replay: boolean }): Promise<void> {
    if (!isNotifiableEvent(event)) {
      this.dedupe.mark(event);
      return;
    }
    const decision = this.track(event, opts.replay);
    if (opts.replay) {
      this.dedupe.mark(event);
      return;
    }
    if (!this.dedupe.shouldNotify(event)) return;
    this.dedupe.mark(event);
    if (decision.type === "skip") return;
    if (decision.type === "all-released") {
      const kind = event.kind as "warning" | "sediment" | "heat";
      const targets = this.store.targetsForKind(kind);
      if (targets.length === 0) return;
      const embed = allReleasedEmbed(kind);
      for (const sub of targets) {
        await this.trySend(sub.channelId, { embed });
      }
      return;
    }
    const targets = this.store.targetsFor(event);
    if (targets.length === 0) return;
    const embed = buildNotificationEmbed(event, decision.change);
    let attachment: OutgoingAttachment | undefined;
    if (this.maps) {
      try {
        attachment = (await this.maps.generate(event)) ?? undefined;
      } catch (err) {
        this.log(
          `地図の生成に失敗しました (kind=${event.kind}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      if (attachment) embed.setImage(`attachment://${attachment.name}`);
    }
    for (const sub of targets) {
      await this.trySend(sub.channelId, { embed, attachment });
    }
  }

  private async trySend(channelId: string, message: OutgoingMessage): Promise<void> {
    try {
      await this.sender.send(channelId, message);
    } catch (err) {
      this.log(
        `通知の送信に失敗しました (channel=${channelId}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
