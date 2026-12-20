// 노트 공유 — 공유본에 무엇을 담을지, 링크와 카톡용 글을 만든다.
import type { Note } from './types';
import type { SharedNote } from './sync';

const MEMO_HEAD = /\n*^##\s*들으며 적은 메모\s*$[\s\S]*?(?=^#{1,2}\s|(?![\s\S]))/m;

/** 공유할 본문 — 형광펜 표시(==)는 벗기고, 원하지 않으면 '들으며 적은 메모'는 뺀다 */
export function shareBody(body: string, includeMemo: boolean): string {
  let b = body.replace(/==([^=\n]+?)==/g, '$1');
  if (!includeMemo) b = b.replace(MEMO_HEAD, '\n');
  return b.replace(/\n{3,}/g, '\n\n').trim();
}

export const hasMemo = (body: string) => /^##\s*들으며 적은 메모\s*$/m.test(body);

export function shareData(note: Note): SharedNote {
  return {
    title: note.title || '제목 없음',
    body: shareBody(note.body, !!note.shareMemo),
    date: note.createdAt,
    speaker: note.meta.speaker || undefined,
    place: note.meta.place || undefined,
    scripture: note.meta.scripture || undefined,
    tags: note.tags ?? [],
  };
}

/** 짐작할 수 없는 공유 id (영문·숫자 20자) */
export function newShareId(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return [...bytes].map((b) => abc[b % abc.length]).join('');
}

const PUBLIC_URL = 'https://rawfi-rgb.github.io/meditation-note/';

/** 공유 링크 — 맥 앱이나 다른 주소에서 만들어도 늘 공개 주소로 */
export function shareUrl(id: string): string {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  return `${local ? location.origin + location.pathname : PUBLIC_URL}?s=${id}`;
}

/** 카톡·문자에 붙여 넣기 좋은 글 */
export function shareText(data: SharedNote, url?: string): string {
  const meta = [data.scripture, data.speaker, data.place].filter(Boolean).join(' · ');
  const body = data.body
    .split('\n')
    .map((l) =>
      l
        .replace(/^#{1,2}\s+(.*)$/, '\n■ $1')
        .replace(/^#{3,4}\s+(.*)$/, '▸ $1')
        .replace(/^\s*[-*]\s+\[[xX]\]\s+/, '☑ ')
        .replace(/^\s*[-*]\s+\[ \]\s+/, '☐ ')
        .replace(/^\s*[-*•]\s+/, '· ')
        .replace(/^>\s?/, '  ')
        .replace(/\*\*([^*]+)\*\*/g, '$1'),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return [`《${data.title}》`, meta, '', body, url ? `\n전체 보기: ${url}` : ''].filter((x, i) => x || i === 2).join('\n').trim();
}
