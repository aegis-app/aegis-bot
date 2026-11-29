// ==========================================
// 📡 通知の配送
// ==========================================
// 📌 A2S イベントを受け取り、重複排除・状態遷移の判定を経て、
// 購読チャンネルへ埋め込み（+ 対応種別は地図画像）を配送する。
// 📡 再生（replay）イベントは通知せず、重複排除と状態トラッカーの
// 初期化だけに使う。
// 🗾 地図の生成は MapProvider 経由（失敗しても通知自体は送る）。

import { AttachmentBuilder, EmbedBuilder } from "discord.js";
import type { A2sEventBase, EventKind, NotifiableEvent } from "./types.js";
import { isNotifiableEvent } from "./types.js";
import type { DedupeTracker } from "./a2s/dedupe.js";
import type { Subscription, SubscriptionStore } from "./store.js";
import { StateTracker, type TrackDecision } from "./state.js";
import { buildQuakeEmbed } from "./embeds/quake.js";
import { buildEewEmbed } from "./embeds/eew.js";
import { buildTsunamiEmbed } from "./embeds/tsunami.js";
import { buildSedimentAllReleasedEmbed, buildSedimentEmbed } from "./embeds/sediment.js";
import { buildWarningAllReleasedEmbed, buildWarningEmbed } from "./embeds/warning.js";
import { buildTyphoonEmbed } from "./embeds/typhoon.js";
import { buildFloodEmbed } from "./embeds/flood.js";
import { buildTornadoEmbed } from "./embeds/tornado.js";
import { buildRecordRainEmbed } from "./embeds/record-rain.js";
import { buildLinearRainEmbed } from "./embeds/linear-rain.js";
import { buildVolcanoEmbed } from "./embeds/volcano.js";
import { buildRiverEmbed } from "./embeds/river.js";
import { buildDamEmbed } from "./embeds/dam.js";
import { buildHeatAllReleasedEmbed, buildHeatEmbed } from "./embeds/heat.js";

// ------------------------------------------
// 📤 送信の抽象（Discord への実送信は index.ts が注入する）
// ------------------------------------------
export interface OutgoingAttachment {
  // 📦 添付ファイル名
  name: string;
  // 📦 画像データ
  data: Buffer;
}

export type Sender = (
  channelId: string,
  embed: EmbedBuilder,
  attachment?: OutgoingAttachment,
) => Promise<void>;

// 🗾 地図生成の抽象（maps/service.ts が実装する）
export interface MapProvider {
  // 🗾 イベントの地図画像を生成する。対象外・失敗時は null
  generate(event: NotifiableEvent): Promise<OutgoingAttachment | null>;
}

// ------------------------------------------
// 📝 種別ごとの埋め込み生成
// ------------------------------------------
// 📌 warning は状態遷移の判定（発表 / 切替）をタイトルに使う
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

// 📌 全解除の埋め込み（対応する種別のみ）
function buildAllReleasedEmbed(kind: EventKind): EmbedBuilder | null {
  switch (kind) {
    case "warning":
      return buildWarningAllReleasedEmbed();
    case "sediment":
      return buildSedimentAllReleasedEmbed();
    case "heat":
      return buildHeatAllReleasedEmbed();
    default:
      return null;
  }
}

// ------------------------------------------
// 📡 通知配送本体
// ------------------------------------------
export class Notifier {
  private readonly store: SubscriptionStore;
  private readonly dedupe: DedupeTracker;
  private readonly sender: Sender;
  private readonly log: (message: string) => void;
  private readonly tracker = new StateTracker();
  private readonly maps: MapProvider | null;

  constructor(deps: {
    store: SubscriptionStore;
    dedupe: DedupeTracker;
    sender: Sender;
    log?: (message: string) => void;
    maps?: MapProvider;
  }) {
    this.store = deps.store;
    this.dedupe = deps.dedupe;
    this.sender = deps.sender;
    this.log = deps.log ?? (() => undefined);
    this.maps = deps.maps ?? null;
  }

  // 📌 状態遷移の判定が必要な種別はトラッカーを通す
  private track(event: NotifiableEvent, replay: boolean): TrackDecision {
    switch (event.kind) {
      case "quake":
        return this.tracker.applyQuake(event, replay);
      case "warning":
        return this.tracker.trackWarning(event, replay);
      case "sediment":
        return this.tracker.trackSediment(event, replay);
      case "heat":
        return this.tracker.trackHeat(event, replay);
      case "river":
        return this.tracker.trackRiver(event, replay);
      default:
        return { action: "notify", change: "publish" };
    }
  }

  // 📡 A2S イベントの入口。replay は通知せず状態の初期化のみ
  async handle(event: A2sEventBase, meta: { replay: boolean }): Promise<void> {
    if (!isNotifiableEvent(event)) {
      this.dedupe.mark(event);
      return;
    }
    const decision = this.track(event, meta.replay);
    if (meta.replay) {
      this.dedupe.mark(event);
      return;
    }
    if (!this.dedupe.shouldNotify(event)) return;
    this.dedupe.mark(event);

    if (decision.action === "skip") return;
    if (decision.action === "all-released") {
      const embed = buildAllReleasedEmbed(event.kind);
      if (!embed) return;
      await this.sendToTargets(this.store.targetsForKind(event.kind), embed);
      return;
    }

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

    const maxScale = event.kind === "quake" ? event.maxScale : undefined;
    const targets = this.store
      .all()
      .filter((s) => this.store.shouldNotify(s, event.kind, maxScale));
    await this.sendToTargets(targets, embed, attachment);
  }

  // 📤 対象チャンネルへ送信する（1件の失敗で他を止めない）
  private async sendToTargets(
    targets: Subscription[],
    embed: EmbedBuilder,
    attachment?: OutgoingAttachment,
  ): Promise<void> {
    for (const sub of targets) {
      try {
        await this.sender(sub.channelId, embed, attachment);
      } catch (err) {
        this.log(
          `通知の送信に失敗しました (channel=${sub.channelId}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }
}

// 📦 AttachmentBuilder への変換（index.ts の送信実装で使う）
export function toAttachmentBuilder(attachment: OutgoingAttachment): AttachmentBuilder {
  return new AttachmentBuilder(attachment.data, { name: attachment.name });
}
