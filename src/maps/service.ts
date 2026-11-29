// ==========================================
// 📡 地図生成サービス（MapProvider の実装）
// ==========================================
// 📌 通知の種類に応じてレポート形式マップを生成する。
// 座標リソースは A2S のマスターデータから取る:
// - 起動時に読み込んだ stations / station-prefs はメモリ上の
//   索引を再利用し、未取得なら MasterCache 経由で遅延取得する
// - tsunami-zones / coastline は MasterCache 経由で遅延取得する
// ⚠️ 生成に失敗しても通知自体は止めない（null を返し、
// 呼び出し側は地図なしで通知する）。
import { buildStationCoordIndex, type MasterCache, type MasterData } from "../master.js";
import type { OutgoingAttachment, MapProvider } from "../notify.js";
import type { EewEvent, NotifiableEvent, QuakeEvent, TsunamiEvent } from "../types.js";
import { buildPrefStationIndex, type PrefStationIndex } from "./eew-area-coords.js";
import { buildEewMapPng } from "./eew-map.js";
import { buildQuakeMapPng, type StationCoordIndex } from "./quake-map.js";
import type { EewPolygonsMaster, RegionPolygons } from "./region-fill.js";
import { buildTsunamiMapPng } from "./tsunami-map.js";
import type { CoastlineMaster, TsunamiZonesMaster } from "./tsunami-zones.js";
import type { LogFn } from "../log.js";

// 📡 地図生成サービス
export class MapService implements MapProvider {
  private readonly masterCache: MasterCache;
  private readonly getStartupMaster: () => MasterData;
  private readonly log: LogFn;
  private coordIndex: StationCoordIndex | null = null;
  private prefIndex: PrefStationIndex | null = null;

  constructor(masterCache: MasterCache, getStartupMaster: () => MasterData, log: LogFn = () => {}) {
    this.masterCache = masterCache;
    this.getStartupMaster = getStartupMaster;
    this.log = log;
  }

  // 📦 震度観測点の座標索引と都道府県索引を用意する
  private async stationSets(): Promise<{ coordIndex: StationCoordIndex; prefIndex: PrefStationIndex } | null> {
    if (this.coordIndex && this.prefIndex) {
      return { coordIndex: this.coordIndex, prefIndex: this.prefIndex };
    }
    const startup = this.getStartupMaster();
    if (startup.stations.length > 0) {
      this.coordIndex = buildStationCoordIndex(startup.stations);
      this.prefIndex = buildPrefStationIndex(startup.stations, startup.stationPrefs);
      return { coordIndex: this.coordIndex, prefIndex: this.prefIndex };
    }
    // 📥 起動時に未取得なら MasterCache 経由で遅延取得する
    const [stationsData, prefsData] = await Promise.all([
      this.masterCache.get("stations"),
      this.masterCache.get("station-prefs"),
    ]);
    const stations = (stationsData as { stations?: MasterData["stations"] } | null)?.stations ?? [];
    const prefs = (prefsData as { prefs?: Record<string, string> } | null)?.prefs ?? {};
    if (stations.length === 0) return null;
    this.coordIndex = buildStationCoordIndex(stations);
    this.prefIndex = buildPrefStationIndex(stations, prefs);
    return { coordIndex: this.coordIndex, prefIndex: this.prefIndex };
  }

  // 🗺️ 細分区域ポリゴン（eew-polygons）を用意する。形が不正な
  // 区域は落とし、使える区域が無ければ null（塗りなしで描く）
  private async regionPolygons(): Promise<RegionPolygons | null> {
    const data = (await this.masterCache.get("eew-polygons")) as EewPolygonsMaster | null;
    const regions = data?.regions;
    if (!regions || typeof regions !== "object") return null;
    const valid: Record<string, EewPolygonsMaster["regions"][string]> = {};
    for (const [name, entry] of Object.entries(regions)) {
      if (entry && Array.isArray(entry.polygons) && entry.polygons.length > 0) {
        valid[name] = entry;
      }
    }
    return Object.keys(valid).length > 0 ? valid : null;
  }

  async generate(event: NotifiableEvent): Promise<OutgoingAttachment | null> {
    try {
      if (event.kind === "quake") {
        const sets = await this.stationSets();
        if (!sets) return null;
        const regions = await this.regionPolygons();
        const png = await buildQuakeMapPng(event as QuakeEvent, sets.coordIndex, {}, regions);
        return png ? { name: "quake-map.png", data: png } : null;
      }
      if (event.kind === "eew") {
        const sets = await this.stationSets();
        if (!sets) return null;
        const regions = await this.regionPolygons();
        const png = await buildEewMapPng(event as EewEvent, sets.prefIndex, {}, regions);
        return png ? { name: "eew-map.png", data: png } : null;
      }
      if (event.kind === "tsunami") {
        const zonesData = (await this.masterCache.get("tsunami-zones")) as TsunamiZonesMaster | null;
        if (!zonesData?.zones) return null;
        const coastlineData = (await this.masterCache.get("coastline")) as CoastlineMaster | null;
        const png = await buildTsunamiMapPng(
          event as TsunamiEvent,
          zonesData.zones,
          coastlineData?.zones ?? null,
        );
        return png ? { name: "tsunami-map.png", data: png } : null;
      }
      return null;
    } catch (err) {
      this.log(`地図の生成に失敗しました (kind=${event.kind}): ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}
