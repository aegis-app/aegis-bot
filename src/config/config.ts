// ==========================================
// 📌 設定の読み込み（環境変数）
// ==========================================
// 📌 環境変数からの設定読み込みと検証。実トークンは .env
// （リポジトリ外）で管理し、ここでは読むだけにする。
// 📌 3インスタンス（ja / global / bosai）は同一コードベースで、
// 差分はすべて env で表す:
// - ja:     日本語プロファイル（既定）。AEGIS_GUILD_ID 指定時は
//           専用インスタンスモードになる（従来挙動）
// - global: 英語・国外地震プロファイル（index-global）
// - bosai:  日本語プロファイル＋専用ギルド固定（index-bosai。
//           AEGIS_GUILD_ID 必須）
// 📌 外部送信（通知配信・定期投稿・/test の投稿）は安全側の
// 既定として無効で、AEGIS_DELIVERY_ENABLED=1 の明示 opt-in で
// 有効になる。AEGIS_DRY_RUN=1 は opt-in より優先して送信を
// ログ出力だけに倒す。コマンドへの返信（利用者操作への応答）は
// 配信ではないため対象外。

export type AegisProfile = "ja" | "global" | "bosai";
export type LogLevelName = "debug" | "info" | "warn" | "error";

export interface Config {
  // 📌 インスタンスプロファイル
  profile: AegisProfile;
  // 📌 Discord の Bot トークン
  discordToken: string;
  // 📌 Discord のアプリケーション（クライアント）ID。
  // ギルド登録（DISCORD_GUILD_ID 指定時）にだけ必要で、それ以外は
  // トークンから解決するため任意
  discordClientId: string | null;
  // 📌 開発用にコマンドを即時登録するギルド ID（任意）
  discordGuildId: string | null;
  // 🔒 専用インスタンスモードの対象ギルド ID（任意）。指定時は
  // そのギルドだけにコマンドを登録し、他のギルドからは退出して
  // 応答も購読も対象ギルドに閉じる（src/domain/guild-lock.ts）
  dedicatedGuildId: string | null;
  // 🌐 A.A.S のベース URL
  a2sBaseUrl: string;
  // 📌 A.A.S へのアクセストークン
  a2sToken: string;
  // 📦 購読ストアの保存先ファイル
  subscriptionsFile: string;
  // 📬 通知配信が有効か（明示 opt-in かつ dry-run でない場合のみ）
  deliveryEnabled: boolean;
  // 🧪 dry-run か（送信をログだけに倒す）
  dryRun: boolean;
  // 📝 ログレベル
  logLevel: LogLevelName;
  // 🗂️ 地図素材（assets/）の配置先上書き（任意）
  assetsDir: string | null;
}

// 📌 本 Bot が読む AEGIS_* 環境変数の一覧。未知の AEGIS_* キーは
// typo の可能性が高いため起動時にエラーにする
export const KNOWN_AEGIS_ENV_KEYS: readonly string[] = [
  "AEGIS_PROFILE",
  "AEGIS_GUILD_ID",
  "AEGIS_DELIVERY_ENABLED",
  "AEGIS_DRY_RUN",
  "AEGIS_ASSETS_DIR",
];

function required(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`環境変数 ${name} が設定されていません`);
  return v;
}

function parseBool(env: NodeJS.ProcessEnv, name: string): boolean {
  const v = env[name]?.trim().toLowerCase();
  if (!v) return false;
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  throw new Error(`環境変数 ${name} は真偽値（1/0, true/false）で指定してください: ${env[name]}`);
}

function parseSnowflake(env: NodeJS.ProcessEnv, name: string): string | null {
  const v = env[name]?.trim() || null;
  if (v !== null && !/^\d{5,25}$/.test(v)) {
    throw new Error(`環境変数 ${name} は Discord の ID（数字列）で指定してください`);
  }
  return v;
}

function parseProfile(
  env: NodeJS.ProcessEnv,
  override: AegisProfile | undefined,
): AegisProfile {
  const raw = override ?? env.AEGIS_PROFILE?.trim().toLowerCase() ?? "";
  if (raw === "") return "ja";
  if (raw === "ja" || raw === "global" || raw === "bosai") return raw;
  throw new Error(`環境変数 AEGIS_PROFILE は ja / global / bosai のいずれかです: ${raw}`);
}

function parseLogLevel(env: NodeJS.ProcessEnv): LogLevelName {
  const raw = env.LOG_LEVEL?.trim().toLowerCase() ?? "";
  if (raw === "") return "info";
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") return raw;
  throw new Error(`環境変数 LOG_LEVEL は debug / info / warn / error のいずれかです: ${raw}`);
}

// ------------------------------------------
// 📌 設定の読み込み
// ------------------------------------------
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  opts: { profile?: AegisProfile } = {},
): Config {
  for (const key of Object.keys(env)) {
    if (key.startsWith("AEGIS_") && !KNOWN_AEGIS_ENV_KEYS.includes(key)) {
      throw new Error(
        `未知の環境変数 ${key} が設定されています（typo の可能性があります。` +
          `有効な AEGIS_* は ${KNOWN_AEGIS_ENV_KEYS.join(", ")}）`,
      );
    }
  }
  const profile = parseProfile(env, opts.profile);
  const dedicatedGuildId = parseSnowflake(env, "AEGIS_GUILD_ID");
  if (profile === "bosai" && !dedicatedGuildId) {
    throw new Error("bosai プロファイルには AEGIS_GUILD_ID（専用ギルド ID）が必須です");
  }
  if (profile === "global" && dedicatedGuildId) {
    throw new Error("global プロファイルでは AEGIS_GUILD_ID は使えません（専用ギルド固定は bosai）");
  }
  const a2sBaseUrl = (env.A2S_BASE_URL?.trim() || "http://localhost:8730").replace(/\/+$/, "");
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(a2sBaseUrl);
  } catch {
    throw new Error(`環境変数 A2S_BASE_URL が URL として解釈できません: ${a2sBaseUrl}`);
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error(`環境変数 A2S_BASE_URL は http(s) URL で指定してください: ${a2sBaseUrl}`);
  }
  const dryRun = parseBool(env, "AEGIS_DRY_RUN");
  const deliveryOptIn = parseBool(env, "AEGIS_DELIVERY_ENABLED");
  return {
    profile,
    discordToken: required(env, "DISCORD_TOKEN"),
    discordClientId: parseSnowflake(env, "DISCORD_CLIENT_ID"),
    discordGuildId: parseSnowflake(env, "DISCORD_GUILD_ID"),
    dedicatedGuildId,
    a2sBaseUrl,
    a2sToken: required(env, "A2S_TOKEN"),
    // 📌 SUBSCRIPTIONS_FILE が正名。旧名 SUBSCRIPTIONS_PATH は
    // Global Aegis 側の既存デプロイ互換のため、正名が無い場合に
    // だけ読む（共通仕様 B-5）
    subscriptionsFile:
      env.SUBSCRIPTIONS_FILE?.trim() || env.SUBSCRIPTIONS_PATH?.trim() || "data/subscriptions.json",
    deliveryEnabled: deliveryOptIn && !dryRun,
    dryRun,
    logLevel: parseLogLevel(env),
    assetsDir: env.AEGIS_ASSETS_DIR?.trim() || null,
  };
}
