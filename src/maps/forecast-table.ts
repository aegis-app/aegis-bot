// ==========================================
// 天気予報くらべの表画像（1280 × 可変高）
// ==========================================
// /forecast の Embed と同じ比較データ（forecast.ts の
// CapitalForecast）を、レポート形式の図と同じ作法で表の画像に
// 描く。データ取得は Embed 側と共有で、ここでは二度引かない。
// 行は情報源（気象庁（公式）/ ECMWF / GFS / 気象庁モデル）、
// 列は今日・明日の2日分。各セルは天気・最低/最高気温・降水確率
// を示し、気象庁の天気は公式文をそのまま載せる。降水確率を
// 公開していない気象庁モデルは「降水確率 ―」、取得に失敗した
// 情報源の行は「取得できませんでした」と明示する（他源の値で
// 埋めない）。出典と取得時刻は Embed のフッターと同一文面を
// 下端のクレジット帯に置く。
import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import {
  FORECAST_MODEL_IDS,
  FORECAST_MODEL_LABELS,
  WMO_WEATHER,
  type CapitalForecast,
  type JmaForecastDay,
  type ModelForecastDay,
} from "../forecast.js";
import {
  dayFieldName,
  forecastFooterText,
  popLabel,
  tempRangeLabel,
} from "../embeds/forecast.js";
import { ACCENT, FONT, creditBandRect, wrapText } from "./core.js";

// ------------------------------------------
// 寸法とレイアウト定数
// ------------------------------------------
// 幅はレポート形式マップと同じ 1280。高さは表の行数から決まる
export const FORECAST_TABLE_W = 1280;
const MARGIN_X = 32;
const LABEL_COL_W = 216;
const DAY_COL_W = (FORECAST_TABLE_W - MARGIN_X * 2 - LABEL_COL_W) / 2;
const TABLE_TOP = 108;
const HEADER_H = 46;
const CELL_PAD_X = 14;
const ROW_PAD_Y = 13;
const WEATHER_FONT_PX = 20;
const WEATHER_LINE_H = 27;
const STATS_FONT_PX = 17;
const STATS_LINE_H = 24;
const STATS_GAP = 6;
// 表の下端とクレジット帯の間の余白
const FOOTER_GAP = 10;

// 添付ファイル名（Embed の attachment:// 参照と対にする）
export const FORECAST_TABLE_FILENAME = "forecast-table.png";

// ------------------------------------------
// 色（レポート形式マップのパネルと共通の色味）
// ------------------------------------------
export const FORECAST_TABLE_BG = "#0d2138";
const HEADER_BG = "#1b3a5c";
const ROW_ALT_BG = "rgba(255,255,255,0.04)";
const GRID_LINE = "rgba(255,255,255,0.22)";
const TEXT_COLOR = "#ffffff";
const STATS_COLOR = "#dfe9f5";
const SUB_COLOR = "#9fb4c8";
// クレジット帯の下地（core.ts のヘッダー／クレジットパネルと
// 同じ半透明の濃色）
const BAND_BG = "rgba(4,10,16,0.62)";

// ------------------------------------------
// レイアウト（純粋計算。ctx は文字の実測だけに使う）
// ------------------------------------------
export interface ForecastTableCell {
  // 天気の表示行（セル幅で折り返し済み。取得失敗時は
  // ["取得できませんでした"] の1行だけ）
  weatherLines: string[];
  // 気温と降水確率の行（例: "14°/14° / 降水確率 60%"）。
  // 取得失敗時は null
  stats: string | null;
  // この情報源が取得できなかったか
  failed: boolean;
}

export interface ForecastTableRow {
  // 情報源の表示名
  label: string;
  // 今日・明日のセル
  cells: [ForecastTableCell, ForecastTableCell];
  // 行の上端 Y
  y: number;
  // 行の高さ
  h: number;
}

export interface ForecastTableLayout {
  width: number;
  height: number;
  title: string;
  subLine: string;
  headerLabels: [string, string, string];
  headerY: number;
  headerH: number;
  rows: ForecastTableRow[];
  footer: string;
}

function failedCell(): ForecastTableCell {
  return { weatherLines: ["取得できませんでした"], stats: null, failed: true };
}

function cellHeight(cell: ForecastTableCell): number {
  const weatherH = cell.weatherLines.length * WEATHER_LINE_H;
  return weatherH + (cell.stats !== null ? STATS_GAP + STATS_LINE_H : 0);
}

function jmaCell(ctx: SKRSContext2D, day: JmaForecastDay | null): ForecastTableCell {
  if (!day) return failedCell();
  ctx.font = `bold ${WEATHER_FONT_PX}px ${FONT}`;
  return {
    weatherLines: wrapText(ctx, day.weather ?? "―", DAY_COL_W - CELL_PAD_X * 2, 3),
    stats: `${tempRangeLabel(day.tMin, day.tMax)} / ${popLabel(day.popMax)}`,
    failed: false,
  };
}

function modelCell(ctx: SKRSContext2D, day: ModelForecastDay | null): ForecastTableCell {
  if (!day) return failedCell();
  ctx.font = `bold ${WEATHER_FONT_PX}px ${FONT}`;
  const weather = day.code !== null ? (WMO_WEATHER[day.code] ?? "―") : "―";
  return {
    weatherLines: wrapText(ctx, weather, DAY_COL_W - CELL_PAD_X * 2, 3),
    stats: `${tempRangeLabel(day.tMin, day.tMax)} / ${popLabel(day.popMax)}`,
    failed: false,
  };
}

/**
 * 表のレイアウトを計算する。タイトル・見出し・全セルの文字列と
 * 行の配置をここで確定させ、描画側はそれをなぞるだけにする
 * （テストはこの層でセル文字列と寸法を固定する）。
 */
export function forecastTableLayout(
  ctx: SKRSContext2D,
  fc: CapitalForecast,
): ForecastTableLayout {
  const rows: ForecastTableRow[] = [];
  let y = TABLE_TOP + HEADER_H;
  const push = (label: string, cells: [ForecastTableCell, ForecastTableCell]): void => {
    const h = Math.max(cellHeight(cells[0]), cellHeight(cells[1])) + ROW_PAD_Y * 2;
    rows.push({ label, cells, y, h });
    y += h;
  };
  push("気象庁（公式）", [
    jmaCell(ctx, fc.jma ? fc.jma[0] : null),
    jmaCell(ctx, fc.jma ? fc.jma[1] : null),
  ]);
  for (const model of FORECAST_MODEL_IDS) {
    const days = fc.models[model];
    push(FORECAST_MODEL_LABELS[model], [
      modelCell(ctx, days ? days[0] : null),
      modelCell(ctx, days ? days[1] : null),
    ]);
  }
  // クレジット帯の高さは core のメインクレジット帯と揃える
  const bandH = creditBandRect(FORECAST_TABLE_W, 0).h;
  return {
    width: FORECAST_TABLE_W,
    height: y + FOOTER_GAP + bandH,
    title: `天気予報くらべ（${fc.capital.city}）`,
    subLine: `${dayFieldName(0, fc.dates[0])} ・ ${dayFieldName(1, fc.dates[1])}　気温は最低/最高、降水確率はその日の最大値です。`,
    headerLabels: ["情報源", dayFieldName(0, fc.dates[0]), dayFieldName(1, fc.dates[1])],
    headerY: TABLE_TOP,
    headerH: HEADER_H,
    rows,
    footer: forecastFooterText(fc),
  };
}

// ------------------------------------------
// 描画
// ------------------------------------------
/**
 * 比較予報を表の PNG に描く。失敗時は例外を投げる（呼び出し側の
 * コマンドハンドラが Embed のみでの応答へ落とす）。
 */
export function buildForecastTablePng(fc: CapitalForecast): Buffer {
  const scratch = createCanvas(FORECAST_TABLE_W, 8);
  const layout = forecastTableLayout(scratch.getContext("2d"), fc);
  const canvas = createCanvas(layout.width, layout.height);
  const ctx = canvas.getContext("2d");
  const tableX = MARGIN_X;
  const tableW = LABEL_COL_W + DAY_COL_W * 2;

  ctx.fillStyle = FORECAST_TABLE_BG;
  ctx.fillRect(0, 0, layout.width, layout.height);
  // 左端のアクセント帯（右パネルと同じ作法）
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, 0, 4, layout.height);

  // タイトルと対象日
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = TEXT_COLOR;
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText(layout.title, MARGIN_X, 56);
  ctx.fillStyle = SUB_COLOR;
  ctx.font = `15px ${FONT}`;
  ctx.fillText(layout.subLine, MARGIN_X, 86);

  // 見出し行
  ctx.fillStyle = HEADER_BG;
  ctx.fillRect(tableX, layout.headerY, tableW, layout.headerH);
  ctx.fillStyle = TEXT_COLOR;
  ctx.font = `bold 18px ${FONT}`;
  ctx.textBaseline = "middle";
  const headerMidY = layout.headerY + layout.headerH / 2 + 1;
  ctx.fillText(layout.headerLabels[0], tableX + CELL_PAD_X, headerMidY);
  for (let d = 0; d < 2; d++) {
    ctx.fillText(
      layout.headerLabels[d + 1],
      tableX + LABEL_COL_W + d * DAY_COL_W + CELL_PAD_X,
      headerMidY,
    );
  }
  ctx.textBaseline = "alphabetic";

  // データ行
  layout.rows.forEach((row, i) => {
    if (i % 2 === 1) {
      ctx.fillStyle = ROW_ALT_BG;
      ctx.fillRect(tableX, row.y, tableW, row.h);
    }
    ctx.fillStyle = TEXT_COLOR;
    ctx.font = `bold ${WEATHER_FONT_PX}px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillText(row.label, tableX + CELL_PAD_X, row.y + row.h / 2 + 1);
    ctx.textBaseline = "alphabetic";
    row.cells.forEach((cell, d) => {
      const cellX = tableX + LABEL_COL_W + d * DAY_COL_W + CELL_PAD_X;
      const contentTop = row.y + ROW_PAD_Y;
      ctx.font = `bold ${WEATHER_FONT_PX}px ${FONT}`;
      ctx.fillStyle = cell.failed ? SUB_COLOR : TEXT_COLOR;
      cell.weatherLines.forEach((line, li) => {
        ctx.fillText(line, cellX, contentTop + WEATHER_FONT_PX + li * WEATHER_LINE_H);
      });
      if (cell.stats !== null) {
        ctx.font = `${STATS_FONT_PX}px ${FONT}`;
        ctx.fillStyle = STATS_COLOR;
        ctx.fillText(
          cell.stats,
          cellX,
          contentTop + cell.weatherLines.length * WEATHER_LINE_H + STATS_GAP + STATS_FONT_PX,
        );
      }
    });
  });

  // 罫線（外周・見出し下・行境界・列境界）
  const tableBottom = layout.rows.length > 0
    ? layout.rows[layout.rows.length - 1].y + layout.rows[layout.rows.length - 1].h
    : layout.headerY + layout.headerH;
  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1;
  ctx.strokeRect(tableX + 0.5, layout.headerY + 0.5, tableW - 1, tableBottom - layout.headerY - 1);
  ctx.beginPath();
  ctx.moveTo(tableX, layout.headerY + layout.headerH + 0.5);
  ctx.lineTo(tableX + tableW, layout.headerY + layout.headerH + 0.5);
  for (const row of layout.rows.slice(0, -1)) {
    ctx.moveTo(tableX, row.y + row.h + 0.5);
    ctx.lineTo(tableX + tableW, row.y + row.h + 0.5);
  }
  for (let d = 0; d < 2; d++) {
    const gx = tableX + LABEL_COL_W + d * DAY_COL_W + 0.5;
    ctx.moveTo(gx, layout.headerY);
    ctx.lineTo(gx, tableBottom);
  }
  ctx.stroke();

  // クレジット帯（出典と取得時刻。Embed のフッターと同一文面）
  const band = creditBandRect(layout.width, layout.height);
  ctx.fillStyle = BAND_BG;
  ctx.fillRect(band.x, band.y, band.w, band.h);
  ctx.fillStyle = STATS_COLOR;
  ctx.font = `13px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(layout.footer, layout.width - 16, layout.height - 14);
  ctx.textAlign = "left";

  return canvas.toBuffer("image/png");
}
