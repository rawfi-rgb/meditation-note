import type { Folder, Note } from '../lib/types';
import type { SearchHit } from '../lib/search';
import { highlightParts } from '../lib/search';
import { formatDate } from '../lib/util';
import { useState } from 'react';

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
      <b>홈 화면에 추가하면 앱처럼 쓸 수 있어요</b>
      <span>
        아래 공유 버튼 <span className="share-ico">⬆︎</span> → ‘홈 화면에 추가’. 앱으로 열면 화면이 넓어지고, 기기에 저장한 노트도 더 안전하게 지켜져요.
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
  const folderName = new Map(folders.map((f) => [f.id, `${f.icon ? f.icon + ' ' : ''}${f.name}`]));
  const rows = hits ? hits.map((h) => ({ note: h.note, snippet: h.snippet })) : notes.map((n) => ({ note: n, snippet: '' }));

  // 날짜(월) 단위로 묶어서 보여준다
  let lastMonth = '';
  return (
    <section className="list">
      <div className="list-head">
        <button className="menu-btn" onClick={onMenu} aria-label="폴더 열기">
          ☰
        </button>
        <div className="search">
          <span className="search-icon">⌕</span>
          <input
            type="search"
            placeholder="키워드, 성경 구절(요 3:16), 설교자…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="menu-btn" onClick={onBible} aria-label="성경 찾기">
          📖
        </button>
      </div>
      <div className="list-title">
        {hits ? (
          <>
            ‘{query}’ 검색 결과 <b>{hits.length}</b>
          </>
        ) : (
          <>
            {title} <b>{notes.length}</b>
          </>
        )}
      </div>
      <InstallHint />
      <div className="list-body">
        {rows.length === 0 && (
          <div className="empty-list">{hits ? '찾는 노트가 없어요.' : '아직 노트가 없어요.\n＋ 새 노트나 ● 녹음으로 시작해 보세요.'}</div>
        )}
        {rows.map(({ note: n, snippet }) => {
          const d = new Date(n.createdAt);
          const month = `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
          const showMonth = !hits && month !== lastMonth;
          lastMonth = month;
          const preview = snippet || n.body.replace(/[#>*\-\[\]]/g, '').replace(/\s+/g, ' ').slice(0, 90);
          return (
            <div key={n.id}>
              {showMonth && <div className="month">{month}</div>}
              <button className={`note-card ${selectedId === n.id ? 'active' : ''}`} onClick={() => onOpen(n.id)}>
                <div className="note-card-top">
                  <span className="note-date">{formatDate(n.createdAt)}</span>
                  {n.meta.scripture && <span className="note-scripture">{n.meta.scripture}</span>}
                </div>
                <div className="note-title">{hits ? <Hl text={n.title || '제목 없음'} q={query} /> : n.title || '제목 없음'}</div>
                <div className="note-preview">{hits ? <Hl text={preview} q={query} /> : preview}</div>
                <div className="note-card-foot">
                  {(hits || title === '모든 노트') && <span className="note-folder">{folderName.get(n.folderId)}</span>}
                  {n.audioId && <span className="chip">● 녹음</span>}
                  {n.tags.slice(0, 3).map((t) => (
                    <span key={t} className="chip">
                      #{t}
                    </span>
                  ))}
                </div>
              </button>
            </div>
          );
        })}
      </div>
      <div className="mobile-bar">
        <button className="btn" onClick={onRecord}>
          ● 녹음
        </button>
        <button className="btn primary" onClick={onNew}>
          ＋ 새 노트
        </button>
      </div>
    </section>
  );
}
