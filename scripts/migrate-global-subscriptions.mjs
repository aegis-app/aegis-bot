// ==========================================
// 🔀 Global Aegis 購読ファイル移行ツール
// ==========================================
// 📌 global-aegis-bot の subscriptions.json を、統合スキーマ
// （aegis-bot の Subscription）のファイルへ変換する一回性の
// 移行支援ツール。変換規則は src/domain/global/migrate.ts にあり、
// テストもそちらに付いている。
//
// 使い方（先に npm run build が必要）:
//   node scripts/migrate-global-subscriptions.mjs <入力: Global 側 subscriptions.json> <出力先>
//
// ⚠️ 入力ファイルは読み取りのみで変更しない。出力先に入力と
// 同じパスを指定した場合は安全のため拒否する。本番データへの
// 適用は運用手順側の判断で行うこと（このツール自体は変換のみ）。

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { convertGlobalSubscriptions } from "../dist/src/domain/global/migrate.js";

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  console.error(
    "使い方: node scripts/migrate-global-subscriptions.mjs <入力: Global 側 subscriptions.json> <出力先>",
  );
  process.exit(1);
}
if (resolve(inputPath) === resolve(outputPath)) {
  console.error("出力先に入力と同じパスは指定できません");
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(readFileSync(inputPath, "utf8"));
} catch (err) {
  console.error(`入力ファイルを読み込めませんでした: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

const { subscriptions, dropped } = convertGlobalSubscriptions(parsed);
const body = JSON.stringify({ subscriptions }, null, 2) + "\n";
writeFileSync(outputPath, body, "utf8");
console.log(`変換しました: ${subscriptions.length} 件（捨てた記録 ${dropped} 件）→ ${outputPath}`);
