// ==========================================
// 🧪 A2sClient（REST / SSE）のテスト
// ==========================================
// 📌 fetchFn 注入で HTTP 境界を差し替え、実ネットワークには出ない。
import assert from "node:assert/strict";
import test from "node:test";
import { A2sClient } from "../src/a2s/client.js";
import type { A2sEventBase } from "../src/types.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("A2sClient: REST の status / events / master を認証つきで引く", async () => {
  const seen: { url: string; auth: string | null }[] = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    seen.push({ url, auth: headers.get("authorization") });
    if (url.includes("/v1/status")) {
      return jsonResponse({ ok: true, service: "a2s", version: "0.2.1", eewDelivery: true, sseClients: 1, counts: { quake: 3 }, sources: {} });
    }
    if (url.includes("/v1/events")) {
      return jsonResponse({ events: [{ kind: "quake", key: "k1" }] });
    }
    if (url.includes("/v1/master/stations")) {
      return jsonResponse({ stations: [] });
    }
    if (url.includes("/v1/master")) {
      return jsonResponse({ datasets: [{ name: "stations", count: 0, generatedAt: null, available: true }] });
    }
    return jsonResponse({}, 404);
  }) as typeof fetch;

  const client = new A2sClient({ baseUrl: "http://a2s.local:8730/", token: "secret-token", fetchFn });
  const status = await client.getStatus();
  assert.equal(status.version, "0.2.1");
  const events = await client.getEvents({ kind: "quake", since: "2026-11-28T00:00:00.000Z", limit: 5 });
  assert.equal(events.length, 1);
  const index = await client.getMasterIndex();
  assert.equal(index[0].name, "stations");
  const master = await client.getMaster("stations");
  assert.deepEqual(master, { stations: [] });
  assert.ok(seen.every((s) => s.auth === "Bearer secret-token"));
  assert.ok(seen.some((s) => s.url.includes("since=2026-11-28T00%3A00%3A00.000Z")));
});

test("A2sClient: SSE は ready までを再生として渡し、以後を実イベントとして渡す", async () => {
  const streamText =
    'event: quake\ndata: {"kind":"quake","key":"old","updatedAt":"2026-11-28T00:00:00.000Z"}\n\n' +
    "event: ready\ndata: {}\n\n" +
    'event: quake\ndata: {"kind":"quake","key":"new","updatedAt":"2026-11-28T01:00:00.000Z"}\n\n';
  const fetchFn = (async (input: unknown) => {
    const url = String(input);
    if (url.includes("/v1/stream")) {
      return new Response(streamText, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return jsonResponse({ events: [] });
  }) as typeof fetch;

  const received: { key: string; replay: boolean }[] = [];
  const client = new A2sClient({
    baseUrl: "http://a2s.local:8730",
    token: "t",
    fetchFn,
    onEvent: (event: A2sEventBase, opts: { replay: boolean }) => {
      received.push({ key: event.key, replay: opts.replay });
    },
  });
  client.start();
  // 🧪 ストリーム終端まで読み切るのを待つ（再接続ループは止める）
  for (let i = 0; i < 50 && received.length < 2; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  client.stop();
  assert.deepEqual(received, [
    { key: "old", replay: true },
    { key: "new", replay: false },
  ]);
});
