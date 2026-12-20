import { useEffect, useRef, useState } from 'react';
import type { Note } from '../lib/types';
import type { Store } from '../lib/store';
import type { AISettings } from '../ai/client';
import { askTheology } from '../ai/tasks';
import { Markdown } from './Markdown';
import { Icon } from './Icon';
import { listMarks } from '../lib/marks';
import {
  BOOKS,
  bskoreaUrl,
  formatReference,
  krvText,
  loadKrvBook,
  lookupVerses,
  verseKey,
  parseReference,
  versionName,
  VERSIONS,
  type BibleRef,
  type BibleView,
  type Bibles,
  type VersionId,
} from '../lib/bible';

export type PanelTab = 'ask' | 'bible';

interface Props {
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  note: Note | null;
  store: Store;
  settings: AISettings;
  bibles: Bibles;
  bibleView: BibleView;
  setBibleView: (v: BibleView) => void;
  bibleRef: BibleRef | null;
  setBibleRef: (r: BibleRef | null) => void;
  askSeed: { text: string; n: number; auto?: boolean } | null;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

let handledSeed = 0;

/** 고른 글을 질문으로 */
export const askPrompt = (text: string) => `“${text.slice(0, 600)}”\n\n이 부분을 성서신학적으로 풀어 주세요.`;

const SUGGESTIONS = [
  '이 본문의 역사적·문화적 배경은 무엇인가요?',
  '핵심 단어의 원어(히브리어/헬라어) 의미를 알려주세요',
  '이 예화가 본문의 뜻을 잘 드러내나요?',
  '이 본문은 성경 전체 흐름에서 어떤 위치에 있나요?',
  '해석이 갈리는 부분이 있나요?',
  '묵상 질문을 더 깊게 만들어 주세요',
];

export function SidePanel(p: Props) {
  return (
    <aside className="side">
      <div className="side-tabs">
        <button className={p.tab === 'ask' ? 'on' : ''} onClick={() => p.setTab('ask')}>
          질문
        </button>
        <button className={p.tab === 'bible' ? 'on' : ''} onClick={() => p.setTab('bible')}>
          성경
        </button>
        <button className="close" onClick={p.onClose} aria-label="닫기">
          <Icon name="close" size={16} />
        </button>
      </div>
      {p.tab === 'ask' ? <AskPanel {...p} /> : <BiblePanel {...p} />}
    </aside>
  );
}

function AskPanel({ note, store, settings, askSeed, setBibleRef, setTab, toast }: Props) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [scratch, setScratch] = useState<{ role: 'user' | 'assistant'; content: string; at: string }[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const history = note ? note.chat : scratch;

  useEffect(() => {
    // 같은 요청을 두 번 처리하지 않는다(탭을 바꿨다 돌아와도)
    if (!askSeed || askSeed.n === handledSeed) return;
    handledSeed = askSeed.n;
    if (askSeed.auto && askSeed.text) {
      send(askPrompt(askSeed.text));
      return;
    }
    setQ(askSeed.text ? askPrompt(askSeed.text) : '');
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askSeed]);

  const marks = note ? listMarks(note.body) : [];

  // 최신 Chrome에서는 scrollIntoView 가 Promise를 돌려준다 — effect가 그것을 반환하면 화면이 멈추므로 감싼다
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history.length, busy]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const now = new Date().toISOString();
    const withQ = [...history, { role: 'user' as const, content: question, at: now }];
    if (note) store.updateNote(note.id, { chat: withQ }, { immediate: true });
    else setScratch(withQ);
    setQ('');
    setBusy(true);
    try {
      const answer = await askTheology(settings, note, history.map(({ role, content }) => ({ role, content })), question);
      const next = [...withQ, { role: 'assistant' as const, content: answer, at: new Date().toISOString() }];
      if (note) store.updateNote(note.id, { chat: next }, { immediate: true });
      else setScratch(next);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const appendToNote = (content: string) => {
    if (!note) return;
    store.updateNote(note.id, { body: `${note.body.trimEnd()}\n\n---\n### 묵상 도움\n${content}\n` }, { immediate: true });
    toast('노트 끝에 붙였어요.');
  };

  return (
    <div className="ask">
      <div className="ask-scroll">
        {history.length === 0 && (
          <div className="ask-intro">
            <p>
              {note ? '이 노트의 말씀과 예화를 함께 보면서' : '노트 없이도'} 성서신학적 관점(원어, 역사적 배경, 문맥, 구속사적 흐름, 해석의 다양성)으로 답해 드려요.
            </p>
            <div className="suggest">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {history.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === 'assistant' ? (
              <>
                <Markdown
                  text={m.content}
                  onRef={(r) => {
                    setBibleRef(r);
                    setTab('bible');
                  }}
                />
                {note && (
                  <button className="link small" onClick={() => appendToNote(m.content)}>
                    노트에 붙이기
                  </button>
                )}
              </>
            ) : (
              <div className="msg-text">{m.content}</div>
            )}
          </div>
        ))}
        {busy && (
          <div className="msg assistant">
            <span className="spinner" /> 말씀을 살피는 중…
          </div>
        )}
        <div ref={endRef} />
      </div>
      {marks.length > 0 && (
        <div className="ask-marks" aria-label="표시한 부분">
          <span>표시한 부분</span>
          {marks.map((m) => (
            <button key={m} onClick={() => send(askPrompt(m))} title="이 부분 질문하기" disabled={busy}>
              {m.length > 28 ? m.slice(0, 28) + '…' : m}
            </button>
          ))}
        </div>
      )}
      <div className="ask-input">
        <textarea
          ref={inputRef}
          rows={3}
          value={q}
          placeholder="말씀, 예화, 단어의 뜻 등 무엇이든 물어보세요. 노트에서 글을 골라도 바로 물을 수 있어요."
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(q);
            }
          }}
        />
        <div className="ask-actions">
          {history.length > 0 && (
            <button
              className="link small"
              onClick={() => {
                if (!confirm('대화를 지울까요?')) return;
                if (note) store.updateNote(note.id, { chat: [] }, { immediate: true });
                else setScratch([]);
              }}
            >
              대화 지우기
            </button>
          )}
          <button className="btn primary" disabled={busy || !q.trim()} onClick={() => send(q)}>
            묻기
          </button>
        </div>
        <p className="fine">AI의 답은 참고용이에요. 성경 인용은 성경 탭에서 꼭 확인하세요.</p>
      </div>
    </div>
  );
}

function BiblePanel({ bibles, bibleView, setBibleView, bibleRef, setBibleRef, toast }: Props) {
  const [input, setInput] = useState(bibleRef ? formatReference(bibleRef) : '');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (bibleRef) setInput(formatReference(bibleRef));
  }, [bibleRef]);

  const go = (text: string) => {
    const r = parseReference(text);
    if (!r) return setErr('예: 요 3:16, 시편 23편, 롬 8:28-30 처럼 입력해 주세요.');
    setErr('');
    setBibleRef(r);
  };

  // 개역한글은 앱에 담긴 본문 — 책을 고르면 그 책 파일만 받아 온다
  const [krvState, setKrvState] = useState<'loading' | 'ready' | 'error'>('loading');
  const bookCode = bibleRef?.book.code;
  useEffect(() => {
    if (!bookCode) return;
    let alive = true;
    setKrvState(krvText[verseKey(bookCode, 1, 1)] ? 'ready' : 'loading');
    loadKrvBook(bookCode).then(
      () => alive && setKrvState('ready'),
      () => alive && setKrvState('error'),
    );
    return () => {
      alive = false;
    };
  }, [bookCode]);
  const texts: Bibles = krvState === 'ready' ? { ...bibles, KRV: krvText } : bibles;

  const shown: VersionId[] = bibleView === 'both' ? VERSIONS.map((v) => v.id) : [bibleView];
  const textual = shown.filter((v) => texts[v]);
  const chapterRef = bibleRef ? { book: bibleRef.book, chapter: bibleRef.chapter } : null;
  const step = (d: number) => {
    if (!bibleRef) return;
    const ch = bibleRef.chapter + d;
    const idx = BOOKS.indexOf(bibleRef.book);
    if (ch >= 1 && ch <= bibleRef.book.chapters) setBibleRef({ book: bibleRef.book, chapter: ch });
    else if (ch < 1 && idx > 0) setBibleRef({ book: BOOKS[idx - 1], chapter: BOOKS[idx - 1].chapters });
    else if (ch > bibleRef.book.chapters && idx < BOOKS.length - 1) setBibleRef({ book: BOOKS[idx + 1], chapter: 1 });
  };
  const inRange = (v: number) =>
    !!bibleRef?.verseStart && v >= bibleRef.verseStart && v <= (bibleRef.verseEnd ?? bibleRef.verseStart);

  const copy = (lines: string) => {
    navigator.clipboard?.writeText(lines);
    toast('복사했어요.');
  };

  // 본문이 있는 역본들을 절마다 나란히 놓는다
  const renderCompare = (r: BibleRef, vs: VersionId[]) => {
    const maps = vs.map((v) => new Map(lookupVerses(texts[v]!, r).map((x) => [x.verse, x.text])));
    const nums = [...new Set(maps.flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
    return (
      <div className="verses compare">
        {nums.map((n) => (
          <div key={n} className={`pair ${inRange(n) ? 'hl' : ''}`}>
            <sup>{n}</sup>
            {vs.map((v, i) => (
              <p key={v}>
                <span className="ver-tag">{versionName(v)}</span>
                {maps[i].get(n) ?? '—'}
              </p>
            ))}
          </div>
        ))}
        {nums.length > 0 && (
          <button
            className="link small"
            onClick={() =>
              copy(
                `${formatReference(r)}\n` +
                  nums.map((n) => vs.map((v, i) => `${n} [${versionName(v)}] ${maps[i].get(n) ?? ''}`).join('\n')).join('\n'),
              )
            }
          >
            복사
          </button>
        )}
      </div>
    );
  };

  // 본문 파일이 없는 개역개정·새번역은 대한성서공회 온라인 성경을 패널 안에 그대로 띄운다
  const renderSite = (r: BibleRef, v: VersionId) => {
    const url = bskoreaUrl(r, v);
    // 공회 페이지의 머리 메뉴가 길어서, 본문 칸(#tdBible1)으로 바로 내려가게 연다
    const frameUrl = `${url}#tdBible1`;
    return (
      <div key={v} className="bible-site">
        <iframe
          key={frameUrl}
          src={frameUrl}
          title={`${versionName(v)} ${formatReference(r)} — 대한성서공회`}
          sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          referrerPolicy="no-referrer"
        />
        <div className="bible-site-foot">
          <span>대한성서공회 온라인 성경 · {versionName(v)}</span>
          <a href={url} target="_blank" rel="noreferrer">
            새 창으로 <Icon name="external" size={12} />
          </a>
        </div>
      </div>
    );
  };

  const renderLink = (r: BibleRef, v: VersionId) => (
    <div key={v} className="bible-online">
      <a className="btn" href={bskoreaUrl(r, v)} target="_blank" rel="noreferrer">
        {versionName(v)}으로 열기 <Icon name="external" size={14} />
      </a>
    </div>
  );

  const renderOne = (r: BibleRef, v: VersionId) => {
    const text = texts[v];
    if (!text) {
      if (v === 'KRV')
        return (
          <p key={v} className="muted">
            {krvState === 'error' ? '개역한글 본문을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.' : '개역한글 본문을 불러오는 중…'}
          </p>
        );
      return renderSite(r, v);
    }
    const verses = lookupVerses(text, r);
    return (
      <div key={v} className="verses">
        {bibleView === 'both' && <div className="ver-head">{versionName(v)}</div>}
        {verses.length === 0 && <p className="muted">가져온 {versionName(v)} 파일에 이 구절이 없어요.</p>}
        {verses.map((x) => (
          <p key={x.verse} className={inRange(x.verse) ? 'hl' : ''}>
            <sup>{x.verse}</sup>
            {x.text}
          </p>
        ))}
        {verses.length > 0 && (
          <button
            className="link small"
            onClick={() => copy(`${formatReference(r)} (${versionName(v)})\n` + verses.map((x) => `${x.verse} ${x.text}`).join('\n'))}
          >
            복사
          </button>
        )}
      </div>
    );
  };

  const missing = shown.filter((v) => !texts[v] && v !== 'KRV');

  return (
    <div className="bible">
      <div className="seg wide ver-seg">
        {VERSIONS.map((v) => (
          <button key={v.id} className={bibleView === v.id ? 'on' : ''} onClick={() => setBibleView(v.id)}>
            {v.name}
          </button>
        ))}
        <button className={bibleView === 'both' ? 'on' : ''} onClick={() => setBibleView('both')}>
          나란히
        </button>
      </div>
      <form
        className="bible-search"
        onSubmit={(e) => {
          e.preventDefault();
          go(input);
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="요 3:16 · 시편 23편 · 롬 8:28-30" />
        <button className="btn primary">찾기</button>
      </form>
      {err && <p className="err">{err}</p>}

      {bibleRef ? (
        <>
          <div className="bible-head">
            <button className="icon-btn" onClick={() => step(-1)} aria-label="이전 장">
              ‹
            </button>
            <h3>{formatReference(bibleRef)}</h3>
            <button className="icon-btn" onClick={() => step(1)} aria-label="다음 장">
              ›
            </button>
          </div>
          {bibleRef.verseStart && missing.length < shown.length && (
            <button className="link small" onClick={() => chapterRef && setBibleRef(chapterRef)}>
              장 전체 보기
            </button>
          )}
          {bibleView !== 'both' ? (
            renderOne(bibleRef, bibleView)
          ) : (
            <>
              {textual.length >= 2 ? renderCompare(bibleRef, textual) : textual.map((v) => renderOne(bibleRef, v))}
              {textual.length === 0 && renderOne(bibleRef, 'KRV')}
              {missing.length > 0 && <div className="bible-links">{missing.map((v) => renderLink(bibleRef, v))}</div>}
            </>
          )}
          {missing.length > 0 && (
            <p className="fine">
              {missing.map(versionName).join('·')}은 대한성서공회 저작물이라 공회 온라인 성경을 그대로 보여 드려요. 갖고 계신 본문 파일을 설정 › 성경 본문에서 넣으면 이 자리에 본문이 바로 나오고, 고르거나 복사할 수 있어요.
            </p>
          )}
          {shown.includes('KRV') && texts.KRV && (
            <p className="fine">개역한글판 — 대한성서공회 번역(1961). 저작재산권 보호 기간이 끝나 앱에 담아 둔 본문이에요.</p>
          )}
        </>
      ) : (
        <div className="book-grid">
          <p className="muted">구절을 입력하거나 책을 고르세요.</p>
          <div className="testament">구약</div>
          <div className="books">
            {BOOKS.slice(0, 39).map((b) => (
              <button key={b.code} onClick={() => setBibleRef({ book: b, chapter: 1 })} title={b.name}>
                {b.abbr}
              </button>
            ))}
          </div>
          <div className="testament">신약</div>
          <div className="books">
            {BOOKS.slice(39).map((b) => (
              <button key={b.code} onClick={() => setBibleRef({ book: b, chapter: 1 })} title={b.name}>
                {b.abbr}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
