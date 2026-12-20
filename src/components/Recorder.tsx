import { useEffect, useRef, useState } from 'react';
import type { Folder } from '../lib/types';
import type { Store } from '../lib/store';
import type { AISettings } from '../ai/client';
import { geminiWaits, QuotaError, transcribe, transcribeLong } from '../ai/client';
import { organize, type Organized } from '../ai/tasks';
import { putAudio } from '../lib/db';
import { formatDate, formatDuration, uid } from '../lib/util';
import { findGaps, gapMarker, joinSegments } from '../lib/segments';
import { childrenOf } from './Sidebar';
import { Icon } from './Icon';

interface Props {
  folders: Folder[];
  defaultFolder: string;
  store: Store;
  settings: AISettings;
  onClose: () => void;
  onOpenNote: (id: string) => void;
  toast: (msg: string, error?: boolean) => void;
}

type Phase = 'ready' | 'recording' | 'paused' | 'working' | 'done';
type StepState = 'wait' | 'run' | 'ok' | 'fail';

/**
 * 녹음하는 동안 5분마다 잘라 미리 받아쓴다 — 끝나고 기다리는 시간이 마지막 토막만큼으로 줄어든다.
 * Gemini 무료 한도는 하루 요청 수로 정해져 있어, 너무 잘게(1분) 자르면 긴 설교 한 편에 한도를 다 쓴다.
 */
const SEGMENT_MS = (import.meta.env.DEV && Number(localStorage.getItem('mn:dev-segment-ms'))) || 5 * 60 * 1000;

function pickMime(): string {
  const options = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
}

export function Recorder({ folders, defaultFolder, store, settings, onClose, onOpenNote, toast }: Props) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [folderId, setFolderId] = useState(defaultFolder);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [steps, setSteps] = useState<{ label: string; state: StepState }[]>([]);
  const [autoAI, setAutoAI] = useState(true);
  const [mini, setMini] = useState(false);
  const [live, setLive] = useState({ done: 0, total: 0 });

  const storeRef = useRef(store);
  storeRef.current = store;
  const noteId = useRef<string | null>(null);
  const mime = useRef('');
  const stream = useRef<MediaStream | null>(null);
  // 전체 녹음(노트에 저장해 다시 듣기용)
  const full = useRef<MediaRecorder | null>(null);
  const fullChunks = useRef<Blob[]>([]);
  // 받아쓰기용 토막
  const seg = useRef<MediaRecorder | null>(null);
  const segStream = useRef<MediaStream | null>(null);
  const segTimer = useRef<number>();
  const segTexts = useRef<(string | null)[]>([]);
  const segJobs = useRef<Promise<void>[]>([]);
  // 받아쓰지 못한 토막 — 끝날 때 이것만 다시 보낸다
  const segRetry = useRef<{ i: number; blob: Blob; start: number; end: number }[]>([]);
  const dailyQuota = useRef<unknown>(null);
  const running = useRef(false);
  const [waitSec, setWaitSec] = useState(0);
  const liveOn = useRef(false);

  const timer = useRef<number>();
  const startedAt = useRef(0);
  const acc = useRef(0);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const raf = useRef<number>();
  const audioCtx = useRef<AudioContext | null>(null);

  const hasGemini = !!settings.geminiKey;
  const recording = phase === 'recording' || phase === 'paused';
  const busy = recording || phase === 'working';

  // 녹음 중에 창(탭)을 닫으려 하면 한 번 묻는다
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  useEffect(
    () => () => {
      clearInterval(timer.current);
      clearInterval(segTimer.current);
      cancelAnimationFrame(raf.current!);
      stream.current?.getTracks().forEach((t) => t.stop());
      segStream.current?.getTracks().forEach((t) => t.stop());
      audioCtx.current?.close().catch(() => {});
      wake.current?.release().catch(() => {});
    },
    [],
  );

  /** 녹음된 길이(초) — 잠시 멈춘 시간은 빼고, 저장되는 녹음 파일의 시각과 같다 */
  const recSec = () => acc.current + (running.current ? (Date.now() - startedAt.current) / 1000 : 0);
  const tick = () => setElapsed(recSec());

  // Gemini 한도 때문에 잠시 기다리는 동안 막대에 알려 준다
  useEffect(() => {
    let t: number | undefined;
    const on = (sec: number) => {
      setWaitSec(sec);
      clearTimeout(t);
      t = window.setTimeout(() => setWaitSec(0), sec * 1000);
    };
    geminiWaits.add(on);
    return () => {
      geminiWaits.delete(on);
      clearTimeout(t);
    };
  }, []);

  // ---------- 받아쓰기 토막 ----------

  const showLive = () => {
    const id = noteId.current;
    if (!id) return;
    const texts = segTexts.current;
    setLive({ done: texts.filter((x) => x !== null).length, total: texts.length });
    // 지금까지 받아쓴 내용을 노트의 '녹음 원문'에 바로 보여 준다
    storeRef.current.updateNote(id, { transcript: joinSegments(texts) });
  };

  const transcribeSegment = (blob: Blob, start: number, end: number) => {
    const i = segTexts.current.length;
    segTexts.current.push(null);
    showLive();
    const failed = () => {
      segRetry.current.push({ i, blob, start, end });
      segTexts.current[i] = gapMarker(start, end);
      showLive();
    };
    // 오늘 한도를 이미 다 썼으면 더 보내지 않고 끝난 뒤(또는 나중에) 받아쓴다
    if (dailyQuota.current) return failed();
    const job = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          segTexts.current[i] = (await transcribe(settings, blob)).trim();
          showLive();
          return;
        } catch (e) {
          if (e instanceof QuotaError && e.daily) {
            dailyQuota.current = e;
            break;
          }
        }
      }
      failed();
    })();
    segJobs.current.push(job);
  };

  /** 받아쓰기용 녹음기를 새로 시작한다 (토막마다 따로 열 수 있는 파일이 되도록) */
  const startSegment = () => {
    const s = segStream.current;
    if (!s) return;
    const r = new MediaRecorder(s, { ...(mime.current ? { mimeType: mime.current } : {}), audioBitsPerSecond: 32000 });
    const parts: Blob[] = [];
    const from = recSec();
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = () => {
      const blob = new Blob(parts, { type: r.mimeType || 'audio/webm' });
      if (blob.size > 2000) transcribeSegment(blob, from, recSec());
    };
    r.start();
    seg.current = r;
  };

  /** 다음 토막을 먼저 시작하고 앞 토막을 닫는다 — 이어지는 곳에서 말이 빠지지 않게 */
  const rotateSegment = () => {
    if (seg.current?.state !== 'recording') return;
    const prev = seg.current;
    startSegment();
    prev.stop();
  };

  // ---------- 녹음 ----------

  const start = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
      stream.current = s;
      mime.current = pickMime();
      const r = new MediaRecorder(s, { ...(mime.current ? { mimeType: mime.current } : {}), audioBitsPerSecond: 32000 });
      fullChunks.current = [];
      r.ondataavailable = (e) => e.data.size && fullChunks.current.push(e.data);
      r.start(5000);
      full.current = r;

      // 녹음을 시작하자마자 노트를 만들어 연다 — 듣는 동안 여기에 메모하면 된다
      const note = store.createNote(folderId, { title: `설교 녹음 · ${formatDate(new Date().toISOString())}` });
      noteId.current = note.id;
      onOpenNote(note.id);

      segTexts.current = [];
      segJobs.current = [];
      segRetry.current = [];
      dailyQuota.current = null;
      liveOn.current = false;
      if (autoAI && hasGemini) {
        try {
          segStream.current = s.clone();
          startSegment();
          segTimer.current = window.setInterval(rotateSegment, SEGMENT_MS);
          liveOn.current = true;
        } catch {
          segStream.current?.getTracks().forEach((t) => t.stop());
          segStream.current = null; // 이 브라우저는 동시에 두 개를 녹음하지 못한다 — 끝나고 한 번에 받아쓴다
        }
      }

      startedAt.current = Date.now();
      acc.current = 0;
      running.current = true;
      timer.current = window.setInterval(tick, 500);
      setPhase('recording');
      setMini(true);
      try {
        wake.current = (await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen')) ?? null;
      } catch {
        /* 지원하지 않는 브라우저 */
      }
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize);
      let last = 0;
      const loop = (t: number) => {
        if (t - last > 80) {
          an.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
          setLevel(peak / 128);
          last = t;
        }
        raf.current = requestAnimationFrame(loop);
      };
      raf.current = requestAnimationFrame(loop);
    } catch (e) {
      toast('마이크를 사용할 수 없어요. 브라우저의 마이크 권한을 확인해 주세요. ' + (e as Error).message, true);
    }
  };

  const pause = () => {
    full.current?.pause();
    seg.current?.pause();
    acc.current += (Date.now() - startedAt.current) / 1000;
    running.current = false;
    clearInterval(timer.current);
    setPhase('paused');
  };
  const resume = () => {
    full.current?.resume();
    seg.current?.resume();
    startedAt.current = Date.now();
    running.current = true;
    timer.current = window.setInterval(tick, 500);
    setPhase('recording');
  };

  const stopAll = () =>
    new Promise<Blob>((resolve) => {
      clearInterval(timer.current);
      clearInterval(segTimer.current);
      cancelAnimationFrame(raf.current!);
      setLevel(0);
      if (running.current) acc.current += (Date.now() - startedAt.current) / 1000;
      running.current = false;
      const r = full.current!;
      r.onstop = () => {
        stream.current?.getTracks().forEach((t) => t.stop());
        segStream.current?.getTracks().forEach((t) => t.stop());
        audioCtx.current?.close().catch(() => {});
        wake.current?.release().catch(() => {});
        resolve(new Blob(fullChunks.current, { type: r.mimeType || 'audio/webm' }));
      };
      if (seg.current && seg.current.state !== 'inactive') seg.current.stop(); // 마지막 토막
      r.stop();
    });

  // ---------- 끝난 뒤 ----------

  const runSteps = async (id: string, blob: Blob, fallbackTitle: string) => {
    setPhase('working');
    const audioId = uid();
    await putAudio(audioId, blob);
    storeRef.current.updateNote(id, { audioId }, { immediate: true });

    const useAI = autoAI && hasGemini;
    const list: { label: string; state: StepState }[] = [
      { label: '녹음 저장', state: 'ok' },
      ...(useAI
        ? [
            { label: '받아쓰기 (Gemini)', state: 'wait' as StepState },
            { label: '설교 노트로 정리', state: 'wait' as StepState },
          ]
        : []),
    ];
    setSteps([...list]);
    if (!useAI) {
      setPhase('done');
      return;
    }
    const mark = (i: number, state: StepState, label?: string) => {
      list[i] = { ...list[i], state, ...(label ? { label } : {}) };
      setSteps([...list]);
    };
    const progress = (done: number, total: number) => mark(1, 'run', `받아쓰기 (Gemini) ${done}/${total}`);
    try {
      mark(1, 'run');
      let transcript: string;
      let reason: unknown = dailyQuota.current;
      if (liveOn.current) {
        // 마지막 토막의 onstop 이 일을 하나 더 넣을 수 있으니 잠깐 기다렸다가 모두 끝나길 기다린다
        await new Promise((r) => setTimeout(r, 300));
        await Promise.all(segJobs.current);
        // 받아쓰지 못한 토막만 하나씩 다시 보낸다 (전체를 다시 보내면 한도를 더 쓴다)
        const retry = segRetry.current;
        for (let k = 0; k < retry.length; k++) {
          progress(k, retry.length);
          try {
            segTexts.current[retry[k].i] = (await transcribe(settings, retry[k].blob)).trim();
          } catch (e) {
            reason = e;
            if (e instanceof QuotaError && e.daily) break;
          }
        }
        transcript = joinSegments(segTexts.current);
      } else {
        try {
          transcript = (await transcribeLong(settings, blob, undefined, progress)).trim();
        } catch (e) {
          transcript = '';
          reason = e;
        }
      }
      storeRef.current.updateNote(id, { transcript }, { immediate: true });
      const gaps = findGaps(transcript).length;
      if (!transcript || gaps) {
        // 빠진 곳이 있으면 정리하지 않는다 — 반쪽 노트가 되지 않게. 받아쓴 부분은 노트에 남아 있다.
        mark(1, 'fail', transcript ? `받아쓰기 — ${gaps}구간 빠짐` : '받아쓰기');
        const why = reason instanceof Error ? reason.message : '받아쓰기에 실패했어요.';
        toast(
          (reason instanceof QuotaError && reason.daily
            ? why
            : `${why} 녹음은 노트에 저장되어 있으니, 노트의 ‘빠진 부분 받아쓰기’를 누르면 빠진 곳만 다시 받아써요.`) +
            (transcript ? ' 받아쓴 부분은 ‘녹음 원문’에 있어요.' : ''),
          true,
        );
        setPhase('done');
        return;
      }
      mark(1, 'ok', '받아쓰기 (Gemini)');

      mark(2, 'run');
      // 듣는 동안 적은 메모는 지우지 않고 정리된 노트 아래에 붙인다
      const before = storeRef.current.data?.notes.find((n) => n.id === id);
      const memo = (before?.body ?? '').trim();
      const withMemo = (body: string) => (memo ? `${body}\n\n## 들으며 적은 메모\n${memo}` : body);
      const apply = (o: Organized, done: boolean) =>
        storeRef.current.updateNote(
          id,
          {
            title: o.title || before?.title || fallbackTitle,
            body: withMemo(o.body),
            tags: o.tags,
            meta: { speaker: o.speaker, place: o.place, scripture: o.scripture },
          },
          { immediate: done },
        );
      // 정리하는 글이 써지는 대로 노트에 보여 준다
      let o: Organized;
      try {
        o = await organize(settings, transcript, folderId, undefined, (part) => apply(part, false));
      } catch (e) {
        // 정리가 중간에 멈추면 메모와 받아쓴 원문만 남긴다
        storeRef.current.updateNote(id, { body: before?.body ?? '' }, { immediate: true });
        throw e;
      }
      apply(o, true);
      mark(2, 'ok');
    } catch (e) {
      const i = list.findIndex((s) => s.state === 'run');
      if (i >= 0) mark(i, 'fail');
      toast((e as Error).message + ' — 녹음은 노트에 저장되어 있어요.', true);
    }
    setPhase('done');
  };

  const finish = async () => {
    const blob = await stopAll();
    await runSteps(noteId.current!, blob, `설교 녹음 · ${formatDate(new Date().toISOString())}`);
  };

  const uploadFile = async (f: File) => {
    const note = store.createNote(folderId, { title: f.name.replace(/\.[^.]+$/, '') });
    noteId.current = note.id;
    liveOn.current = false;
    onOpenNote(note.id);
    setMini(true);
    await runSteps(note.id, f, note.title);
  };

  const close = () => {
    if (busy) setMini(true);
    else onClose();
  };

  const stepText = () => {
    const run = steps.find((s) => s.state === 'run');
    if (run) return `${run.label} 중…${waitSec ? ` (Gemini 한도로 ${waitSec}초 기다리는 중)` : ''}`;
    if (steps.some((s) => s.state === 'fail')) return '일부 단계가 실패했어요';
    return '정리가 끝났어요';
  };

  const waitText = waitSec ? ` · Gemini 한도로 ${waitSec}초 기다리는 중` : '';
  const liveText = (liveOn.current ? `녹음 중 · 받아쓰기 ${live.done}/${live.total}토막` : '녹음 중') + waitText;

  // ---------- 화면 아래 작은 막대 ----------
  if (mini && phase !== 'ready') {
    return (
      <div className={`rec-dock ${phase}`} role="region" aria-label="설교 녹음">
        <div className={`rec-dot ${phase === 'recording' ? 'live' : ''}`} style={{ transform: `scale(${1 + level * 0.6})` }} />
        <div className="rec-dock-info">
          <strong>{recording ? formatDuration(elapsed) : phase === 'working' ? '처리 중' : '완료'}</strong>
          <span>
            {phase === 'recording' && liveText}
            {phase === 'paused' && '일시정지'}
            {(phase === 'working' || phase === 'done') && stepText()}
          </span>
        </div>
        <div className="rec-dock-actions">
          {phase === 'recording' && (
            <button className="btn" onClick={pause} title="일시정지" aria-label="일시정지">
              <Icon name="pause" size={14} />
            </button>
          )}
          {phase === 'paused' && (
            <button className="btn" onClick={resume}>
              계속
            </button>
          )}
          {recording && (
            <button className="btn primary" onClick={finish}>
              끝내고 정리
            </button>
          )}
          {phase === 'working' && <span className="spinner" />}
          <button className="btn ghost" onClick={() => setMini(false)}>
            펼치기
          </button>
          {phase === 'done' && (
            <button className="btn ghost" onClick={onClose} title="닫기" aria-label="닫기">
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal rec" onClick={(e) => e.stopPropagation()}>
        <h2>설교 녹음 · 받아쓰기</h2>
        <p className="muted">
          녹음을 시작하면 이 창은 화면 아래로 작게 접혀요. 듣는 동안 노트에 메모하고 성경도 찾아보세요. 받아쓰기는 녹음하면서 미리 해 두고, 끝나면 고른
          폴더의 성격에 맞게 정리해 드려요.
        </p>

        <label className="field">
          <span>저장할 폴더</span>
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)} disabled={phase !== 'ready'}>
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
        </label>

        {!hasGemini && (
          <p className="warn">받아쓰기는 Gemini가 합니다. 설정에서 Gemini API 키를 넣으면 자동으로 받아 적어요. (지금은 녹음만 저장돼요)</p>
        )}
        {hasGemini && (
          <label className="check-row">
            <input type="checkbox" checked={autoAI} disabled={phase !== 'ready'} onChange={(e) => setAutoAI(e.target.checked)} /> 녹음하면서 받아쓰고, 끝나면 정리하기
          </label>
        )}

        <div className="rec-stage">
          <div className={`rec-dot ${phase === 'recording' ? 'live' : ''}`} style={{ transform: `scale(${1 + level * 0.8})` }} />
          <div className="rec-time">{formatDuration(elapsed)}</div>
          <div className="rec-state">
            {phase === 'ready' && '준비됨'}
            {phase === 'recording' && liveText}
            {phase === 'paused' && '일시정지'}
            {phase === 'working' && '처리 중…'}
            {phase === 'done' && '완료'}
          </div>
        </div>

        {steps.length > 0 && (
          <ul className="steps">
            {steps.map((s) => (
              <li key={s.label} className={s.state}>
                <span>{s.state === 'ok' ? <Icon name="check" size={14} /> : s.state === 'fail' ? <Icon name="close" size={14} /> : s.state === 'run' ? <span className="spinner" /> : <span className="dot" />}</span>
                {s.label}
              </li>
            ))}
            {phase === 'working' && <li className="fine">{liveOn.current ? '거의 다 됐어요. 보통 1분 안에 끝나요.' : '설교 길이에 따라 1~3분 정도 걸려요.'}</li>}
          </ul>
        )}

        <div className="modal-actions">
          {phase === 'ready' && (
            <>
              <label className="btn">
                오디오 파일 올리기
                <input
                  type="file"
                  accept="audio/*,.m4a,.mp3,.wav,.webm,.aac"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadFile(f);
                  }}
                />
              </label>
              <div className="spacer" />
              <button className="btn" onClick={onClose}>
                닫기
              </button>
              <button className="btn rec-btn" onClick={start}>
                <span className="rec-dot" /> 녹음 시작
              </button>
            </>
          )}
          {recording && (
            <>
              <div className="spacer" />
              {phase === 'recording' ? (
                <button className="btn" onClick={pause}>
                  <Icon name="pause" size={14} /> 일시정지
                </button>
              ) : (
                <button className="btn" onClick={resume}>
                  계속
                </button>
              )}
              <button className="btn" onClick={() => setMini(true)}>
                접어 두기
              </button>
              <button className="btn primary" onClick={finish}>
                끝내고 정리
              </button>
            </>
          )}
          {phase === 'working' && (
            <>
              <div className="spacer" />
              <button className="btn" onClick={() => setMini(true)}>
                접어 두기
              </button>
            </>
          )}
          {phase === 'done' && (
            <>
              <div className="spacer" />
              <button className="btn primary" onClick={onClose}>
                노트 보기
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
