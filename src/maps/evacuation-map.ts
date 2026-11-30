// ==========================================
// 🏠 避難情報レポート形式マップ（1280×720）
// ==========================================
// 📌 対象市区町村を市区町村マスター（A2S /v1/master/
// municipalities、代表点）で引き、対象市区町村へ寄せた画角に
// マーカーを最大警戒レベルの色で置く。色は Embed
// （evacuationColor）と完全に揃える: L3 赤 / L4 紫 / L5 黒 /
// レベル不明はオレンジ / 解除は灰色。
// 🗺️ 市区町村ポリゴン（A2S /v1/master/municipality-polygons、
// 国土数値情報 N03-2024 由来）が引ける場合は、その境界も同じ
// 色で塗り、画角も塗りの範囲へ寄せる。旧仕様は「ポリゴンが
// マスターに無いため代表点マーカーで示す（分かったふりをし
// ない）」だったが、実ポリゴンが用意できたことで誠実さの条
// 件を満たしたため塗りへ置き換える。引けない市区町村は従来
// どおりマーカーのみ。地区（districts）単位の形状データは
// どこにも無いため、地区の描画は引き続き行わない。
// 📐 画角は当初、都道府県全体へ寄せていたが、対象が小さく
// 見えるため市区町村へ寄せる形へ改めた（判断記録: 全種別の
// 画像生成の見直しの判断反映）。都道府県・全国との位置関係は
// 全国概観図（マーカーの点が出る）が担う。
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
import { fillSpecForRegions } from "./area-fill.js";
import {
  MUNICIPALITY_POLYGON_CREDIT_SUFFIX,
  resolveMunicipalityFill,
  type MunicipalityPolygonsMaster,
} from "./municipality-polygons.js";
import { resolveMunicipality, type MunicipalitiesMaster } from "./municipalities.js";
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
  // 📌 見出し（headline）はパネルに載せない。見出しの全文は
  // Embed の「発表」項目に載る（判断記録: 全種別の画像生成の
  // 見直しの判断反映）
  // 📐 あふれる場合は対象世帯数・人数を落とす（ヒーロー・
  // 対象市区町村・発表は落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "対象世帯数・人数");
}

/**
 * 🏠 避難情報レポート形式マップの PNG を生成する。
 * 市区町村を特定できなければ null。市区町村ポリゴンが引ければ
 * 境界を警戒レベルの色で塗り、引けなければ代表点マーカーのみ。
 */
export async function buildEvacuationMapPng(
  e: EvacuationEvent,
  master: MunicipalitiesMaster["municipalities"] | null,
  polygons: MunicipalityPolygonsMaster["municipalities"] | null = null,
  opts: { now?: Date } = {},
): Promise<Buffer | null> {
  const entry = resolveMunicipality(master, {
    cityCode: e.cityCode || null,
    prefCode: e.prefCode || null,
    prefName: e.prefName,
    cityName: e.cityName,
  });
  if (!entry) return null;
  const color = colorHex(evacuationColor(e));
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
  // 🗺️ 市区町村ポリゴンが引ければ境界を塗り、画角も塗りの
  // 範囲へ寄せる（引けなければ従来どおり市区町村へ寄せた画角
  // ＋代表点マーカー）
  const fill = resolveMunicipalityFill(polygons, entry);
  const regionFill = fill
    ? fillSpecForRegions(fill.regions, [fill.key], color, MUNICIPALITY_POLYGON_CREDIT_SUFFIX)
    : null;
  const items = evacuationPanelItems(e);
  return assembleReportMap({
    titleMain: e.status === "lifted" ? "避難情報（解除）" : "避難情報",
    titleSub: "Evacuation Information",
    issueTime: e.announcedAt ?? e.time ?? "",
    points,
    hypo: null,
    viewCoords: fill?.anchors,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: evacuationMapCredit(e),
    labelMode: "plan",
    regionFill,
    now: opts.now,
  });
}
