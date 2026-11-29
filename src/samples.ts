// ==========================================
// 📝 テスト通知のサンプルイベント
// ==========================================
// 📌 /test コマンドで投稿する表示確認用のサンプルデータ。
// ⚠️ 実在の防災情報と誤認されないよう、日付は 2099 年の架空のもの
// を使い、埋め込みにはテストである旨を明示する（markAsTest）。
// 地図も生成できるよう、実在の観測点名・地域名で組み立てる。

import type { EmbedBuilder} from "discord.js";
import type { EewEvent, NotifiableEvent, QuakeEvent, TsunamiEvent} from "./types.js";

// ------------------------------------------
// 📝 テスト表示の文言
// ------------------------------------------
// 📌 テスト通知の注意書き（説明文の先頭に付ける）
export const TEST_NOTICE =
"これはテスト通知です。実際の防災情報ではありません（表示確認用のサンプルデータです）。";
// 📌 テスト通知のタイトル接頭辞
export const TEST_TITLE_PREFIX = "";
// 📌 テスト通知のフッター接尾辞
export const TEST_FOOTER_SUFFIX = "｜テスト用サンプル";

// 📝 埋め込みをテスト通知として明示する（二重適用しても重ならない）
export function markAsTest(embed: EmbedBuilder): EmbedBuilder {
const title = embed.data.title?? "";
if (!title.startsWith(TEST_TITLE_PREFIX)) {
embed.setTitle(TEST_TITLE_PREFIX + title);
}
const description = embed.data.description?? "";
if (!description.startsWith(TEST_NOTICE)) {
embed.setDescription(description? `${TEST_NOTICE}\n\n${description}`: TEST_NOTICE);
}
const footer = embed.data.footer?.text;
if (footer &&!footer.endsWith(TEST_FOOTER_SUFFIX)) {
embed.setFooter({ text: footer + TEST_FOOTER_SUFFIX});
}
return embed;
}

// ------------------------------------------
// 📦 サンプルの共通封筒
// ------------------------------------------
const SAMPLE_BASE = {
// 📡 取り込み経路（サンプルであることを示す値）
source: "sample",
// 📡 取り込みが確認できた全経路
sources: ["sample"],
// 🕐 初回取り込み時刻（架空の日付）
receivedAt: "2099-01-01T01:00:10.000Z",
// 🕐 最終更新時刻（架空の日付）
updatedAt: "2099-01-01T01:00:10.000Z",
};

// ------------------------------------------
// 🌍 サンプルの地震情報（群馬県南部 M5.4・最大震度5+）
// ------------------------------------------
function sampleQuake(): QuakeEvent {
const points: QuakeEvent["points"] = [
{ pref: "群馬県", name: "伊勢崎市", scale: 50, isArea: false},
{ pref: "群馬県", name: "前橋市", scale: 45, isArea: false},
{ pref: "群馬県", name: "高崎市", scale: 45, isArea: false},
{ pref: "群馬県", name: "桐生市", scale: 40, isArea: false},
{ pref: "群馬県", name: "太田市", scale: 40, isArea: false},
{ pref: "群馬県", name: "みどり市", scale: 40, isArea: false},
{ pref: "埼玉県", name: "熊谷市", scale: 45, isArea: false},
{ pref: "埼玉県", name: "深谷市", scale: 45, isArea: false},
{ pref: "埼玉県", name: "本庄市", scale: 45, isArea: false},
{ pref: "埼玉県", name: "さいたま市", scale: 40, isArea: false},
{ pref: "埼玉県", name: "川越市", scale: 40, isArea: false},
{ pref: "栃木県", name: "足利市", scale: 45, isArea: false},
{ pref: "栃木県", name: "宇都宮市", scale: 40, isArea: false},
{ pref: "栃木県", name: "佐野市", scale: 40, isArea: false},
{ pref: "長野県", name: "上田市", scale: 40, isArea: false},
{ pref: "長野県", name: "佐久市", scale: 40, isArea: false},
{ pref: "長野県", name: "長野市", scale: 30, isArea: false},
{ pref: "長野県", name: "松本市", scale: 30, isArea: false},
{ pref: "新潟県", name: "新潟市", scale: 30, isArea: false},
{ pref: "新潟県", name: "長岡市", scale: 30, isArea: false},
{ pref: "東京都", name: "八王子市", scale: 40, isArea: false},
{ pref: "東京都", name: "新宿区", scale: 30, isArea: false},
{ pref: "東京都", name: "町田市", scale: 30, isArea: false},
{ pref: "山梨県", name: "甲府市", scale: 40, isArea: false},
{ pref: "山梨県", name: "富士吉田市", scale: 30, isArea: false},
];
return {
...SAMPLE_BASE,
kind: "quake",
key: "sample-quake",
telegramId: "SAMPLE-QUAKE-1",
time: "2099/01/01 10:00:00",
announcedTime: "2099/01/01 10:05:00",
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
topPoint: "伊勢崎市",
topPointIsArea: false,
prefScales: [
{ pref: "群馬県", scale: 50},
{ pref: "埼玉県", scale: 45},
{ pref: "栃木県", scale: 45},
{ pref: "長野県", scale: 40},
{ pref: "東京都", scale: 40},
{ pref: "山梨県", scale: 40},
{ pref: "新潟県", scale: 30},
],
points,
};
}

// ------------------------------------------
// 🚨 サンプルの緊急地震速報（警報）
// ------------------------------------------
function sampleEew(): EewEvent {
return {
...SAMPLE_BASE,
kind: "eew",
key: "sample-eew",
baseKey: "sample-eew",
time: "2099/01/01 10:00:30",
originTime: "2099/01/01 10:00:00",
cancel: false,
isWarn: true,
isFinal: false,
serial: 1,
eventId: "SAMPLE-EEW-1",
isAssumption: false,
hypocenter: "群馬県南部",
estScale: 50,
estMagnitude: 5.4,
prefs: ["群馬県", "埼玉県", "栃木県", "長野県", "東京都"],
lat: 36.32,
lon: 139.02,
depthKm: 40,
areaArrivals: [],
areaScales: [
{ pref: "群馬県", name: "群馬県南部", scale: 50, scaleTo: null},
{ pref: "群馬県", name: "群馬県北部", scale: 45, scaleTo: null},
{ pref: "埼玉県", name: "埼玉県北部", scale: 45, scaleTo: null},
{ pref: "栃木県", name: "栃木県南部", scale: 45, scaleTo: null},
{ pref: "埼玉県", name: "埼玉県南部", scale: 40, scaleTo: null},
{ pref: "栃木県", name: "栃木県北部", scale: 40, scaleTo: null},
{ pref: "長野県", name: "長野県中部", scale: 40, scaleTo: null},
{ pref: "東京都", name: "東京都２３区", scale: 40, scaleTo: null},
{ pref: "長野県", name: "長野県北部", scale: 30, scaleTo: null},
{ pref: "神奈川県", name: "神奈川県東部", scale: 30, scaleTo: null},
],
};
}

// ------------------------------------------
// 🌊 サンプルの津波情報（津波警報）
// ------------------------------------------
function sampleTsunami(): TsunamiEvent {
return {
...SAMPLE_BASE,
kind: "tsunami",
key: "sample-tsunami",
time: "2099/01/01 10:10:00",
cancelled: false,
grade: "Warning",
areas: [
{ name: "千葉県九十九里・外房", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: "10:40", firstHeightCondition: null},
{ name: "伊豆諸島", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: "10:30", firstHeightCondition: null},
{ name: "静岡県", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: "10:50", firstHeightCondition: null},
{ name: "相模湾・三浦半島", grade: "Warning", maxHeightLabel: "3m", maxHeightValue: 3, arrivalLabel: "10:45", firstHeightCondition: null},
{ name: "茨城県", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: "11:00", firstHeightCondition: null},
{ name: "福島県", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: "11:10", firstHeightCondition: null},
{ name: "宮城県", grade: "Watch", maxHeightLabel: "1m", maxHeightValue: 1, arrivalLabel: "11:20", firstHeightCondition: null},
],
};
}

// ------------------------------------------
// 📦 種別ごとのサンプルイベント
// ------------------------------------------
// 📌 kind が quake / eew / tsunami のときはその1件、それ以外
// （"all" を含む）は3種別すべてを返す
export function sampleEvents(kind: string): NotifiableEvent[] {
switch (kind) {
case "quake":
return [sampleQuake()];
case "eew":
return [sampleEew()];
case "tsunami":
return [sampleTsunami()];
default:
return [sampleQuake(), sampleEew(), sampleTsunami()];
}
}
