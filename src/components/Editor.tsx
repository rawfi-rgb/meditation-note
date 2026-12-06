import { useEffect, useRef, useState } from 'react';
import type { Folder, Note } from '../lib/types';
import type { Store } from '../lib/store';
import { formatDateTime } from '../lib/util';
import { parseReference, type BibleRef } from '../lib/bible';
import { Markdown } from './Markdown';
import { childrenOf } from './Sidebar';
import { getAudio } from '../lib/db';
import { organize, polish } from '../ai/tasks';
import type { AISettings } from '../ai/client';

interface Props {
  note: Note;
  folders: Folder[];
  store: Store;
  settings: AISettings;
  onRef: (ref: BibleRef) => void;
  onAsk: (selection?: string) => void;
  onBack: () => void;
  onDeleted: () => void;
  toast: (msg: string, error?: boolean) => void;
}

export function Editor({ note, folders, store, settings, onRef, onAsk, onBack, onDeleted, toast }: Props) {
  const [mode, setMode] = useState<'edit' | 'read'>(note.body ? 'read' : 'edit');
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ body: string; label: string } | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    setMode(note.body ? 'read' : 'edit');
    setUndo(null);
    setShowTranscript(false);
    setTagDraft('');
    abort.current?.abort();
    setBusy(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  useEffect(() => {
    let url: string | null = null;
    setAudioUrl(null);
    if (note.audioId)
      getAudio(note.audioId).then((b) => {
        if (b) setAudioUrl((url = URL.createObjectURL(b)));
      });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [note.audioId]);

  // 글이 길어지면 입력칸도 같이 커진다
  useEffect(() => {
    const t = bodyRef.current;
    if (t) {
      t.style.height = 'auto';
      t.style.height = t.scrollHeight + 'px';
    }
  }, [note.body, mode]);

  const set = (patch: Partial<Note>) => store.updateNote(note.id, patch);

  const selection = () => {
    const t = bodyRef.current;
    if (mode !== 'edit' || !t || t.selectionStart === t.selectionEnd) return null;
    return { start: t.selectionStart, end: t.selectionEnd, text: note.body.slice(t.selectionStart, t.selectionEnd) };
  };

  const run = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(label);
    try {
      await fn(ac.signal);
    } catch (e) {
      if (!ac.signal.aborted) toast((e as Error).message, true);
    } finally {
      if (abort.current === ac) setBusy(null);
    }
  };

  const doPolish = () => {
    const sel = selection();
    const src = sel?.text ?? note.body;
    if (!src.trim()) return toast('다듬을 글이 없어요. 먼저 생각나는 대로 적어 주세요.');
    run(sel ? '선택한 부분을 다듬는 중…' : '문장을 다듬는 중…', async (signal) => {
      const out = await polish(settings, src, signal);
      setUndo({ body: note.body, label: '문장 다듬기' });
      const body = sel ? note.body.slice(0, sel.start) + out + note.body.slice(sel.end) : out;
      store.updateNote(note.id, { body }, { immediate: true });
      toast('문장을 다듬었어요. 마음에 들지 않으면 되돌리기를 누르세요.');
    });
  };

  const doOrganize = () => {
    const src = [note.body, note.transcript && !note.body.includes(note.transcript.slice(0, 50)) ? note.transcript : '']
      .filter(Boolean)
      .join('\n\n');
    if (!src.trim()) return toast('정리할 내용이 없어요.');
    run('폴더 성격에 맞게 정리하는 중…', async (signal) => {
      const o = await organize(settings, src, note.folderId, signal);
      setUndo({ body: note.body, label: 'AI 정리' });
      store.updateNote(
        note.id,
        {
          body: o.body,
          title: note.title || o.title,
          tags: Array.from(new Set([...note.tags, ...o.tags])),
          meta: {
            ...note.meta,
            speaker: note.meta.speaker || o.speaker,
            place: note.meta.place || o.place,
            scripture: note.meta.scripture || o.scripture,
          },
        },
        { immediate: true },
      );
      setMode('read');
      toast('정리했어요.');
    });
  };

  const addTag = (raw: string) => {
    const tags = raw
      .split(/[,#\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tags.length) set({ tags: Array.from(new Set([...note.tags, ...tags])) });
    setTagDraft('');
  };

  const scriptureRef = note.meta.scripture ? parseReference(note.meta.scripture) : null;

  return (
    <article className="editor">
      <div className="editor-top">
        <button className="back-btn" onClick={onBack}>
          ‹ 목록
        </button>
        <select
          className="folder-select"
          value={note.folderId}
          onChange={(e) => store.updateNote(note.id, { folderId: e.target.value }, { immediate: true })}
        >
          {childrenOf(folders, null).map((f) => (
            <optgroup key={f.id} label={`${f.icon} ${f.name}`}>
              <option value={f.id}>
                {f.icon} {f.name}
              </option>
              {childrenOf(folders, f.id).map((c) => (
                <option key={c.id} value={c.id}>
                  　└ {c.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <div className="spacer" />
        <div className="seg">
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>
            쓰기
          </button>
          <button className={mode === 'read' ? 'on' : ''} onClick={() => setMode('read')}>
            읽기
          </button>
        </div>
        <button
          className="icon-btn danger"
          title="노트 삭제"
          onClick={() => {
            if (confirm(`'${note.title || '제목 없음'}' 노트를 삭제할까요? 되돌릴 수 없어요.`)) {
              store.removeNote(note.id);
              onDeleted();
            }
          }}
        >
          🗑
        </button>
      </div>

      <div className="paper">
        <div className="created" title="처음 기록한 날짜는 바뀌지 않습니다">
          <span className="lock">🔒</span> 처음 기록 {formatDateTime(note.createdAt)}
          {note.importedAt && <span className="muted"> · 가져온 날 {formatDateTime(note.importedAt)}</span>}
        </div>

        <input className="title-input" placeholder="제목" value={note.title} onChange={(e) => set({ title: e.target.value })} />

        <div className="meta-grid">
          <label>
            <span>설교자·강사</span>
            <input value={note.meta.speaker ?? ''} onChange={(e) => set({ meta: { ...note.meta, speaker: e.target.value } })} placeholder="예: 김OO 목사" />
          </label>
          <label>
            <span>교회·장소·채널</span>
            <input value={note.meta.place ?? ''} onChange={(e) => set({ meta: { ...note.meta, place: e.target.value } })} placeholder="예: 주일 2부 예배" />
          </label>
          <label>
            <span>본문 말씀</span>
            <div className="with-btn">
              <input value={note.meta.scripture ?? ''} onChange={(e) => set({ meta: { ...note.meta, scripture: e.target.value } })} placeholder="예: 요 15:1-8" />
              {scriptureRef && (
                <button className="mini" onClick={() => onRef(scriptureRef)} title="성경 본문 보기">
                  📖
                </button>
              )}
            </div>
          </label>
          <label>
            <span>링크</span>
            <div className="with-btn">
              <input value={note.meta.url ?? ''} onChange={(e) => set({ meta: { ...note.meta, url: e.target.value } })} placeholder="유튜브 주소 등" />
              {note.meta.url && /^https?:\/\//.test(note.meta.url) && (
                <a className="mini" href={note.meta.url} target="_blank" rel="noreferrer" title="열기">
                  ↗
                </a>
              )}
            </div>
          </label>
        </div>

        <div className="tags">
          {note.tags.map((t) => (
            <span key={t} className="tag">
              #{t}
              <button onClick={() => set({ tags: note.tags.filter((x) => x !== t) })} aria-label={`${t} 태그 지우기`}>
                ×
              </button>
            </span>
          ))}
          <input
            className="tag-input"
            placeholder="＋ 키워드"
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addTag(tagDraft);
              }
            }}
            onBlur={() => tagDraft && addTag(tagDraft)}
          />
        </div>

        <div className="ai-bar">
          <button className="ai-btn" disabled={!!busy} onClick={doPolish} title="막 적은 글을 뜻은 그대로, 읽기 좋은 문장으로 (쓰기 모드에서 일부를 선택하면 그 부분만)">
            ✨ 문장 다듬기
          </button>
          <button className="ai-btn" disabled={!!busy} onClick={doOrganize} title="폴더 성격(설교·기도문·콘티 등)에 맞는 틀로 정리">
            ▤ 노트로 정리
          </button>
          <button
            className="ai-btn"
            onClick={() => onAsk(selection()?.text ?? (window.getSelection()?.toString() || undefined))}
            title="선택한 말씀이나 예화를 성서신학적으로 물어보기"
          >
            💬 이 부분 묻기
          </button>
          {undo && !busy && (
            <button
              className="ai-btn subtle"
              onClick={() => {
                store.updateNote(note.id, { body: undo.body }, { immediate: true });
                setUndo(null);
              }}
            >
              ↺ {undo.label} 되돌리기
            </button>
          )}
          {busy && (
            <span className="busy">
              <span className="spinner" /> {busy}
              <button className="link" onClick={() => abort.current?.abort()}>
                취소
              </button>
            </span>
          )}
        </div>

        {mode === 'edit' ? (
          <textarea
            ref={bodyRef}
            className="body-input"
            value={note.body}
            placeholder={'생각나는 대로 막 적어도 괜찮아요.\n✨ 문장 다듬기를 누르면 뜻은 그대로 두고 깔끔한 문장으로 바꿔 드려요.\n\n# 제목, - 목록, > 인용, - [ ] 체크 를 쓸 수 있어요.'}
            onChange={(e) => set({ body: e.target.value })}
          />
        ) : (
          <div className="body-read" onDoubleClick={() => setMode('edit')}>
            {note.body ? <Markdown text={note.body} onRef={onRef} /> : <p className="muted">비어 있는 노트예요. 쓰기를 눌러 시작하세요.</p>}
          </div>
        )}

        {(note.transcript || audioUrl) && (
          <div className="transcript">
            <div className="transcript-head">
              <button className="link" onClick={() => setShowTranscript((v) => !v)}>
                {showTranscript ? '▾' : '▸'} 녹음 원문 {note.transcript ? `(${note.transcript.length.toLocaleString()}자)` : ''}
              </button>
              {audioUrl && <audio controls src={audioUrl} preload="metadata" />}
            </div>
            {showTranscript && note.transcript && <div className="transcript-body">{note.transcript}</div>}
          </div>
        )}
      </div>
    </article>
  );
}
