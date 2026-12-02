// ==========================================
// 📌 イベントの重複排除
// ==========================================
// 📌 A2S は SSE 再接続時に保持イベントを全て再生し、切断時は REST の
// since= 補完でも同じイベントが届くため、同一内容の再配信を抑える
// 必要がある。判定単位は (同一性, updatedAt): 同じイベントでも
// updatedAt が進んだものは続報として通知対象に戻す。
// 🆔 同一性は安定 ID (id) を正とし、ID の無い旧ハブのイベントだけ
// key で見る (types.ts の eventIdentity)。ハブの key は統合で付け
// 替わりうるため、key のままでは付け替えのたびに未見扱いになって
// 二重投稿する (2026-12-03 伊勢湾 M2.6 の事例。ハブの判断記録 32)

import { eventIdentity, type A2sEventBase } from "../types.js";

export class DedupeTracker {
  private seen = new Map<string, string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 5000) {
    this.maxEntries = maxEntries;
  }

  // 🔍 このイベントを通知すべきか（未見、または既通知より新しい更新か）
  shouldNotify(event: A2sEventBase): boolean {
    const prev = this.seen.get(eventIdentity(event));
    if (prev === undefined) return true;
    return event.updatedAt > prev;
  }

  // 📦 通知済み（または再生で確認済み）として記録する
  mark(event: A2sEventBase): void {
    this.seen.set(eventIdentity(event), event.updatedAt);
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
