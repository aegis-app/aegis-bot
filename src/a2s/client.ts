// ==========================================
// 📡 A2S（A.A.S）クライアント（REST・SSE 接続）
// ==========================================
// 📌 A2S（A.A.S）クライアント。
// 🌐 REST: /v1/status、/v1/events（since= 補完・/quake 用）、/v1/master/*
// 📡 SSE: /v1/stream を購読し、切断時は REST で取りこぼしを回収してから
//   再接続する（指数バックオフ）。
// 📌 イベントの通知可否（重複排除・初回再生の扱い）は呼び出し側
// （Notifier）が決める。ここでは「再生中かどうか」を添えて渡す。

import type { A2sEventBase, A2sStatus, MasterDatasetInfo } from "../types.js";
import { parseSseFrames } from "./sse.js";

// ------------------------------------------
// 📡 クライアント設定
// ------------------------------------------
export interface A2sClientOptions {
  // 🌐 接続先 A2S ハブのベース URL
  baseUrl: string;
  // 📌 認証トークン（Authorization: Bearer で送る）
  token: string;
  // 📌 テストで HTTP 境界を差し替えるための注入（既定は global fetch）
  fetchFn?: typeof fetch;
  // 📡 イベント受信時のコールバック。replay=true は接続直後の再生分
  onEvent?: (event: A2sEventBase, opts: { replay: boolean }) => void | Promise<void>;
  // 📡 接続状態が変わったときのコールバック
  onConnectionChange?: (connected: boolean) => void;
  // 📝 ログ出力先（省略時は無出力）
  log?: (message: string) => void;
}

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 60000;

// ------------------------------------------
// 📡 A2S クライアント本体
// ------------------------------------------
export class A2sClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;
  private readonly onEvent?: A2sClientOptions["onEvent"];
  private readonly onConnectionChange?: A2sClientOptions["onConnectionChange"];
  private readonly log: (message: string) => void;

  private abort: AbortController | null = null;
  private running = false;
  private connectedNow = false;
  // 🕐 最後に受け取ったイベントの updatedAt（REST 補完の since= に使う）
  private lastUpdatedAt: string | null = null;
  // ⚠️ 解釈できなかったフレームの累計（ログの間引きに使う）
  private brokenFrames = 0;

  constructor(opts: A2sClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.token = opts.token;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.onEvent = opts.onEvent;
    this.onConnectionChange = opts.onConnectionChange;
    this.log = opts.log ?? (() => {});
  }

  get connected(): boolean {
    return this.connectedNow;
  }

  get lastSeenUpdatedAt(): string | null {
    return this.lastUpdatedAt;
  }

  private headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.token}` };
  }

  private async getJson<T>(path: string): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, { headers: this.headers() });
    if (!res.ok) {
      throw new Error(`A2S ${path} が ${res.status} を返しました`);
    }
    return (await res.json()) as T;
  }

  async getStatus(): Promise<A2sStatus> {
    return this.getJson<A2sStatus>("/v1/status");
  }

  // 📌 イベント一覧。since は ISO 8601 または epoch ミリ秒
  async getEvents(params: { kind?: string; since?: string; limit?: number } = {}): Promise<A2sEventBase[]> {
    const q = new URLSearchParams();
    if (params.kind) q.set("kind", params.kind);
    if (params.since) q.set("since", params.since);
    if (params.limit) q.set("limit", String(params.limit));
    const qs = q.toString();
    const body = await this.getJson<{ events: A2sEventBase[] }>(`/v1/events${qs ? `?${qs}` : ""}`);
    return body.events ?? [];
  }

  // 📦 マスターデータの索引
  async getMasterIndex(): Promise<MasterDatasetInfo[]> {
    const body = await this.getJson<{ datasets: MasterDatasetInfo[] }>("/v1/master");
    return body.datasets ?? [];
  }

  // 📦 マスターデータ1件（原形式の JSON）
  async getMaster<T = unknown>(name: string): Promise<T> {
    return this.getJson<T>(`/v1/master/${encodeURIComponent(name)}`);
  }

  // 📡 SSE 購読を開始する（戻り値はループの完了 Promise。通常は終わらない）
  start(): void {
    if (this.running) return;
    this.running = true;
    void this.runLoop();
  }

  stop(): void {
    this.running = false;
    this.abort?.abort();
    this.setConnected(false);
  }

  private setConnected(v: boolean): void {
    if (this.connectedNow === v) return;
    this.connectedNow = v;
    this.onConnectionChange?.(v);
  }

  // ⚠️ 解釈できないフレームは内容を出さずに数だけ数え、初回と
  // 100 回ごとにログへ出す（黙って捨てると劣化に気づけないため）
  private noteBrokenFrame(): void {
    this.brokenFrames += 1;
    if (this.brokenFrames === 1 || this.brokenFrames % 100 === 0) {
      this.log(`解釈できない SSE フレームを破棄しました（累計 ${this.brokenFrames} 件）`);
    }
  }

  private noteUpdatedAt(event: A2sEventBase): void {
    if (!this.lastUpdatedAt || event.updatedAt > this.lastUpdatedAt) {
      this.lastUpdatedAt = event.updatedAt;
    }
  }

  // 🔄 切断時の取りこぼし回収。最後に受けた updatedAt 以降を REST で取り、
  // 古い順に通常イベントとして流す（重複は呼び出し側の排除で吸収される）
  private async catchUp(): Promise<void> {
    if (!this.lastUpdatedAt) return;
    try {
      const events = await this.getEvents({ since: this.lastUpdatedAt, limit: 200 });
      const sorted = [...events].sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : 1));
      for (const e of sorted) {
        this.noteUpdatedAt(e);
        await this.onEvent?.(e, { replay: false });
      }
      if (sorted.length > 0) this.log(`切断中の ${sorted.length} 件を REST で回収しました`);
    } catch (err) {
      this.log(`REST 回収に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async runLoop(): Promise<void> {
    let backoff = RECONNECT_MIN_MS;
    let firstConnect = true;
    while (this.running) {
      try {
        if (!firstConnect) await this.catchUp();
        await this.connectOnce();
        backoff = RECONNECT_MIN_MS;
      } catch (err) {
        if (this.running) {
          this.log(`接続が切れました: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      this.setConnected(false);
      firstConnect = false;
      if (!this.running) break;
      await sleep(backoff);
      backoff = Math.min(backoff * 2, RECONNECT_MAX_MS);
    }
  }

  // 📡 SSE に1回接続し、切断されるまでフレームを処理する
  private async connectOnce(): Promise<void> {
    this.abort = new AbortController();
    const res = await this.fetchFn(`${this.baseUrl}/v1/stream`, {
      headers: this.headers(),
      signal: this.abort.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`A2S /v1/stream が ${res.status} を返しました`);
    }
    this.setConnected(true);
    this.log("SSE に接続しました");
    // 📡 ready フレームが来るまでは再生中（保持イベントの再送）として扱う
    let replay = true;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { frames, rest } = parseSseFrames(buffer);
      buffer = rest;
      for (const frame of frames) {
        if (frame.event === "ready") {
          replay = false;
          continue;
        }
        if (!frame.data) continue;
        let event: A2sEventBase;
        try {
          event = JSON.parse(frame.data) as A2sEventBase;
        } catch {
          this.noteBrokenFrame();
          continue;
        }
        if (!event || typeof event.key !== "string" || typeof event.kind !== "string") {
          this.noteBrokenFrame();
          continue;
        }
        this.noteUpdatedAt(event);
        await this.onEvent?.(event, { replay });
      }
    }
    throw new Error("SSE ストリームが終了しました");
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
