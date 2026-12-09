# ゴールデンイメージ（レポート地図の参照画像）

`tests/map-golden.test.ts` が使う参照 PNG と固定マスター抜粋の置き場。
固定イベント＋固定マスターで実ビルダー（`src/maps/` の `buildXxxMapPng` と
天気予報くらべ表）を描画し、ここの PNG とピクセル比較することで、
「描画結果の見た目」の回帰を CI で検出する。

## なぜあるか

2026-12-07 に本番で出た地図の欠陥3件——野付湾の海上に浮いた陸地残片
（EEW 図）、警報パネルのリストが単語の途中で切れる問題、広い画角で
市区町村境界の下敷きが欠ける問題——は、いずれも単体テストを通過した
まま利用者の目視で初めて見つかった。単体テストは部品の計算を固定するが、
合成された画そのものは固定していなかった。本スイートは画を固定する。

## ケース一覧

| ファイル | 内容 | 主に守るもの |
|---|---|---|
| `eew-notsuke-20261207.png` | 2026-12-07 14:57 根室地方中部 M4.3 の EEW（予報）第7報・最終報（ハブ保持イベント `eew-id:20261207145721`。震源・最大震度・報番号は同日の診断記録どおり） | 野付湾の陸地残片の再発、EEW 図の全面 |
| `warning-hidaka-20261207.png` | 2026-12-07 15:43 日高地方の警報・注意報（本番イベント `warning:015000:015020`、`tests/warning-map.test.ts` の固定と同じ値） | パネルのリスト切り捨て、広角での市区町村境界の下敷き |
| `warning-kamikawa-20260528.png` | 2026-05-28 上川地方の警報・注意報（実電文イベント、`tests/warning-map.test.ts` の固定と同じ値） | 警報図の狭い画角（下敷き不要域） |
| `quake-gunma-20261127.png` | 群馬県南部の地震（`tests/phase2.test.ts` の描画固定と同じイベント形、観測点は実在地点） | 国内地震図（観測点＋区域塗り＋概観図） |
| `quake-taiwan-20261130.png` | 2026-11-30 台湾・宜蘭の地震（`tests/foreign-quake.test.ts` の本番イベントと同形） | 国外地震図（地域下地＋繁体字ラベル） |
| `eew-kumamoto-inset.png` | 熊本＋宮古島の EEW（`tests/phase2.test.ts` の差し込み図シナリオ） | 差し込み図（沖縄・奄美）と凡例の同時表示 |
| `tsunami-sanriku-20261128.png` | 2026-11-28 三陸の津波（`tests/gauges-maps.test.ts` のイベント形＋大船渡の観測、予報区・海岸線は実マスター抜粋） | 津波図（海岸線・ゲージ・観測） |
| `typhoon-track-20260926.png` | 台風第10号（`tests/water-typhoon-maps.test.ts` の進路予報つきイベント） | 進路予報・予報円・風域 |
| `river-tamagawa-20261126.png` | 多摩川・調布橋の河川観測（同テストの実フィクスチャ形、河川線は実マスター抜粋） | 河川線と基準水位ゲージ |
| `forecast-table-tokyo-20261207.png` | 天気予報くらべ表・東京（2026-12-07 の実取得フィクスチャ `tests/fixtures/forecast/` から組み立て） | 表画像の縦積みレイアウト |
| `volcano-kirishima-20261130.png` | 霧島山（新燃岳）の降灰予報（`tests/volcano-map.test.ts` の実イベント相当） | 火山図（噴火警戒レベルの階段） |
| `heat-wakayama-20260815.png` | 和歌山県の熱中症警戒アラート（`tests/weather-maps.test.ts` のイベント・区域・アメダス表） | 都道府県塗り＋地点マーカー |
| `hazard-risk-kumamoto-20261208.png` | 2026-12-08 03:20 JST の危険度分布・熊本県（ハブの実フィクスチャ＝2026-12-07 18:20 UTC 実況フレームの実タイル群を、ハブの変換器そのもので集約した下書き。土砂災害・危険度「注意」が17市区町村） | 市区町村塗り＋キキクル凡例色＋災害種別パネル |
| `marine-warning-nagasaki-20261203.png` | 2026-12-03 の長崎海上警報（実電文 VPZU53 を変換器で変換したイベント。海上風警報が長崎西海上・済州島西海上に発表中） | 海域塗り（段階色）＋警報名パネル |
| `marine-forecast-nagasaki-20261203.png` | 2026-12-03 の長崎海上予報（実電文 VPZU51 を変換器で変換したイベント。予報海域4件・有効な海上濃霧警報つき） | 予報海域の塗り＋警報の段階色の重ね＋パネル |
| `traffic-anomaly-point3310920-20261203.png` | 2026-12-03 の交通量異常・観測点 3310920（aegis-lib-xroad が実測した観測点の素性と、ハブの変換テストが固定する発火シナリオの第3スロット＝観測 16台 / 平常 77.5台・平常比 0.206） | 観測点マーカー＋平常比ゲージ＋パネル |

EEW 根室の細分区域マーカー点は本番でも導出できない（地域名のキーワードが
観測点名に一致しないため）ため、本番と同じく震源＋区域塗りの画になっており、
画角も本番と一致する（ズーム11）。

## 許容差

- 1画素の「相違」は、RGBA 各チャンネルの絶対差の最大値が **32** を超えた場合に数える。
  文字・線のアンチエイリアスの端は描画環境で僅かに揺れうるが、平坦な塗りの差
  （陸 `#f7f4ee` と海 `#aad3df` では R チャンネルで約77）とは分離できる。
- 相違画素の上限は全面の **0.1%**（1280×720 なら 922 画素）。
  同一環境での再描画は実測 0 画素で、過去の欠陥の実測フットプリントは
  野付湾の残片 約9,100画素、下敷き欠落 約16,700画素、パネルのリスト1行分の
  文字 約2,700画素であり、最小の欠陥でも上限の約3倍ある。
- フォントは同梱の BIZ UDPGothic / Noto Sans JP / Noto Sans TC、描画ライブラリ（@napi-rs/canvas）は
  lockfile で固定されるため、CI（ubuntu-latest）と開発環境で同じ
  ラスタライザが動く前提に立つ。

## ゴールデンの再生成（意図した描画変更のときだけ）

```sh
UPDATE_GOLDENS=1 npm test -- dist/tests/map-golden.test.js
# 実際は npm test が全スイートを回す。ゴールデンだけなら:
npm run build && UPDATE_GOLDENS=1 node --test dist/tests/map-golden.test.js
```

再生成したら、必ず差分画像で「変わったのが意図した箇所だけか」を目視で
確認してからコミットする。**テストが落ちたからといって機械的に再生成
しない**（それでは回帰検出にならない）。失敗時は実描画（`*.actual.png`）と
差分画像（相違画素を赤で示す `*.diff.png`）が一時ディレクトリへ書かれ、
失敗メッセージにそのパスが出る。

## フィクスチャ（fixtures/）の出典

イベントは実イベントだけを使う（合成フィクスチャの捏造はしない、という
ファミリーの規則）。マスターは、ハブ（A.A.S）が本番で Bot へ配布する
マスターデータの実物から、ゴールデンフレームに要る範囲だけを機械的に
切り出した抜粋で、手入力はしていない:

| ファイル | 切り出し元 | 内容 |
|---|---|---|
| `hokkaido-stations.json` | `stations.json` + `station-prefs.json` | 北海道の震度観測点と所属都道府県 |
| `regions-excerpt.json` | `eew-polygons.json` | 根室・釧路・日高・上川・群馬の EEW 細分区域ポリゴン |
| `municipalities-excerpt.json` | `municipality-polygons.json` | 日高・根室の両フレーム（経度 140.5–146.3 / 緯度 41.7–44.4）と交差する市区町村ポリゴン |
| `tsunami-zones-excerpt.json` | `tsunami-zones.json` | 岩手県・宮城県・福島県の予報区代表座標 |
| `tsunami-coastline-excerpt.json` | `tsunami-zone-coastline.json` | 同3県の海岸線（キーは予報区コード） |
| `rivers-tamagawa.json` | `rivers.json` | 多摩川の河川線 |
| `municipality-polygons-kumamoto-excerpt.json` | `municipality-polygons.json` | 熊本フレーム（経度 129.8–131.4 / 緯度 31.9–33.4）と交差する市区町村ポリゴン |
| `municipalities-kumamoto.json` | `municipalities.json` | 熊本県（prefCode 43）の市区町村代表点 |
| `hazard-risk-kumamoto-20261208.json` | ハブの実フィクスチャ（タイル群＋targetTimes） | 危険度分布・熊本県の下書き。マスターではなくイベント側のフィクスチャで、ハブ（aegis-alert-system）の `tests/fixtures/hazard-risk/` の実タイル群をハブの変換器（`aggregateHazardRiskTiles` ＋ `toHazardRiskDrafts`）で集約して得た実データ（集約値はハブのテストで独立実装と一致確認済み）。封筒フィールドはテスト側で付ける |
| `marine-warning-nagasaki-20261203.json` / `marine-forecast-nagasaki-20261203.json` | aegis-lib-jma-xml の実電文フィクスチャ（VPZU53 / VPZU51、2026-12-03 取得） | 海上警報・海上予報のイベント下書き。マスターではなくイベント側のフィクスチャで、実電文 XML を変換器（`convertJmaXml`）で変換して得た実データ。封筒フィールドはテスト側で付ける |
| `marine-areas-nagasaki.json` | ハブのマスター `marine-areas.json` | 長崎周辺の地方海上予報区4件（九州西方海上・済州島西海上・長崎西海上・女島南西海上）のポリゴン抜粋 |

再抽出は `node tests/golden/extract-fixtures.mjs <マスターのディレクトリ>` で
行う。マスター側が更新されて画が変わった場合は、変更内容を確認してから
ゴールデンを再生成すること。

天気予報くらべ表は既存の `tests/fixtures/forecast/`（2026-12-07 の実取得）を
そのまま使う。熱中症・台風・火山・津波のイベント形と小規模な表は、各既存
スイート（`tests/weather-maps.test.ts` 等）が実イベントの再現として固定して
いる定義を `tests/map-golden.test.ts` 内に複写している（スイート間の
フィクスチャ複写は本リポジトリの従来の作法）。

## 決定性について

- ビルダーは壁時計を使わない（`assembleReportMap` の `now` は未消費の
  任意指定で、全ケースともイベント内の時刻だけで描く）。
- 地図の下地・フォントはリポジトリ同梱のアセットから読む。
- 2回連続の描画がバイト単位で一致することを全ケースで確認済み。
