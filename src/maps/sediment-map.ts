// ==========================================
// 🏔️ 土砂災害警戒情報レポート形式マップ（1280×720）
// ==========================================
// 📌 対象市町村を市区町村マスター（A2S /v1/master/municipalities、
// 代表点）で引き、都道府県全体の画角に対象市町村のマーカーを
// 警戒色で置く。市区町村ポリゴンはマスターに無いため、塗りで
// はなく代表点マーカーで示す（分かったふりをしない）。
// 📍 解決の優先順位は市町村コード（気象庁の7桁コードの先頭
// 5桁 = JIS コード）→ 都道府県つきの名前一致。どちらも引け
// なければ null（Embed のみ）。
// 📌 解除は警報の解除と同じく淡色にする（どの市町村の解除か
// が情報価値になる）。
import { isoToJstLabel } from "../embeds/common.js";
import type { SedimentEvent } from "../types.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  panelYsFor,
  type MapPoint,
  type ReportPanelItem,
} from "./core.js";
import {
  prefectureAnchors,
  resolveMunicipality,
  type MunicipalitiesMaster,
} from "./municipalities.js";

// 🎨 警戒色（Embed の buildSedimentEmbed と同じ）と解除の淡色
export const SEDIMENT_COLOR = "#d32f2f";
export const SEDIMENT_RELEASED_COLOR = "#90a4ae";

// 📋 土砂災害レポートのパネル項目
export function sedimentPanelItems(e: SedimentEvent): ReportPanelItem[] {
  const items: ReportPanelItem[] = [];
  // 📌 ヒーローは種別名そのもの（解除は警報と同じく「解除」を
  // 淡色の帯で示し、種別はタイトル側で示す）
  items.push({
    label: "種別",
    sub: "Category",
    values: [e.released ? "解除" : "土砂災害警戒情報"],
    kind: "grade",
    color: e.released ? SEDIMENT_RELEASED_COLOR : SEDIMENT_COLOR,
  });
  items.push({
    label: "対象市町村",
    sub: "Municipality",
    values: [`${e.prefName} ${e.cityName}`],
    kind: "epicenter",
  });
  items.push({
    label: "発表日時",
    sub: "Date",
    values: dateValues(isoToJstLabel(e.reportDatetime)),
    kind: "date",
  });
  if (e.headline) {
    items.push({
      label: "見出し",
      sub: "Headline",
      values: [e.headline],
      kind: "epicenter",
    });
  }
  // 📐 あふれる場合は見出しを落とす（ヒーロー・対象・日時は
  // 落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "見出し");
}

/**
 * 🏔️ 土砂災害警戒情報レポート形式マップの PNG を生成する。
 * 市町村を特定できなければ null。
 */
export async function buildSedimentMapPng(
  e: SedimentEvent,
  master: MunicipalitiesMaster["municipalities"] | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const entry = resolveMunicipality(master, {
    cityCode: e.cityCode,
    prefName: e.prefName,
    cityName: e.cityName,
  });
  if (!entry) return null;
  const color = e.released ? SEDIMENT_RELEASED_COLOR : SEDIMENT_COLOR;
  const points: MapPoint[] = [
    {
      name: entry.name,
      lat: entry.lat,
      lon: entry.lon,
      rank: 100,
      radius: 12,
      color,
      markerLabel: "",
      darkLabel: false,
    },
  ];
  const items = sedimentPanelItems(e);
  return assembleReportMap({
    titleMain: e.released ? "土砂災害警戒情報（解除）" : "土砂災害警戒情報",
    titleSub: "Sediment Disaster Alert",
    issueTime: isoToJstLabel(e.reportDatetime),
    points,
    hypo: null,
    viewCoords: prefectureAnchors(master, entry.prefCode),
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 気象庁 土砂災害警戒情報｜A.A.S 編集電文",
    labelMode: "plan",
    now: opts.now,
  });
}
