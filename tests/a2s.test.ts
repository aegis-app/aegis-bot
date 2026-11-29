// ==========================================
// 🧪 重複排除と SSE 解析のテスト
// ==========================================
import assert from "node:assert/strict";
import test from "node:test";
import { DedupeTracker } from "../src/a2s/dedupe.js";
import { parseSseFrames } from "../src/a2s/sse.js";
import type { A2sEventBase } from "../src/types.js";

function ev(key: string, updatedAt: string): A2sEventBase {
  return {
    kind: "quake",
    key,
    source: "test",
    sources: ["test"],
    receivedAt: "2026-11-28T00:00:00.000Z",
    updatedAt,
  };
}

test("重複排除: 同じ key・同じ updatedAt は1回だけ通知する", () => {
  const d = new DedupeTracker();
  const e = ev("k1", "2026-11-28T00:00:00.000Z");
  assert.equal(d.shouldNotify(e), true);
  d.mark(e);
  assert.equal(d.shouldNotify(e), false);
});

test("重複排除: updatedAt が進んだ続報は再度通知対象になる", () => {
  const d = new DedupeTracker();
  d.mark(ev("k1", "2026-11-28T00:00:00.000Z"));
  assert.equal(d.shouldNotify(ev("k1", "2026-11-28T00:01:00.000Z")), true);
  assert.equal(d.shouldNotify(ev("k1", "2026-11-27T23:59:00.000Z")), false);
});

test("重複排除: seed は通知せずに既見として取り込む", () => {
  const d = new DedupeTracker();
  d.seed([ev("k1", "2026-11-28T00:00:00.000Z"), ev("k2", "2026-11-28T00:00:00.000Z")]);
  assert.equal(d.shouldNotify(ev("k1", "2026-11-28T00:00:00.000Z")), false);
  assert.equal(d.shouldNotify(ev("k3", "2026-11-28T00:00:00.000Z")), true);
});

test("SSE 解析: フレームと heartbeat を処理し、未完分を残す", () => {
  const buffer =
    ": ping 2026-11-28\n\n" +
    'event: quake\ndata: {"key":"a"}\n\n' +
    "event: ready\ndata: {}\n\n" +
    'event: eew\ndata: {"key":"b"';
  const { frames, rest } = parseSseFrames(buffer);
  assert.equal(frames.length, 2);
  assert.equal(frames[0].event, "quake");
  assert.equal(frames[0].data, '{"key":"a"}');
  assert.equal(frames[1].event, "ready");
  assert.equal(rest, 'event: eew\ndata: {"key":"b"');
  // 🧪 CRLF でも同じように割れる
  const crlf = parseSseFrames("event: quake\r\ndata: {}\r\n\r\n");
  assert.equal(crlf.frames.length, 1);
  assert.equal(crlf.rest, "");
});
