# OSM 風ストリートマップ用データ

OpenStreetMap の標準レイヤーに似た見た目の地図を自前描画するための
ベクタデータ。出典はすべて Natural Earth 10m（パブリックドメイン）で、
OSM のデータ自体は含まない（スタイルの模倣のみ）。

- `land-*.json` — 陸地ポリゴン 10m（海岸線の精細版）
- `roads-*.json` — 道路（クラス 0=高速道路, 1=主要幹線, 2=一般主要）
- `railroads-*.json` — 鉄道（長めの区間のみ）
- `rivers-*.json` — 河川（太さ 1/2）
- `lakes.json` — 湖沼ポリゴン
- `urban-*.json` — 市街地ポリゴン
- `places.json` — 地名（人口・首都フラグ付き、名称は現地/英語表記）
- `index.json` — データセット→ファイル一覧（git push の都合で
  1 ファイル 2.4MB 未満に分割している）

変換: Natural Earth 10m GeoJSON（natural-earth-vector）から
座標を小数2〜3桁へ丸め＋間引きし、道路は主要クラスのみ、
鉄道は長い区間のみに絞った。
