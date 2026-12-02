# 世界地図データ

- `countries-50m.json`: 国別ポリゴン（[lon, lat] 列、0.06° 間引き済み）
- 出典: Natural Earth（world-atlas countries-50m）を変換したもの。50m 解像度を使うのは、110m では消えてしまう小島や海岸線の形まで再現するため
- ライセンス: パブリックドメイン（Natural Earth の利用条件による）
- 用途: レポート図の概観図に使うオリジナル世界地図（`src/maps/world-map.ts`、ドットマトリクス様式）の描画データ
