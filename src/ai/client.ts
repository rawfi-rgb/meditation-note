// Claude / Gemini 연동. API 키는 이 기기에 저장되고, 로그인하면 내 계정(Firestore, 본인만 읽기 가능)에도 저장돼
// 다른 기기에서 다시 넣지 않아도 된다. 요청은 각 회사 서버로 바로 간다.
import { blobToBase64 } from '../lib/util';
import { canSplitAudio, mapLimit, splitAudio } from '../lib/audio-split';

export type Provider = 'claude' | 'gemini';

export interface AISettings {
  provider: Provider;
  claudeKey: string;
  geminiKey: string;
  claudeModel: string;
  geminiModel: string;
  /** 마지막으로 바꾼 시각 — 기기끼리 맞출 때 더 최근 것을 쓴다 */
  updatedAt?: string;
}

export const DEFAULT_SETTINGS: AISettings = {
  provider: 'gemini',
  claudeKey: '',
  geminiKey: '',
  claudeModel: 'claude-sonnet-5-5',
  geminiModel: 'gemini-3.8-flash',
};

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

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

export async function generate(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; json?: boolean; fast?: boolean; signal?: AbortSignal } = {},
): Promise<string> {
  const p = activeProvider(s);
  if (!p) throw new AIError('설정에서 Claude 또는 Gemini API 키를 먼저 입력해 주세요.');
  return p === 'claude' ? claude(s, system, turns, opts) : gemini(s, system, turns, opts);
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
  opts: { maxTokens?: number; fast?: boolean; signal?: AbortSignal },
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
    throw e;
  }
}

async function claudeStream(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; signal?: AbortSignal },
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
    body: JSON.stringify({
      model: s.claudeModel,
      max_tokens: opts.maxTokens ?? 8000,
      stream: true,
      ...(lowEffort ? { output_config: { effort: 'low' } } : {}),
      system,
      messages: turns.map((t) => ({ role: t.role, content: t.content })),
    }),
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
  const res = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(s.geminiModel)}:streamGenerateContent?alt=sse`, {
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

async function claude(
  s: AISettings,
  system: string,
  turns: Turn[],
  opts: { maxTokens?: number; signal?: AbortSignal },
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
    body: JSON.stringify({
      model: s.claudeModel,
      max_tokens: opts.maxTokens ?? 8000,
      system,
      messages: turns.map((t) => ({ role: t.role, content: t.content })),
    }),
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
  const res = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(s.geminiModel)}:generateContent`, {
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
 * 긴 녹음 전체를 받아쓴다. 컴퓨터에서는 3분씩 잘라 동시에 보내서 훨씬 빨리 끝난다.
 * 자를 수 없으면(휴대폰, 풀 수 없는 형식) 한 번에 보낸다.
 */
export async function transcribeLong(s: AISettings, blob: Blob, signal?: AbortSignal): Promise<string> {
  if (blob.size > 1.5 * 1024 * 1024 && canSplitAudio(blob)) {
    const parts = await splitAudio(blob, 180);
    if (parts && parts.length > 1) {
      const texts = await mapLimit(parts, 4, async (p) => {
        try {
          return await transcribe(s, p, signal);
        } catch {
          return transcribe(s, p, signal); // 한 번 더
        }
      });
      return texts.map((x) => x.trim()).filter(Boolean).join('\n\n');
    }
  }
  return transcribe(s, blob, signal);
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
