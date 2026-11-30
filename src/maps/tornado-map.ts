// ==========================================
// 🌪️ 竜巻注意情報レポート形式マップ（1280×720）
// ==========================================
// 📌 対象地域（府県予報区・細分区域名の混在）を EEW 細分区域
// ポリゴンへ解決し、Embed と同じ橙色で塗る。区域名の解決は
// area-fill.ts（実イベント 49 件の対象地域は全件解決できた）。
// 📌 対象地域が1件も解決できなければ null（Embed のみ）。
import { isoToJstLabel } from "../embeds/common.js";
import type { TornadoEvent } from "../types.js";
import { fillSpecForRegions, regionAnchors, resolveAreasRegions } from "./area-fill.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  panelYsFor,
  type ReportPanelItem,
} from "./core.js";
import type { RegionPolygons } from "./region-fill.js";

// 🎨 塗り色（Embed の色 0xe64a19 と同じ）
export const TORNADO_FILL_COLOR = "#e64a19";

// 📋 竜巻レポートのパネル項目
export function tornadoPanelItems(e: TornadoEvent): ReportPanelItem[] {
  const items: ReportPanelItem[] = [
    {
      label: "竜巻注意情報",
      sub: "Tornado Advisory",
      values: ["竜巻注意情報"],
      kind: "grade",
      color: TORNADO_FILL_COLOR,
    },
  ];
  if (e.witnessed) {
    items.push({
      label: "目撃情報",
      sub: "Witnessed",
      values: ["あり"],
      kind: "value",
    });
  }
  items.push({
    label: "発表日時",
    sub: "Date",
    values: dateValues(isoToJstLabel(e.reportDatetime)),
    kind: "date",
  });
  if (e.validUntil) {
    // 📌 期限は1行の値として出す（日付項目の2行形式だと、目撃
    // 情報や対象地域と合わせた際にパネルがあふれやすいため）
    items.push({
      label: "有効期限",
      sub: "Valid Until",
      values: [isoToJstLabel(e.validUntil)],
      kind: "value",
    });
  }
  const areas = (e.areas ?? []).filter((a) => typeof a === "string" && a !== "");
  if (areas.length > 0) {
    items.push({
      label: "対象地域",
      sub: "Areas",
      values: [areas.join("、")],
      kind: "epicenter",
    });
  }
  items.push({
    label: "発表官署",
    sub: "Office",
    values: [e.office],
    kind: "value",
  });
  if (e.headline) {
    items.push({
      label: "見出し",
      sub: "Headline",
      values: [e.headline],
      kind: "epicenter",
    });
  }
  // 📐 あふれる場合は末尾の見出しから落とす（dropPanelItemsToFit
  // は後ろから落とすため、落としやすい項目を後ろに置く）
  return dropPanelItemsToFit(items, (i) => i.label === "見出し" || i.label === "発表官署");
}

/**
 * 🌪️ 竜巻注意情報レポート形式マップの PNG を生成する。
 * 対象地域を解決できなければ null。
 */
export async function buildTornadoMapPng(
  e: TornadoEvent,
  regions: RegionPolygons | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  if (!regions) return null;
  const matched = resolveAreasRegions(regions, e.areas ?? []);
  if (matched.length === 0) return null;
  const items = tornadoPanelItems(e);
  return assembleReportMap({
    titleMain: "竜巻注意情報",
    titleSub: "Tornado Advisory",
    issueTime: isoToJstLabel(e.reportDatetime),
    points: [],
    hypo: null,
    viewCoords: regionAnchors(regions, matched),
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 出典: 気象庁 竜巻注意情報｜A.A.S 編集電文",
    labelMode: "plan",
    regionFill: fillSpecForRegions(regions, matched, TORNADO_FILL_COLOR),
    now: opts.now,
  });
}
