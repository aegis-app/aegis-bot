// ==========================================
// 📦 マスターデータの取得とキャッシュ
// ==========================================
// 📌 A2S のマスターデータ（GET /v1/master）の扱い。
// 起動時に索引と、地図描画に要る stations / station-prefs を取得する。
// 取得に失敗しても Bot の起動は止めない（地図なしで継続する）。
// MasterCache はデータセット単位の遅延取得キャッシュで、地図生成時
// に必要なものだけを追加で取りに行く。

import type { A2sClient } from "./a2s/client.js";
import type { MasterDatasetInfo } from "./types.js";

// ------------------------------------------
// 📦 データセットの表示名と並び順
// ------------------------------------------
export const MASTER_DATASET_LABELS: Record<string, string> = {
  stations: "震度観測点",
  "station-prefs": "観測点→都道府県",
  "tsunami-stations": "津波観測点",
  "tsunami-zones": "津波予報区",
  coastline: "海岸線",
  "eew-polygons": "EEW細分区域",
  volcanoes: "火山",
  rivers: "河川",
  amedas: "アメダス",
};

export const MASTER_DATASET_ORDER: readonly string[] = [
  "stations",
  "station-prefs",
  "tsunami-stations",
  "tsunami-zones",
  "coastline",
  "eew-polygons",
  "volcanoes",
  "rivers",
  "amedas",
];

// ------------------------------------------
// 📦 起動時に読み込むマスターデータ
// ------------------------------------------
export interface MasterData {
  // 📦 データセットの索引
  index: MasterDatasetInfo[];
  // 📍 震度観測点の一覧
  stations: StationRow[];
  // 📍 観測点名 → 都道府県名
  stationPrefs: Record<string, string>;
  // 🕐 読み込み完了時刻（ISO 8601）。失敗時は null
  loadedAt: string | null;
}

// 📍 震度観測点の1行
export interface StationRow {
  // 📍 観測点コード
  code: string;
  // 📍 観測点名
  name: string;
  // 📍 所在地（住所表記）
  addr: string;
  // 📍 緯度
  lat: number;
  // 📍 経度
  lon: number;
}

// 📌 索引から表示用の件数行を作る
export function masterCountLines(index: MasterDatasetInfo[]): string[] {
  const byName = new Map(index.map((d) => [d.name, d]));
  return MASTER_DATASET_ORDER.map((name) => {
    const info = byName.get(name);
    const label = MASTER_DATASET_LABELS[name] ?? name;
    if (!info || info.count === null) return `${label}: 未取得`;
    return `${label}: ${info.count.toLocaleString("ja-JP")} 件`;
  });
}

// 📍 観測点名 → 座標の索引を作る（住所 addr をキーにする）
export function buildStationCoordIndex(stations: StationRow[]): Map<string, { lat: number; lon: number }> {
  const index = new Map<string, { lat: number; lon: number }>();
  for (const s of stations) {
    if (typeof s.lat === "number" && typeof s.lon === "number" && Number.isFinite(s.lat) && Number.isFinite(s.lon)) {
      index.set(s.addr, { lat: s.lat, lon: s.lon });
    }
  }
  return index;
}

// ------------------------------------------
// 📦 起動時のマスターデータ読み込み
// ------------------------------------------
export async function loadMasterData(
  client: A2sClient,
  log: (message: string) => void = () => undefined,
): Promise<MasterData> {
  const result: MasterData = { index: [], stations: [], stationPrefs: {}, loadedAt: null };
  try {
    result.index = await client.getMasterIndex();
  } catch (err) {
    log(`マスターデータ索引の取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    return result;
  }
  try {
    const body = await client.getMaster<{ stations: StationRow[] }>("stations");
    result.stations = Array.isArray(body.stations) ? body.stations : [];
  } catch (err) {
    log(`震度観測点マスターの取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    const body = await client.getMaster<{ prefs: Record<string, string> }>("station-prefs");
    result.stationPrefs = body.prefs ?? {};
  } catch (err) {
    log(`観測点→都道府県マスターの取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
  }
  result.loadedAt = new Date().toISOString();
  return result;
}

// ------------------------------------------
// 📦 データセット単位の遅延取得キャッシュ
// ------------------------------------------
// 📌 取得失敗はキャッシュしない（次回に再試行できるようにする）。
// 同時取得は1回にまとめる（inflight の共有）。
export class MasterCache {
  private cache = new Map<string, unknown>();
  private inflight = new Map<string, Promise<unknown>>();
  private readonly client: A2sClient;

  constructor(client: A2sClient) {
    this.client = client;
  }

  // 📦 起動時に取得済みのデータをキャッシュへ入れる
  seed(name: string, data: unknown): void {
    this.cache.set(name, data);
  }

  // 📦 データセットを取得する（キャッシュ優先）。失敗時は null
  async get<T>(name: string): Promise<T | null> {
    if (this.cache.has(name)) return this.cache.get(name) as T;
    const existing = this.inflight.get(name);
    if (existing) return existing as Promise<T | null>;
    const promise = (async (): Promise<unknown> => {
      try {
        const data = await this.client.getMaster(name);
        this.cache.set(name, data);
        return data;
      } catch {
        return null;
      } finally {
        this.inflight.delete(name);
      }
    })();
    this.inflight.set(name, promise);
    return promise as Promise<T | null>;
  }
}
