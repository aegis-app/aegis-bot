// ==========================================
// 🌋 火山レポート形式マップ（1280×720）
// ==========================================
// 📌 火山系（噴火速報 / 噴火警報・予報 / 降灰予報 / 解説情報 /
// 観測報）の通知に添付する地図。火口位置を震源の × 印とは別の
// 三角形マーカー（▲）で示し、概観図にも同じ印を出す。
// 📍 座標の解決順: イベント自身の lat/lon（ハブが付与した場合）
// → 火山マスター（A2S /v1/master/volcanoes、55 火山）の名前
// 解決。どちらも引けなければ null（Embed のみで通知する）。
// 📌 火山マスターの名前は「霧島山（新燃岳）」のような火口限定の
// 表記を含むため、完全一致 → 括弧を落とした山名での一致の順に
// 試す。
import { isoToJstLabel } from "../embeds/common.js";
import { volcanoColor } from "../embeds/volcano.js";
import type { VolcanoEvent } from "../types.js";
import {
  assembleReportMap,
  dateValues,
  dropPanelItemsToFit,
  isValidCoord,
  panelYsFor,
  type ReportPanelItem,
} from "./core.js";

// 📦 A2S /v1/master/volcanoes の形式
export interface VolcanoesMaster {
  volcanoes: { name: string; lat: number; lon: number }[];
}

// 📌 Embed の色（数値）を地図用の #rrggbb へ
function colorHex(n: number): string {
  return `#${n.toString(16).padStart(6, "0")}`;
}

// 🌋 名前の正規化（火口限定の括弧書きを落とす）
function baseVolcanoName(name: string): string {
  return name.replace(/（[^）]*）$/, "").trim();
}

/**
 * 📍 火山の座標を解決する。イベントの座標が優先で、無ければ
 * マスターを名前で引く（完全一致 → 山名一致 → 前方一致）。
 * 解決できなければ null。
 */
export function resolveVolcanoCoord(
  e: Pick<VolcanoEvent, "volcanoName" | "lat" | "lon">,
  volcanoes: VolcanoesMaster["volcanoes"] | null,
): { lat: number; lon: number } | null {
  if (isValidCoord(e.lat, e.lon) && !(e.lat === 0 && e.lon === 0)) {
    return { lat: e.lat as number, lon: e.lon as number };
  }
  const list = (volcanoes ?? []).filter(
    (v) => v && typeof v.name === "string" && isValidCoord(v.lat, v.lon),
  );
  const exact = list.find((v) => v.name === e.volcanoName);
  if (exact) return { lat: exact.lat, lon: exact.lon };
  const base = baseVolcanoName(e.volcanoName ?? "");
  if (base) {
    const byBase = list.find(
      (v) => baseVolcanoName(v.name) === base || v.name.startsWith(base) || base.startsWith(baseVolcanoName(v.name)),
    );
    if (byBase) return { lat: byBase.lat, lon: byBase.lon };
  }
  return null;
}

// 📋 火山レポートのパネル項目
export function volcanoPanelItems(e: VolcanoEvent): ReportPanelItem[] {
  const color = colorHex(volcanoColor(e));
  const items: ReportPanelItem[] = [];
  if (e.level !== null && e.level !== undefined) {
    // 📌 ヒーローは噴火警戒レベルの数字。レベルの名称は次の
    // 項目で示す
    items.push({
      label: "噴火警戒レベル",
      sub: "Alert Level",
      values: [`${e.level}`],
      kind: "big",
      color,
    });
    if (e.levelName) {
      items.push({
        label: "レベル名称",
        sub: "Level Name",
        values: [e.levelName],
        kind: "value",
      });
    }
  } else {
    // 📌 レベルが無い種別（噴火速報など）は種別名をヒーローにする
    items.push({
      label: "種別",
      sub: "Category",
      values: [e.category],
      kind: "grade",
      color,
    });
  }
  items.push({
    label: "火山名",
    sub: "Volcano",
    values: [e.volcanoName],
    kind: "epicenter",
  });
  items.push({
    label: "発表日時",
    sub: "Date",
    values: dateValues(isoToJstLabel(e.reportDatetime)),
    kind: "date",
  });
  const areas = (e.areas ?? []).filter((a) => typeof a === "string" && a !== "");
  if (areas.length > 0) {
    // 📝 注記は先頭2件（都道府県の接頭辞は共通なら落とす）＋残件数
    const prefs = new Set(areas.map((a) => /^(.+?[都道府県])/.exec(a)?.[1] ?? ""));
    const strip = prefs.size === 1 ? [...prefs][0] : "";
    const short = areas.slice(0, 2).map((a) => (strip && a.startsWith(strip) ? a.slice(strip.length) : a));
    const rest = areas.length - short.length;
    items.push({
      label: "対象市町村",
      sub: "Areas",
      values: [`${areas.length}市町村`],
      kind: "value",
      note: short.join("、") + (rest > 0 ? ` ほか${rest}件` : ""),
    });
  }
  if (e.headline) {
    items.push({
      label: "見出し",
      sub: "Headline",
      values: [e.headline],
      kind: "epicenter",
    });
  }
  // 📐 あふれる場合は見出し→対象市町村の順に落とす（ヒーロー・
  // 火山名・発表日時は落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "見出し" || i.label === "対象市町村");
}

/**
 * 🌋 火山レポート形式マップの PNG を生成する。
 * 座標を解決できなければ null。
 */
export async function buildVolcanoMapPng(
  e: VolcanoEvent,
  volcanoes: VolcanoesMaster["volcanoes"] | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const coord = resolveVolcanoCoord(e, volcanoes);
  if (!coord) return null;
  const items = volcanoPanelItems(e);
  return assembleReportMap({
    titleMain: `火山情報（${e.category}）`,
    titleSub: "Volcanic Information",
    issueTime: isoToJstLabel(e.reportDatetime),
    points: [],
    hypo: coord,
    hypoMarker: "triangle",
    hypoLabel: e.volcanoName,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 火山: 気象庁｜A.A.S 編集電文",
    labelMode: "plan",
    now: opts.now,
  });
}
