// ==========================================
// 🗄️ 購読ストア（永続化と通知判定）
// ==========================================
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { EVENT_KINDS, type A2sEventBase, type EventKind } from "./types.js";
import { createLogger, type LogFn } from "./log.js";

// 📦 購読ストア。チャンネル単位の購読を JSON ファイルで永続化する。
// 種別ごとの通知 ON/OFF（notifyKinds）を最初から持ち、明示されていない
// 種別は有効（true）が既定。フェーズ2で種別を増やしても、この解決
// ルールは変えない（旧 Bot v1.30.0 で確立した方式）。

export type NotifyKind = EventKind;
export const NOTIFY_KINDS: readonly NotifyKind[] = EVENT_KINDS;

export interface Subscription {
  // 📌 ギルド ID
  guildId: string;
  // 📌 チャンネル ID
  channelId: string;
  // 📌 通知する最小震度コード（地震のみに適用）。既定 30 = 震度3
  minScale: number;
  // 📦 種別ごとの ON/OFF。明示された種別だけを保持する
  notifyKinds: Partial<Record<NotifyKind, boolean>>;
  // 🕐 作成時刻（ISO 8601）
  createdAt: string;
  // 🕐 更新時刻（ISO 8601）
  updatedAt: string;
}

export const DEFAULT_MIN_SCALE = 30;

// ------------------------------------------
// 📌 種別の有効判定と通知判定
// ------------------------------------------
// 📌 種別の有効/無効を解決する。明示値があればそれを優先し、無ければ有効
export function kindEnabled(sub: Subscription, kind: NotifyKind): boolean {
  const explicit = sub.notifyKinds[kind];
  return typeof explicit === "boolean" ? explicit : true;
}

// 📌 この購読にこのイベントを通知すべきか（種別と最小震度の判定）
export function shouldNotify(sub: Subscription, event: A2sEventBase): boolean {
  if (!kindEnabled(sub, event.kind)) return false;
  if (event.kind === "quake") {
    const maxScale = (event as { maxScale?: unknown }).maxScale;
    // 📌 最大震度が判明している地震だけを最小震度で絞る（不明は通す）
    if (typeof maxScale === "number" && maxScale > 0 && maxScale < sub.minScale) return false;
  }
  return true;
}

function isNotifyKind(v: unknown): v is NotifyKind {
  return typeof v === "string" && (NOTIFY_KINDS as readonly string[]).includes(v);
}

function validNotifyKinds(v: unknown): Partial<Record<NotifyKind, boolean>> {
  const out: Partial<Record<NotifyKind, boolean>> = {};
  if (v && typeof v === "object") {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (isNotifyKind(k) && typeof val === "boolean") out[k] = val;
    }
  }
  return out;
}

function normalizeSubscription(v: unknown): Subscription | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.channelId !== "string" || typeof o.guildId !== "string") return null;
  const minScale =
    typeof o.minScale === "number" && Number.isFinite(o.minScale) ? o.minScale : DEFAULT_MIN_SCALE;
  const now = new Date().toISOString();
  return {
    guildId: o.guildId,
    channelId: o.channelId,
    minScale,
    notifyKinds: validNotifyKinds(o.notifyKinds),
    createdAt: typeof o.createdAt === "string" ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : now,
  };
}

// ------------------------------------------
// 🗄️ 購読ストア本体
// ------------------------------------------
export class SubscriptionStore {
  private subs = new Map<string, Subscription>();

  constructor(
    private readonly filePath: string,
    // 📝 破損時の退避は必ずログに残すため、既定でもロガーを持つ
    private readonly log: LogFn = createLogger("store"),
  ) {}

  get size(): number {
    return this.subs.size;
  }

  load(): void {
    this.subs.clear();
    let raw: string;
    try {
      raw = readFileSync(this.filePath, "utf-8");
    } catch {
      return; // 📦 ファイルが無ければ空で開始
    }
    try {
      const parsed = JSON.parse(raw) as { subscriptions?: unknown[] };
      for (const item of parsed.subscriptions ?? []) {
        const sub = normalizeSubscription(item);
        if (sub) this.subs.set(sub.channelId, sub);
      }
    } catch {
      // ⚠️ 壊れたファイルは退避してから空で起動する（次回保存の
      // 上書きで証拠を消さない。Aegis Bot 共通仕様 §5）。退避自体が
      // 失敗した場合も含め、必ずログに残す
      this.subs.clear();
      const aside = `${this.filePath}.corrupt-${new Date().toISOString()}`;
      try {
        renameSync(this.filePath, aside);
        this.log(`購読ファイルが壊れていたため ${aside} へ退避し、空で起動しました`);
      } catch {
        this.log(`購読ファイルが壊れていますが退避に失敗しました。空で起動します: ${this.filePath}`);
      }
    }
  }

  save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const body = JSON.stringify({ subscriptions: [...this.subs.values()] }, null, 2) + "\n";
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, body, "utf-8");
    renameSync(tmp, this.filePath);
  }

  list(): Subscription[] {
    return [...this.subs.values()];
  }

  get(channelId: string): Subscription | undefined {
    return this.subs.get(channelId);
  }

  // 🔄 購読の作成・更新。notifyKinds は渡された種別だけを上書きする
  upsert(input: {
    guildId: string;
    channelId: string;
    minScale?: number;
    notifyKinds?: Partial<Record<NotifyKind, boolean>>;
  }): Subscription {
    const now = new Date().toISOString();
    const existing = this.subs.get(input.channelId);
    const sub: Subscription = {
      guildId: input.guildId,
      channelId: input.channelId,
      minScale: input.minScale ?? existing?.minScale ?? DEFAULT_MIN_SCALE,
      notifyKinds: { ...(existing?.notifyKinds ?? {}), ...validNotifyKinds(input.notifyKinds ?? {}) },
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.subs.set(sub.channelId, sub);
    this.save();
    return sub;
  }

  remove(channelId: string): boolean {
    const removed = this.subs.delete(channelId);
    if (removed) this.save();
    return removed;
  }

  // 📌 このイベントの通知先になる購読を返す
  targetsFor(event: A2sEventBase): Subscription[] {
    return this.list().filter((sub) => shouldNotify(sub, event));
  }

  // 📌 種別だけで通知先を返す（全解除のまとめ通知など、単一イベントに
  // 紐づかない通知用。最小震度フィルタは適用しない）
  targetsForKind(kind: NotifyKind): Subscription[] {
    return this.list().filter((sub) => kindEnabled(sub, kind));
  }
}
