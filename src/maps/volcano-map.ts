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
// 🗾 画角: 従来は震源のみをエンジンへ渡していたため、ビューは
// 最大ズームでもタイル境界への吸着で火山が中心から最大1タイル
// ずれた。台風（位置中心の枠＋吸着なし）と同じ作法にし、対象
// 市町村がある種別（降灰予報・噴火警報・予報など）は市町村の
// 代表点も範囲決めに含め、火山と対象市町村の全てがメイン図に
// 収まる画角にする。市町村は範囲決め専用で、マーカーとしては
// 描かない（対象の列挙はパネルの「対象市町村」が担う）。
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
import { resolveMunicipality, type MunicipalitiesMaster } from "./municipalities.js";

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

// 🗾 対象市町村が無い（または引けない）場合の、火山中心の枠の
// 半幅。台風の枠（緯度 ±3 度・経度 ±3.5 度）よりずっと狭く、
// エンジンの最大ズーム（9）のビューポート（経度幅 約2.64 度・
// 緯度幅 約1.7 度）に対して四隅が余白の内側に収まる大きさに
// してある。この半幅ならエンジンはズーム 9 を選び、吸着なし
// （freeOrigin）と併せて火山がメイン図の中心に来る
export const VOLCANO_POINT_FRAME_HALF_LAT = 0.55;
export const VOLCANO_POINT_FRAME_HALF_LON = 0.65;

// 📍 火山中心の枠の四隅（ビュー決定専用）
export function volcanoPointFrameAnchors(coord: { lat: number; lon: number }): { lat: number; lon: number }[] {
  return [
    { lat: coord.lat - VOLCANO_POINT_FRAME_HALF_LAT, lon: coord.lon - VOLCANO_POINT_FRAME_HALF_LON },
    { lat: coord.lat - VOLCANO_POINT_FRAME_HALF_LAT, lon: coord.lon + VOLCANO_POINT_FRAME_HALF_LON },
    { lat: coord.lat + VOLCANO_POINT_FRAME_HALF_LAT, lon: coord.lon - VOLCANO_POINT_FRAME_HALF_LON },
    { lat: coord.lat + VOLCANO_POINT_FRAME_HALF_LAT, lon: coord.lon + VOLCANO_POINT_FRAME_HALF_LON },
  ];
}

// 📝 対象市町村名（「鹿児島県鹿児島市」の形）を都道府県名と
// 市区町村名へ分ける。分けられなければ null
function splitPrefixedAreaName(area: string): { prefName: string; cityName: string } | null {
  const m = /^(.+?[都道府県])(.+)$/.exec(area.trim());
  if (!m) return null;
  return { prefName: m[1], cityName: m[2] };
}

/**
 * 🗾 火山レポートのビュー決定専用の座標列を返す（純粋関数）。
 * 対象市町村が1件でも市区町村マスターの代表点へ解決できれば
 * 「火山＋解決できた全市町村」を収める画角にし、1件も引けない
 * 場合は火山中心の枠にする。市町村の代表点は描画しない
 * （範囲決め専用。エンジンの viewCoords と同じ扱い）。
 */
export function volcanoViewCoords(
  e: Pick<VolcanoEvent, "areas">,
  coord: { lat: number; lon: number },
  municipalities: MunicipalitiesMaster["municipalities"] | null,
): { lat: number; lon: number }[] {
  const areaPoints: { lat: number; lon: number }[] = [];
  for (const area of e.areas ?? []) {
    if (typeof area !== "string" || area === "") continue;
    const split = splitPrefixedAreaName(area);
    if (!split) continue;
    const entry = resolveMunicipality(municipalities, split);
    if (entry) areaPoints.push({ lat: entry.lat, lon: entry.lon });
  }
  if (areaPoints.length > 0) return [coord, ...areaPoints];
  return volcanoPointFrameAnchors(coord);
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
  // 📌 見出し（headline）はパネルに載せない。文章は Embed
  // （テキスト面）に一本化する（判断記録: 全種別の画像生成の
  // 見直しの判断反映）
  // 📐 あふれる場合は対象市町村を落とす（ヒーロー・火山名・
  // 発表日時は落とさない）
  return dropPanelItemsToFit(items, (i) => i.label === "対象市町村");
}

/**
 * 🌋 火山レポート形式マップの PNG を生成する。
 * 座標を解決できなければ null。
 */
export async function buildVolcanoMapPng(
  e: VolcanoEvent,
  volcanoes: VolcanoesMaster["volcanoes"] | null,
  municipalities: MunicipalitiesMaster["municipalities"] | null = null,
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
    // 🗾 画角は火山（＋対象市町村）へ寄せ、原点は吸着させない。
    // 吸着させると火山が中心から最大1タイルずれる（台風の判断
    // 記録と同じ理由）
    viewCoords: volcanoViewCoords(e, coord, municipalities),
    freeOrigin: true,
    panelItems: items,
    panelYs: panelYsFor(items),
    credit: "地図: 国土地理院 / 火山: 気象庁｜A.A.S 編集電文",
    labelMode: "plan",
    now: opts.now,
  });
}
