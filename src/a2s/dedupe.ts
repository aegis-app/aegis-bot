// ==========================================
// 📌 イベントの重複排除
// ==========================================
// 📌 A2S は SSE 再接続時に保持イベントを全て再生し、切断時は REST の
// since= 補完でも同じイベントが届くため、同一内容の再配信を抑える
// 必要がある。判定単位は A2S API.md の作法どおり (key, updatedAt):
// 同じ key でも updatedAt が進んだものは続報として通知対象に戻す。

import type { A2sEventBase } from "../types.js";

export class DedupeTracker {
  private seen = new Map<string, string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 5000) {
    this.maxEntries = maxEntries;
  }

  // 🔍 このイベントを通知すべきか（未見、または既通知より新しい更新か）
  shouldNotify(event: A2sEventBase): boolean {
    const prev = this.seen.get(event.key);
    if (prev === undefined) return true;
    return event.updatedAt > prev;
  }

  // 📦 通知済み（または再生で確認済み）として記録する
  mark(event: A2sEventBase): void {
    this.seen.set(event.key, event.updatedAt);
    if (this.seen.size > this.maxEntries) {
      // 📌 挿入順に古いものから間引く（Map は挿入順を保持する）
      const excess = this.seen.size - this.maxEntries;
      let removed = 0;
      for (const key of this.seen.keys()) {
        if (removed >= excess) break;
        this.seen.delete(key);
        removed++;
      }
    }
  }

  // 📡 初回接続時の再生分など、通知せずに既見として取り込む
  seed(events: Iterable<A2sEventBase>): void {
    for (const e of events) this.mark(e);
  }

  get size(): number {
    return this.seen.size;
  }
}
