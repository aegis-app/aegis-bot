// ==========================================
// 🔀 Global Aegis 購読ファイルの移行変換
// ==========================================
// 📌 global-aegis-bot の subscriptions.json（{ subscriptions:
// [{ guildId, channelId, minMagnitude, region, createdAt,
// updatedAt }] }）を、統合スキーマ（src/store.ts の Subscription）
// へ変換する純粋関数。CLI 本体は scripts/
// migrate-global-subscriptions.mjs で、ここはテスト可能な変換
// ロジックだけを持つ。
//
// 変換規則（Global 側の読み込み規則＝store.ts の validSubscription
// と等価にし、移行で購読の意味が変わらないようにする）:
// - guildId / channelId が文字列でない記録は捨てる
// - region が "all" でも既知の RegionId でもない記録は捨てる
//   （Global 側でも読み込み時に落ちる記録であり、移行で蘇らせると
//   永久に一致しない購読が増える）
// - minMagnitude が有限数でない場合は既定 5.0
// - createdAt / updatedAt が文字列でない場合は変換時刻で補う
// - 統合側の必須項目は既定で埋める（minScale = 震度3、
//   notifyKinds = 全種別有効）
// - 同一 channelId が複数あれば後勝ち（両ストアの保持規則と同じ）

import { REGION_IDS } from "../regions.js";
import {
  DEFAULT_MIN_MAGNITUDE,
  DEFAULT_MIN_SCALE,
  type Subscription,
} from "../store.js";

export interface GlobalMigrationResult {
  // 🔀 変換後の購読（統合スキーマ）
  subscriptions: Subscription[];
  // 🗑️ 規則に合わず捨てた記録の件数
  dropped: number;
}

// 🔀 Global 形式の購読データ（パース済み JSON）を統合スキーマへ
// 変換する。入力は { subscriptions: [...] } でも配列そのものでも
// 受ける
export function convertGlobalSubscriptions(input: unknown): GlobalMigrationResult {
  const list: unknown[] = Array.isArray(input)
    ? input
    : Array.isArray((input as { subscriptions?: unknown })?.subscriptions)
      ? ((input as { subscriptions: unknown[] }).subscriptions)
      : [];
  const now = new Date().toISOString();
  const byChannel = new Map<string, Subscription>();
  let dropped = 0;
  for (const item of list) {
    const sub = convertRecord(item, now);
    if (!sub) {
      dropped++;
      continue;
    }
    byChannel.set(sub.channelId, sub);
  }
  return { subscriptions: [...byChannel.values()], dropped };
}

function convertRecord(v: unknown, now: string): Subscription | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.guildId !== "string" || typeof o.channelId !== "string") return null;
  const regionValue = typeof o.region === "string" ? o.region : "all";
  if (regionValue !== "all" && !(REGION_IDS as readonly string[]).includes(regionValue)) {
    return null;
  }
  return {
    guildId: o.guildId,
    channelId: o.channelId,
    minScale: DEFAULT_MIN_SCALE,
    notifyKinds: {},
    minMagnitude:
      typeof o.minMagnitude === "number" && Number.isFinite(o.minMagnitude)
        ? o.minMagnitude
        : DEFAULT_MIN_MAGNITUDE,
    region: regionValue,
    createdAt: typeof o.createdAt === "string" ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : now,
  };
}
