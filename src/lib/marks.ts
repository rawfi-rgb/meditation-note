// 노트에서 '표시'한 부분: 본문에 ==이렇게== 남긴다(마크다운 형광펜 표기).

const MARK = /==([^=\n]+?)==/g;

/** 본문에서 표시한 부분들 (중복 제외, 나온 순서대로) */
export function listMarks(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(MARK)) {
    const t = m[1].trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** start~end 가 이미 표시된 부분이면 그 표시 범위를, 아니면 null */
function markAround(body: string, start: number, end: number): { start: number; end: number } | null {
  for (const m of body.matchAll(MARK)) {
    const s = m.index!;
    const e = s + m[0].length;
    // 표시 안쪽(== 제외)을 고르거나 표시 전체를 고른 경우
    if (start >= s && end <= e) return { start: s, end: e };
  }
  return null;
}

export function isMarked(body: string, start: number, end: number): boolean {
  return !!markAround(body, start, end);
}

/** 고른 부분을 표시하거나, 이미 표시돼 있으면 표시를 지운다 */
export function toggleMark(body: string, start: number, end: number): string {
  const around = markAround(body, start, end);
  if (around) {
    const inner = body.slice(around.start + 2, around.end - 2);
    return body.slice(0, around.start) + inner + body.slice(around.end);
  }
  // 앞뒤 공백은 표시 밖에 둔다
  while (start < end && /\s/.test(body[start])) start++;
  while (end > start && /\s/.test(body[end - 1])) end--;
  if (start >= end) return body;
  const text = body.slice(start, end).replace(/==/g, '');
  // 여러 줄을 고르면 줄마다 따로 표시한다
  const wrapped = text
    .split('\n')
    .map((l) => (l.trim() ? l.replace(/^(\s*(?:[-*•]\s+|\d+[.)]\s+|>\s*|#{1,4}\s+)?)(.*?)(\s*)$/, '$1==$2==$3') : l))
    .join('\n');
  return body.slice(0, start) + wrapped + body.slice(end);
}

/**
 * 읽기 화면에서 고른 글자가 본문(마크다운 원문)의 어디인지 찾는다.
 * 굵게(**)·표시(==) 기호가 사이에 끼어 있어도 찾는다. 못 찾으면 null.
 */
export function findInSource(body: string, text: string): { start: number; end: number } | null {
  const t = text.trim();
  if (!t) return null;
  const i = body.indexOf(t);
  if (i >= 0) return { start: i, end: i + t.length };
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = [...t]
    .map((c) => (/\s/.test(c) ? '\\s+' : esc(c)))
    .join('(?:\\*\\*|==)?');
  const m = new RegExp(pattern).exec(body);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}
