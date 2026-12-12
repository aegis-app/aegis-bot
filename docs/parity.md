# パリティ確認（2026-12-12 再設計）

再設計前（v1.22.0、本番稼働版の読み取り専用コピー）との
対応と検証方法。機械確認できるものはテストで固定し、それ
以外は既存テストスイートの移植で担保する。

## 機械確認（tests/parity.test.ts）

原本のビルド成果物から抽出した fixture
（`tests/fixtures/parity.json`、秘密・実 ID なし）と一致を固定:

| 対象 | 件数 | 内容 |
|---|---|---|
| ja スラッシュコマンド定義 | 9 | subscribe（28種別＋forecast-daily のサブコマンド群）/ unsubscribe / status / help / quake / forecast / monitor / stats / test。名前・説明・オプション・選択肢まで JSON 全一致 |
| global スラッシュコマンド定義 | 7 | subscribe / unsubscribe / subscriptions / latest / status / test / help。JSON 全一致 |
| イベント種別 | 28 | EVENT_KINDS の並びまで一致 |
| 購読既定値 | 28 | KIND_DEFAULTS（既定オン20・既定オフ8）一致 |

## 既存テストの移植

原本のテスト70ファイル・879件をそのまま移植（import パスと
実 ID・ホスト名の匿名化のみ）。Embed 文言・通知判定・状態
トラッカー・地図描画・A2S 取り込み・global パイプライン等の
振る舞いはこのスイートが固定する。

素材依存の43件（ゴールデン17件を含む）は、素材
（assets/fonts・assets/osmstyle・assets/world）が無い環境では
理由付き skip、揃った環境では全件実行（docs/assets.md）。

テスト fixture の判定:

- `tests/golden/fixtures/`・`tests/fixtures/`（約4MB）: 公開
  マスター抜粋（観測点・市区町村ポリゴン・海域等）と公開
  防災イベント・予報 API 応答の抜粋。個人データ・購読情報・
  トークンは含まないため匿名化不要でそのまま保持。
- `tests/golden/*.png`（約5MB）: 上記 fixture から描画した
  参照画像。素材が揃った環境での回帰検出に必要なため保持。
- 実ギルド ID を含んでいたテスト1件は `111...` の偽 ID へ置換。

## 機能・ジョブの対応

| 機能 | 再設計後 | 検証 |
|---|---|---|
| A2S 連携契約 | 不変: SSE `/v1/stream`、REST `/v1/events?since=`・`/v1/status`・`/v1/master/*`、`Authorization: Bearer`、イベント形式・安定 ID・重複排除 (id/key, updatedAt) | a2s/client/stable-id テスト |
| 通知配信（28種別） | 不変。ただし配信は `AEGIS_DELIVERY_ENABLED=1` の明示 opt-in が必要（既定 dry-run） | notify 系テスト＋delivery テスト |
| 地図画像（21種別＋予報表） | 不変。素材欠落時はフォールバック描画 | maps 系テスト＋ゴールデン（素材あり時） |
| 日刊地震サマリー 07:00 JST | 不変（状態ファイル形式も不変） | summary テスト |
| 天気日報 07:00 JST | 不変 | forecast-daily テスト |
| プレゼンス更新 | 不変 | 既存テスト |
| 専用ギルドモード | bosai プロファイルとして明示化（ja＋AEGIS_GUILD_ID も従来どおり可） | guild-lock テスト＋config テスト |
| global プロファイル | 不変（コマンド・判定・購読形式） | global-* テスト |
| 購読・状態ファイル形式 | 不変: subscriptions.json / dedupe-state.json / summary-state.json / forecast-daily-state.json は変換なしで読める | store/a2s/summary テスト |
| 環境変数 | 旧名は全て有効（SUBSCRIPTIONS_PATH エイリアス含む）。新規は AEGIS_PROFILE / AEGIS_DELIVERY_ENABLED / AEGIS_DRY_RUN / AEGIS_ASSETS_DIR / LOG_LEVEL | config テスト |
| ユーザー向け文言 | 日本語・英語とも不変（dry-run 時の global /test 応答文のみ新規） | embeds/global-embeds テスト |

## 意図的な差分

1. **配信の既定が dry-run**（安全側の既定）。本番移行時は
   `AEGIS_DELIVERY_ENABLED=1` の設定が必須。
2. `npm run start:global` の env ファイルが `.env` →
   `.env.global`（bosai は `.env.bosai`）。旧コマンド
   `node --env-file=.env dist/src/index-global.js` も動く。
3. 未知の `AEGIS_*` 環境変数・不正な ID/URL/LOG_LEVEL は
   起動時エラー（typo 検出）。
4. ログに `LOG_LEVEL` 閾値が付いた（既定 info は従来出力と同一）。
5. 素材が一部だけある環境でもフォント登録が部分的に効く
   （従来は Noto Sans JP が無いと全フォント無効）。
