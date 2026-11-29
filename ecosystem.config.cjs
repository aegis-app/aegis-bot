// ==========================================
// 📌 pm2 用のプロセス定義
// ==========================================
// 📌 起動は `pm2 start ecosystem.config.cjs`。
// メモリ上限 512M の根拠は DESIGN.md の判断記録（2026-11-29）を参照:
// 本番の定常メモリは約 104MB で、1280×720 の地図描画の余裕を見込む。
module.exports = {
  apps: [
    {
      name: "aegis-bot",
      script: "dist/src/index.js",
      cwd: __dirname,
      node_args: "--env-file=.env",
      autorestart: true,
      max_memory_restart: "512M",
    },
  ],
};
