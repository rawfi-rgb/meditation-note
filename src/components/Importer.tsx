import { useState } from 'react';
import type { Folder, Note } from '../lib/types';
import type { Store } from '../lib/store';
import { activeProvider, type AISettings } from '../ai/client';
import { classifyBatch } from '../ai/tasks';
import { classifyLocally, htmlToText, splitNotes } from '../lib/classify';
import { detectDate, formatDate, guessTitle, uid } from '../lib/util';
import { childrenOf } from './Sidebar';

interface Props {
  folders: Folder[];
  store: Store;
  settings: AISettings;
  onClose: () => void;
  onDone: (folderId: string | null) => void;
  toast: (msg: string, error?: boolean) => void;
}

interface Item {
  key: string;
  text: string;
  title: string;
  folderId: string;
  tags: string[];
  date?: string;
  reason: string;
  include: boolean;
}

export function Importer({ folders, store, settings, onClose, onDone, toast }: Props) {
  const [raw, setRaw] = useState('');
  const [files, setFiles] = useState<{ name: string; text: string; date?: string }[]>([]);
  const [split, setSplit] = useState<'auto' | 'single'>('auto');
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState(false);
  const ai = activeProvider(settings);

  const readFiles = async (list: FileList | null) => {
    if (!list) return;
    const out: { name: string; text: string; date?: string }[] = [];
    for (const f of Array.from(list)) {
      let text = await f.text();
      if (/\.html?$/i.test(f.name) || /^\s*<(!doctype|html|div|p)/i.test(text)) text = htmlToText(text);
      // 파일의 수정 날짜를 원래 기록한 날짜의 단서로 쓴다
      out.push({ name: f.name.replace(/\.[^.]+$/, ''), text, date: f.lastModified ? new Date(f.lastModified).toISOString() : undefined });
    }
    setFiles((prev) => [...prev, ...out]);
  };

  const analyze = async () => {
    const pieces: { text: string; fileTitle?: string; fileDate?: string }[] = [
      ...splitNotes(raw, split).map((text) => ({ text })),
      ...files.map((f) => ({ text: f.text.trim(), fileTitle: f.name, fileDate: f.date })),
    ].filter((p) => p.text);
    if (!pieces.length) return toast('가져올 메모를 붙여 넣거나 파일을 골라 주세요.');
    setBusy(true);
    let aiRes: Awaited<ReturnType<typeof classifyBatch>> | null = null;
    if (ai) {
      try {
        aiRes = [];
        for (let i = 0; i < pieces.length; i += 15) {
          aiRes.push(...(await classifyBatch(settings, pieces.slice(i, i + 15).map((p) => p.text), folders)));
        }
      } catch (e) {
        aiRes = null;
        toast('AI 분류에 실패해서 기본 분류로 대신했어요. ' + (e as Error).message, true);
      }
    }
    setItems(
      pieces.map((p, i) => {
        const a = aiRes?.[i];
        const local = classifyLocally(p.text, folders);
        const useLocal = !a || (a.folderId === 'inbox' && local.folderId !== 'inbox');
        return {
          key: uid(),
          text: p.text,
          title: a?.title || p.fileTitle || guessTitle(p.text),
          folderId: useLocal ? local.folderId : a!.folderId,
          tags: a?.tags ?? [],
          date: a?.date ?? detectDate(p.text) ?? p.fileDate,
          reason: useLocal ? local.reason : a!.reason,
          include: true,
        };
      }),
    );
    setBusy(false);
  };

  const save = () => {
    if (!items) return;
    const now = new Date().toISOString();
    const chosen = items.filter((i) => i.include);
    const notes: Note[] = chosen.map((i) => ({
      id: uid(),
      folderId: i.folderId,
      title: i.title,
      body: i.text,
      createdAt: i.date ?? now,
      updatedAt: now,
      importedAt: now,
      tags: i.tags,
      meta: {},
      chat: [],
    }));
    store.addNotes(notes);
    toast(`${notes.length}개의 메모를 가져왔어요.`);
    const target = new Set(chosen.map((c) => c.folderId));
    onDone(target.size === 1 ? [...target][0] : null);
  };

  const patch = (key: string, p: Partial<Item>) => setItems((list) => list!.map((i) => (i.key === key ? { ...i, ...p } : i)));

  return (
    <div className="modal-bg" onClick={() => !busy && onClose()}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>메모앱에서 가져오기</h2>
        {!items ? (
          <>
            <p className="muted">
              맥북·아이맥·아이폰 메모앱에 적어 둔 글을 그대로 붙여 넣거나 파일(.txt .md .html)로 올리면, 내용을 읽고 알맞은 폴더로 나눠 드려요.
              {ai ? ` (${ai === 'claude' ? 'Claude' : 'Gemini'}로 분석)` : ' (AI 키가 없어 단어 기반으로 분류해요)'}
            </p>
            <details className="howto">
              <summary>메모앱에서 꺼내는 방법</summary>
              <ul>
                <li><b>아이폰·맥 메모</b>: 메모를 열고 전체 선택(⌘A) → 복사 → 아래 칸에 붙여넣기. 여러 메모는 사이에 <code>---</code> 한 줄을 넣어 붙이면 따로 나뉘어요.</li>
                <li><b>아이폰 공유</b>: 메모의 공유 버튼 → ‘파일에 저장’ → 이 화면에서 파일 선택.</li>
                <li><b>한꺼번에</b>: 맥의 메모를 텍스트/HTML로 내보내는 앱으로 저장한 뒤 여러 파일을 한 번에 고르세요.</li>
              </ul>
            </details>
            <textarea
              className="import-text"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={'여기에 메모를 붙여 넣으세요.\n\n여러 개의 메모는 --- 로 구분해 주세요.'}
            />
            <div className="import-opts">
              <label className="check-row">
                <input type="radio" checked={split === 'auto'} onChange={() => setSplit('auto')} /> 구분선(---)이나 빈 줄 여러 개로 나누기
              </label>
              <label className="check-row">
                <input type="radio" checked={split === 'single'} onChange={() => setSplit('single')} /> 하나의 노트로
              </label>
            </div>
            <div className="file-row">
              <label className="btn">
                파일 고르기
                <input type="file" multiple accept=".txt,.md,.markdown,.html,.htm,text/*" hidden onChange={(e) => readFiles(e.target.files)} />
              </label>
              {files.length > 0 && (
                <span className="muted">
                  {files.length}개 파일 · <button className="link" onClick={() => setFiles([])}>비우기</button>
                </span>
              )}
            </div>
            <div className="modal-actions">
              <div className="spacer" />
              <button className="btn" onClick={onClose}>
                닫기
              </button>
              <button className="btn primary" disabled={busy} onClick={analyze}>
                {busy ? (
                  <>
                    <span className="spinner" /> 분석 중…
                  </>
                ) : (
                  '분석해서 분류하기'
                )}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">폴더가 맞는지 확인하고 저장하세요. 폴더는 바꿀 수 있어요.</p>
            <div className="review">
              {items.map((i) => (
                <div key={i.key} className={`review-row ${i.include ? '' : 'off'}`}>
                  <input type="checkbox" checked={i.include} onChange={(e) => patch(i.key, { include: e.target.checked })} />
                  <div className="review-main">
                    <input className="review-title" value={i.title} onChange={(e) => patch(i.key, { title: e.target.value })} />
                    <div className="review-text">{i.text.slice(0, 140)}</div>
                    <div className="review-meta">
                      {i.date ? `기록일 ${formatDate(i.date)}` : '기록일: 오늘'} {i.reason && `· ${i.reason}`}
                    </div>
                  </div>
                  <select value={i.folderId} onChange={(e) => patch(i.key, { folderId: e.target.value })}>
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
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => setItems(null)}>
                ‹ 다시
              </button>
              <div className="spacer" />
              <button className="btn primary" onClick={save}>
                {items.filter((i) => i.include).length}개 저장
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
