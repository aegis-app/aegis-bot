// ==========================================
// 📌 設定の読み込み（環境変数）
// ==========================================
// 📌 環境変数からの設定読み込み。
// 実トークンは .env（リポジトリ外）で管理し、ここでは読むだけにする。

export interface Config {
  // 📌 Discord の Bot トークン
  discordToken: string;
  // 📌 Discord のアプリケーション（クライアント）ID。
  // ギルド登録（DISCORD_GUILD_ID 指定時）にだけ必要で、それ以外は
  // トークンから解決するため任意
  discordClientId: string | null;
  // 📌 開発用にコマンドを即時登録するギルド ID（任意）
  discordGuildId: string | null;
  // 🌐 A.A.S のベース URL
  a2sBaseUrl: string;
  // 📌 A.A.S へのアクセストークン
  a2sToken: string;
  // 📦 購読ストアの保存先ファイル
  subscriptionsFile: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`環境変数 ${name} が設定されていません`);
  return v;
}

// ------------------------------------------
// 📌 設定の読み込み
// ------------------------------------------
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    discordToken: required(env, "DISCORD_TOKEN"),
    discordClientId: env.DISCORD_CLIENT_ID?.trim() || null,
    discordGuildId: env.DISCORD_GUILD_ID?.trim() || null,
    a2sBaseUrl: (env.A2S_BASE_URL?.trim() || "http://localhost:8730").replace(/\/+$/, ""),
    a2sToken: required(env, "A2S_TOKEN"),
    subscriptionsFile: env.SUBSCRIPTIONS_FILE?.trim() || "data/subscriptions.json",
  };
}
