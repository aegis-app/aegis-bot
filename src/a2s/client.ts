// ==========================================
// 📡 A.A.S クライアント（REST + SSE）
// ==========================================
// 📌 A2S への接続クライアント: REST の取得と SSE ストリーム受信。
// 接続モデル（A2S API.md）:
//  - 🔄 初回接続: SSE の再生分は重複排除への seed 専用（通知しない）。
//  - 🔄 再接続: ready 前の再生は通知しない。加えて REST の
//    since= 補完で、切断中に更新された分を取りこぼさない。
// 📡 イベントは onEvent コールバックで (event, { replay }) の形で渡す。
// replay=true のものは通知対象外（seed のみ）。

import type { A2sEventBase, A2sStatus, MasterDatasetInfo } from "../types.js";
import { DedupeTracker } from "./dedupe.js";
import { parseSseFrames } from "./sse.js";

export interface A2sClientOptions {
  // 🌐 A2S のベース URL
  baseUrl: string;
  // 📌 認証トークン
  token: string;
  // 📡 イベント受信時のコールバック
  onEvent: (event: A2sEventBase, meta: { replay: boolean }) => void;
  // 📝 ログ出力（任意）
  log?: (message: string) => void;
  // 📡 SSE の接続状態が変わったときのコールバック（任意）
  onConnectionChange?: (connected: boolean) => void;
}

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 60_000;

// ------------------------------------------
// 📡 A2S クライアント本体
// ------------------------------------------
export class A2sClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly onEvent: A2sClientOptions["onEvent"];
  private readonly log: (message: string) => void;
  private readonly onConnectionChange: ((connected: boolean) => void) | undefined;
  readonly dedupe = new DedupeTracker();

  private controller: AbortController | null = null;
  private stopped = false;
  private everConnected = false;
  private lastUpdatedAt = "";
  private connected = false;
  private reconnectDelay = RECONNECT_MIN_MS;

  constructor(options: A2sClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token;
    this.onEvent = options.onEvent;
    this.log = options.log ?? (() => undefined);
    this.onConnectionChange = options.onConnectionChange;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  // ------------------------------------------
  // 🌐 REST
  // ------------------------------------------
  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.token}` };
  }

  private async getJson<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { headers: this.headers() });
    if (!res.ok) throw new Error(`A2S ${path} が ${res.status} を返しました`);
    return (await res.json()) as T;
  }

  // 📡 A.A.S の状態（GET /v1/status）
  async getStatus(): Promise<A2sStatus> {
    return this.getJson<A2sStatus>("/v1/status");
  }

  // 📡 イベント一覧（GET /v1/events）
  async getEvents(params: { kind?: string; since?: string; limit?: number } = {}): Promise<A2sEventBase[]> {
    const q = new URLSearchParams();
    if (params.kind) q.set("kind", params.kind);
    if (params.since) q.set("since", params.since);
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    const qs = q.toString();
    const body = await this.getJson<{ events: A2sEventBase[] }>(`/v1/events${qs ? `?${qs}` : ""}`);
    return body.events ?? [];
  }

  // 📡 マスターデータの索引（GET /v1/master）
  async getMasterIndex(): Promise<MasterDatasetInfo[]> {
    const body = await this.getJson<{ datasets: MasterDatasetInfo[] }>("/v1/master");
    return body.datasets ?? [];
  }

  // 📦 マスターデータ本体（GET /v1/master/:name）
  async getMaster<T = unknown>(name: string): Promise<T> {
    return this.getJson<T>(`/v1/master/${encodeURIComponent(name)}`);
  }

  // ------------------------------------------
  // 📡 SSE ストリーム
  // ------------------------------------------
  start(): void {
    if (this.controller) return;
    this.stopped = false;
    void this.runLoop();
  }

  stop(): void {
    this.stopped = true;
    this.controller?.abort();
    this.controller = null;
    this.setConnected(false);
  }

  private setConnected(value: boolean): void {
    if (this.connected === value) return;
    this.connected = value;
    this.onConnectionChange?.(value);
  }

  // 🔄 接続ループ（切断時は指数バックオフで再接続する）
  private async runLoop(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.connectOnce();
      } catch (err) {
        if (!this.stopped) {
          this.log(`A2S ストリームでエラーが発生しました: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      this.setConnected(false);
      if (this.stopped) break;
      const delay = this.reconnectDelay;
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  // 📡 1回の接続（ストリームを読み切るまで）
  private async connectOnce(): Promise<void> {
    // 🔄 再接続時は先に REST 補完で切断中の更新を取り込む
    if (this.everConnected && this.lastUpdatedAt) {
      await this.catchUp();
    }
    const controller = new AbortController();
    this.controller = controller;
    const res = await fetch(`${this.baseUrl}/v1/stream`, {
      headers: this.headers(),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`A2S /v1/stream が ${res.status} を返しました`);
    }
    this.everConnected = true;
    this.reconnectDelay = RECONNECT_MIN_MS;
    this.setConnected(true);
    this.log("A2S ストリームに接続しました");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    // 📌 ready が来るまでは再生分（replay）として扱う
    let replaying = true;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { frames, rest } = parseSseFrames(buffer);
      buffer = rest;
      for (const frame of frames) {
        if (frame.event === "ready") {
          replaying = false;
          continue;
        }
        if (!frame.data) continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(frame.data);
        } catch {
          continue;
        }
        const event = parsed as A2sEventBase;
        if (typeof event?.key !== "string" || typeof event?.kind !== "string") continue;
        if (event.updatedAt > this.lastUpdatedAt) this.lastUpdatedAt = event.updatedAt;
        this.onEvent(event, { replay: replaying });
      }
    }
  }

  // 🔄 REST の since= で切断中の更新を取り込む
  private async catchUp(): Promise<void> {
    try {
      const events = await this.getEvents({ since: this.lastUpdatedAt, limit: 200 });
      const sorted = [...events].sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : a.updatedAt > b.updatedAt ? 1 : 0));
      for (const event of sorted) {
        if (event.updatedAt > this.lastUpdatedAt) this.lastUpdatedAt = event.updatedAt;
        this.onEvent(event, { replay: false });
      }
    } catch (err) {
      this.log(`A2S の補完取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
