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
