/** 토막별 받아쓰기를 순서대로 잇는다. 아직 안 끝난 토막은 '…'로, 말이 없던 토막은 건너뛴다. */
export function joinSegments(texts: (string | null)[]): string {
  const out: string[] = [];
  for (const t of texts) {
    if (t === null) out.push('…');
    else if (t.trim()) out.push(t.trim());
  }
  // 아직 안 끝난 토막이 여럿 이어지면 '…' 하나로
  return out.filter((t, i) => !(t === '…' && out[i - 1] === '…')).join('\n\n');
}

// ---------- 받아쓰지 못한 구간 ----------
// 한도·연결 문제로 받아쓰지 못한 곳은 녹음 시각과 함께 표시해 두었다가, 나중에 그 구간만 다시 받아쓴다.

const mmss = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const toSec = (t: string) => {
  const [m, s] = t.split(':').map(Number);
  return m * 60 + s;
};

export const gapMarker = (start: number, end: number) => `[받아쓰지 못한 구간 ${mmss(start)}–${mmss(end)}]`;

const GAP_RE = /\[받아쓰지 못한 구간 (\d+:\d\d)–(\d+:\d\d)\]/g;

export function findGaps(text: string): { start: number; end: number; marker: string }[] {
  return [...text.matchAll(GAP_RE)].map((m) => ({ start: toSec(m[1]), end: toSec(m[2]), marker: m[0] }));
}
