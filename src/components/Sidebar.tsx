import { useRef, useState } from 'react';
import type { Folder, Note } from '../lib/types';
import { INBOX_ID } from '../lib/defaults';
import type { Store } from '../lib/store';
import type { SyncState } from '../lib/sync';
import { STATE_LABEL } from './Account';
import { Icon } from './Icon';

export const ALL = '__all__';

interface Props {
  folders: Folder[];
  notes: Note[];
  selected: string;
  onSelect: (id: string) => void;
  store: Store;
  onNewNote: () => void;
  onRecord: () => void;
  onImport: () => void;
  onSettings: () => void;
  onAccount: () => void;
  /** null = 동기화 서버 없음, 'signedOut' = 로그인 전 */
  syncLabel: SyncState | 'signedOut' | null;
}

export function childrenOf(folders: Folder[], parentId: string | null) {
  return folders.filter((f) => f.parentId === parentId).sort((a, b) => a.order - b.order);
}

export function Sidebar({ folders, notes, selected, onSelect, store, onNewNote, onRecord, onImport, onSettings, onAccount, syncLabel }: Props) {
  const [open, setOpen] = useState<Record<string, boolean>>({ church: true });
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null | undefined>(undefined); // undefined=안 함, null=최상위, id=소분류

  const count = (id: string) => {
    const ids = new Set([id, ...folders.filter((f) => f.parentId === id).map((f) => f.id)]);
    return notes.filter((n) => ids.has(n.folderId)).length;
  };

  const commitAdd = (name: string) => {
    if (name.trim() && adding !== undefined) {
      const f = store.createFolder(name.trim(), adding);
      if (adding) setOpen((o) => ({ ...o, [adding]: true }));
      onSelect(f.id);
    }
    setAdding(undefined);
  };

  const row = (f: Folder, depth: number) => {
    const kids = childrenOf(folders, f.id);
    const isOpen = open[f.id];
    return (
      <div key={f.id}>
        <div
          className={`folder-row depth-${depth} ${selected === f.id ? 'active' : ''}`}
          onClick={() => onSelect(f.id)}
          onDoubleClick={() => f.id !== INBOX_ID && setEditing(f.id)}
        >
          {depth === 0 ? (
            <button
              className={`twisty ${kids.length ? '' : 'empty'} ${isOpen ? 'open' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpen((o) => ({ ...o, [f.id]: !o[f.id] }));
              }}
              aria-label="소분류 펼치기"
            >
              <Icon name="chevron" size={12} />
            </button>
          ) : null}
          {editing === f.id ? (
            <input
              className="folder-edit"
              autoFocus
              defaultValue={f.name}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => {
                if (e.target.value.trim()) store.updateFolder(f.id, { name: e.target.value.trim() });
                setEditing(null);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setEditing(null);
              }}
            />
          ) : (
            <span className="folder-name">{f.name}</span>
          )}
          <span className="folder-count">{count(f.id) || ''}</span>
          {f.id !== INBOX_ID && (
            <span className="folder-actions" onClick={(e) => e.stopPropagation()}>
              {depth === 0 && (
                <button title="소분류 추가" onClick={() => setAdding(f.id)}>
                  <Icon name="plus" size={14} />
                </button>
              )}
              <button title="이름 바꾸기" onClick={() => setEditing(f.id)}>
                <Icon name="edit" size={14} />
              </button>
              <button
                title="폴더 삭제"
                onClick={() => {
                  const n = count(f.id);
                  const msg = n
                    ? `'${f.name}' 폴더를 지울까요? 안의 노트 ${n}개는 ${f.parentId ? '상위 폴더' : '미분류'}로 옮겨집니다.`
                    : `'${f.name}' 폴더를 지울까요?`;
                  if (confirm(msg)) {
                    store.removeFolder(f.id);
                    if (selected === f.id) onSelect(f.parentId ?? INBOX_ID);
                  }
                }}
              >
                <Icon name="close" size={14} />
              </button>
            </span>
          )}
        </div>
        {depth === 0 && (isOpen || adding === f.id) && (
          <div className="sub-list">
            {kids.map((k) => row(k, 1))}
            {adding === f.id && <NewFolderInput onDone={commitAdd} placeholder="소분류 이름" />}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-name">묵상노트</span>
      </div>

      <div className="quick">
        <button className="btn primary" onClick={onNewNote}>
          새 노트
        </button>
        <button className="btn" onClick={onRecord} title="설교 녹음">
          <Icon name="mic" size={16} /> 녹음
        </button>
      </div>

      <nav className="folders">
        <div className={`folder-row depth-0 ${selected === ALL ? 'active' : ''}`} onClick={() => onSelect(ALL)}>
          <span className="twisty empty" />
          <span className="folder-name">모든 노트</span>
          <span className="folder-count">{notes.length || ''}</span>
        </div>
        <div className="nav-label">폴더</div>
        {childrenOf(folders, null).map((f) => row(f, 0))}
        {adding === null ? (
          <NewFolderInput onDone={commitAdd} placeholder="새 폴더 이름" />
        ) : (
          <button className="add-folder" onClick={() => setAdding(null)}>
            <Icon name="plus" size={14} /> 폴더 추가
          </button>
        )}
      </nav>

      <div className="sidebar-foot">
        {syncLabel && (
          <button className={`foot-btn sync-btn ${syncLabel}`} onClick={onAccount}>
            <Icon name="cloud" size={16} />
            {syncLabel === 'signedOut' ? '로그인 · 동기화' : STATE_LABEL[syncLabel]}
          </button>
        )}
        <button className="foot-btn" onClick={onImport}>
          <Icon name="import" size={16} /> 메모 가져오기
        </button>
        <button className="foot-btn" onClick={onSettings}>
          <Icon name="settings" size={16} /> 설정
        </button>
      </div>
    </aside>
  );
}
function NewFolderInput({ onDone, placeholder }: { onDone: (name: string) => void; placeholder: string }) {
  const done = useRef(false);
  const finish = (v: string) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="folder-new"
      autoFocus
      placeholder={placeholder}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') finish((e.target as HTMLInputElement).value);
        if (e.key === 'Escape') finish('');
      }}
    />
  );
}
