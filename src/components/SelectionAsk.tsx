// 글자를 고르면(드래그·길게 누르기) 그 옆에 작은 막대를 띄워 바로 질문하거나 표시하게 한다.
// 노트 본문(쓰기·읽기), 녹음 원문, 성경 본문, AI 답변 어디서든 쓸 수 있다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '../lib/types';
import type { Store } from '../lib/store';
import { findInSource, isMarked, toggleMark } from '../lib/marks';

interface Props {
  note: Note | null;
  store: Store;
  onAsk: (text: string, auto: boolean) => void;
  toast: (msg: string, error?: boolean) => void;
}

interface Sel {
  text: string;
  x: number;
  y: number;
  below: boolean;
  /** 노트 본문 안에서 고른 경우, 원문에서의 위치 */
  range: { start: number; end: number } | null;
  marked: boolean;
}

/** 이 안에서 고른 글자에만 막대를 띄운다 */
const SCOPE = '.body-read, .transcript-body, .side .msg, .side .bible, .side .verses';
const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

export function SelectionAsk({ note, store, onAsk, toast }: Props) {
  const [sel, setSel] = useState<Sel | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<number>();
  const noteRef = useRef(note);
  noteRef.current = note;

  const read = useCallback(() => {
    const n = noteRef.current;
    const active = document.activeElement;
    // 1) 쓰기 화면(입력칸)에서 고른 경우
    if (active instanceof HTMLTextAreaElement && active.classList.contains('body-input')) {
      const { selectionStart: s, selectionEnd: e } = active;
      const text = active.value.slice(s, e);
      if (!text.trim() || !n) return setSel(null);
      const box = active.getBoundingClientRect();
      const p = pointer.current ?? { x: box.left + 40, y: box.top + 20 };
      return setSel({ text, x: p.x, y: p.y, below: touch, range: { start: s, end: e }, marked: isMarked(n.body, s, e) });
    }
    // 2) 화면에 보이는 글자에서 고른 경우
    const ws = window.getSelection();
    if (!ws || ws.isCollapsed || ws.rangeCount === 0) return setSel(null);
    const text = ws.toString();
    const host = (ws.anchorNode instanceof Element ? ws.anchorNode : ws.anchorNode?.parentElement)?.closest(SCOPE);
    if (!text.trim() || !host || text.length > 3000) return setSel(null);
    const rect = ws.getRangeAt(0).getBoundingClientRect();
    const inBody = host.classList.contains('body-read') && n;
    const range = inBody ? findInSource(n.body, text) : null;
    setSel({
      text,
      x: rect.left + rect.width / 2,
      y: touch ? rect.bottom : rect.top,
      below: touch,
      range,
      marked: range && n ? isMarked(n.body, range.start, range.end) : false,
    });
  }, []);

  useEffect(() => {
    const later = () => {
      clearTimeout(timer.current);
      timer.current = window.setTimeout(read, 120);
    };
    const onUp = (e: MouseEvent | TouchEvent) => {
      const p = 'changedTouches' in e ? e.changedTouches[0] : e;
      if (p) pointer.current = { x: p.clientX, y: p.clientY };
      later();
    };
    const hide = () => setSel(null);
    document.addEventListener('selectionchange', later);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchend', onUp);
    document.addEventListener('keyup', later);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('selectionchange', later);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchend', onUp);
      document.removeEventListener('keyup', later);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      clearTimeout(timer.current);
    };
  }, [read]);

  // 표시한 부분(형광펜)을 누르면 그 부분을 골라 막대를 띄운다
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const m = (e.target as Element | null)?.closest?.('.body-read mark.hl-mark');
      if (!m || (e.target as Element).closest('button')) return;
      const r = document.createRange();
      r.selectNodeContents(m);
      const ws = window.getSelection();
      ws?.removeAllRanges();
      ws?.addRange(r);
      pointer.current = { x: e.clientX, y: e.clientY };
      read();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [read]);

  if (!sel) return null;

  const done = () => {
    setSel(null);
    window.getSelection()?.removeAllRanges();
  };
  const ask = (auto: boolean) => {
    onAsk(sel.text.trim(), auto);
    done();
  };
  const mark = () => {
    if (!note || !sel.range) return;
    store.updateNote(note.id, { body: toggleMark(note.body, sel.range.start, sel.range.end) }, { immediate: true });
    toast(sel.marked ? '표시를 지웠어요.' : '표시했어요. 질문 창에서 표시한 부분을 모아 볼 수 있어요.');
    done();
  };

  const W = 250;
  const left = Math.max(8, Math.min(window.innerWidth - W - 8, sel.x - W / 2));
  const top = sel.below ? Math.min(window.innerHeight - 56, sel.y + 24) : Math.max(8, sel.y - 50);

  return (
    <div
      className="sel-bubble"
      style={{ left, top }}
      role="toolbar"
      aria-label="고른 글"
      // 누르는 순간 고른 글자가 풀리지 않게
      onMouseDown={(e) => e.preventDefault()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <button className="primary" onClick={() => ask(true)}>
        질문하기
      </button>
      <button onClick={() => ask(false)}>직접 묻기</button>
      {sel.range && <button onClick={mark}>{sel.marked ? '표시 지우기' : '표시'}</button>}
    </div>
  );
}
