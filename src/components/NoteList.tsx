import type { Folder, Note } from '../lib/types';
import type { SearchHit } from '../lib/search';
import { highlightParts } from '../lib/search';
import { formatDate } from '../lib/util';
import { useState } from 'react';
import { Icon } from './Icon';
import { titleFromBody } from '../lib/defaults';

// 아이폰·아이패드 사파리에서 아직 홈 화면에 추가하지 않았을 때만 안내
const isIOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

function InstallHint() {
  const [hidden, setHidden] = useState(() => localStorage.getItem('rawfi-meditation-note.installHint') === 'off');
  if (!isIOS || isStandalone || hidden) return null;
  return (
    <div className="install-hint">
      <span>
        사파리 공유 메뉴에서 <b>홈 화면에 추가</b>를 누르면 앱으로 열립니다.
      </span>
      <button
        className="link small"
        onClick={() => {
          localStorage.setItem('rawfi-meditation-note.installHint', 'off');
          setHidden(true);
        }}
      >
        닫기
      </button>
    </div>
  );
}

interface Props {
  title: string;
  notes: Note[];
  hits: SearchHit[] | null;
  query: string;
  setQuery: (q: string) => void;
  folders: Folder[];
  selectedId: string | null;
  onOpen: (id: string) => void;
  onMenu: () => void;
  onBible: () => void;
  onNew: () => void;
  onRecord: () => void;
}

function Hl({ text, q }: { text: string; q: string }) {
  return (
    <>
      {highlightParts(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>))}
    </>
  );
}

export function NoteList({ title, notes, hits, query, setQuery, folders, selectedId, onOpen, onMenu, onBible, onNew, onRecord }: Props) {
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  const rows = hits ? hits.map((h) => ({ note: h.note, snippet: h.snippet })) : notes.map((n) => ({ note: n, snippet: '' }));

  // 날짜(월) 단위로 묶어서 보여준다
  let lastMonth = '';
  return (
    <section className="list">
      <div className="list-head">
        <button className="menu-btn" onClick={onMenu} aria-label="폴더 열기">
          <Icon name="menu" size={20} />
        </button>
        <div className="search">
          <Icon name="search" size={16} className="search-icon" />
          <input type="search" placeholder="검색 — 단어, 구절, 설교자" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="menu-btn" onClick={onBible} aria-label="성경 찾기">
          <Icon name="book" size={20} />
        </button>
      </div>
      <div className="list-title">
        <span>{hits ? `‘${query}’` : title}</span>
        <span className="count">{hits ? hits.length : notes.length}</span>
      </div>
      <InstallHint />
      <div className="list-body">
        {rows.length === 0 && <div className="empty-list">{hits ? '맞는 노트가 없습니다.' : '비어 있습니다.'}</div>}
        {rows.map(({ note: n, snippet }) => {
          const d = new Date(n.createdAt);
          const month = `${d.getFullYear()}. ${String(d.getMonth() + 1).padStart(2, '0')}`;
          const showMonth = !hits && month !== lastMonth;
          lastMonth = month;
          const memoNote = !n.title || titleFromBody(n.body) === n.title;
          const src = memoNote && !hits ? n.body.split('\n').filter((l) => l.trim()).slice(1).join('\n') : n.body;
          const preview = snippet || src.replace(/\[[ xX]\]/g, '').replace(/==/g, '').replace(/[#>*\-\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);
          return (
            <div key={n.id}>
              {showMonth && <div className="month">{month}</div>}
              <button className={`note-row ${selectedId === n.id ? 'active' : ''}`} onClick={() => onOpen(n.id)}>
                <span className="note-day">
                  <b>{d.getDate()}</b>
                  <small>{'일월화수목금토'[d.getDay()]}</small>
                </span>
                <span className="note-main">
                  <span className="note-title">{hits ? <Hl text={n.title || '제목 없음'} q={query} /> : n.title || '제목 없음'}</span>
                  {preview && <span className="note-preview">{hits ? <Hl text={preview} q={query} /> : preview}</span>}
                  <span className="note-meta">
                    {hits && <span>{formatDate(n.createdAt)}</span>}
                    {n.meta.scripture && <span className="rubric">{n.meta.scripture}</span>}
                    {(hits || title === '모든 노트') && <span>{folderName.get(n.folderId)}</span>}
                    {n.audioId && <span>녹음</span>}
                    {n.tags.slice(0, 2).map((t) => (
                      <span key={t}>#{t}</span>
                    ))}
                  </span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
      <div className="mobile-bar">
        <button className="btn" onClick={onRecord}>
          <Icon name="mic" size={16} /> 녹음
        </button>
        <button className="btn primary" onClick={onNew}>
          새 노트
        </button>
      </div>
    </section>
  );
}
