// ==========================================
// 天気予報くらべの Embed 変換
// ==========================================
// 気象庁（公式）と数値予報モデル3つ（ECMWF / GFS / 気象庁モデル）
// の予報を、今日と明日の2日分、情報源ごとに並べる。取得できな
// かった情報源は「取得できませんでした」と明示し、降水確率を
// 公開していない気象庁モデルは「降水確率 ―」とする（他源の値で
// 埋めない）。出典と取得時刻はフッターに置く。取得時刻は
// データの取得元（ハブ経由ならハブ）の取得時刻であり、出典の
// 文面は取得経路によらず同じとする。フッターに A.A.S 編集
// 電文とは書かない。

import { EmbedBuilder } from "discord.js";
import {
  FORECAST_MODEL_IDS,
  FORECAST_MODEL_LABELS,
  WMO_WEATHER,
  type CapitalForecast,
  type JmaForecastDay,
  type ModelForecastDay,
} from "../forecast.js";
import { isoToJstLabel } from "./common.js";

// 気温 "11°/20°"（最低/最高）。片方だけ欠ける場合はその側を
// 「―」にし、両方欠ける場合は「―」だけを返す
export function tempRangeLabel(tMin: number | null, tMax: number | null): string {
  if (tMin === null && tMax === null) return "―";
  const f = (v: number | null) => (v === null ? "―" : `${Math.round(v)}°`);
  return `${f(tMin)}/${f(tMax)}`;
}

// 降水確率 "降水確率 60%"。源が公開していない場合は「降水確率 ―」
export function popLabel(popMax: number | null): string {
  return popMax === null ? "降水確率 ―" : `降水確率 ${Math.round(popMax)}%`;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// 日フィールドの見出し（"今日 12/7（月）"）。日付は JST の暦日と
// して曜日を計算する。日付が無ければ「今日」「明日」だけにする
export function dayFieldName(index: number, date: string | null): string {
  const base = index === 0 ? "今日" : "明日";
  if (!date) return base;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return base;
  const weekday = WEEKDAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()];
  return `${base} ${Number(m[2])}/${Number(m[3])}（${weekday}）`;
}

function jmaLine(day: JmaForecastDay | null): string {
  if (!day) return "気象庁（公式）: 取得できませんでした";
  const weather = day.weather ?? "―";
  return `気象庁（公式）: ${weather} / ${tempRangeLabel(day.tMin, day.tMax)} / ${popLabel(day.popMax)}`;
}

function modelLine(label: string, day: ModelForecastDay | null): string {
  if (!day) return `${label}: 取得できませんでした`;
  const weather = day.code !== null ? (WMO_WEATHER[day.code] ?? "―") : "―";
  return `${label}: ${weather} / ${tempRangeLabel(day.tMin, day.tMax)} / ${popLabel(day.popMax)}`;
}

function dayFieldValue(fc: CapitalForecast, index: 0 | 1): string {
  const lines = [jmaLine(fc.jma ? fc.jma[index] : null)];
  for (const model of FORECAST_MODEL_IDS) {
    const days = fc.models[model];
    lines.push(modelLine(FORECAST_MODEL_LABELS[model], days ? days[index] : null));
  }
  return lines.join("\n");
}

// 出典と取得時刻の表記（Embed のフッターと表画像のクレジット帯で
// 同じ文面を使うための共通部品）
export function forecastFooterText(fc: CapitalForecast): string {
  const reportLabel = fc.jmaReportDatetime
    ? `・${isoToJstLabel(fc.jmaReportDatetime).slice(5)}発表`
    : "";
  return `出典: 気象庁（府県天気予報${reportLabel}）/ Open-Meteo（ECMWF IFS・GFS・気象庁 MSM/GSM）｜取得: ${isoToJstLabel(new Date(fc.fetchedAt).toISOString())}`;
}

// Embed の説明文（1行だけに留める。2026-12-07 の可読性見直しで
// 2文から短縮した）
export const FORECAST_EMBED_DESCRIPTION =
  "複数の情報源を突き合わせた予報です（気温は最低/最高、降水確率はその日の最大値）。";

// 比較予報の Embed を組み立てる。少なくとも1源が取れていること
// は呼び出し側（コマンドハンドラ）が確認する。opts.title で標題
// を差し替え（天気日報形式）、opts.note で説明文へ注記を1行足せる
export function buildForecastEmbed(
  fc: CapitalForecast,
  opts?: { title?: string; note?: string },
): EmbedBuilder {
  const description = opts?.note
    ? `${FORECAST_EMBED_DESCRIPTION}\n${opts.note}`
    : FORECAST_EMBED_DESCRIPTION;
  const embed = new EmbedBuilder()
    .setTitle(opts?.title ?? `天気予報くらべ（${fc.capital.city}）`)
    .setColor(0x42a5f5)
    .setDescription(description)
    .addFields(
      { name: dayFieldName(0, fc.dates[0]), value: dayFieldValue(fc, 0) },
      { name: dayFieldName(1, fc.dates[1]), value: dayFieldValue(fc, 1) },
    );
  embed.setFooter({ text: forecastFooterText(fc) });
  return embed;
}
