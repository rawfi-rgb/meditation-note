import { useEffect, useState } from 'react';
import { getShare, type SharedNote } from '../lib/sync';
import { bskoreaUrl } from '../lib/bible';
import { formatDate } from '../lib/util';
import { Markdown } from './Markdown';

/** 공유 링크로 연 노트 — 로그인 없이 읽기만 한다 */
export function SharedView({ id }: { id: string }) {
  const [state, setState] = useState<'loading' | 'missing' | 'error' | SharedNote>('loading');

  useEffect(() => {
    // 개발 중에만: ?s=demo 는 이 기기에 넣어 둔 예시로 화면을 본다 (배포본에는 들어가지 않는다)
    const demo = import.meta.env.DEV && id === 'demo' ? localStorage.getItem('mn:dev-share') : null;
    if (demo) return setState(JSON.parse(demo));
    getShare(id).then(
      (n) => setState(n ?? 'missing'),
      () => setState('error'),
    );
  }, [id]);

  useEffect(() => {
    if (typeof state === 'object') document.title = `${state.title} · 묵상노트`;
  }, [state]);

  const home = location.pathname;

  return (
    <div className="shared-page">
      <header className="shared-top">
        <a href={home} className="shared-brand">
          묵상노트
        </a>
        <span className="shared-badge">공유된 노트 · 읽기 전용</span>
      </header>
      <main className="shared-main">
        {state === 'loading' && <p className="muted">노트를 불러오는 중…</p>}
        {state === 'missing' && (
          <div className="shared-empty">
            <h1>노트를 찾을 수 없어요</h1>
            <p className="muted">공유가 멈췄거나 링크가 바뀌었을 수 있어요. 보낸 분께 다시 물어봐 주세요.</p>
          </div>
        )}
        {state === 'error' && (
          <div className="shared-empty">
            <h1>노트를 불러오지 못했어요</h1>
            <p className="muted">인터넷 연결을 확인하고 새로고침해 주세요.</p>
          </div>
        )}
        {typeof state === 'object' && (
          <article>
            <div className="shared-date">{formatDate(state.date)}</div>
            <h1 className="shared-title">{state.title}</h1>
            {(state.scripture || state.speaker || state.place) && (
              <dl className="shared-meta">
                {state.scripture && (
                  <div>
                    <dt>본문</dt>
                    <dd>{state.scripture}</dd>
                  </div>
                )}
                {state.speaker && (
                  <div>
                    <dt>설교자</dt>
                    <dd>{state.speaker}</dd>
                  </div>
                )}
                {state.place && (
                  <div>
                    <dt>장소</dt>
                    <dd>{state.place}</dd>
                  </div>
                )}
              </dl>
            )}
            {state.tags.length > 0 && (
              <div className="shared-tags">
                {state.tags.map((t) => (
                  <span key={t}>#{t}</span>
                ))}
              </div>
            )}
            <div className="body-read">
              {/* 성경 구절을 누르면 대한성서공회 온라인 성경(개역개정)이 열린다 */}
              <Markdown text={state.body} onRef={(r) => window.open(bskoreaUrl(r, 'GAE'), '_blank', 'noopener')} />
            </div>
          </article>
        )}
      </main>
      <footer className="shared-foot">
        <a href={home}>묵상노트</a>로 정리한 노트예요.
      </footer>
    </div>
  );
}
