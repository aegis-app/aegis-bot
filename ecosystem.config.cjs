// ==========================================
// 📌 pm2 用のプロセス定義（3インスタンス）
// ==========================================
// 📌 起動は `pm2 start ecosystem.config.cjs`（全インスタンス）
// または `pm2 start ecosystem.config.cjs --only aegis-bot` の
// ように個別指定する。使うインスタンス分だけ env ファイル
// （.env / .env.global / .env.bosai）を用意すること。
// メモリ上限 1024M の根拠は DESIGN.md の判断記録（2026-12-03）:
// 当初の 512M ではダム通知の集中＋地図描画で上限へ達し再起動
// ループになったため。
const app = (name, script, envFile) => ({
  name,
  script,
  cwd: __dirname,
  node_args: `--env-file=${envFile}`,
  autorestart: true,
  max_memory_restart: "1024M",
});

module.exports = {
  apps: [
    app("aegis-bot", "dist/src/index.js", ".env"),
    app("aegis-global", "dist/src/index-global.js", ".env.global"),
    app("aegis-bosai", "dist/src/index-bosai.js", ".env.bosai"),
  ],
};
