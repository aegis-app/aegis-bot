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

// ------------------------------------------
// 🌊 津波の見通しの表示変換
// ------------------------------------------
// 📝 津波の見通し（tsunamiKind の語彙）の表示文の正規対応表。
// Embed と地図パネルが別々に表を持ち、同じ "Unknown" に Embed は
// 「調査中」、パネルは「確認中」と食い違う文言を出していたため
// （Issue #28）、対応表をここへ一本化した。両者は必ずこの表の
// 同じ行から文言を取る:
// - term: 短い正規語（地図パネル用）
// - embed: Embed 用の文
// 📌 "Unknown" と "Checking" はどちらも未確定を表す語彙で、
// 正規語は「調査中」（気象庁の用語に合わせる）
export const TSUNAMI_KIND_TEXTS: Readonly<Record<string, { term: string; embed: string }>> = {
  None: { term: "心配なし", embed: "津波の心配はありません" },
  Forecast: { term: "若干の海面変動", embed: "若干の海面変動の可能性があります" },
  Advisory: { term: "津波注意報", embed: "津波注意報が発表されています" },
  Warning: { term: "津波警報", embed: "津波警報が発表されています" },
  MajorWarning: { term: "大津波警報", embed: "大津波警報が発表されています" },
  Unknown: { term: "調査中", embed: "調査中" },
  Checking: { term: "調査中", embed: "調査中" },
};

// 📝 津波の見通しの正規語（短い形）。未知の値・未設定は null
export function tsunamiKindTerm(kind: string | null | undefined): string | null {
  if (!kind) return null;
  return TSUNAMI_KIND_TEXTS[kind]?.term ?? null;
}
