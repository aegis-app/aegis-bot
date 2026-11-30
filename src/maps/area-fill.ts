// ==========================================
// 🗺️ 区域名の解決と塗り指定（警報系の地図用）
// ==========================================
// 📌 気象警報・注意報／竜巻注意情報／記録的短時間大雨情報／
// 線状降水帯／熱中症警戒アラートの対象地域名を、EEW 細分区域
// ポリゴン（eew-polygons、188 区域）のキーへ解決する共有部品。
// 📌 区域名の粒度は種別ごとにばらばらで:
// - 警報の areaName は一次細分区域名（例: 上川地方）。ポリゴンの
//   キーはさらに細かい EEW 細分区域（上川地方北部 等）なので、
//   前方一致・部分一致で束ねる必要がある。実イベント 53 件での
//   実測では完全一致は 4 件のみで、本モジュールの解決では
//   52 件が解決した（残る宮城県「東部」は EEW 区域に東部が無く
//   原理的に解決できない。呼び出し側が都道府県表示へ縮退する）
// - 竜巻等の areas は府県予報区名（都道府県名）・複合名
//   （石狩・空知・後志地方）・細分区域名が混在する
// ⚠️ 名前解決はあいまいさを避けるため、都道府県をまたぐ一致は
// 原則として採用しない（同名の細分区域が複数県にある場合に、
// 関係ない県を塗らないため）。
import { regionPolygonsBbox, type RegionPolygons } from "./region-fill.js";
import type { RegionFillSpec } from "./core.js";

// 📌 都道府県名の表記ゆれ吸収（eew-polygons の pref は「京都」
// のように接尾辞が落ちている場合があるため、県/府/都を落として
// 比較する。北海道の「道」は落とさない）
export function normalizePrefName(pref: string): string {
  return pref.replace(/(県|府|都)$/, "");
}

// 📌 都道府県名の表記バリエーション（原文と接尾辞を落とした形）。
// 「京都」は自体が「都」で終わるため、単純に落とすと比較が壊れる
// （京都→京 ≠ 京都府→京都）。両側のバリエーション集合が交わるか
// で判定する
function prefVariants(pref: string): Set<string> {
  const out = new Set<string>([pref]);
  const stripped = normalizePrefName(pref);
  if (stripped) out.add(stripped);
  return out;
}

// 📌 2つの都道府県名が同じ都道府県を指すか（表記ゆれ込み）
export function prefNamesMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const va = prefVariants(a);
  for (const v of prefVariants(b)) {
    if (va.has(v)) return true;
  }
  return false;
}

// 📦 指定した都道府県に属する区域名の一覧
export function prefRegionNames(regions: RegionPolygons, prefName: string): string[] {
  if (!prefName) return [];
  const out: string[] = [];
  for (const [name, entry] of Object.entries(regions ?? {})) {
    if (entry && prefNamesMatch(entry.pref, prefName)) out.push(name);
  }
  return out;
}

// 📌 名前だけでは細分区域へ分解できない一次細分区域の別名表。
// 伊豆諸島の北/南は気象庁の区域区分で島が決まっている。三重県の
// 「北中部」は一次細分区域（北部＋中部）の合成名
const AREA_NAME_ALIASES: Record<string, string[]> = {
  伊豆諸島北部: ["伊豆大島", "新島", "神津島"],
  伊豆諸島南部: ["三宅島", "八丈島"],
  北中部: ["三重県北部", "三重県中部"],
};

// 📌 警報の一次細分区域が、EEW 細分区域の固定した束に対応する
// 場合の対応表（警報側の解決専用）。キーは一次細分区域名で、
// 値は EEW 区域名の列。採用はイベントの都道府県の候補に含まれる
// ものだけに限るため、複数県の区域を混ぜて書いても他県へは漏れ
// ない（「南部」は長崎・広島・兵庫でだけ束の対応があり、他の県の
// 「南部」は通常の名前一致で先に解決する）。
// - 長崎県「南部」= 南西部＋島原半島（残りの一次細分区域は北部・
//   壱岐・対馬・五島で、いずれも EEW 区域と同名対応が取れている
//   ため、消去法でもこの束になる）
// - 広島県「南部」= 南東部＋南西部（北部は同名対応）
// - 兵庫県「南部」= 南東部＋南西部＋淡路島（北部は同名対応。
//   淡路島は警報の一次細分では南部に属する）
// - 東京都「小笠原諸島」= EEW 区域「小笠原」
const PRIMARY_AREA_UNIONS: Record<string, string[]> = {
  南部: [
    "長崎県南西部",
    "長崎県島原半島",
    "広島県南東部",
    "広島県南西部",
    "兵庫県南東部",
    "兵庫県南西部",
    "兵庫県淡路島",
  ],
  小笠原諸島: ["小笠原"],
};

// 📌 候補区域名の中から、areaName に一致するものを探す。
// 完全一致 → 末尾一致 → 前方一致 → 部分一致の順で、最初に当たった
// 段の結果だけを返す（「地方」を落とした形も試す）。
// 📌 末尾一致は、区域キーが「都道府県名＋区域名」の形（福岡県福岡
// など）のときに、都道府県名を除いた部分が完全一致するものを拾う
// 段。県名と同名の一次細分区域（福岡地方・熊本地方）では、「地方」
// を落とした形（福岡・熊本）が県名の接頭辞でもあるため、前方一致
// が同県の全区域（福岡県北九州・筑豊・筑後まで）に当たって塗り
// すぎていた。完全一致する区域がある場合はそれが正解なので、
// 前方一致より先に末尾一致で確定させる。接頭辞部分が県/府/都/道
// で終わる場合だけを対象とし、細分区域名の途中（上川地方北部 の
// 「北部」など）には当てない
function matchAmong(candidates: string[], areaName: string): string[] {
  const variants = [areaName];
  if (areaName.endsWith("地方")) variants.push(areaName.slice(0, -2));
  for (const v of variants) {
    if (!v) continue;
    const exact = candidates.filter((n) => n === v);
    if (exact.length > 0) return exact;
    const suffix = candidates.filter(
      (n) =>
        n.length > v.length &&
        n.endsWith(v) &&
        /(県|府|都|道)$/.test(n.slice(0, n.length - v.length)),
    );
    if (suffix.length > 0) return suffix;
    const starts = candidates.filter((n) => n.startsWith(v));
    if (starts.length > 0) return starts;
    const contains = candidates.filter((n) => n.includes(v));
    if (contains.length > 0) return contains;
  }
  return [];
}

/**
 * 📌 警報の一次細分区域名を、同じ都道府県内の EEW 細分区域へ
 * 解決する。解決できなければ空配列（呼び出し側が都道府県表示
 * へ縮退する）。
 * 📌 解決の段は 名前一致 → 別名表 → 一次細分区域の束の対応表 →
 * 「・」複合名の分解 → 単一候補 の順。複合名（種子島・屋久島地方、
 * 壱岐・対馬）は EEW 区域が島ごとに分かれているため、各部を候補
 * へ照合して束ねる（全部の部が引けた場合だけ採用する）。単一候補
 * は、都道府県内の EEW 区域が1つしか無い場合（現行マスターでは
 * 奈良県だけが該当し、EEW の区域粒度自体が都道府県全体）に、その
 * 区域を当てる。
 */
export function matchSubdivisions(
  regions: RegionPolygons,
  prefName: string,
  areaName: string,
): string[] {
  if (!regions || !areaName) return [];
  const candidates = prefRegionNames(regions, prefName);
  const hit = matchAmong(candidates, areaName);
  if (hit.length > 0) return hit;
  const alias = AREA_NAME_ALIASES[areaName];
  if (alias) {
    const viaAlias = alias.filter((n) => candidates.includes(n));
    if (viaAlias.length > 0) return viaAlias;
  }
  const union = PRIMARY_AREA_UNIONS[areaName];
  if (union) {
    const viaUnion = union.filter((n) => candidates.includes(n));
    if (viaUnion.length > 0) return viaUnion;
  }
  // 📌 「・」複合名: 末尾の「地方」を落としてから各部を解決し、
  // 全ての部が引けた場合だけ束ねて採用する
  const base = areaName.endsWith("地方") ? areaName.slice(0, -2) : areaName;
  if (base.includes("・")) {
    const out: string[] = [];
    let allHit = true;
    for (const part of base.split("・")) {
      const partHit = matchAmong(candidates, part);
      if (partHit.length === 0) {
        allHit = false;
        break;
      }
      out.push(...partHit);
    }
    if (allHit && out.length > 0) return [...new Set(out)];
  }
  // 📌 都道府県内の EEW 区域が1つだけなら、それが区域粒度そのもの
  if (candidates.length === 1) return [...candidates];
  return [];
}

/**
 * 📌 都道府県の指定が無い対象地域名（竜巻・大雨系の areas）を
 * EEW 細分区域へ解決する。
 * - 都道府県名そのもの → その都道府県の全区域
 * - 「A・B・C地方」の複合名 → 各部を細分区域として解決して束ねる
 * - 細分区域名 → 一致する区域。ただし都道府県をまたぐ一致は
 *   あいまいなので採用しない（単一の都道府県に収まる場合のみ）
 * - 末尾の「（…）」注記（例: 鹿児島県（奄美地方除く））は落とす。
 *   除外の内訳までは再現できない（DESIGN.md の判断記録）
 */
export function resolveAreaRegions(regions: RegionPolygons, areaName: string): string[] {
  if (!regions || !areaName) return [];
  const cleaned = areaName.replace(/（[^）]*）$/, "").trim();
  if (!cleaned) return [];
  // 📌 都道府県名そのもの。prefRegionNames は接尾辞を落として
  // 比較するため、「京都」のような短い名前でも当たってしまう。
  // 都道府県名として採用するのは、元の表記が都道府県名らしい
  // 場合（県/府/都/道で終わる）だけにする
  if (/(県|府|都|道)$/.test(cleaned)) {
    const prefHit = prefRegionNames(regions, cleaned);
    if (prefHit.length > 0) return prefHit;
  }
  // 📌 複合名（石狩・空知・後志地方 など）
  if (cleaned.includes("・")) {
    const out: string[] = [];
    for (const part of cleaned.split("・")) {
      const p = part.endsWith("地方") ? part.slice(0, -2) : part;
      out.push(...matchSinglePref(regions, p));
    }
    return [...new Set(out)];
  }
  const alias = AREA_NAME_ALIASES[cleaned];
  if (alias) return alias.filter((n) => n in regions);
  return matchSinglePref(regions, cleaned);
}

// 📌 細分区域名を全区域から探し、一致が単一の都道府県に収まる
// 場合だけ採用する
function matchSinglePref(regions: RegionPolygons, areaName: string): string[] {
  const all = Object.keys(regions);
  const hit = matchAmong(all, areaName);
  if (hit.length === 0) return [];
  const prefs = new Set(hit.map((n) => normalizePrefName(regions[n]?.pref ?? "")));
  return prefs.size === 1 ? hit : [];
}

// 📌 複数の対象地域名をまとめて解決する（重複は除く）
export function resolveAreasRegions(regions: RegionPolygons, areaNames: string[]): string[] {
  const out = new Set<string>();
  for (const name of areaNames ?? []) {
    for (const r of resolveAreaRegions(regions, name)) out.add(r);
  }
  return [...out];
}

/**
 * 🎨 区域名の列を単色で塗る指定を作る。震度色の仕組みを流用する
 * ため scaleByName には仮の震度を入れ、実際の色は colorByName で
 * 上書きする。塗る区域が無ければ null。
 */
export function fillSpecForRegions(
  regions: RegionPolygons,
  names: string[],
  color: string,
): RegionFillSpec | null {
  const valid = (names ?? []).filter((n) => regions && n in regions);
  if (valid.length === 0) return null;
  return {
    regions,
    scaleByName: new Map(valid.map((n) => [n, 10] as const)),
    colorByName: new Map(valid.map((n) => [n, color] as const)),
  };
}

/**
 * 📍 区域名の列の外接矩形の四隅を返す（ビュー決定専用の座標。
 * assembleReportMap の viewCoords へ渡し、塗る範囲へメイン図を
 * 寄せるために使う）。区域が無ければ空配列。
 */
export function regionAnchors(
  regions: RegionPolygons,
  names: string[],
): { lat: number; lon: number }[] {
  let lonMin = Infinity;
  let lonMax = -Infinity;
  let latMin = Infinity;
  let latMax = -Infinity;
  for (const name of names ?? []) {
    const entry = regions?.[name];
    if (!entry) continue;
    const bbox = regionPolygonsBbox(entry.polygons);
    if (!bbox) continue;
    lonMin = Math.min(lonMin, bbox.lonMin);
    lonMax = Math.max(lonMax, bbox.lonMax);
    latMin = Math.min(latMin, bbox.latMin);
    latMax = Math.max(latMax, bbox.latMax);
  }
  if (!Number.isFinite(lonMin)) return [];
  return [
    { lat: latMin, lon: lonMin },
    { lat: latMin, lon: lonMax },
    { lat: latMax, lon: lonMin },
    { lat: latMax, lon: lonMax },
  ];
}
