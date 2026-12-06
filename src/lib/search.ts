import type { Folder, Note } from './types';
import { findReferences, parseReference, type BibleRef } from './bible';

export interface SearchHit {
  note: Note;
  score: number;
  snippet: string;
}

const norm = (s: string) => s.toLowerCase().normalize('NFC');

function haystack(n: Note, folderName: string): { field: string; text: string; weight: number }[] {
  return [
    { field: 'title', text: n.title, weight: 6 },
    { field: 'tags', text: n.tags.join(' '), weight: 5 },
    { field: 'scripture', text: n.meta.scripture ?? '', weight: 5 },
    { field: 'meta', text: [n.meta.speaker, n.meta.place].filter(Boolean).join(' '), weight: 3 },
    { field: 'folder', text: folderName, weight: 2 },
    { field: 'body', text: n.body, weight: 1 },
    { field: 'transcript', text: n.transcript ?? '', weight: 0.5 },
  ];
}

function makeSnippet(text: string, term: string): string {
  const i = norm(text).indexOf(term);
  if (i < 0) return '';
  const start = Math.max(0, i - 30);
  const end = Math.min(text.length, i + term.length + 50);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '');
}

/**
 * 키워드 검색. 띄어쓰기로 나눈 모든 단어가 들어간 노트만 (AND).
 * "요3:16"처럼 성경 구절을 넣으면 "요한복음 3:16" 등 다른 표기도 함께 찾는다.
 */
export function searchNotes(notes: Note[], folders: Folder[], query: string): SearchHit[] {
  const q = query.trim();
  if (!q) return [];
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  const terms = q.split(/\s+/).map(norm).filter(Boolean);
  const ref = parseReference(q);
  // 검색어 전체가 성경 구절이면 (예: "요 3:16") 글자 검색 대신 구절로만 찾는다
  const whole = findReferences(q)[0];
  const refOnly = !!ref && !!whole && whole.index === 0 && whole.length >= q.length;

  const hits: SearchHit[] = [];
  for (const n of notes) {
    const fields = haystack(n, folderName.get(n.folderId) ?? '');
    let score = 0;
    let snippet = '';
    let all = !refOnly;
    for (const t of refOnly ? [] : terms) {
      let found = false;
      for (const f of fields) {
        if (norm(f.text).includes(t)) {
          found = true;
          score += f.weight;
          if (!snippet && (f.field === 'body' || f.field === 'transcript')) snippet = makeSnippet(f.text, t);
        }
      }
      if (!found) {
        all = false;
        break;
      }
    }
    if (!all && ref) {
      // 성경 구절 검색: 노트 안의 모든 구절 표기를 정규화해서 비교
      const text = [n.meta.scripture, n.title, n.body].filter(Boolean).join('\n');
      if (findReferences(text).some(({ ref: r }) => refCovers(r, ref))) {
        all = true;
        score += 4;
      }
    }
    if (all) {
      if (!snippet) snippet = n.body.slice(0, 80).replace(/\s+/g, ' ');
      hits.push({ note: n, score, snippet });
    }
  }
  return hits.sort((a, b) => b.score - a.score || b.note.createdAt.localeCompare(a.note.createdAt));
}

/** 노트의 구절 r 이 검색한 구절 q 를 포함하는지 (같은 장 + 절 범위 겹침) */
export function refCovers(r: BibleRef, q: BibleRef): boolean {
  if (r.book.code !== q.book.code || r.chapter !== q.chapter) return false;
  if (!q.verseStart || !r.verseStart) return true;
  const rEnd = r.verseEnd ?? r.verseStart;
  const qEnd = q.verseEnd ?? q.verseStart;
  return r.verseStart <= qEnd && q.verseStart <= rEnd;
}

/** 검색어를 강조 표시하기 위해 텍스트를 조각낸다 */
export function highlightParts(text: string, query: string): { t: string; hit: boolean }[] {
  const terms = query.trim().split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!terms.length) return [{ t: text, hit: false }];
  const re = new RegExp(`(${terms.join('|')})`, 'gi');
  return text.split(re).map((t, i) => ({ t, hit: i % 2 === 1 }));
}
