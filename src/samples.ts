// ==========================================
// 📝 テスト通知用サンプル
// ==========================================
import { EmbedBuilder} from "discord.js";
import type { EewEvent, NotifiableEvent, QuakeEvent, TsunamiEvent} from "./types.js";
import { buildNotificationEmbed} from "./notify.js";

// ⚠️ /test コマンド用のサンプルイベントと、テスト表記の適用。
// 目的は「購読チャンネルで通知が実際にどう届くか」の確認であり、
// 実際のパイプライン（Embed 変換＋地図生成＋送信）を通すため、
// サンプルは A2S イベントの実形状に合わせる。
//
// 誤認防止の決まり（判断記録も参照）:
// - 日時は実在の過去地震の使い回しではなく、架空の日時
// （2099/01/01）を使う。震源地名・観測点名は実在の名称だが、
// この日時にこの地震は存在しない
// - 観測点の座標はマスターデータの実名・実座標をそのまま使い、
// 座標の改変はしない（地図は実行時に stations マスターから引く）
// - Embed には必ずテスト表記（タイトル接頭辞・本文冒頭・
// フッター末尾）を付け、実在の防災情報と誤認されないようにする

// ⚠️ テスト表記（タイトル接頭辞と本文冒頭の注意文）
export const TEST_TITLE_PREFIX = "";
export const TEST_NOTICE =
"これはテスト通知です。実際の防災情報ではありません（表示確認用のサンプルデータです）。";
export const TEST_FOOTER_SUFFIX = "｜テスト用サンプル";

// 📌 /test で選べる種別
export type TestSampleKind = "quake" | "eew" | "tsunami";
export const TEST_SAMPLE_KINDS: readonly TestSampleKind[] = ["quake", "eew", "tsunami"];

const base = {
source: "sample",
sources: ["sample"],
receivedAt: "2099-01-01T01:00:10.000Z",
updatedAt: "2099-01-01T01:00:10.000Z",
};

// 📍 架空の地震（群馬県南部、M5.4、最大震度5強）の観測点。
// 名称・都道府県は実在の観測点マスターに合わせ、震度は震源からの
// 距離感に沿った現実的な配分にする（座標はマスター側が持つ）
const SAMPLE_POINTS: QuakeEvent["points"] = [
{ pref: "群馬県", name: "前橋市大手町", scale: 50, isArea: false},
{ pref: "群馬県", name: "前橋市堀越町", scale: 45, isArea: false},
{ pref: "群馬県", name: "藤岡市中栗須", scale: 45, isArea: false},
{ pref: "群馬県", name: "渋川市北橘町", scale: 45, isArea: false},
{ pref: "群馬県", name: "桐生市元宿町", scale: 40, isArea: false},
{ pref: "群馬県", name: "富岡市七日市", scale: 40, isArea: false},
{ pref: "群馬県", name: "安中市安中", scale: 40, isArea: false},
{ pref: "群馬県", name: "沼田市下久屋町", scale: 40, isArea: false},
{ pref: "埼玉県", name: "深谷市仲町", scale: 45, isArea: false},
{ pref: "埼玉県", name: "熊谷市妻沼", scale: 40, isArea: false},
{ pref: "埼玉県", name: "川越市新宿町", scale: 30, isArea: false},
{ pref: "埼玉県", name: "さいたま大宮区大門", scale: 30, isArea: false},
{ pref: "埼玉県", name: "春日部市粕壁", scale: 30, isArea: false},
{ pref: "栃木県", name: "足利市大正町", scale: 40, isArea: false},
{ pref: "栃木県", name: "佐野市中町", scale: 40, isArea: false},
{ pref: "栃木県", name: "栃木市万町", scale: 40, isArea: false},
{ pref: "栃木県", name: "小山市中央町", scale: 30, isArea: false},
{ pref: "栃木県", name: "宇都宮市中岡本町", scale: 30, isArea: false},
{ pref: "長野県", name: "軽井沢町長倉", scale: 40, isArea: false},
{ pref: "長野県", name: "佐久市中込", scale: 30, isArea: false},
{ pref: "長野県", name: "上田市上丸子", scale: 30, isArea: false},
{ pref: "新潟県", name: "三条市新堀", scale: 20, isArea: false},
{ pref: "東京都", name: "東京新宿区上落合", scale: 20, isArea: false},
{ pref: "東京都", name: "八王子市大横町", scale: 20, isArea: false},
{ pref: "山梨県", name: "甲府市下曽根町", scale: 20, isArea: false},
];

// ------------------------------------------
// 📝 サンプルイベント
// ------------------------------------------
export function sampleQuakeEvent(): QuakeEvent {
return {
...base,
kind: "quake",
key: "sample:quake",
telegramId: "sample",
time: "2099/01/01 10:00:00",
announcedTime: "2099/01/01 10:03:00",
originTime: null,
hypocenter: "群馬県南部",
magnitude: 5.4,
depthKm: 40,
maxScale: 50,
tsunamiKind: "None",
tsunamiText: null,
foreign: false,
issueType: "DetailScale",
issueCorrect: "None",
lat: 36.32,
lon: 139.02,
topPoint: "前橋市大手町",
topPointIsArea: false,
prefScales: [
{ pref: "群馬県", scale: 50},
{ pref: "埼玉県", scale: 45},
{ pref: "栃木県", scale: 40},
{ pref: "長野県", scale: 40},
{ pref: "東京都", scale: 20},
{ pref: "新潟県", scale: 20},
{ pref: "山梨県", scale: 20},
],
points: SAMPLE_POINTS.map((p) => ({...p})),
};
}

export function sampleEewEvent(): EewEvent {
return {
...base,
kind: "eew",
key: "sample:eew",
baseKey: "sample:eew",
time: "2099/01/01 10:00:05",
originTime: "2099/01/01 10:00:00",
cancel: false,
isWarn: true,
isFinal: false,
serial: 1,
eventId: null,
isAssumption: false,
hypocenter: "群馬県南部",
estScale: 50,
estMagnitude: 5.4,
prefs: ["群馬県", "埼玉県", "栃木県", "長野県", "東京都", "山梨県"],
lat: 36.32,
lon: 139.02,
depthKm: 40,
areaArrivals: [
{ pref: "群馬県", arrivalTime: "2099/01/01 10:00:12"},
{ pref: "埼玉県", arrivalTime: "2099/01/01 10:00:20"},
],
areaScales: [
{ pref: "群馬県", name: "群馬県南部", scale: 50, scaleTo: null},
{ pref: "群馬県", name: "群馬県北部", scale: 45, scaleTo: null},
{ pref: "埼玉県", name: "埼玉県北部", scale: 45, scaleTo: null},
{ pref: "埼玉県", name: "埼玉県南部", scale: 30, scaleTo: null},
{ pref: "栃木県", name: "栃木県南部", scale: 40, scaleTo: null},
{ pref: "栃木県", name: "栃木県北部", scale: 30, scaleTo: null},
{ pref: "長野県", name: "長野県中部", scale: 40, scaleTo: null},
{ pref: "長野県", name: "長野県北部", scale: 30, scaleTo: null},
{ pref: "東京都", name: "東京都２３区", scale: 20, scaleTo: null},
{ pref: "山梨県", name: "山梨県中・西部", scale: 20, scaleTo: null},
],
};
}

export function sampleTsunamiEvent(): TsunamiEvent {
return {
...base,
kind: "tsunami",
key: "sample:tsunami",
time: "2099/01/01 10:05:00",
cancelled: false,
grade: "Warning",
areas: [
{ name: "岩手県沿岸", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: null, firstHeightCondition: null},
{ name: "宮城県沿岸", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: null, firstHeightCondition: null},
{ name: "福島県沿岸", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: null, firstHeightCondition: null},
{ name: "茨城県沿岸", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: null, firstHeightCondition: null},
{ name: "千葉県九十九里・外房", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: null, firstHeightCondition: null},
{ name: "相模湾・三浦半島", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: null, firstHeightCondition: null},
{ name: "静岡県沿岸", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: null, firstHeightCondition: null},
],
};
}

// 📌 kind オプション（quake / eew / tsunami / all）から投稿する
// サンプルイベントの列を返す。「すべて」でも最大3件に収まる
export function sampleEvents(kind: string | null | undefined): NotifiableEvent[] {
switch (kind) {
case "quake":
return [sampleQuakeEvent()];
case "eew":
return [sampleEewEvent()];
case "tsunami":
return [sampleTsunamiEvent()];
default:
return [sampleQuakeEvent(), sampleEewEvent(), sampleTsunamiEvent()];
}
}

// ------------------------------------------
// ⚠️ テスト表記の適用
// ------------------------------------------
// ⚠️ 通常の通知 Embed にテスト表記を適用する。
// タイトルに接頭辞、本文の先頭に注意文、フッター末尾に
// 「｜テスト用サンプル」を付ける（既存の本文・出典は残す）
export function markAsTest(embed: EmbedBuilder): EmbedBuilder {
const title = embed.data.title?? "";
if (!title.startsWith(TEST_TITLE_PREFIX)) embed.setTitle(`${TEST_TITLE_PREFIX}${title}`);
const description = embed.data.description?? "";
if (!description.startsWith(TEST_NOTICE)) {
embed.setDescription(description? `${TEST_NOTICE}\n\n${description}`: TEST_NOTICE);
}
const footer = embed.data.footer?.text?? "";
if (footer &&!footer.endsWith(TEST_FOOTER_SUFFIX)) {
embed.setFooter({ text: `${footer}${TEST_FOOTER_SUFFIX}`});
}
return embed;
}

// 📌 サンプルイベントからテスト通知用の Embed を作る
export function buildTestEmbed(event: NotifiableEvent): EmbedBuilder {
return markAsTest(buildNotificationEmbed(event));
}
