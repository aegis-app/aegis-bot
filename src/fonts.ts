// ==========================================
// 📝 同梱フォントの登録
// ==========================================
// 📝 同梱フォント（Noto Sans JP）の登録。
// 稼働先のサーバーには日本語フォントが無いため、"sans-serif" 指定
// では地図上の日本語がすべて豆腐（□）になる。同梱フォントを明示
// 登録してから使う。
// 🌏 繁体字の地名（台湾の観測点・震源地名など）には Noto Sans JP に
// 無い字（鄉 U+9109 など）があるため、フォールバックとして
// Noto Sans TC も登録し、キャンバスのフォントスタックは
// "Noto Sans JP", "Noto Sans TC" の順で使う（Issue #28）。
// データ側の地名は翻字しない（正確な表記をそのまま描く）。
// - Noto Sans TC の入手元: Google Fonts（fonts.googleapis.com の
//   css2 API が返す fonts.gstatic.com の TTF、v40）
// - ライセンス: SIL Open Font License 1.1（assets/fonts/OFL.txt）
// パスはこのモジュールファイルの位置（import.meta.url）から
// リポジトリルート基準で解決する（process.cwd() は起動方法に
// 依存して壊れるため使わない）。
// 登録に失敗しても例外は投げず、sans-serif フォールバックで描画を
// 継続する（画像生成を止めない方針）。
import { GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FONT_FAMILY = "Noto Sans JP";
export const FONT_FAMILY_TC = "Noto Sans TC";

// 📚 キャンバス用のフォントスタック（JP 本体＋TC フォールバック）
export const FONT_STACK = `"${FONT_FAMILY}", "${FONT_FAMILY_TC}"`;

// 📁 同梱フォントの置き場所（リポジトリルート基準）を解決する
export function bundledFontsDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const root of [join(here, "..", ".."), join(here, "..")]) {
    const dir = join(root, "assets", "fonts");
    if (existsSync(join(dir, "NotoSansJP-Regular.ttf"))) return dir;
  }
  return null;
}

// ------------------------------------------
// 📝 同梱フォントの登録
// ------------------------------------------
// 📌 同梱フォント（Noto Sans JP＋Noto Sans TC）を登録する
function registerBundledFonts(): boolean {
  try {
    const dir = bundledFontsDir();
    if (!dir) return false;
    const regular = join(dir, "NotoSansJP-Regular.ttf");
    const bold = join(dir, "NotoSansJP-Bold.ttf");
    const key = GlobalFonts.registerFromPath(regular, FONT_FAMILY);
    if (existsSync(bold)) GlobalFonts.registerFromPath(bold, FONT_FAMILY);
    // 🌏 繁体字フォールバック。ファイルが無い環境では登録しない
    // （その場合は従来どおり JP のみで描画を継続する）
    const tcRegular = join(dir, "NotoSansTC-Regular.ttf");
    if (existsSync(tcRegular)) {
      GlobalFonts.registerFromPath(tcRegular, FONT_FAMILY_TC);
      const tcBold = join(dir, "NotoSansTC-Bold.ttf");
      if (existsSync(tcBold)) GlobalFonts.registerFromPath(tcBold, FONT_FAMILY_TC);
    }
    return key !== null;
  } catch {
    // ⚠️ 登録失敗時はフォールバックで描画継続
  }
  return false;
}

const BUNDLED_FONT_REGISTERED = registerBundledFonts();

/** 📌 同梱フォント（Noto Sans JP）が登録できたか。テスト・診断用。 */
export function isBundledFontRegistered(): boolean {
  return BUNDLED_FONT_REGISTERED && GlobalFonts.has(FONT_FAMILY);
}

/** 📌 繁体字フォールバック（Noto Sans TC）が登録できたか。テスト・診断用。 */
export function isFallbackFontRegistered(): boolean {
  return GlobalFonts.has(FONT_FAMILY_TC);
}
