// ==========================================
// 📌 pm2 用のプロセス定義
// ==========================================
// 📌 起動は `pm2 start ecosystem.config.cjs`。
// メモリ上限 1024M の根拠は DESIGN.md の判断記録（2026-12-03）を参照:
// 当初の 512M ではダム通知の集中＋地図描画で上限へ達し再起動ループに
// なったため、本番は先行して 1024M へ引き上げ済みで、本ファイルも
// それに一致させた（リポジトリ側が古いままだと再デプロイで巻き戻る）。
module.exports = {
  apps: [
    {
      name: "aegis-bot",
      script: "dist/src/index.js",
      cwd: __dirname,
      node_args: "--env-file=.env",
      autorestart: true,
      max_memory_restart: "1024M",
    },
  ],
};
