import { useEffect, useRef, useState } from 'react';
import type { Folder, Note } from '../lib/types';
import type { Store } from '../lib/store';
import { formatDateTime } from '../lib/util';
import { parseReference, type BibleRef } from '../lib/bible';
import { Markdown } from './Markdown';
import { Icon } from './Icon';
import { childrenOf } from './Sidebar';
import { getAudio } from '../lib/db';
import { folderStyle, titleFromBody } from '../lib/defaults';
import { organize, polish, type Organized } from '../ai/tasks';
import { fillGaps, type AISettings } from '../ai/client';
import { findGaps } from '../lib/segments';
import { putShare } from '../lib/sync';
import { shareData } from '../lib/share';
import { ShareDialog } from './ShareDialog';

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
  /** 로그인한 사람의 uid — 공유 링크를 만들 때 필요 */
  uid: string | null;
  onLogin: () => void;
}

export function Editor({ note, folders, store, settings, onRef, onAsk, onBack, onDeleted, toast, uid, onLogin }: Props) {
  const [sharing, setSharing] = useState(false);
  // 공유 중인 노트를 고치면 잠시 뒤 공유본도 바꾼다 (같은 내용이면 다시 올리지 않는다)
  const shared = shareData(note);
  const sharedKey = JSON.stringify(shared);
  const lastShared = useRef(sharedKey);
  useEffect(() => {
    if (!note.shareId || !uid || lastShared.current === sharedKey) return;
    const t = setTimeout(() => {
      putShare(uid, note.shareId!, shared)
        .then(() => (lastShared.current = sharedKey))
        .catch(() => {});
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedKey, note.shareId, uid]);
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

  const memo = folderStyle(folders, note.folderId) === 'memo';
  const folder = folders.find((f) => f.id === note.folderId);
  const set = (patch: Partial<Note>) => store.updateNote(note.id, patch);
  /** 간단 메모는 첫 줄이 곧 제목 */
  const withTitle = (body: string): Partial<Note> => (memo ? { body, title: titleFromBody(body) } : { body });

  // 간단 메모는 열자마자 바로 적을 수 있게
  useEffect(() => {
    if (memo && !note.body) bodyRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id, memo]);

  const toggleStyle = () => {
    if (!folder) return;
    const next = memo ? 'full' : 'memo';
    store.updateFolder(folder.id, { noteStyle: next });
    toast(next === 'memo' ? `'${folder.name}' 폴더는 이제 간단 메모로 엽니다.` : `'${folder.name}' 폴더는 이제 제목·설교자를 함께 적습니다.`);
  };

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

  // 저장된 녹음에서 빠진 구간만(또는 원문이 없으면 전체를) 다시 받아쓴다
  const gaps = note.transcript ? findGaps(note.transcript).length : 0;
  const hasTranscript = !!note.transcript?.trim();
  const doTranscribe = () => {
    // 빠진 구간이 없는데 다시 받아쓰면 원문 전체를 새로 받아쓴다 (예전에 중간에 멈춘 녹음 등)
    const fresh = hasTranscript && !gaps;
    if (fresh && !confirm('녹음 전체를 처음부터 다시 받아쓸까요? 지금 녹음 원문은 새 받아쓰기로 바뀌어요. (노트 본문은 그대로예요)')) return;
    if (!settings.geminiKey) return toast('받아쓰기는 Gemini가 해요. 설정에서 Gemini API 키를 넣어 주세요.', true);
    run('받아쓰는 중…', async (signal) => {
      const blob = note.audioId ? await getAudio(note.audioId) : null;
      if (!blob) throw new Error('녹음 파일을 이 기기에서 찾을 수 없어요.');
      const { text, error } = await fillGaps(settings, blob, fresh ? '' : note.transcript ?? '', signal, (d, n) =>
        setBusy(`받아쓰는 중… ${d}/${n}`),
      );
      if (text.trim()) store.updateNote(note.id, { transcript: text }, { immediate: true });
      setShowTranscript(true);
      if (error) {
        if (signal.aborted) return;
        throw new Error(`${(error as Error).message}${text.trim() ? ' 받아쓴 만큼은 저장했어요.' : ''}`);
      }
      const left = findGaps(text).length;
      toast(left ? `아직 ${left}구간이 빠져 있어요. 잠시 뒤 다시 눌러 주세요.` : '받아쓰기를 마쳤어요. ‘정리’를 누르면 설교 노트로 정리해요.', !!left);
    });
  };

  const doPolish = () => {
    const sel = selection();
    const src = sel?.text ?? note.body;
    if (!src.trim()) return toast('다듬을 글이 없어요. 먼저 생각나는 대로 적어 주세요.');
    run(sel ? '선택한 부분을 다듬는 중…' : '문장을 다듬는 중…', async (signal) => {
      const out = await polish(settings, src, signal);
      setUndo({ body: note.body, label: '문장 다듬기' });
      const body = sel ? note.body.slice(0, sel.start) + out + note.body.slice(sel.end) : out;
      store.updateNote(note.id, withTitle(body), { immediate: true });
      toast('문장을 다듬었어요. 마음에 들지 않으면 되돌리기를 누르세요.');
    });
  };

  const doOrganize = () => {
    const src = [note.body, note.transcript && !note.body.includes(note.transcript.slice(0, 50)) ? note.transcript : '']
      .filter(Boolean)
      .join('\n\n');
    if (!src.trim()) return toast('정리할 내용이 없어요.');
    run('폴더 성격에 맞게 정리하는 중…', async (signal) => {
      setUndo({ body: note.body, label: 'AI 정리' });
      const apply = (o: Organized, done: boolean) =>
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
          { immediate: done },
        );
      setMode('read');
      // 써지는 대로 보여 준다
      let o: Organized;
      try {
        o = await organize(settings, src, note.folderId, signal, (part) => apply(part, false));
      } catch (e) {
        // 중간에 멈추면 원래 글로 되돌린다
        store.updateNote(note.id, { body: note.body, title: note.title, tags: note.tags, meta: note.meta }, { immediate: true });
        setUndo(null);
        throw e;
      }
      apply(o, true);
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
      {sharing && (
        <ShareDialog
          note={note}
          uid={uid}
          store={store}
          toast={toast}
          onClose={() => setSharing(false)}
          onLogin={() => {
            setSharing(false);
            onLogin();
          }}
        />
      )}
      <div className="editor-top">
        <button className="back-btn" onClick={onBack} aria-label="목록으로">
          <Icon name="back" size={20} />
        </button>
        <select
          className="folder-select"
          value={note.folderId}
          onChange={(e) => store.updateNote(note.id, { folderId: e.target.value }, { immediate: true })}
        >
          {childrenOf(folders, null).map((f) => (
            <optgroup key={f.id} label={f.name}>
              <option value={f.id}>{f.name}</option>
              {childrenOf(folders, f.id).map((c) => (
                <option key={c.id} value={c.id}>
                  {f.name} / {c.name}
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
          className={`icon-btn ${note.shareId ? 'on' : ''}`}
          title={note.shareId ? '공유 중 — 링크 보기' : '다른 사람과 공유'}
          onClick={() => setSharing(true)}
        >
          <Icon name="share" />
        </button>
        <button
          className="icon-btn"
          title="노트 삭제"
          onClick={() => {
            if (confirm(`'${note.title || '제목 없음'}' 노트를 삭제할까요? 되돌릴 수 없습니다.`)) {
              store.removeNote(note.id);
              onDeleted();
            }
          }}
        >
          <Icon name="trash" size={18} />
        </button>
      </div>

      <div className="page">
        <div className="running-head" title="처음 기록한 날짜는 바뀌지 않습니다">
          <span className="rubric">{formatDateTime(note.createdAt)}</span>
          <span>처음 기록</span>
          {note.importedAt && <span>· {formatDateTime(note.importedAt)} 가져옴</span>}
          {folder && folder.id !== 'inbox' && (
            <button className="style-toggle" onClick={toggleStyle} title="이 폴더의 노트 형식을 바꿉니다">
              {memo ? '제목·설교자 함께 적기' : '간단 메모로 쓰기'}
            </button>
          )}
        </div>

        {!memo && (
        <>
        <input className="title-input" placeholder="제목" value={note.title} onChange={(e) => set({ title: e.target.value })} />

        <dl className="meta">
          <div>
            <dt>설교자</dt>
            <dd>
              <input value={note.meta.speaker ?? ''} onChange={(e) => set({ meta: { ...note.meta, speaker: e.target.value } })} placeholder="—" />
            </dd>
          </div>
          <div>
            <dt>장소</dt>
            <dd>
              <input value={note.meta.place ?? ''} onChange={(e) => set({ meta: { ...note.meta, place: e.target.value } })} placeholder="—" />
            </dd>
          </div>
          <div>
            <dt>본문</dt>
            <dd>
              <input className="rubric" value={note.meta.scripture ?? ''} onChange={(e) => set({ meta: { ...note.meta, scripture: e.target.value } })} placeholder="요 15:1-8" />
              {scriptureRef && (
                <button className="mini" onClick={() => onRef(scriptureRef)} title="본문 펼치기">
                  <Icon name="book" size={15} />
                </button>
              )}
            </dd>
          </div>
          <div>
            <dt>링크</dt>
            <dd>
              <input value={note.meta.url ?? ''} onChange={(e) => set({ meta: { ...note.meta, url: e.target.value } })} placeholder="—" />
              {note.meta.url && /^https?:\/\//.test(note.meta.url) && (
                <a className="mini" href={note.meta.url} target="_blank" rel="noreferrer" title="열기">
                  <Icon name="external" size={15} />
                </a>
              )}
            </dd>
          </div>
          <div>
            <dt>키워드</dt>
            <dd className="tags">
              {note.tags.map((t) => (
                <span key={t} className="tag">
                  {t}
                  <button onClick={() => set({ tags: note.tags.filter((x) => x !== t) })} aria-label={`${t} 지우기`}>
                    <Icon name="close" size={11} />
                  </button>
                </span>
              ))}
              <input
                className="tag-input"
                placeholder={note.tags.length ? '추가' : '—'}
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
            </dd>
          </div>
        </dl>
        </>
        )}
        {memo && <div className="memo-gap" />}

        <div className="toolbar">
          {busy ? (
            <span className="busy">
              <span className="spinner" /> {busy}
              <button className="link" onClick={() => abort.current?.abort()}>
                취소
              </button>
            </span>
          ) : (
            <>
              <button onClick={doPolish} title="뜻은 그대로 두고 문장만 정돈합니다. 쓰기 모드에서 일부를 선택하면 그 부분만.">
                문장 다듬기
              </button>
              <button onClick={doOrganize} title="폴더에 맞는 형식(설교·기도문·콘티 등)으로 정리합니다">
                정리
              </button>
              <button
                onClick={() => onAsk(selection()?.text ?? (window.getSelection()?.toString() || undefined))}
                title="선택한 말씀이나 예화에 대해 묻기"
              >
                묻기
              </button>
              {undo && (
                <button
                  className="undo"
                  onClick={() => {
                    store.updateNote(note.id, { body: undo.body }, { immediate: true });
                    setUndo(null);
                  }}
                >
                  <Icon name="undo" size={14} /> 되돌리기
                </button>
              )}
            </>
          )}
        </div>

        {mode === 'edit' ? (
          <textarea
            ref={bodyRef}
            className="body-input"
            value={note.body}
            placeholder={
              memo
                ? '바로 적으세요. 첫 줄이 목록에서 제목이 됩니다.\n\n- [ ] 기도제목   1. 곡 순서'
                : '자유롭게 적으세요.\n\n# 소제목   - 목록   > 인용   - [ ] 할 일'
            }
            onChange={(e) => set(withTitle(e.target.value))}
          />
        ) : (
          <div className="body-read" onDoubleClick={() => setMode('edit')}>
            {note.body ? <Markdown text={note.body} onRef={onRef} /> : <p className="muted">빈 노트입니다.</p>}
          </div>
        )}

        {(note.transcript || audioUrl) && (
          <div className="transcript">
            <div className="transcript-head">
              <button className="link" onClick={() => setShowTranscript((v) => !v)}>
                녹음 원문 {note.transcript ? `${note.transcript.length.toLocaleString()}자` : ''} {showTranscript ? '접기' : '펼치기'}
              </button>
              {audioUrl && <audio controls src={audioUrl} preload="metadata" />}
              {note.audioId && (
                <button className="btn small" disabled={!!busy} onClick={doTranscribe}>
                  {gaps ? `빠진 부분 받아쓰기 (${gaps}구간)` : hasTranscript ? '다시 받아쓰기' : '받아쓰기'}
                </button>
              )}
            </div>
            {showTranscript && note.transcript && <div className="transcript-body">{note.transcript}</div>}
          </div>
        )}
      </div>
    </article>
  );
}
