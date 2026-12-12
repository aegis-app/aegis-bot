// ==========================================
// 📝 表示ラベル・色の純粋ヘルパー（tsunami）
// ==========================================
// 📌 Embed（src/discord/embeds/tsunami.ts）と地図描画
// （src/render/maps/）の双方が使う表示用ラベル・色・整形を、
// discord.js に依存しない domain 層へ分離したもの。
// 旧配置からの import 互換のため embeds 側が再 export する。

// 🌊 津波グレードの表示名
export function tsunamiGradeLabel(grade: string): string {
  switch (grade) {
    case "MajorWarning":
      return "大津波警報";
    case "Warning":
      return "津波警報";
    case "Watch":
      return "津波注意報";
    default:
      return "津波情報";
  }
}
