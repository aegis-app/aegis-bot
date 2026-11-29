// ==========================================
// 📝 同梱フォントの登録
// ==========================================
// 📝 同梱フォント（Noto Sans JP）の登録。
// 稼働先のサーバーには日本語フォントが無いため、"sans-serif" 指定
// では地図上の日本語がすべて豆腐（□）になる。同梱フォントを明示
// 登録してから使う。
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

// ------------------------------------------
// 📝 同梱フォントの登録
// ------------------------------------------
// 📌 同梱フォント（Noto Sans JP）を登録する
function registerBundledFonts(): boolean {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    for (const root of [join(here, "..", ".."), join(here, "..")]) {
      const regular = join(root, "assets", "fonts", "NotoSansJP-Regular.ttf");
      if (!existsSync(regular)) continue;
      const bold = join(root, "assets", "fonts", "NotoSansJP-Bold.ttf");
      const key = GlobalFonts.registerFromPath(regular, FONT_FAMILY);
      if (existsSync(bold)) GlobalFonts.registerFromPath(bold, FONT_FAMILY);
      return key !== null;
    }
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
