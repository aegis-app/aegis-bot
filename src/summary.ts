// ==========================================
// 🕐 日次まとめ（昨日の地震まとめ）
// ==========================================
// 📌 毎朝 07:00 JST に前日分の地震のまとめを、地震情報を購読する
// チャンネルへ投稿する。
// ⚠️ 投稿済みの日付は購読ファイルと同じ場所の summary-state.json に
// 保存し、再起動で二重投稿しないようにする（v1.1.1 の修正）。
// 🕐 時刻の判定は Intl の formatToParts で JST の「時」を数値として
// 読む（整形済み文字列の parse は NaN になり得るため使わない）。

import { EmbedBuilder } from "discord.js";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { A2sClient } from "./a2s/client.js";
import type { QuakeEvent } from "./types.js";
import type { SubscriptionStore } from "./store.js";
import type { Sender } from "./notify.js";
import { QUAKE_FOOTER } from "./embeds/common.js";
import { magnitudeLabel, scaleLabel } from "./scale.js";
import {
  aggregateQuakes,
  jstDateString,
  jstMidnightEpochMs,
  quakeDayKey,
  scaleCountsLine,
  yesterdayJstString,
} from "./stats.js";

// 🕐 投稿時刻（JST の時）
export const SUMMARY_HOUR_JST = 7;

// 📦 投稿済み状態の保存先（購読ファイルと同じディレクトリ）
export function summaryStatePath(subscriptionsFile: string): string {
  return join(dirname(subscriptionsFile), "summary-state.json");
}

// 📦 投稿済みの日付を読み込む。無ければ・壊れていれば null
export function loadLastPostedDate(file: string): string | null {
  try {
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { lastPostedDate?: unknown };
    return typeof parsed.lastPostedDate === "string" ? parsed.lastPostedDate : null;
  } catch {
    return null;
  }
}

// 📦 投稿済みの日付を保存する（一時ファイル + rename で原子的に）
export function saveLastPostedDate(file: string, date: string): void {
  const dir = dirname(file);
  if (dir && dir !== ".") mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify({ lastPostedDate: date }, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
}

// 🔍 前日分の地震だけを取り出す
export function filterYesterdayQuakes(events: QuakeEvent[], yesterday: string): QuakeEvent[] {
  return events.filter((e) => quakeDayKey(e) === yesterday);
}

// ------------------------------------------
// 📝 日次まとめの埋め込み
// ------------------------------------------
export function buildDailySummaryEmbed(events: QuakeEvent[], day: string): EmbedBuilder {
  const [, m, d] = day.split("-").map((v) => Number(v));
  const embed = new EmbedBuilder()
    .setTitle(`昨日の地震まとめ（${m}月${d}日）`)
    .setColor(0x42a5f5)
    .setFooter({ text: QUAKE_FOOTER });
  if (events.length === 0) {
    embed.setDescription("昨日、記録された地震情報はありませんでした。");
    return embed;
  }
  const agg = aggregateQuakes(events);
  embed.addFields(
    { name: "地震の件数", value: `${agg.total}件`, inline: true },
    { name: "震度5弱以上", value: `${agg.strongCount}件`, inline: true },
    { name: "M5.0以上", value: `${agg.bigMagnitudeCount}件`, inline: true },
    { name: "震度別の件数", value: scaleCountsLine(agg.scaleCounts) },
  );
  if (agg.maxEvent) {
    const e = agg.maxEvent;
    embed.addFields({
      name: "最大震度の地震",
      value: `${e.hypocenter}（最大震度 ${scaleLabel(e.maxScale)} / ${magnitudeLabel(e.magnitude)} / ${e.time}）`,
    });
  }
  return embed;
}

// 🕐 現在の JST の「時」を数値で返す
function jstHour(now: Date): number {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  return Number(parts.find((p) => p.type === "hour")?.value ?? "0");
}

// ------------------------------------------
// 🕐 日次まとめのスケジューラ
// ------------------------------------------
export class DailySummaryScheduler {
  private readonly client: A2sClient;
  private readonly store: SubscriptionStore;
  private readonly sender: Sender;
  private readonly stateFile: string;
  private readonly log: (message: string) => void;
  private lastPostedDate: string | null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(deps: {
    client: A2sClient;
    store: SubscriptionStore;
    sender: Sender;
    subscriptionsFile: string;
    log?: (message: string) => void;
  }) {
    this.client = deps.client;
    this.store = deps.store;
    this.sender = deps.sender;
    this.stateFile = summaryStatePath(deps.subscriptionsFile);
    this.log = deps.log ?? (() => undefined);
    this.lastPostedDate = loadLastPostedDate(this.stateFile);
  }

  // 🕐 定期チェックを開始する（開始直後にも1回チェックする）
  start(): void {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // 🕐 投稿タイミングかどうかを判定し、必要なら投稿する
  async tick(now: Date = new Date()): Promise<void> {
    if (this.running) return;
    const today = jstDateString(now);
    if (this.lastPostedDate === today) return;
    if (jstHour(now) < SUMMARY_HOUR_JST) return;
    this.running = true;
    try {
      await this.post(now);
      this.lastPostedDate = today;
      saveLastPostedDate(this.stateFile, today);
    } catch (err) {
      this.log(`日次まとめの投稿に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.running = false;
    }
  }

  // 📝 前日分のまとめを作成して投稿する
  private async post(now: Date): Promise<void> {
    const yesterday = yesterdayJstString(now);
    const dayBeforeYesterday = jstDateString(new Date(now.getTime() - 2 * 24 * 3600 * 1000));
    // 📌 since は「一昨日の JST 0 時」を渡し、前日分を確実に含める
    const since = String(jstMidnightEpochMs(dayBeforeYesterday));
    const events = (await this.client.getEvents({ kind: "quake", since, limit: 2000 })) as QuakeEvent[];
    const yesterdayEvents = filterYesterdayQuakes(events, yesterday);
    const embed = buildDailySummaryEmbed(yesterdayEvents, yesterday);
    for (const sub of this.store.targetsForKind("quake")) {
      try {
        await this.sender(sub.channelId, embed);
      } catch (err) {
        this.log(
          `日次まとめの送信に失敗しました (channel=${sub.channelId}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }
}
