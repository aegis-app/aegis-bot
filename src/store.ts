// ==========================================
// 📦 購読ストア（JSON ファイル）
// ==========================================
// 📌 チャンネルごとの購読設定を JSON ファイルに保存する。
// フォーマット: { "subscriptions": [ Subscription, ... ] }（2スペース整形）。
// 保存は一時ファイルへの書き込み + rename で原子的（atomic）に行う。
// kind ごとの ON/OFF は notifyKinds に保持する。キーが無い種別は
// 既定で ON（後方互換: フェーズ1の購読レコードは notifyKinds を持たない）。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { EventKind } from "./types.js";
import { EVENT_KINDS } from "./types.js";

export interface Subscription {
  // 📌 ギルド ID
  guildId: string;
  // 📌 チャンネル ID
  channelId: string;
  // 🔢 地震情報で通知する最小震度コード
  minScale: number;
  // 📌 種別ごとの ON/OFF。キーが無い種別は ON 扱い
  notifyKinds: Partial<Record<EventKind, boolean>>;
  // 🕐 作成日時（ISO 8601）
  createdAt: string;
  // 🕐 更新日時（ISO 8601）
  updatedAt: string;
}

// 📌 既定の最小震度（震度3）
export const DEFAULT_MIN_SCALE = 30;

interface StoreFile {
  subscriptions: Subscription[];
}

// 📌 保存形式の正規化。欠けたフィールドは既定値で補う
function normalize(raw: unknown): Subscription | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.guildId !== "string" || typeof r.channelId !== "string") return null;
  const now = new Date().toISOString();
  const notifyKinds: Partial<Record<EventKind, boolean>> = {};
  if (typeof r.notifyKinds === "object" && r.notifyKinds !== null) {
    const src = r.notifyKinds as Record<string, unknown>;
    for (const kind of EVENT_KINDS) {
      if (typeof src[kind] === "boolean") notifyKinds[kind] = src[kind] as boolean;
    }
  }
  return {
    guildId: r.guildId,
    channelId: r.channelId,
    minScale: typeof r.minScale === "number" && Number.isFinite(r.minScale) ? r.minScale : DEFAULT_MIN_SCALE,
    notifyKinds,
    createdAt: typeof r.createdAt === "string" ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : now,
  };
}

// ------------------------------------------
// 📦 購読ストア本体
// ------------------------------------------
export class SubscriptionStore {
  private subscriptions: Subscription[] = [];
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.load();
  }

  // 📦 ファイルから読み込む。無ければ空、壊れていれば空で開始する
  private load(): void {
    if (!existsSync(this.filePath)) {
      this.subscriptions = [];
      return;
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as StoreFile;
      const list = Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [];
      this.subscriptions = list.map(normalize).filter((s): s is Subscription => s !== null);
    } catch {
      // ⚠️ 壊れたファイルでは開始を止めず、空の購読として扱う
      this.subscriptions = [];
    }
  }

  // 📦 現在の状態をファイルへ原子的に保存する
  private save(): void {
    const dir = dirname(this.filePath);
    if (dir && dir !== ".") mkdirSync(dir, { recursive: true });
    const data: StoreFile = { subscriptions: this.subscriptions };
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
    renameSync(tmp, this.filePath);
  }

  // 📌 全購読（コピー）を返す
  all(): Subscription[] {
    return this.subscriptions.map((s) => ({ ...s, notifyKinds: { ...s.notifyKinds } }));
  }

  // 🔍 チャンネルの購読を返す。無ければ null
  get(channelId: string): Subscription | null {
    const found = this.subscriptions.find((s) => s.channelId === channelId);
    return found ? { ...found, notifyKinds: { ...found.notifyKinds } } : null;
  }

  // 📌 購読の追加・更新。notifyKinds は渡された種別だけを上書きする
  upsert(input: {
    guildId: string;
    channelId: string;
    minScale?: number;
    notifyKinds?: Partial<Record<EventKind, boolean>>;
  }): Subscription {
    const now = new Date().toISOString();
    const existing = this.subscriptions.find((s) => s.channelId === input.channelId);
    if (existing) {
      existing.guildId = input.guildId;
      if (input.minScale !== undefined) existing.minScale = input.minScale;
      if (input.notifyKinds) {
        for (const [kind, value] of Object.entries(input.notifyKinds)) {
          if (typeof value === "boolean") {
            existing.notifyKinds[kind as EventKind] = value;
          }
        }
      }
      existing.updatedAt = now;
      this.save();
      return { ...existing, notifyKinds: { ...existing.notifyKinds } };
    }
    const created: Subscription = {
      guildId: input.guildId,
      channelId: input.channelId,
      minScale: input.minScale ?? DEFAULT_MIN_SCALE,
      notifyKinds: { ...(input.notifyKinds ?? {}) },
      createdAt: now,
      updatedAt: now,
    };
    this.subscriptions.push(created);
    this.save();
    return { ...created, notifyKinds: { ...created.notifyKinds } };
  }

  // 📌 購読の解除。解除できたら true
  remove(channelId: string): boolean {
    const before = this.subscriptions.length;
    this.subscriptions = this.subscriptions.filter((s) => s.channelId !== channelId);
    if (this.subscriptions.length === before) return false;
    this.save();
    return true;
  }

  // 🔍 その種別が有効かどうか（未指定は ON）
  static kindEnabled(sub: Subscription, kind: EventKind): boolean {
    const v = sub.notifyKinds[kind];
    return v === undefined ? true : v;
  }

  // 🔍 この購読先へこのイベントを通知すべきか
  shouldNotify(sub: Subscription, kind: EventKind, maxScale?: number): boolean {
    if (!SubscriptionStore.kindEnabled(sub, kind)) return false;
    // 🔢 地震情報のみ最小震度で絞る。震度不明（-1 や未取得）は常に通す
    if (kind === "quake" && maxScale !== undefined && maxScale > 0 && maxScale < sub.minScale) {
      return false;
    }
    return true;
  }

  // 📍 ある種別の通知先一覧（最小震度フィルタなし）
  targetsForKind(kind: EventKind): Subscription[] {
    return this.all().filter((s) => SubscriptionStore.kindEnabled(s, kind));
  }
}
