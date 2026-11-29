// ==========================================
// 📝 ログ出力（コンポーネント付き）
// ==========================================
// 📌 ログは `[<ISO時刻>] [<コンポーネント>] <本文>` の形式で出す
// （Aegis Bot 共通仕様 §8）。モジュールごとにコンポーネント名を
// 決めて createLogger でロガーを作り、依存先へ注入する。
// 本文の言語は日本語のままとする。

// 📝 ログ関数の型。各モジュールはこの型でロガーを受け取る
export type LogFn = (message: string) => void;

// 📝 指定コンポーネントのロガーを作る
export function createLogger(component: string): LogFn {
  return (message: string) => {
    console.log(`[${new Date().toISOString()}] [${component}] ${message}`);
  };
}
