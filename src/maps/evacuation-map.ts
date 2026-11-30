// ==========================================
// 🏠 避難情報レポート形式マップ（1280×720）
// ==========================================
// 📌 対象市区町村を市区町村マスター（A2S /v1/master/
// municipalities、代表点）で引き、都道府県全体の画角に対象
// 市区町村のマーカーを最大警戒レベルの色で置く。色は Embed
// （evacuationColor）と完全に揃える: L3 赤 / L4 紫 / L5 黒 /
// レベル不明はオレンジ / 解除は灰色。
// 📍 解決は市区町村コード（埼玉県のみ JIS 5桁を持つ）→
// 都道府県つきの名前一致の順。どちらも引けなければ null
// （Embed のみ）。
// 📌 出典は Embed と同じく由来で出し分ける: 公式ポータル由来
// は「都道府県防災ポータル」、非公式フォールバック（Yahoo!
// 天気・災害）由来は媒体名をクレジットに明記する。
import { evacuationColor, evacuationLevelLabel } from "../embeds/evacuation.js";
import type { EvacuationEvent } from "../types.js";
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
import { colorHex } from "./river-map.js";

// 📝 地図クレジット（由来で出し分ける。Embed の出典ラベルと
// 同じ規則）
export function evacuationMapCredit(e: Pick<EvacuationEvent, "official">): string {
  return e.official
    ? "地図: 国土地理院 / 出典: 都道府県防災ポータル｜A.A.S 編集電文"
    : "地図: 国土地理院 / 出典: Yahoo!天気・災害｜A.A.S 編集電文";
}

// 📋 避難情報レポートのパネル項目
export function evacuationPanelItems(e: EvacuationEvent): ReportPanelItem[] {
  const lifted = e.status === "lifted";
  const items: ReportPanelItem[] = [];
  if (lifted) {
    items.push({
      label: "警戒レベル",
      sub: "Alert Level",
      values: ["解除"],
      kind: "grade",
      color: colorHex(evacuationColor(e)),
    });
  } else if (e.maxLevel !== null && e.maxLevel !== undefined) {
    items.push({
      label: "警戒レベル",
      sub: "Alert Level",
      values: [evacuationLevelLabel(e.maxLevel)],
      kind: "grade",
      color: colorHex(evacuationColor(e)),
    });
  } else {
    items.push({
      label: "警戒レベル",
      sub: "Alert Level",
      values: ["発令中"],
      kind: "grade",
      color: colorHex(evacuationColor(e)),
    });
  }
  items.push({
    label: "対象市区町村",
    sub: "Municipality",
    values: [`${e.prefName}${e.cityName}`],
    kind: "epicenter",
  });
  const announced = e.announcedAt ?? (e.time || null);
  if (announced) {
    items.push({
      label: "発表",
      sub: "Announced",
      values: dateValues(announced),
      kind: "date",
    });
  }
  const districts = (e.districts ?? []).filter((d) => d && typeof d.name === "string" && d.name !== "");
  if (districts.length > 0) {
    const first = districts.slice(0, 3).map((d) => d.name);
    const rest = districts.length - first.length;
    items.push({
      label: "対象地区",
      sub: "Districts",
      values: [`${districts.length}地区`],
      kind: "value",
      note: first.join("、") + (rest > 0 ? ` ほか${rest}地区` : ""),
    });
  }
  const people: string[] = [];
  if (e.totalHouseholds !== null && e.totalHouseholds !== undefined) {
    people.push(`${e.totalHouseholds.toLocaleString("ja-JP")}世帯`);
  }
  if (e.totalPeople !== null && e.totalPeople !== undefined) {
    people.push(`${e.totalPeople.toLocaleString("ja-JP")}人`);
  }
  if (people.length > 0) {
    items.push({
      label: "対象世帯数・人数",
      sub: "Households / People",
      values: [people.join(" / ")],
      kind: "value",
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
  // 📐 あふれる場合は見出し→対象世帯数・人数の順に落とす
  // （ヒーロー・対象市区町村・発表は落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "見出し" || i.label === "対象世帯数・人数");
}

/**
 * 🏠 避難情報レポート形式マップの PNG を生成する。
 * 市区町村を特定できなければ null。
 */
export async function buildEvacuationMapPng(
  e: EvacuationEvent,
  master: MunicipalitiesMaster["municipalities"] | null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const entry = resolveMunicipality(master, {
    cityCode: e.cityCode || null,
    prefCode: e.prefCode || null,
    prefName: e.prefName,
    cityName: e.cityName,
  });
  if (!entry) return null;
  const points: MapPoint[] = [
    {
      name: entry.name,
      lat: entry.lat,
      lon: entry.lon,
      rank: 100,
      radius: 12,
      color: colorHex(evacuationColor(e)),
      markerLabel: "",
      darkLabel: false,
    },
  ];
  const items = evacuationPanelItems(e);
  return assembleReportMap({
    titleMain: e.status === "lifted" ? "避難情報（解除）" : "避難情報",
    titleSub: "Evacuation Information",
    issueTime: e.announcedAt ?? e.time ?? "",
    points,
    hypo: null,
    viewCoords: prefectureAnchors(master, e.prefCode || entry.prefCode),
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: evacuationMapCredit(e),
    labelMode: "plan",
    now: opts.now,
  });
}
