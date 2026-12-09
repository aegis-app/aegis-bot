# OSM 風ストリートマップ用データ

OpenStreetMap の標準レイヤーに似た見た目の地図を自前描画するための
ベクタデータ。出典はすべて Natural Earth 10m（パブリックドメイン）で、
OSM のデータ自体は含まない（スタイルの模倣のみ）。

- `land-*.json` — 陸地ポリゴン 10m（海岸線の精細版）
- `lakes.json` — 湖沼ポリゴン
- `places.json` — 地名（人口・首都フラグ付き、名称は現地/英語表記）
- `marine-labels.json` — 海・湾の名称ラベル点（scalerank 付き）
- `region-labels.json` — 山地・地域の名称ラベル点（scalerank 付き）
- `elev.json` + `elev-*.bin.gz` — 世界標高グリッド（0.05°、
  lat 84..-60、int16 の gzip 分割）。出典は AWS Terrain Tiles
  (terrarium: SRTM / GMTED ほか) を再サンプリングしたもの
- `bathy.json` + `bathy-*.bin.gz` — 世界水深グリッド（0.05°、
  lat 84..-60、int16 の gzip 分割。海のセルのみ負値）。出典は
  NOAA NCEI ETOPO1（パブリックドメイン）を再サンプリングした
  もの。生成は `scripts/build-bathymetry.mjs`（原典 URL・取得日
  をスクリプト内に記録）
- `index.json` — データセット→ファイル一覧（git push の都合で
  1 ファイル 2.4MB 未満に分割している）

変換: Natural Earth 10m GeoJSON（natural-earth-vector）から
座標を小数2〜3桁へ丸め＋間引きした。

📌 2026-12-02 の下地移行で、描画側（street-map.ts）が読まない
データセット（道路・鉄道・河川・市街地・公園・氷河・空港）は
容量削減のため同梱を取りやめた。必要になれば Natural Earth
10m から再生成できる。
