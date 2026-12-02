# 世界地図データ

- `countries-110m.json`: 国別ポリゴン（[lon, lat] 列、0.25° 間引き済み）
- 出典: Natural Earth（world-atlas countries-110m）を変換したもの
- ライセンス: パブリックドメイン（Natural Earth の利用条件による）
- 用途: レポート図の概観図に使うオリジナル世界地図（`src/maps/world-map.ts`）の描画データ。タイル地図ではなく自前描画にすることで、遠方の国外地震でも「世界のどこか」を示せる
