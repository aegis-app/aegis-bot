// ==========================================
// 📌 状態遷移トラッカー（フェーズ2）
// ==========================================
// 📌 「保持され、同じ key の続報で状態が変わる」種別の通知判定。
// dedupe が (key, updatedAt) の重複を弾くのに対し、こちらは
// 「何が変わったら通知するか」を種別ごとの意味で判定する:
//  - ⚠️ warning: 最高重要度または警報以上の集合が変わったら通知。
//    全解除（released で保持が空になった）ら全解除の通知を送る。
//  - 📌 sediment: 発表は通知。解除は全市町村が解除されたときだけ通知。
//  - 🌡️ heat: レベルが変わったら通知。解除は最後の1件のときだけ通知。
//  - 🏞️ river: 状態の重要度が 2 以上へ上がった / 下がったときに通知。
// 📡 再生（replay）イベントは通知せず、状態の初期化だけに使う。

import type {
  HeatEvent,
  RiverEvent,
  SedimentEvent,
  WarningEvent,
} from "./types.js";

// ------------------------------------------
// 📌 トラッカーの判定結果
// ------------------------------------------
export type TrackDecision =
  // 📌 通知する。change は「新規発表（publish）」か「切替（change）」か
  | { action: "notify"; change: "publish" | "change" }
  // 📌 通知しない
  | { action: "skip" }
  // 📌 全解除の通知を送る
  | { action: "all-released" };

const SKIP: TrackDecision = { action: "skip" };

// ------------------------------------------
// ⚠️ 警報・注意報の状態
// ------------------------------------------
interface WarningState {
  // ⚠️ 区域内の最大重要度
  maxSeverity: number;
  // ⚠️ 警報以上（severity>=3）の「コード:重要度」の集合（ソート済み連結文字列）
  alertSet: string;
}

function warningStateOf(e: WarningEvent): WarningState {
  const alertSet = e.warnings
    .filter((w) => w.severity >= 3)
    .map((w) => `${w.code}:${w.severity}`)
    .sort()
    .join(",");
  return { maxSeverity: e.maxSeverity, alertSet };
}

// ------------------------------------------
// 📌 状態遷移トラッカー本体
// ------------------------------------------
export class StateTracker {
  private warnings = new Map<string, WarningState>();
  private sediments = new Set<string>();
  private heats = new Map<string, number>();
  private rivers = new Map<string, number>();

  // ------------------------------------------
  // ⚠️ 警報・注意報
  // ------------------------------------------
  // 📡 再生は状態の初期化だけに使い、通知しない
  trackWarning(e: WarningEvent, replay: boolean): TrackDecision {
    if (e.released) {
      const had = this.warnings.delete(e.key);
      if (replay) return SKIP;
      // 📌 保持していた最後の区域が解除されたら全解除を通知する
      if (had && this.warnings.size === 0) return { action: "all-released" };
      return SKIP;
    }
    const next = warningStateOf(e);
    const prev = this.warnings.get(e.key);
    this.warnings.set(e.key, next);
    if (replay) return SKIP;
    if (!prev) return { action: "notify", change: "publish" };
    if (prev.maxSeverity !== next.maxSeverity || prev.alertSet !== next.alertSet) {
      return { action: "notify", change: "change" };
    }
    return SKIP;
  }

  // ------------------------------------------
  // 📌 土砂災害警戒情報
  // ------------------------------------------
  trackSediment(e: SedimentEvent, replay: boolean): TrackDecision {
    if (e.released) {
      const had = this.sediments.delete(e.key);
      if (replay) return SKIP;
      if (had && this.sediments.size === 0) return { action: "all-released" };
      return SKIP;
    }
    const isNew = !this.sediments.has(e.key);
    this.sediments.add(e.key);
    if (replay) return SKIP;
    // 📌 発表（新規）だけを通知する。同一区域の続報は通知しない
    return isNew ? { action: "notify", change: "publish" } : SKIP;
  }

  // ------------------------------------------
  // 🌡️ 熱中症警戒アラート
  // ------------------------------------------
  trackHeat(e: HeatEvent, replay: boolean): TrackDecision {
    if (e.released || e.level <= 0) {
      const had = this.heats.delete(e.key);
      if (replay) return SKIP;
      if (had && this.heats.size === 0) return { action: "all-released" };
      return SKIP;
    }
    const prev = this.heats.get(e.key);
    this.heats.set(e.key, e.level);
    if (replay) return SKIP;
    if (prev === undefined) return { action: "notify", change: "publish" };
    if (prev !== e.level) return { action: "notify", change: "change" };
    return SKIP;
  }

  // ------------------------------------------
  // 🏞️ 河川観測値
  // ------------------------------------------
  trackRiver(e: RiverEvent, replay: boolean): TrackDecision {
    const prev = this.rivers.get(e.key) ?? 0;
    const sev = e.stateSeverity;
    this.rivers.set(e.key, sev);
    if (replay) return SKIP;
    // 📌 警戒域（2以上）への遷移と、警戒域からの回復だけを通知する
    if (sev >= 2 && sev !== prev) {
      return { action: "notify", change: sev > prev ? "publish" : "change" };
    }
    if (prev >= 2 && sev >= 0 && sev < 2) {
      return { action: "notify", change: "change" };
    }
    return SKIP;
  }

  // ------------------------------------------
  // 🌍 地震情報（古い地震の再配信ガード、v1.1.3）
  // ------------------------------------------
  // 📌 P2P が新しい地震の詳細報に便乗して、古い地震の電文を
  // 新規イベントとして再配信することがある（2026-11-28 の実例:
  // 11/26 の熊本 M4.0 が 2 日後に再通知された）。A.A.S 側の再配信
  // 抑止（v0.1.1）と対で、こちらでも多層防御として弾く:
  //  - 🕐 発生から 60 分以上経った地震は「古い地震」とみなす。
  //  - 📌 初見の古い地震は通知せず、観測した最大震度をベースライン
  //    として記録するだけにする（取りこぼしの可能性とのバランス:
  //    記録しておくことで、後の訂正で震度が上がれば通知できる）。
  //  - 🔄 ベースラインがある古い地震は、最大震度がベースラインを
  //    超えたときだけ「訂正」として通知する（同値・低下は通知しない）。
  //  - 📡 再生（replay）分は常に従来どおり通知しない（ベースライン
  //    記録だけは行う）。
  //  - ⚠️ 発生時刻が解析できない地震はガード対象外（従来どおり通知）。
  // ベースラインはメモリ上のみ（再起動でリセットされる）。再起動
  // 直後は SSE 再生分がベースラインを再構築するため、実害は小さい。
  private quakeBaselines = new Map<string, number>();

  // 🕐 地震の発生時刻（epoch ミリ秒）。解析できなければ null
  quakeOccurredAtMs(e: { foreign: boolean; originTime: string | null; time: string }): number | null {
    const text = e.foreign && e.originTime ? e.originTime : e.time;
    const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
    if (!m) return null;
    // 📝 A2S の時刻表記は JST。"YYYY/MM/DD HH:mm:ss" を UTC として
    // 解釈した値から 9 時間引くと epoch になる
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - 9 * 3_600_000;
  }

  // 🌍 地震情報の通知判定（古い地震の再配信ガード込み）
  applyQuake(
    e: { key: string; maxScale: number; foreign: boolean; originTime: string | null; time: string },
    replay: boolean,
    nowMs: number = Date.now(),
  ): TrackDecision {
    const baseline = this.quakeBaselines.get(e.key);
    // 📌 ベースラインは判定より前に、観測した最大値へ更新する
    // （record-only の初見でも、後の訂正判定の基準になる）
    if (baseline === undefined || e.maxScale > baseline) {
      this.quakeBaselines.set(e.key, e.maxScale);
    }
    if (replay) return SKIP;
    const occurredAt = this.quakeOccurredAtMs(e);
    if (occurredAt === null) return { action: "notify", change: "publish" };
    if (nowMs - occurredAt < STALE_QUAKE_MS) {
      return { action: "notify", change: "publish" };
    }
    // 🕐 ここから先は古い地震（発生から 60 分以上）
    if (baseline === undefined) return SKIP; // 📌 初見はベースライン記録のみ
    return e.maxScale > baseline ? { action: "notify", change: "change" } : SKIP;
  }
}

// 🕐 「古い地震」とみなす経過時間（60 分）
export const STALE_QUAKE_MS = 60 * 60 * 1000;
