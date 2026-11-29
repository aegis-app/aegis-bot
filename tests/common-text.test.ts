// ==========================================
// 🧪 見出し・本文の連結と時刻表記のテスト
// ==========================================
import assert from "node:assert/strict";
import test from "node:test";
import { isoToJstLabel, joinHeadlineAndText } from "../src/embeds/common.js";

test("本文が見出しで始まる場合は本文だけを返す（重複させない）", () => {
  assert.equal(
    joinHeadlineAndText("大雨に関する情報", "大雨に関する情報。各地で警戒が必要です。"),
    "大雨に関する情報。各地で警戒が必要です。",
  );
  // 🧪 見出しが本文を含む場合も見出し側だけを返す
  assert.equal(
    joinHeadlineAndText("大雨に関する情報（続報）", "大雨に関する情報"),
    "大雨に関する情報（続報）",
  );
});

test("重複が無い場合は見出しと本文を連結する", () => {
  assert.equal(joinHeadlineAndText("見出し", "本文です。"), "見出し\n本文です。");
});

test("片方が空の場合はもう一方だけを返す", () => {
  assert.equal(joinHeadlineAndText("", "本文です。"), "本文です。");
  assert.equal(joinHeadlineAndText("見出し", ""), "見出し");
  assert.equal(joinHeadlineAndText("", ""), "");
});

test("isoToJstLabel: UTC 表記を JST に変換する", () => {
  assert.equal(isoToJstLabel("2026-11-27T22:31:00.000Z"), "2026/11/28 07:31");
  // 🧪 解釈できない表記は原文のまま
  assert.equal(isoToJstLabel("不明"), "不明");
});
