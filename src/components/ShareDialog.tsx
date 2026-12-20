import { useState } from 'react';
import type { Note } from '../lib/types';
import type { Store } from '../lib/store';
import { deleteShare, putShare, syncAvailable } from '../lib/sync';
import { hasMemo, newShareId, shareData, shareText, shareUrl } from '../lib/share';
import { Icon } from './Icon';

interface Props {
  note: Note;
  uid: string | null;
  store: Store;
  onLogin: () => void;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

/** 노트를 링크로 공유 — 받은 사람은 로그인 없이 읽기만 할 수 있다 */
export function ShareDialog({ note, uid, store, onLogin, onClose, toast }: Props) {
  const [busy, setBusy] = useState(false);
  const [memo, setMemo] = useState(!!note.shareMemo);
  const url = note.shareId ? shareUrl(note.shareId) : '';
  const memoExists = hasMemo(note.body);

  const fail = (e: unknown) => {
    const code = (e as { code?: string }).code ?? '';
    toast(
      code === 'permission-denied'
        ? '공유 서버 설정이 아직 적용되지 않았어요. (Firebase 규칙 게시가 필요해요)'
        : `공유하지 못했어요: ${(e as Error).message}`,
      true,
    );
  };

  const create = async () => {
    if (!uid) return;
    setBusy(true);
    const id = newShareId();
    try {
      await putShare(uid, id, shareData({ ...note, shareMemo: memo }));
      store.updateNote(note.id, { shareId: id, shareMemo: memo }, { immediate: true });
      toast('공유 링크를 만들었어요.');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!note.shareId || !confirm('공유를 멈출까요? 보낸 링크로는 더 이상 볼 수 없어요.')) return;
    setBusy(true);
    try {
      await deleteShare(note.shareId);
      store.updateNote(note.id, { shareId: undefined }, { immediate: true });
      toast('공유를 멈췄어요.');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast('복사하지 못했어요. 길게 눌러 직접 복사해 주세요.', true);
    }
  };

  const send = async () => {
    const data = shareData({ ...note, shareMemo: memo });
    try {
      await navigator.share({ title: data.title, text: `《${data.title}》 묵상노트`, url });
    } catch {
      /* 취소 */
    }
  };

  const toggleMemo = (v: boolean) => {
    setMemo(v);
    // 이미 공유 중이면 노트에 적어 두면 공유본도 곧 바뀐다
    if (note.shareId) store.updateNote(note.id, { shareMemo: v }, { immediate: true });
  };

  return (
    <div className="modal-bg" onClick={() => !busy && onClose()}>
      <div className="modal share-modal" onClick={(e) => e.stopPropagation()}>
        <h2>노트 공유</h2>
        {!syncAvailable ? (
          <p className="warn">공유 서버(Firebase)가 연결되지 않아 링크를 만들 수 없어요.</p>
        ) : !uid ? (
          <>
            <p className="muted">공유 링크를 만들려면 로그인이 필요해요. 로그인하면 다른 기기와도 노트가 맞춰져요.</p>
            <div className="modal-actions">
              <button className="btn" onClick={onClose}>
                닫기
              </button>
              <div className="spacer" />
              <button className="btn primary" onClick={onLogin}>
                로그인하기
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              링크를 받은 사람은 로그인 없이 이 노트를 <b>읽기만</b> 할 수 있어요. 녹음, 녹음 원문, 질문 대화는 공유되지 않아요.
            </p>
            {memoExists && (
              <label className="check-row">
                <input type="checkbox" checked={memo} onChange={(e) => toggleMemo(e.target.checked)} />
                ‘들으며 적은 메모’도 함께 보여 주기
              </label>
            )}
            {note.shareId ? (
              <>
                <div className="share-link">
                  <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="공유 링크" />
                  <button className="btn primary" onClick={() => copy(url, '링크를 복사했어요.')}>
                    <Icon name="copy" size={15} /> 링크 복사
                  </button>
                </div>
                <div className="share-actions">
                  {'share' in navigator && (
                    <button className="btn" onClick={send}>
                      <Icon name="external" size={15} /> 카톡·문자로 보내기
                    </button>
                  )}
                  <button className="btn" onClick={() => copy(shareText(shareData({ ...note, shareMemo: memo }), url), '노트 내용을 글로 복사했어요.')}>
                    <Icon name="copy" size={15} /> 내용을 글로 복사
                  </button>
                  <a className="btn ghost" href={url} target="_blank" rel="noreferrer">
                    미리 보기
                  </a>
                </div>
                <p className="fine">노트를 고치면 공유된 내용도 자동으로 바뀌어요.</p>
                <div className="modal-actions">
                  <button className="btn danger-text" disabled={busy} onClick={stop}>
                    공유 멈추기
                  </button>
                  <div className="spacer" />
                  <button className="btn primary" onClick={onClose}>
                    닫기
                  </button>
                </div>
              </>
            ) : (
              <div className="modal-actions">
                <button className="btn" onClick={onClose}>
                  취소
                </button>
                <div className="spacer" />
                <button className="btn primary" disabled={busy} onClick={create}>
                  {busy ? '만드는 중…' : '공유 링크 만들기'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
