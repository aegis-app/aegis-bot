// ==========================================
// 🔢 震度の表示変換
// ==========================================
// 📝 震度コード（10=震度1、45=5弱、55=6弱、70=震度7、-1=不明）の表示変換。
// 表記は 5- / 5+ / 6- / 6+ 形式（確立済みの表記ルール）。

const SCALE_LABELS: Record<number, string> = {
  10: "1",
  20: "2",
  30: "3",
  40: "4",
  45: "5-",
  50: "5+",
  55: "6-",
  60: "6+",
  70: "7",
};

// ------------------------------------------
// 🔢 震度・深さ・マグニチュードの表示変換
// ------------------------------------------
// 📝 震度コードを表示用ラベルにする。不明（-1 や未知の値）は「不明」
export function scaleLabel(scale: number): string {
  return SCALE_LABELS[scale] ?? "不明";
}

// 📝 EEW の予想震度レンジ表記（下限〜上限、99 は「〜程度以上」）
export function scaleRangeLabel(scale: number, scaleTo: number | null): string {
  const from = scaleLabel(scale);
  if (scaleTo === null) return from;
  if (scaleTo === 99) return `${from}程度以上`;
  return `${from}〜${scaleLabel(scaleTo)}`;
}

// 📝 深さの表示。null は不明、0 は「ごく浅い」
export function depthLabel(depthKm: number | null): string {
  if (depthKm === null) return "不明";
  if (depthKm === 0) return "ごく浅い";
  return `約${depthKm}km`;
}

// 📝 マグニチュードの表示。null は不明
export function magnitudeLabel(magnitude: number | null): string {
  if (magnitude === null) return "不明";
  return `M${magnitude.toFixed(1)}`;
}
