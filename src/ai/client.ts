// Claude / Gemini 연동. API 키는 이 기기에 저장되고, 로그인하면 내 계정(Firestore, 본인만 읽기 가능)에도 저장돼
// 다른 기기에서 다시 넣지 않아도 된다. 요청은 각 회사 서버로 바로 간다.
import { blobToBase64 } from '../lib/util';
import { canSplitAudio, mapLimit, sliceAudio, splitAudio, wavSeconds } from '../lib/audio-split';
import { findGaps, gapMarker } from '../lib/segments';

export type Provider = 'claude' | 'gemini';

export interface AISettings {
  provider: Provider;
  claudeKey: string;
  geminiKey: string;
  claudeModel: string;
  /** 정리·다듬기·분류처럼 가벼운 일에 쓰는 Claude 모델 (Sonnet보다 훨씬 싸다) */
  claudeLightModel?: string;
  geminiModel: string;
  /** 마지막으로 바꾼 시각 — 기기끼리 맞출 때 더 최근 것을 쓴다 */
  updatedAt?: string;
}

export const DEFAULT_SETTINGS: AISettings = {
  provider: 'gemini',
  claudeKey: '',
  geminiKey: '',
  claudeModel: 'claude-sonnet-5-5',
  claudeLightModel: 'claude-haiku-5-5',
  geminiModel: 'gemini-3.8-flash',
};

/** Claude 요청 옵션. light = 가벼운 모델로, cache = 같은 앞부분(노트·이전 대화)을 다시 보낼 때 싸게 */
interface ClaudeOpts {
  maxTokens?: number;
  signal?: AbortSignal;
  light?: boolean;
  cache?: boolean;
}

/** Claude 요청 본문 — 모델 고르기와 캐시 표시를 한곳에서 */
function claudeBody(s: AISettings, system: string, turns: Turn[], opts: ClaudeOpts, extra: object) {
  return JSON.stringify({
    model: opts.light ? s.claudeLightModel || DEFAULT_SETTINGS.claudeLightModel : s.claudeModel,
    max_tokens: opts.maxTokens ?? 8000,
    ...extra,
    // 질문 대화는 노트 본문과 앞선 대화를 매번 다시 보낸다 — 캐시해 두면 다음 질문에서 그 부분이 1/10 값이 된다
    ...(opts.cache ? { cache_control: { type: 'ephemeral' } } : {}),
    system,
    messages: turns.map((t) => ({ role: t.role, content: t.content })),
  });
}

const KEY = 'rawfi-meditation-note.ai';

// 서비스가 끝난 Gemini 모델 — 저장된 설정에 남아 있으면 현재 기본 모델로 바꾼다 (404 방지)
const RETIRED_GEMINI = /^gemini-(1\.|2\.0|2\.5)/;

export function withCurrentModels<T extends Partial<AISettings>>(s: T): T {
  if (s.geminiModel && RETIRED_GEMINI.test(s.geminiModel)) return { ...s, geminiModel: DEFAULT_SETTINGS.geminiModel };
  return s;
}

export function loadSettings(): AISettings {
  try {
    return withCurrentModels({ ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AISettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

const hasKey = (s: Partial<AISettings> | null | undefined) => !!(s?.claudeKey || s?.geminiKey);

/**
 * 이 기기 설정과 계정에 저장된 설정 중 어느 쪽을 쓸지.
 * - 'remote': 계정 것을 받아 쓴다  - 'local': 이 기기 것을 계정에 올린다  - 'same': 할 일 없음
 */
export function pickSettings(local: AISettings, remote: Partial<AISettings> | null | undefined): 'local' | 'remote' | 'same' {
  if (!hasKey(remote)) return hasKey(local) ? 'local' : 'same';
  if (!hasKey(local)) return 'remote';
  const l = local.updatedAt ?? '';
  const r = remote!.updatedAt ?? '';
  if (l === r) return 'same';
  return r > l ? 'remote' : 'local';
}

export function activeProvider(s: AISettings): Provider | null {
  if (s.provider === 'claude' && s.claudeKey) return 'claude';
  if (s.provider === 'gemini' && s.geminiKey) return 'gemini';
  if (s.geminiKey) return 'gemini';
  if (s.claudeKey) return 'claude';
  return null;
}

export class AIError extends Error {}
/** Gemini 사용 한도에 걸림. daily = 오늘 몫을 다 씀(기다려도 소용없음) */
export class QuotaError extends AIError {
  constructor(
    message: string,
    public daily: boolean,
  ) {
    super(message);
  }
}

/** 구글 무료 한도가 다시 차는 때(미국 서부 자정)를 이 기기 시각으로 */
export function quotaResetLabel(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const reset = new Date(now.getTime() + ((24 - h) * 60 - m) * 60000);
  const time = reset.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return reset.toDateString() === now.toDateString() ? `오늘 ${time}` : `내일 ${time}`;
}

const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        rej(new DOMException('중단됨', 'AbortError'));
      },
      { once: true },
    );
  });

/** 한도 때문에 기다리는 동안 화면에 알려 줄 곳 (초 단위) */
export const geminiWaits = new Set<(sec: number) => void>();
// 한 요청이 429를 받으면 다른 요청도 함께 쉰다 — 동시에 두드려 한도를 더 깎지 않게
let coolUntil = 0;

/**
 * Gemini 요청. 429(분당 한도)·500·503(혼잡)이면 Gemini가 알려 준 시간만큼 기다렸다 다시 보낸다.
 * 하루 한도를 다 쓴 경우는 기다려도 소용없으니 바로 알린다.
 */
async function geminiFetch(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const wait = coolUntil - Date.now();
    if (wait > 0) await sleep(wait, init.signal);
    const res = await fetch(url, init);
    if (res.status !== 429 && res.status !== 500 && res.status !== 503) return res;
    const data = await res.json().catch(() => ({}));
    const details: { '@type'?: string; retryDelay?: string }[] = data?.error?.details ?? [];
    const info = JSON.stringify(details) + ' ' + (data?.error?.message ?? '');
    if (res.status === 429 && /PerDay|per day|daily/i.test(info))
      throw new QuotaError(
        `오늘 Gemini 무료 사용 횟수를 다 썼어요 (429). ${quotaResetLabel()}쯤 다시 채워져요. 녹음은 노트에 저장되어 있으니 그때 노트의 ‘빠진 부분 받아쓰기’를 누르세요.`,
        true,
      );
    if (attempt >= 5)
      throw new QuotaError(
        res.status === 429
          ? 'Gemini 요청이 몰려 잠시 막혔어요 (429). 1~2분 뒤 다시 해 주세요.'
          : `Gemini 서버가 붐벼요 (${res.status}). 잠시 뒤 다시 해 주세요.`,
        false,
      );
    const hinted = details.find((d) => String(d['@type']).endsWith('RetryInfo'))?.retryDelay;
    const sec = Math.min(90, hinted ? parseFloat(hinted) || 20 : 4 * 2 ** attempt);
    coolUntil = Math.max(coolUntil, Date.now() + (sec + Math.random() * 2) * 1000);
    geminiWaits.forEach((f) => f(Math.ceil(sec)));
  }
}

/** Gemini가 한도에 걸렸고 Claude 키가 있으면 Claude로 넘긴다 (받아쓰기는 Gemini만 할 수 있다) */
const canFallBack = (s: AISettings, e: unknown) => e instanceof QuotaError && !!s.claudeKey;

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

export async function generate(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; json?: boolean; fast?: boolean; light?: boolean; cache?: boolean; signal?: AbortSignal } = {},
): Promise<string> {
  const p = activeProvider(s);
  if (!p) throw new AIError('설정에서 Claude 또는 Gemini API 키를 먼저 입력해 주세요.');
  if (p === 'claude') return claude(s, system, turns, opts);
  try {
    return await gemini(s, system, turns, opts);
  } catch (e) {
    if (canFallBack(s, e)) return claude(s, system, turns, opts);
    throw e;
  }
}

// ---------- 흘려 받기 (긴 정리를 쓰는 대로 화면에 보여 준다) ----------

/** SSE 응답에서 data: 줄을 하나씩 꺼낸다 */
async function* sseData(res: Response): AsyncGenerator<unknown> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        yield JSON.parse(data);
      } catch {
        /* 잘린 줄은 건너뛴다 */
      }
    }
  }
}

/** 설정이 지원되지 않는다는 400이면 그 설정 없이 한 번 더 보낸다 */
const unsupported = (e: unknown, word: RegExp) => e instanceof AIError && /\(400\)/.test(e.message) && word.test(e.message);

/**
 * generate 와 같지만 글이 생기는 대로 onText(지금까지의 전체 글)를 부른다.
 * fast: 깊이 생각하지 않아도 되는 일(정리 등) — Claude는 노력 수준을 낮추고, Gemini는 생각을 줄인다.
 */
export async function generateStream(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; fast?: boolean; light?: boolean; signal?: AbortSignal },
  onText: (text: string) => void,
): Promise<string> {
  const p = activeProvider(s);
  if (!p) throw new AIError('설정에서 Claude 또는 Gemini API 키를 먼저 입력해 주세요.');
  if (p === 'claude') {
    try {
      return await claudeStream(s, system, turns, opts, onText, !!opts.fast);
    } catch (e) {
      if (opts.fast && unsupported(e, /effort|output_config/i)) return claudeStream(s, system, turns, opts, onText, false);
      throw e;
    }
  }
  try {
    return await geminiStream(s, system, turns, opts, onText, !!opts.fast);
  } catch (e) {
    if (opts.fast && unsupported(e, /thinking/i)) return geminiStream(s, system, turns, opts, onText, false);
    if (canFallBack(s, e)) return claudeStream(s, system, turns, opts, onText, false);
    throw e;
  }
}

async function claudeStream(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: ClaudeOpts,
  onText: (text: string) => void,
  lowEffort: boolean,
): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: opts.signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': s.claudeKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: claudeBody(s, system, turns, opts, { stream: true, ...(lowEffort ? { output_config: { effort: 'low' } } : {}) }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new AIError(`Claude 오류 (${res.status}): ${data?.error?.message ?? res.statusText}`);
  }
  let text = '';
  for await (const ev of sseData(res)) {
    const e = ev as { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } };
    if (e.type === 'error') throw new AIError(`Claude 오류: ${e.error?.message ?? '알 수 없음'}`);
    if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) {
      text += e.delta.text;
      onText(text);
    }
  }
  return text;
}

async function geminiStream(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; signal?: AbortSignal },
  onText: (text: string) => void,
  lowThinking: boolean,
): Promise<string> {
  const res = await geminiFetch(`${GEMINI}/v1beta/models/${encodeURIComponent(s.geminiModel)}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    signal: opts.signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': s.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
      generationConfig: {
        maxOutputTokens: opts.maxTokens ?? 8000,
        ...(lowThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
      },
    }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 404)
      throw new AIError(`Gemini 모델 "${s.geminiModel}"을(를) 찾을 수 없어요. 설정의 Gemini 모델을 ${DEFAULT_SETTINGS.geminiModel}(으)로 바꿔 보세요.`);
    throw new AIError(`Gemini 오류 (${res.status}): ${data?.error?.message ?? res.statusText}`);
  }
  let text = '';
  for await (const ev of sseData(res)) {
    const parts = (ev as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }).candidates?.[0]?.content?.parts ?? [];
    const add = parts.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
    if (add) {
      text += add;
      onText(text);
    }
  }
  if (!text) throw new AIError('Gemini가 빈 응답을 보냈습니다.');
  return text;
}

async function claude(s: AISettings, system: string, turns: Turn[], opts: ClaudeOpts): Promise<string> {
  // 가벼운 일은 생각도 짧게 (지원하지 않는 모델이면 그냥 보낸다)
  try {
    return await claudeOnce(s, system, turns, opts, !!opts.light);
  } catch (e) {
    if (opts.light && unsupported(e, /effort|output_config/i)) return claudeOnce(s, system, turns, opts, false);
    throw e;
  }
}

async function claudeOnce(s: AISettings, system: string, turns: Turn[], opts: ClaudeOpts, lowEffort: boolean): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: opts.signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': s.claudeKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: claudeBody(s, system, turns, opts, lowEffort ? { output_config: { effort: 'low' } } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIError(`Claude 오류 (${res.status}): ${data?.error?.message ?? res.statusText}`);
  return (data.content ?? [])
    .filter((c: { type: string }) => c.type === 'text')
    .map((c: { text: string }) => c.text)
    .join('');
}

const GEMINI = 'https://generativelanguage.googleapis.com';

/** 받아쓰기·정리처럼 깊이 생각할 필요 없는 일은 생각을 줄여 빨리 받는다 (지원하지 않는 모델이면 그냥 보낸다) */
async function geminiFast(s: AISettings, body: { generationConfig?: object; [k: string]: unknown }, signal?: AbortSignal): Promise<string> {
  try {
    return await geminiCall(s, { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } } }, signal);
  } catch (e) {
    if (e instanceof AIError && /thinking/i.test(e.message)) return geminiCall(s, body, signal);
    throw e;
  }
}

async function geminiCall(s: AISettings, body: unknown, signal?: AbortSignal): Promise<string> {
  const res = await geminiFetch(`${GEMINI}/v1beta/models/${encodeURIComponent(s.geminiModel)}:generateContent`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': s.geminiKey },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 404)
    throw new AIError(`Gemini 모델 "${s.geminiModel}"을(를) 찾을 수 없어요. 설정의 Gemini 모델을 ${DEFAULT_SETTINGS.geminiModel}(으)로 바꿔 보세요.`);
  if (!res.ok) throw new AIError(`Gemini 오류 (${res.status}): ${data?.error?.message ?? res.statusText}`);
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
  if (!text) throw new AIError(`Gemini가 빈 응답을 보냈습니다 (${cand?.finishReason ?? '이유 미상'}).`);
  return text;
}

function gemini(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; json?: boolean; fast?: boolean; signal?: AbortSignal },
): Promise<string> {
  return (opts.fast ? geminiFast : geminiCall)(
    s,
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
      generationConfig: {
        maxOutputTokens: opts.maxTokens ?? 8000,
        ...(opts.json ? { responseMimeType: 'application/json' } : {}),
      },
    },
    opts.signal,
  );
}

// ---------- 음성 → 글자 (Gemini) ----------

const INLINE_LIMIT = 14 * 1024 * 1024; // 요청 한도(20MB)를 넘지 않도록 base64 여유분 확보

/** 큰 녹음 파일은 Gemini Files API로 먼저 올린다 */
async function uploadToGemini(s: AISettings, blob: Blob, mime: string): Promise<string> {
  const start = await fetch(`${GEMINI}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': s.geminiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(blob.size),
      'X-Goog-Upload-Header-Content-Type': mime,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: 'sermon-recording' } }),
  });
  const url = start.headers.get('x-goog-upload-url');
  if (!start.ok || !url) throw new AIError('녹음 파일 업로드를 시작하지 못했습니다. 파일이 너무 크면 나눠서 올려 주세요.');
  const up = await fetch(url, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0' },
    body: blob,
  });
  const info = await up.json().catch(() => ({}));
  if (!up.ok || !info.file?.uri) throw new AIError('녹음 파일 업로드에 실패했습니다.');
  // 처리 완료(ACTIVE)까지 기다린다
  let state = info.file.state;
  const name = info.file.name;
  for (let i = 0; state === 'PROCESSING' && i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = await fetch(`${GEMINI}/v1beta/${name}`, { headers: { 'x-goog-api-key': s.geminiKey } });
    state = (await r.json()).state;
  }
  if (state === 'FAILED') throw new AIError('Gemini가 녹음 파일을 처리하지 못했습니다.');
  return info.file.uri as string;
}

/**
 * 긴 녹음 전체를 받아쓴다. 컴퓨터에서는 7분씩 잘라 두 개씩 동시에 보낸다
 * (무료 한도가 하루 요청 수로 정해져 있어 너무 잘게 자르지 않는다).
 * 끝내 받아쓰지 못한 토막은 [받아쓰지 못한 구간 …]으로 남겨 두고, 나머지는 살린다.
 * 휴대폰처럼 자를 수 없으면 한 번에 보낸다.
 */
export async function transcribeLong(
  s: AISettings,
  blob: Blob,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<string> {
  if (blob.size > 1.5 * 1024 * 1024 && canSplitAudio(blob)) {
    const parts = await splitAudio(blob, LONG_CHUNK_SEC);
    if (parts && parts.length > 1) {
      const starts = parts.map((_, i) => parts.slice(0, i).reduce((n, b) => n + wavSeconds(b), 0));
      let done = 0;
      let stop: unknown = null;
      let lastError: unknown = null;
      onProgress?.(0, parts.length);
      const texts = await mapLimit(parts, 2, async (p, i) => {
        for (let attempt = 0; attempt < 2 && !stop; attempt++) {
          try {
            const text = await transcribe(s, p, signal);
            onProgress?.(++done, parts.length);
            return text;
          } catch (e) {
            if (signal?.aborted) throw e;
            if (e instanceof QuotaError) stop ??= e; // 한도면 남은 토막은 보내지 않는다
            lastError = e;
          }
        }
        return gapMarker(starts[i], starts[i] + wavSeconds(p));
      });
      if (texts.every((x) => findGaps(x).length > 0)) throw stop ?? lastError ?? new AIError('받아쓰기에 실패했어요.');
      return texts.map((x) => x.trim()).filter(Boolean).join('\n\n');
    }
  }
  return transcribe(s, blob, signal);
}
// 7분 WAV(16kHz) ≈ 13.4MB — 한 요청에 바로 담기는 크기(INLINE_LIMIT) 안쪽
const LONG_CHUNK_SEC = 420;

/**
 * 받아쓰지 못한 구간만 녹음에서 잘라 다시 받아쓴다. 구간 표시가 없으면 전체를 받아쓴다.
 * 중간에 다시 한도에 걸리면 그때까지 채운 글과 그 오류를 함께 돌려준다.
 */
export async function fillGaps(
  s: AISettings,
  blob: Blob,
  transcript: string,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<{ text: string; error?: unknown }> {
  const gaps = findGaps(transcript);
  const whole = async () => {
    try {
      return { text: (await transcribeLong(s, blob, signal, onProgress)).trim() };
    } catch (error) {
      return { text: transcript, error };
    }
  };
  if (!transcript.trim() || !gaps.length) return whole();
  const parts = canSplitAudio(blob) ? await sliceAudio(blob, gaps.map((g) => [g.start, g.end])) : null;
  if (!parts) return whole(); // 휴대폰: 구간만 자를 수 없어 전체를 다시 받아쓴다
  let text = transcript;
  onProgress?.(0, gaps.length);
  for (let i = 0; i < gaps.length; i++) {
    try {
      text = text.replace(gaps[i].marker, (await transcribe(s, parts[i], signal)).trim());
      onProgress?.(i + 1, gaps.length);
    } catch (error) {
      return { text, error };
    }
  }
  return { text: text.replace(/\n{3,}/g, '\n\n').trim() };
}

export async function transcribe(s: AISettings, blob: Blob, signal?: AbortSignal): Promise<string> {
  if (!s.geminiKey)
    throw new AIError('음성 받아쓰기는 Gemini가 처리합니다. 설정에서 Gemini API 키를 입력해 주세요. (Claude는 정리·질문에 쓸 수 있어요)');
  const mime = (blob.type || 'audio/webm').split(';')[0];
  const part =
    blob.size <= INLINE_LIMIT
      ? { inlineData: { mimeType: mime, data: await blobToBase64(blob) } }
      : { fileData: { mimeType: mime, fileUri: await uploadToGemini(s, blob, mime) } };
  // 말소리가 없는 구간이면 빈 답이 온다 — 오류가 아니다
  return transcribeCall(s, part, signal).catch((e) => {
    if (e instanceof AIError && e.message.includes('빈 응답') && e.message.includes('STOP')) return '';
    throw e;
  });
}

function transcribeCall(s: AISettings, part: object, signal?: AbortSignal): Promise<string> {
  return geminiFast(
    s,
    {
      contents: [
        {
          role: 'user',
          parts: [
            part,
            {
              text:
                '이 녹음은 한국어 기독교 설교(또는 강의·간증)입니다. 들리는 말을 빠짐없이 한국어로 받아 적어 주세요.\n' +
                '- 요약하지 말고 말한 그대로 적되, "음", "어" 같은 군더더기만 빼 주세요.\n' +
                '- 성경 이름과 장절은 개역개정 표기(예: 요한복음 3장 16절)로 적어 주세요.\n' +
                '- 말의 흐름이 바뀌는 곳마다 문단을 나눠 주세요.\n' +
                '- 찬양·광고·잡음 구간은 [찬양], [광고]처럼 짧게 표시만 해 주세요.\n' +
                '- 녹음이 문장 중간에서 시작하거나 끝날 수 있어요. 들리는 만큼만 적고, 말소리가 없으면 아무것도 적지 마세요.',
            },
          ],
        },
      ],
      generationConfig: { maxOutputTokens: 32000 },
    },
    signal,
  );
}

/** ```json ... ``` 감싸기 등을 벗겨 JSON을 읽는다 */
export function parseJsonLoose<T>(text: string): T | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const m = cleaned.match(/[[{][\s\S]*[\]}]/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]) as T;
    } catch {
      return null;
    }
  }
}
