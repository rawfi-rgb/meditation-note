// AI 없이도 동작하는 기본 자동 분류 (AI 분류가 실패하거나 꺼져 있을 때 사용)
import type { Folder } from './types';
import { INBOX_ID, presetKeywords } from './defaults';

export interface ClassifyResult {
  folderId: string;
  confidence: number; // 0~1
  reason: string;
}

export function classifyLocally(text: string, folders: Folder[]): ClassifyResult {
  const t = text.toLowerCase();
  const scores = new Map<string, { score: number; why: string[] }>();
  const bump = (id: string, n: number, why: string) => {
    const s = scores.get(id) ?? { score: 0, why: [] };
    s.score += n;
    if (!s.why.includes(why)) s.why.push(why);
    scores.set(id, s);
  };

  for (const f of folders) {
    if (f.id === INBOX_ID) continue;
    for (const k of presetKeywords(f.id)) {
      const kk = k.toLowerCase();
      let i = t.indexOf(kk);
      let hits = 0;
      while (i >= 0 && hits < 5) {
        hits++;
        i = t.indexOf(kk, i + kk.length);
      }
      if (hits) bump(f.id, hits * (kk.length >= 3 ? 2 : 1), k);
    }
    // 사용자가 만든 폴더·소분류는 이름이 본문에 나오면 가산
    const name = f.name.toLowerCase();
    if (name.length >= 2 && t.includes(name)) bump(f.id, f.parentId ? 4 : 3, f.name);
  }

  // 소분류 점수는 부모 폴더에도 반영
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (const [id, s] of [...scores]) {
    const p = byId.get(id)?.parentId;
    if (p) bump(p, s.score / 2, s.why[0]);
  }

  // 짧은 메모는 '떠오른 묵상' 쪽으로 기운다
  if (text.length < 300 && byId.has('sudden')) bump('sudden', 1, '짧은 메모');

  let best: [string, { score: number; why: string[] }] | undefined;
  for (const e of scores) if (!best || e[1].score > best[1].score) best = e;
  if (!best || best[1].score < 2) return { folderId: INBOX_ID, confidence: 0, reason: '뚜렷한 단서 없음' };

  // 같은 부모 아래 소분류가 충분히 강하면 소분류로
  let target = best[0];
  for (const [id, s] of scores) {
    if (byId.get(id)?.parentId === best[0] && s.score >= 3) {
      if (target === best[0] || s.score > (scores.get(target)?.score ?? 0)) target = id;
    }
  }
  const s = scores.get(target)!;
  return {
    folderId: target,
    confidence: Math.min(1, best[1].score / 10),
    reason: `단서: ${s.why.slice(0, 3).join(', ')}`,
  };
}

/**
 * 메모앱에서 붙여 넣은 여러 메모를 나눈다.
 * 구분선(---, ===, ***) 또는 빈 줄 2개 이상 + 날짜/제목 줄로 시작하는 블록을 기준으로.
 */
export function splitNotes(raw: string, mode: 'single' | 'auto'): string[] {
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  if (mode === 'single') return [text];
  let parts = text.split(/\n\s*(?:-{3,}|={3,}|\*{3,}|_{3,})\s*\n/);
  if (parts.length === 1) parts = text.split(/\n{3,}/);
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

/** Apple 메모를 HTML로 내보냈거나 복사한 경우 텍스트로 바꾼다 */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
