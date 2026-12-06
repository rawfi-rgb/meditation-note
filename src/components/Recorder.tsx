import { useEffect, useRef, useState } from 'react';
import type { Folder } from '../lib/types';
import type { Store } from '../lib/store';
import type { AISettings } from '../ai/client';
import { transcribe } from '../ai/client';
import { organize } from '../ai/tasks';
import { putAudio } from '../lib/db';
import { formatDate, formatDuration, uid } from '../lib/util';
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

function pickMime(): string {
  const options = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
}

export function Recorder({ folders, defaultFolder, store, settings, onClose, onOpenNote, toast }: Props) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [folderId, setFolderId] = useState(defaultFolder);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [steps, setSteps] = useState<{ label: string; state: 'wait' | 'run' | 'ok' | 'fail' }[]>([]);
  const [autoAI, setAutoAI] = useState(true);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number>();
  const startedAt = useRef(0);
  const acc = useRef(0);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const raf = useRef<number>();

  const hasGemini = !!settings.geminiKey;

  useEffect(
    () => () => {
      clearInterval(timer.current);
      cancelAnimationFrame(raf.current!);
      stream.current?.getTracks().forEach((t) => t.stop());
      wake.current?.release().catch(() => {});
    },
    [],
  );

  const tick = () => setElapsed(acc.current + (Date.now() - startedAt.current) / 1000);

  const start = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
      stream.current = s;
      const mime = pickMime();
      const r = new MediaRecorder(s, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 });
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.start(5000);
      rec.current = r;
      startedAt.current = Date.now();
      acc.current = 0;
      timer.current = window.setInterval(tick, 500);
      setPhase('recording');
      // 녹음하는 동안 화면이 꺼지지 않게
      try {
        wake.current = await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null;
      } catch {
        /* 지원하지 않는 브라우저 */
      }
      // 입력 레벨 표시
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        setLevel(peak / 128);
        raf.current = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) {
      toast('마이크를 사용할 수 없어요. 브라우저의 마이크 권한을 확인해 주세요. ' + (e as Error).message, true);
    }
  };

  const pause = () => {
    rec.current?.pause();
    acc.current += (Date.now() - startedAt.current) / 1000;
    clearInterval(timer.current);
    setPhase('paused');
  };
  const resume = () => {
    rec.current?.resume();
    startedAt.current = Date.now();
    timer.current = window.setInterval(tick, 500);
    setPhase('recording');
  };

  const stop = () =>
    new Promise<Blob>((resolve) => {
      const r = rec.current!;
      r.onstop = () => resolve(new Blob(chunks.current, { type: r.mimeType || 'audio/webm' }));
      r.stop();
      clearInterval(timer.current);
      cancelAnimationFrame(raf.current!);
      stream.current?.getTracks().forEach((t) => t.stop());
      wake.current?.release().catch(() => {});
    });

  const process = async (blob: Blob, sourceName?: string) => {
    setPhase('working');
    // 1) 녹음부터 안전하게 저장 — AI가 실패해도 녹음은 남는다
    const audioId = uid();
    await putAudio(audioId, blob);
    const note = store.createNote(folderId, {
      title: sourceName ? sourceName.replace(/\.[^.]+$/, '') : `설교 녹음 · ${formatDate(new Date().toISOString())}`,
      audioId,
    });
    const useAI = autoAI && hasGemini;
    const list: { label: string; state: 'wait' | 'run' | 'ok' | 'fail' }[] = [
      { label: '녹음 저장', state: 'ok' },
      ...(useAI
        ? [
            { label: '받아쓰기 (Gemini)', state: 'wait' as const },
            { label: '설교 노트로 정리', state: 'wait' as const },
          ]
        : []),
    ];
    setSteps([...list]);
    if (!useAI) {
      setPhase('done');
      onOpenNote(note.id);
      return;
    }
    const mark = (i: number, state: 'run' | 'ok' | 'fail') => {
      list[i] = { ...list[i], state };
      setSteps([...list]);
    };
    try {
      mark(1, 'run');
      const transcript = (await transcribe(settings, blob)).trim();
      store.updateNote(note.id, { transcript, body: transcript }, { immediate: true });
      mark(1, 'ok');
      mark(2, 'run');
      const o = await organize(settings, transcript, folderId);
      store.updateNote(
        note.id,
        {
          title: o.title || note.title,
          body: o.body,
          tags: o.tags,
          meta: { speaker: o.speaker, place: o.place, scripture: o.scripture },
        },
        { immediate: true },
      );
      mark(2, 'ok');
      setPhase('done');
      onOpenNote(note.id);
    } catch (e) {
      const i = list.findIndex((s) => s.state === 'run');
      if (i >= 0) mark(i, 'fail');
      toast((e as Error).message + ' — 녹음은 노트에 저장되어 있어요.', true);
      setPhase('done');
      onOpenNote(note.id);
    }
  };

  const recording = phase === 'recording' || phase === 'paused';

  return (
    <div className="modal-bg" onClick={() => !recording && phase !== 'working' && onClose()}>
      <div className="modal rec" onClick={(e) => e.stopPropagation()}>
        <h2>설교 녹음 · 받아쓰기</h2>
        <p className="muted">
          녹음이 끝나면 AI가 받아 적고, 고른 폴더의 성격에 맞게 깔끔한 노트로 정리해 드려요.
        </p>

        <label className="field">
          <span>저장할 폴더</span>
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)} disabled={phase === 'working'}>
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
            <input type="checkbox" checked={autoAI} onChange={(e) => setAutoAI(e.target.checked)} /> 녹음이 끝나면 자동으로 받아쓰고 정리하기
          </label>
        )}

        <div className="rec-stage">
          <div className={`rec-dot ${phase === 'recording' ? 'live' : ''}`} style={{ transform: `scale(${1 + level * 0.8})` }} />
          <div className="rec-time">{formatDuration(elapsed)}</div>
          <div className="rec-state">
            {phase === 'ready' && '준비됨'}
            {phase === 'recording' && '녹음 중 — 화면을 켜 둔 채로 두세요'}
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
            {phase === 'working' && <li className="fine">설교 길이에 따라 1~3분 정도 걸려요.</li>}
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
                    if (f) process(f, f.name);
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
              <button className="btn primary" onClick={async () => process(await stop())}>
                끝내고 정리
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
