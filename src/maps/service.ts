// ==========================================
// 🗾 地図生成サービス
// ==========================================
// 📌 Notifier の MapProvider 実装。種別ごとに必要なマスターを
// 用意し（起動時スナップショット優先、無ければ遅延取得）、
// レポートマップを生成する。
// ⚠️ 地図の失敗で通知自体を止めない方針のため、例外はここで
// 吸収して null を返す。

import type { NotifiableEvent } from "../types.js";
import type { MapProvider, OutgoingAttachment } from "../notify.js";
import {
  buildStationCoordIndex,
  type MasterCache,
  type MasterData,
  type StationRow,
} from "../master.js";
import { buildPrefStationIndex } from "./eew-area-coords.js";
import { buildQuakeMap } from "./quake-map.js";
import { buildEewMap } from "./eew-map.js";
import { buildTsunamiMap } from "./tsunami-map.js";
import { parseCoastline, parseTsunamiZones } from "./tsunami-zones.js";

// ------------------------------------------
// 🗾 地図生成サービス本体
// ------------------------------------------
export class MapService implements MapProvider {
  private readonly cache: MasterCache;
  private readonly master: MasterData;
  private readonly log: (message: string) => void;

  constructor(deps: { cache: MasterCache; master: MasterData; log?: (message: string) => void }) {
    this.cache = deps.cache;
    this.master = deps.master;
    this.log = deps.log ?? (() => undefined);
  }

  // 📍 震度観測点（起動時スナップショット優先、空なら遅延取得）
  private async stations(): Promise<StationRow[]> {
    if (this.master.stations.length > 0) return this.master.stations;
    const body = await this.cache.get<{ stations: StationRow[] }>("stations");
    return Array.isArray(body?.stations) ? body.stations : [];
  }

  // 📍 観測点→都道府県（起動時スナップショット優先、空なら遅延取得）
  private async stationPrefs(): Promise<Record<string, string>> {
    if (Object.keys(this.master.stationPrefs).length > 0) return this.master.stationPrefs;
    const body = await this.cache.get<{ prefs: Record<string, string> }>("station-prefs");
    return body?.prefs ?? {};
  }

  // 🗾 イベントの地図を生成する。対象外・失敗時は null
  async generate(event: NotifiableEvent): Promise<OutgoingAttachment | null> {
    try {
      switch (event.kind) {
        case "quake": {
          const stations = await this.stations();
          if (stations.length === 0) return null;
          const buf = await buildQuakeMap(event, buildStationCoordIndex(stations));
          return buf ? { name: "quake-map.png", data: buf } : null;
        }
        case "eew": {
          const stations = await this.stations();
          if (stations.length === 0) return null;
          const prefs = await this.stationPrefs();
          const buf = await buildEewMap(event, buildPrefStationIndex(stations, prefs));
          return buf ? { name: "eew-map.png", data: buf } : null;
        }
        case "tsunami": {
          const zonesBody = await this.cache.get("tsunami-zones");
          if (!zonesBody) return null;
          const zones = parseTsunamiZones(zonesBody);
          const coastBody = await this.cache.get("coastline");
          const coastline = coastBody ? parseCoastline(coastBody) : null;
          const buf = await buildTsunamiMap(event, zones, coastline);
          return buf ? { name: "tsunami-map.png", data: buf } : null;
        }
        default:
          return null;
      }
    } catch (err) {
      this.log(
        `地図の生成に失敗しました (kind=${event.kind}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }
}
