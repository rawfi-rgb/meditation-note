import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useData } from './lib/store';
import { INBOX_ID } from './lib/defaults';
import { searchNotes } from './lib/search';
import { kvGet } from './lib/db';
import { VERSIONS, bibleStoreKey, type BibleRef, type BibleText, type BibleView, type Bibles } from './lib/bible';
import { loadSettings, saveSettings, pickSettings, withCurrentModels, activeProvider, type AISettings } from './ai/client';
import { Icon } from './components/Icon';
import { ALL, Sidebar } from './components/Sidebar';
import { NoteList } from './components/NoteList';
import { Editor } from './components/Editor';
import { SidePanel, type PanelTab } from './components/SidePanel';
import { Recorder } from './components/Recorder';
import { SelectionAsk } from './components/SelectionAsk';
import { Importer } from './components/Importer';
import { Settings } from './components/Settings';
import { Account } from './components/Account';
import { Sync, syncAvailable, watchUser, watchAISettings, putAISettings, type SyncState } from './lib/sync';
import type { User } from 'firebase/auth';

type Modal = 'import' | 'settings' | 'account' | null;

export default function App() {
  const store = useData();
  const { data } = store;
  const [settings, setSettings] = useState<AISettings>(loadSettings);
  const [folder, setFolder] = useState<string>(ALL);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<Modal>(null);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [bibles, setBibles] = useState<Bibles>({});
  const [bibleView, setBibleViewState] = useState<BibleView>(
    () => (localStorage.getItem('rawfi-meditation-note.bibleView') as BibleView | null) ?? 'GAE',
  );
  const setBibleView = (v: BibleView) => {
    localStorage.setItem('rawfi-meditation-note.bibleView', v);
    setBibleViewState(v);
  };
  const [bibleRef, setBibleRef] = useState<BibleRef | null>(null);
  const [askSeed, setAskSeed] = useState<{ text: string; n: number; auto?: boolean } | null>(null);
  const [drawer, setDrawer] = useState(false);
  // 녹음기는 다른 창과 따로 연다 — 녹음하는 동안 화면 아래에 남아 노트·성경을 함께 쓸 수 있다
  const [recOpen, setRecOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [syncState, setSyncState] = useState<{ s: SyncState; detail?: string }>({ s: 'off' });
  const [toasts, setToasts] = useState<{ id: number; msg: string; error?: boolean }[]>([]);

  useEffect(() => {
    VERSIONS.forEach(({ id }) =>
      kvGet<BibleText>(bibleStoreKey(id)).then((b) => b && setBibles((all) => ({ ...all, [id]: b }))),
    );
  }, []);

  useEffect(() => watchUser(setUser), []);

  // 로그인하면 이 기기의 노트와 서버를 맞추고 실시간 동기화를 시작한다
  const loaded = !!data;
  useEffect(() => {
    if (!user || !loaded) return;
    const sync = new Sync(user.uid, (s, detail) => setSyncState({ s, detail }));
    store.sync.current = sync;
    // data 는 시작 시점의 로컬 상태 — 이후 변경은 store 가 sync 로 바로 올린다
    sync.start(store.data!, store.remote);
    return () => {
      sync.stop();
      store.sync.current = null;
      setSyncState({ s: 'off' });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, loaded]);

  // AI 키: 로그인한 계정에 저장해 두고, 다른 기기에서 바꾸면 여기에도 바로 반영한다
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    if (!user) return;
    return watchAISettings(user.uid, (remote) => {
      const local = settingsRef.current;
      const pick = pickSettings(local, remote);
      if (pick === 'remote') {
        const next = withCurrentModels({ ...local, ...remote } as AISettings);
        saveSettings(next);
        setSettings(next);
      } else if (pick === 'local') {
        putAISettings(user.uid, local);
      }
    });
  }, [user?.uid]);

  const updateSettings = (s: AISettings) => {
    const next = { ...s, updatedAt: new Date().toISOString() };
    saveSettings(next);
    setSettings(next);
    if (user) putAISettings(user.uid, next);
  };

  const toast = useCallback((msg: string, error?: boolean) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 7000 : 3500);
  }, []);

  const folders = data?.folders ?? [];
  const notes = data?.notes ?? [];

  const visible = useMemo(() => {
    const ids = new Set([folder, ...folders.filter((f) => f.parentId === folder).map((f) => f.id)]);
    const list = folder === ALL ? notes : notes.filter((n) => ids.has(n.folderId));
    return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.createdAt.localeCompare(a.createdAt));
  }, [notes, folders, folder]);

  const hits = useMemo(() => (query.trim() ? searchNotes(notes, folders, query) : null), [notes, folders, query]);
  const note = notes.find((n) => n.id === noteId) ?? null;
  const currentFolder = folders.find((f) => f.id === folder);
  const listTitle = folder === ALL ? '모든 노트' : currentFolder ? currentFolder.name : '';
  const targetFolder = folder === ALL ? INBOX_ID : folder;

  // 단축키: ⌘N 새 노트, ⌘K 검색
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'n') {
        e.preventDefault();
        newNote();
      } else if (e.key === 'k') {
        e.preventDefault();
        (document.querySelector('.search input') as HTMLInputElement | null)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!data) return <div className="loading">묵상노트를 여는 중…</div>;

  function newNote() {
    const n = store.createNote(targetFolder);
    setQuery('');
    setNoteId(n.id);
  }

  const openRef = (r: BibleRef) => {
    setBibleRef(r);
    setPanel('bible');
  };

  return (
    <div className={`app ${noteId ? 'has-note' : ''} ${panel ? 'has-panel' : ''} ${drawer ? 'drawer-open' : ''}`}>
      <div className="drawer-scrim" onClick={() => setDrawer(false)} />
      <Sidebar
        folders={folders}
        notes={notes}
        selected={folder}
        store={store}
        onSelect={(id) => {
          setFolder(id);
          setQuery('');
          setDrawer(false);
          setNoteId(null);
        }}
        onNewNote={() => {
          newNote();
          setDrawer(false);
        }}
        onRecord={() => {
          setRecOpen(true);
          setDrawer(false);
        }}
        onImport={() => {
          setModal('import');
          setDrawer(false);
        }}
        onSettings={() => {
          setModal('settings');
          setDrawer(false);
        }}
        onAccount={() => {
          setModal('account');
          setDrawer(false);
        }}
        syncLabel={syncAvailable ? (user ? syncState.s : 'signedOut') : null}
      />
      <NoteList
        title={listTitle}
        notes={visible}
        hits={hits}
        query={query}
        setQuery={setQuery}
        folders={folders}
        selectedId={noteId}
        onOpen={setNoteId}
        onMenu={() => setDrawer(true)}
        onBible={() => setPanel('bible')}
        onNew={newNote}
        onRecord={() => setRecOpen(true)}
      />
      <main className="main">
        {note ? (
          <Editor
            key={note.id}
            note={note}
            folders={folders}
            store={store}
            settings={settings}
            onRef={openRef}
            onAsk={(sel) => {
              setPanel('ask');
              setAskSeed({ text: sel ?? '', n: Date.now() });
            }}
            onBack={() => setNoteId(null)}
            onDeleted={() => setNoteId(null)}
            toast={toast}
            uid={user?.uid ?? null}
            onLogin={() => setModal('account')}
          />
        ) : (
          <Welcome
            hasAI={!!activeProvider(settings)}
            onNew={newNote}
            onRecord={() => setRecOpen(true)}
            onImport={() => setModal('import')}
            onSettings={() => setModal('settings')}
            onBible={() => setPanel('bible')}
            onAsk={() => setPanel('ask')}
          />
        )}
        {!panel && (
          <div className="panel-tabs">
            <button onClick={() => setPanel('ask')} title="성서신학 질문">
              <Icon name="chat" size={18} /><span>질문</span>
            </button>
            <button onClick={() => setPanel('bible')} title="성경 찾기">
              <Icon name="book" size={18} /><span>성경</span>
            </button>
          </div>
        )}
      </main>
      {panel && (
        <SidePanel
          tab={panel}
          setTab={setPanel}
          note={note}
          store={store}
          settings={settings}
          bibles={bibles}
          bibleView={bibleView}
          setBibleView={setBibleView}
          bibleRef={bibleRef}
          setBibleRef={setBibleRef}
          askSeed={askSeed}
          onClose={() => setPanel(null)}
          toast={toast}
        />
      )}

      <SelectionAsk
        note={note ?? null}
        store={store}
        toast={toast}
        onAsk={(text, auto) => {
          setPanel('ask');
          setAskSeed({ text, n: Date.now(), auto });
        }}
      />
      {recOpen && (
        <Recorder
          folders={folders}
          defaultFolder={folder === ALL || folder === INBOX_ID ? 'church' : folder}
          store={store}
          settings={settings}
          onClose={() => setRecOpen(false)}
          onOpenNote={(id) => setNoteId(id)}
          toast={toast}
        />
      )}
      {modal === 'import' && (
        <Importer
          folders={folders}
          store={store}
          settings={settings}
          onClose={() => setModal(null)}
          onDone={(f) => {
            setModal(null);
            setFolder(f ?? ALL);
            setNoteId(null);
          }}
          toast={toast}
        />
      )}
      {modal === 'settings' && (
        <Settings
          settings={settings}
          setSettings={updateSettings}
          signedIn={!!user}
          data={data}
          store={store}
          bibles={bibles}
          setBibles={setBibles}
          onClose={() => setModal(null)}
          toast={toast}
        />
      )}

      {modal === 'account' && (
        <Account user={user} state={syncState.s} detail={syncState.detail} onClose={() => setModal(null)} toast={toast} />
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.error ? 'error' : ''}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}

function Welcome(p: {
  hasAI: boolean;
  onNew: () => void;
  onRecord: () => void;
  onImport: () => void;
  onSettings: () => void;
  onBible: () => void;
  onAsk: () => void;
}) {
  return (
    <div className="welcome">
      <div className="verse">
        <p>“네 마음을 다하고 목숨을 다하고 뜻을 다하여 주 너의 하나님을 사랑하라”</p>
        <span>마태복음 22:37</span>
      </div>
      <ul className="welcome-list">
        <li>
          <button onClick={p.onRecord}>설교 녹음</button>
          <span>받아 적고 설교 노트로 정리합니다</span>
        </li>
        <li>
          <button onClick={p.onNew}>새 노트</button>
          <span>막 적은 글은 다듬기로 정돈합니다</span>
        </li>
        <li>
          <button onClick={p.onAsk}>본문 질문</button>
          <span>배경, 원어, 예화 해석</span>
        </li>
        <li>
          <button onClick={p.onBible}>성경 찾기</button>
          <span>개역개정 · 새번역 · 개역한글</span>
        </li>
        <li>
          <button onClick={p.onImport}>메모 가져오기</button>
          <span>아이폰·맥 메모를 폴더별로 나눕니다</span>
        </li>
        {!p.hasAI && (
          <li>
            <button onClick={p.onSettings}>AI 연결</button>
            <span>Gemini 또는 Claude 키가 있으면 받아쓰기와 질문이 켜집니다</span>
          </li>
        )}
      </ul>
    </div>
  );
}
