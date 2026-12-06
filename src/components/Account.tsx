import { useState } from 'react';
import type { User } from 'firebase/auth';
import { authErrorMessage, resetPassword, signInEmail, signOut, syncAvailable, type SyncState, lastEmail } from '../lib/sync';

interface Props {
  user: User | null;
  state: SyncState;
  detail?: string;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

export const STATE_LABEL: Record<SyncState, string> = {
  off: '이 기기에만 저장',
  syncing: '맞추는 중…',
  synced: '모든 기기와 맞춰짐',
  offline: '오프라인 — 연결되면 올라가요',
  error: '동기화 오류',
};

export function Account({ user, state, detail, onClose, toast }: Props) {
  const [email, setEmail] = useState(lastEmail);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      toast(authErrorMessage(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>계정 · 동기화</h2>
        {!syncAvailable ? (
          <p className="warn">아직 동기화 서버(Firebase)가 연결되지 않았어요. 지금은 이 기기에만 저장돼요.</p>
        ) : user ? (
          <>
            <p className="muted">로그인한 모든 기기(아이폰, 맥, 아이패드)에서 같은 노트가 실시간으로 맞춰져요.</p>
            <div className="account-box">
              <div>
                <b>{user.email ?? user.displayName}</b>
                <div className={`sync-state ${state}`}><span className="dot" /> {STATE_LABEL[state]}</div>
                {state === 'error' && detail && <div className="fine">{detail}</div>}
              </div>
            </div>
            <p className="fine">녹음 파일과 AI 키, 가져온 성경 파일은 용량·보안 때문에 각 기기에만 남아요.</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => run(signOut, '로그아웃했어요. 노트는 이 기기에 남아 있어요.')}>
                로그아웃
              </button>
              <div className="spacer" />
              <button className="btn primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              로그인하면 아이폰·맥·아이패드 어디서 쓰든 노트가 자동으로 맞춰져요. 이 기기에 있던 노트도 함께 올라가요. 기기마다 한 번만 로그인하면 로그아웃하기 전까지 계속 유지됩니다.
            </p>
            <form
              className="login"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => signInEmail(email.trim(), pw, false), '로그인했어요.');
              }}
            >
              <label className="field">
                <span>이메일</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="field">
                <span>비밀번호 (6자 이상)</span>
                <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="link small"
                  disabled={busy}
                  onClick={() =>
                    email.trim()
                      ? run(() => resetPassword(email.trim()), '비밀번호 재설정 메일을 보냈어요.')
                      : toast('이메일을 먼저 입력해 주세요.')
                  }
                >
                  비밀번호를 잊었어요
                </button>
                <div className="spacer" />
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => run(() => signInEmail(email.trim(), pw, true), '가입했어요. 이제 모든 기기에서 이 계정으로 로그인하세요.')}
                >
                  처음이에요 (가입)
                </button>
                <button className="btn primary" disabled={busy}>
                  로그인
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
