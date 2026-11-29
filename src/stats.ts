// ==========================================
// 🔢 地震イベントの集計
// ==========================================
import type { QuakeEvent } from "./types.js";
import { scaleLabel } from "./scale.js";

// 🕐 地震イベントの集計（/stats と日刊サマリーで共用）。
// A2S の保持は最大72時間のため、集計はその範囲内に限られる。
// 地震の時刻（time）は JST 表記 "YYYY/MM/DD HH:mm:ss" で保持されて
// いるため、日付の切り分けはその文字列で行う。

// 🕐 JST の "YYYY/MM/DD" を返す
export function jstDateString(d: Date): string {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")}`;
}

// 🕐 JST で見た前日の "YYYY/MM/DD"
export function yesterdayJstString(now: Date): string {
  const [y, m, d] = jstDateString(now).split("/").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d) - 24 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${prev.getUTCFullYear()}/${p(prev.getUTCMonth() + 1)}/${p(prev.getUTCDate())}`;
}

// 🕐 JST の当日 0:00 に対応する epoch ミリ秒（A2S の since= 用）
export function jstMidnightEpochMs(dateStr: string): number {
  const [y, m, d] = dateStr.split("/").map(Number);
  return Date.UTC(y, m - 1, d) - 9 * 60 * 60 * 1000;
}

// 🕐 地震イベントの日付キー（time の日付部分）
export function quakeDayKey(e: Pick<QuakeEvent, "time">): string {
  return (e.time ?? "").slice(0, 10);
}

export interface QuakeStats {
  // 🔢 地震の件数
  count: number;
  // 📌 最大震度の地震（maxScale が最大のもの。同点は先に現れたもの）
  maxEvent: QuakeEvent | null;
  // 🔢 震度コードごとの件数
  scaleCounts: Map<number, number>;
  // 🔢 震度5弱以上（45 以上）の件数
  strongCount: number;
  // 🔢 M5.0 以上の件数
  bigMagnitudeCount: number;
  // 📌 最新の地震（time が最大のもの）
  latest: QuakeEvent | null;
}

// ------------------------------------------
// 🔢 地震イベントの集計
// ------------------------------------------
export function aggregateQuakes(events: QuakeEvent[]): QuakeStats {
  const scaleCounts = new Map<number, number>();
  let maxEvent: QuakeEvent | null = null;
  let latest: QuakeEvent | null = null;
  let strongCount = 0;
  let bigMagnitudeCount = 0;
  for (const e of events) {
    scaleCounts.set(e.maxScale, (scaleCounts.get(e.maxScale) ?? 0) + 1);
    if (e.maxScale >= 45) strongCount++;
    if (e.magnitude !== null && e.magnitude >= 5) bigMagnitudeCount++;
    if (!maxEvent || e.maxScale > maxEvent.maxScale) maxEvent = e;
    if (!latest || e.time > latest.time) latest = e;
  }
  return { count: events.length, maxEvent, scaleCounts, strongCount, bigMagnitudeCount, latest };
}

// 🔢 震度別の件数を1行にまとめる（震度の高い順。不明は末尾）
export function scaleCountsLine(stats: QuakeStats): string {
  const entries = [...stats.scaleCounts.entries()].sort((a, b) => {
    if (a[0] < 0) return 1;
    if (b[0] < 0) return -1;
    return b[0] - a[0];
  });
  if (entries.length === 0) return "なし";
  return entries.map(([scale, n]) => `震度${scaleLabel(scale)}: ${n}件`).join(" / ");
}
