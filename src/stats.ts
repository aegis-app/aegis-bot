// ==========================================
// 🔢 地震の集計（/stats と日次まとめの共通部品）
// ==========================================
// 📌 A2S が保持する地震イベントの集計。
// 🕐 日付の区切りは JST。A2S の time は JST 表記
// "YYYY/MM/DD HH:mm:ss" のため、日キーとして先頭10文字が使える。

import type { QuakeEvent } from "./types.js";
import { scaleLabel } from "./scale.js";

// ------------------------------------------
// 🕐 JST の日付文字列
// ------------------------------------------
// 📝 指定時刻の JST での日付（"YYYY-MM-DD"）
export function jstDateString(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// 📝 前日（JST）の日付文字列
export function yesterdayJstString(now: Date = new Date()): string {
  return jstDateString(new Date(now.getTime() - 24 * 3600 * 1000));
}

// 🕐 JST の日付文字列（"YYYY-MM-DD"）の 0 時を epoch ミリ秒にする
export function jstMidnightEpochMs(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map((v) => Number(v));
  return Date.UTC(y, m - 1, d) - 9 * 3600 * 1000;
}

// 📝 地震イベントの日キー（JST の "YYYY-MM-DD"）
export function quakeDayKey(e: QuakeEvent): string {
  return e.time.slice(0, 10).replace(/\//g, "-");
}

// ------------------------------------------
// 🔢 地震イベントの集計
// ------------------------------------------
export interface QuakeAggregate {
  // 🔢 総件数
  total: number;
  // 🔢 震度コードごとの件数
  scaleCounts: Map<number, number>;
  // 🔢 震度5弱以上の件数
  strongCount: number;
  // 🔢 M5.0 以上の件数
  bigMagnitudeCount: number;
  // 🌍 最大震度の地震（最初に現れたもの）
  maxEvent: QuakeEvent | null;
  // 🕐 最新の地震
  latest: QuakeEvent | null;
}

export function aggregateQuakes(events: QuakeEvent[]): QuakeAggregate {
  const scaleCounts = new Map<number, number>();
  let strongCount = 0;
  let bigMagnitudeCount = 0;
  let maxEvent: QuakeEvent | null = null;
  let latest: QuakeEvent | null = null;
  for (const e of events) {
    scaleCounts.set(e.maxScale, (scaleCounts.get(e.maxScale) ?? 0) + 1);
    if (e.maxScale >= 45) strongCount++;
    if (e.magnitude !== null && e.magnitude >= 5) bigMagnitudeCount++;
    if (maxEvent === null || e.maxScale > maxEvent.maxScale) maxEvent = e;
    if (latest === null || e.time > latest.time) latest = e;
  }
  return { total: events.length, scaleCounts, strongCount, bigMagnitudeCount, maxEvent, latest };
}

// 📝 震度別の件数行（震度の大きい順、不明は最後）
export function scaleCountsLine(scaleCounts: Map<number, number>): string {
  if (scaleCounts.size === 0) return "なし";
  const entries = [...scaleCounts.entries()].sort((a, b) => {
    if (a[0] === -1) return 1;
    if (b[0] === -1) return -1;
    return b[0] - a[0];
  });
  return entries.map(([scale, count]) => `震度${scaleLabel(scale)}: ${count}件`).join(" / ");
}
