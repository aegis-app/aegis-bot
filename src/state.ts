// ==========================================
// 📌 有効集合・遷移の状態トラッカー
// ==========================================
import { eventIdentity } from "./types.js";
import type {
  HeatEvent,
  QuakeEvent,
  RiverEvent,
  SedimentEvent,
  TelecomOutageEvent,
  TelecomOutageStatus,
  WarningEvent,
} from "./types.js";

// 🔄 有効集合型・遷移型の種別について、Bot 側で前回状態を保持して
// 「通知すべき変化か」を判定するトラッカー。
//
// A2S の意味論（API.md §3）:
// - warning / sediment / heat は「現在有効な集合」で、解除は SSE
//   でのみ released=true のイベントとして1回だけ届く（保持されない）
// - river は levelState の遷移時だけ SSE に push される
//
// 通知方針（判断記録は DESIGN.md）:
// - warning: 発表（区域の新規出現）と切替（最大重要度の変化、または
//   警報級（severity 3 以上）の構成変化）を通知する。個別地域の解除は
//   通知せず、発表中の区域が全て解除された時点で全解除を1件だけ
//   通知する
// - sediment: 発表（市町村の新規追加）のみ通知し、全解除は1件に
//   まとめる。続報（見出しの更新）は通知しない
// - heat: 発表とレベルの変化を通知し、全解除は1件にまとめる
// - river: 氾濫注意水位超過以上（stateSeverity 2 以上）への遷移と、
//   そこから平常側（0〜1）への回復だけを通知する。雨量観測所は
//   levelState の概念が無く（平常/欠測のみ）、結果として通知されない
// - telecom-outage: 発生（初回検知）・悪化（degraded → down）・
//   復旧（recovered）だけを通知し、状態不変の更新（エリアだけの
//   変動を含む）と復旧に届かない改善（down → degraded）は抑える。
//   ハブは停電情報のような transition 注釈を通信障害には付けない
//   ため、前回状態は Bot 側で保持して比較する
// - quake: 発生から60分以上経ったイベントは、初回検知では通知せず
//   記録だけし、更新は記録済みの最大震度を上回った場合だけ通知する
//   （古い電文の再配信が updatedAt を進めて届いても、新規通知として
//   再投稿しないための Bot 側ガード。判断記録は DESIGN.md）

export type TrackDecision =
  | { type: "notify"; change: "publish" | "change" }
  | { type: "skip" }
  | { type: "all-released" };

const SKIP: TrackDecision = { type: "skip" };

// 📶 通信障害の深刻度（状態比較用。recovered は配信専用の終端で
// 深刻度比較の対象にしない）
const TELECOM_SEVERITY: Record<"degraded" | "down", number> = { degraded: 1, down: 2 };

// 📶 通信障害情報の通知要否（DESIGN.md の判断記録）。前回状態
// （previousStatus、初回検知では undefined / null）との比較で決める:
// - 復旧（recovered）は常に通知する
// - 初回検知（発生）と、復旧後に同じキーで再び現れた場合は通知する
// - 悪化（degraded → down）は通知する
// - 状態不変の更新（エリアだけの変動を含む）と、復旧に届かない
//   改善（down → degraded）は通知しない
export function telecomOutageShouldNotify(
  event: Pick<TelecomOutageEvent, "status">,
  previousStatus?: TelecomOutageStatus | null,
): boolean {
  if (event.status === "recovered") return true;
  if (previousStatus === undefined || previousStatus === null || previousStatus === "recovered") return true;
  return TELECOM_SEVERITY[event.status] > TELECOM_SEVERITY[previousStatus];
}

// 🕐 地震の古さガードの境界（発生からこの時間以上経ったイベントは
// 「古いイベント」として扱う。ちょうど60分は古い側に倒す）
export const STALE_QUAKE_MS = 60 * 60 * 1000;

// 🕐 地震の発生時刻（epoch ミリ秒）。表示（embeds/quake.ts）と同じく、
// 国外地震は originTime、国内地震は time を使う（どちらも JST 表記
// "YYYY/MM/DD HH:mm:ss"）。解釈できない場合は null を返す
export function quakeOccurredAtMs(
  e: Pick<QuakeEvent, "time" | "originTime" | "foreign">,
): number | null {
  const text = e.foreign && e.originTime ? e.originTime : e.time;
  const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text ?? "");
  if (!m) return null;
  return (
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) -
    9 * 60 * 60 * 1000
  );
}

interface WarningState {
  maxSeverity: number;
  // 🔄 警報級（severity 3 以上）の code+severity の集合（切替判定用）
  alertSet: string;
}

function alertSetOf(e: WarningEvent): string {
  return e.warnings
    .filter((w) => w.severity >= 3)
    .map((w) => `${w.code}:${w.severity}`)
    .sort()
    .join(",");
}

// ------------------------------------------
// 📌 状態トラッカー本体
// ------------------------------------------
export class EventStateTracker {
  private warnings = new Map<string, WarningState>();
  private sediments = new Set<string>();
  private heats = new Map<string, number>();
  private rivers = new Map<string, number>();
  // 📶 通信障害キーごとの前回状態（通知要否の比較基準。復旧を
  // 取り込んだら消し、同じキーの再発生を初回として扱えるようにする）
  private telecoms = new Map<string, TelecomOutageStatus>();
  // 🌍 地震の同一性ごとの「取り込み済みの最大震度」（古さガードの比較
  // 基準。通知したものも、古くて記録だけにしたものも同じ基準で数える。
  // 同一性は安定 ID を正とする。types.ts の eventIdentity 参照）
  private quakes = new Map<string, number>();

  // 🕐 現在時刻の供給元（テストで時計を固定するために差し替え可能にする）
  constructor(private readonly now: () => number = () => Date.now()) {}

  // 🔢 現在把握している有効件数（/status 等の診断用）
  get activeCounts(): { warning: number; sediment: number; heat: number } {
    return {
      warning: this.warnings.size,
      sediment: this.sediments.size,
      heat: this.heats.size,
    };
  }

  applyWarning(e: WarningEvent, replay: boolean): TrackDecision {
    if (e.released) {
      const had = this.warnings.delete(eventIdentity(e));
      if (!replay && had && this.warnings.size === 0) return { type: "all-released" };
      return SKIP;
    }
    const prev = this.warnings.get(eventIdentity(e));
    const next: WarningState = { maxSeverity: e.maxSeverity, alertSet: alertSetOf(e) };
    this.warnings.set(eventIdentity(e), next);
    if (replay) return SKIP;
    if (!prev) return { type: "notify", change: "publish" };
    if (prev.maxSeverity !== next.maxSeverity || prev.alertSet !== next.alertSet) {
      return { type: "notify", change: "change" };
    }
    return SKIP;
  }

  applySediment(e: SedimentEvent, replay: boolean): TrackDecision {
    if (e.released) {
      const had = this.sediments.delete(eventIdentity(e));
      if (!replay && had && this.sediments.size === 0) return { type: "all-released" };
      return SKIP;
    }
    const isNew = !this.sediments.has(eventIdentity(e));
    this.sediments.add(eventIdentity(e));
    if (replay) return SKIP;
    return isNew ? { type: "notify", change: "publish" } : SKIP;
  }

  applyHeat(e: HeatEvent, replay: boolean): TrackDecision {
    if (e.released || e.level <= 0) {
      const had = this.heats.delete(eventIdentity(e));
      if (!replay && had && this.heats.size === 0) return { type: "all-released" };
      return SKIP;
    }
    const prev = this.heats.get(eventIdentity(e));
    this.heats.set(eventIdentity(e), e.level);
    if (replay) return SKIP;
    if (prev === undefined) return { type: "notify", change: "publish" };
    return prev !== e.level ? { type: "notify", change: "change" } : SKIP;
  }

  applyTelecomOutage(e: TelecomOutageEvent, replay: boolean): TrackDecision {
    const prev = this.telecoms.get(eventIdentity(e));
    // 📌 比較基準は取り込むたびに更新する。復旧は終端なので記録を
    // 消す（保持集合からも外れたイベントであり、同じキーが再び
    // 現れたら新規の発生として扱う）
    if (e.status === "recovered") this.telecoms.delete(eventIdentity(e));
    else this.telecoms.set(eventIdentity(e), e.status);
    if (replay) return SKIP;
    return telecomOutageShouldNotify(e, prev) ? { type: "notify", change: "publish" } : SKIP;
  }

  applyRiver(e: RiverEvent, replay: boolean): TrackDecision {
    const prev = this.rivers.get(eventIdentity(e)) ?? 0;
    this.rivers.set(eventIdentity(e), e.stateSeverity);
    if (replay) return SKIP;
    const sev = e.stateSeverity;
    // ⚠️ 氾濫注意水位超過以上への遷移（新規・悪化・横ばい移動）
    if (sev >= 2 && sev !== prev) return { type: "notify", change: sev > prev ? "publish" : "change" };
    // 📌 警戒状態（2 以上）から平常側への回復
    if (prev >= 2 && sev >= 0 && sev < 2) return { type: "notify", change: "change" };
    return SKIP;
  }

  // 🌍 地震の古さガード。A2S 側で古い電文が再配信されると updatedAt が
  // 進んで届くため、(key, updatedAt) の重複排除だけでは「続報」と
  // 区別できず、過去の地震が新規通知として再投稿されてしまう
  // （2026-11-28 に 11/26 発生の地震で実際に発生）。発生時刻を基準に
  // Bot 側でも二重にガードする（判断記録は DESIGN.md §8）。
  applyQuake(e: QuakeEvent, replay: boolean): TrackDecision {
    const prev = this.quakes.get(eventIdentity(e));
    // 📌 比較基準は「これまでに取り込んだ最大震度」に保つ。最後の値で
    // 保つと、下げ訂正の後に元の震度へ戻る更新が「上回った」ことに
    // なって再通知してしまうため、最大値で保持する
    if (prev === undefined || e.maxScale > prev) {
      this.quakes.set(eventIdentity(e), e.maxScale);
    }
    // 📡 再生分は通知しないが、比較基準の構築には使う（再起動後に
    // 届く再配信を初回検知と誤認しないため）
    if (replay) return SKIP;
    const occurredMs = quakeOccurredAtMs(e);
    // 🕐 発生時刻を解釈できない場合はガードを掛けず従来どおり通知する
    // （古さが証明できないものを落とすと実通知の欠落になり得るため）。
    // 発生から60分未満のイベントも従来どおり（段階マージの続報を含む）
    if (occurredMs === null || this.now() - occurredMs < STALE_QUAKE_MS) {
      return { type: "notify", change: "publish" };
    }
    // ⚠️ 発生から60分以上経ったイベント。初回検知は記録だけして
    // 通知しない（上の基準記録により既通知として扱われる）。更新は
    // 記録済みの最大震度を上回った場合だけ通知する（気象庁の訂正で
    // 震度が上がる正規ケースを通すため）。同じ・下がる訂正は通知しない
    if (prev === undefined) return SKIP;
    return e.maxScale > prev ? { type: "notify", change: "change" } : SKIP;
  }
}
