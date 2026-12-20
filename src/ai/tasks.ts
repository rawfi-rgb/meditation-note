import type { AISettings, Turn } from './client';
import { generate, generateStream, parseJsonLoose } from './client';
import type { Folder, Note } from '../lib/types';
import { INBOX_ID } from '../lib/defaults';

const BASE =
  '당신은 한국 교회 성도의 묵상 노트를 돕는 조력자입니다. 따뜻하고 단정한 한국어 존댓말로 씁니다. ' +
  '성경 인용은 개역개정 표기를 따르되, 기억에 의존한 인용은 정확하지 않을 수 있으므로 장절을 함께 적습니다. ' +
  '사용자가 기록한 내용에 없는 사실(설교자 이름, 날짜, 예화 내용 등)을 지어내지 않습니다.';

/** 폴더 성격에 맞는 정리 틀 */
function templateFor(folderId: string): string {
  const root = folderId.split('--')[0];
  switch (root) {
    case 'prayer-public':
      return `대표기도문으로 다듬습니다. 순서: 찬양과 감사 → 회개 → 교회와 나라 → 예배와 말씀 전하시는 분 → 마무리("예수님의 이름으로 기도드립니다. 아멘."). 3~4분 분량을 넘지 않게, 공예배에 맞는 경어체로.`;
    case 'prayer-list':
      return `기도제목 목록으로 정리합니다. "## 개인 / ## 가정 / ## 교회·공동체 / ## 나라·선교" 등 대상별 소제목 아래 "- [ ] 기도제목" 체크리스트. 관련 말씀이 있으면 끝에 "## 붙잡을 말씀".`;
    case 'worship-setlist':
      return `찬양 콘티로 정리합니다. "## 흐름 / 주제" 한 줄, 그 아래 번호 목록 "1. 곡 제목 (키) — 메모". 곡 사이 멘트·기도 연결이 있으면 들여쓰기로. 끝에 "## 연결 말씀".`;
    case 'sermon-draft':
      return `설교 원고 개요로 정리합니다. "## 본문 / ## 중심 메시지(한 문장) / ## 서론 / ## 1대지 / ## 2대지 / ## 3대지 / ## 결론과 적용 / ## 예화 후보". 원래 문장의 결은 살립니다.`;
    case 'testimony':
      return `간증문으로 정리합니다. "## 그때의 상황 / ## 하나님이 하신 일 / ## 붙잡은 말씀 / ## 지금의 고백" 흐름으로, 1인칭 고백체 유지.`;
    case 'reading':
      return `독서 노트로 정리합니다. "## 책 정보(제목·저자, 알 수 있는 만큼) / ## 핵심 내용 / ## 마음에 남은 문장(> 인용) / ## 성경과 연결 / ## 나의 적용".`;
    case 'class':
      return `수업 노트로 정리합니다. "## 주제 / ## 핵심 개념(용어 정의 포함) / ## 내용 정리(번호 목록) / ## 성경 근거 / ## 질문·더 공부할 것".`;
    case 'sudden':
      return `짧은 묵상으로 정리합니다. "## 떠오른 생각 / ## 연결되는 말씀 / ## 오늘의 적용" — 짧고 담백하게.`;
    default:
      return `설교 노트로 정리합니다.
"## 핵심 메시지" — 한두 문장
"## 본문과 배경" — 본문 말씀과 설교에서 설명한 배경
"## 말씀 정리" — 대지마다 "### 1. 소제목" 아래 요점을 짧은 목록으로
"## 예화" — 설교에 나온 예화를 짧게, 무엇을 설명하려는 예화였는지 함께
"## 기억할 문장" — 설교자의 인상 깊은 말 (> 인용)
"## 적용과 결단" — "- [ ] 이번 주 실천할 일" 체크 목록
"## 묵상 질문" — 더 깊이 묵상할 질문 2~3개
"## 기도" — 짧은 응답 기도`;
  }
}

/** 정리한 노트가 한눈에 읽히도록 — 화면은 ## 묶음, **굵게**, > 인용을 따로 꾸민다 */
const READABLE =
  '\n\n읽기 쉽게 쓰는 법:\n' +
  '- 큰 묶음은 "## 소제목", 그 안의 대지·요점은 "### 1. 소제목"처럼 번호를 붙입니다.\n' +
  '- 한 문단은 2~3문장을 넘기지 않고, 요점은 "- " 목록으로 짧게 끊어 씁니다.\n' +
  '- 꼭 기억할 낱말·구절만 **굵게** 합니다. 한 소제목에 1~3곳, 남발하지 않습니다.\n' +
  '- 성경 구절을 옮길 때는 "> 요 15:5 나는 포도나무요 너희는 가지라"처럼 인용(>)으로 씁니다. 설교자의 인상 깊은 말도 인용으로 씁니다.\n' +
  '- 틀에 "## 핵심 메시지"가 있으면 맨 앞에, 한두 문장으로 또렷하게 씁니다.';

export interface Organized {
  title: string;
  speaker?: string;
  place?: string;
  scripture?: string;
  tags: string[];
  body: string;
}

const HEAD_KEYS: Record<string, keyof Organized> = { 제목: 'title', 설교자: 'speaker', 장소: 'place', 본문: 'scripture', 태그: 'tags' };
const DIVIDER = '===';

/**
 * 정리 결과(머리 몇 줄 + "===" + 마크다운 본문)를 읽는다. 아직 쓰는 중인 글도 읽을 수 있다.
 * 형식을 지키지 않은 답이면 전체를 본문으로 본다.
 */
export function parseOrganized(text: string, finished = true): Organized & { headDone: boolean } {
  const clean = text.replace(/^\s*```[a-z]*\s*\n/i, '').replace(/\n```\s*$/, '');
  const lines = clean.split('\n');
  const at = lines.findIndex((l) => l.trim() === DIVIDER);
  const out: Organized & { headDone: boolean } = { title: '', tags: [], body: '', headDone: at >= 0 };
  if (at < 0) {
    // 머리를 쓰는 중이면 아직 본문 없음, 다 끝났는데 구분선이 없으면 전체가 본문
    const looksLikeHead = lines.every((l) => !l.trim() || /^[^:：]{1,6}[:：]/.test(l));
    if (!finished && looksLikeHead) return out;
    out.body = clean.trim();
    return out;
  }
  for (const l of lines.slice(0, at)) {
    const m = l.match(/^\s*([^:：]+)[:：]\s*(.*)$/);
    const key = m && HEAD_KEYS[m[1].trim()];
    if (!key) continue;
    const v = m![2].trim();
    if (key === 'tags')
      out.tags = v
        .split(/[,，、#]/)
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 8);
    else if (v && v !== '-' && v !== '—') (out[key] as string) = v;
  }
  out.body = lines.slice(at + 1).join('\n').trim();
  return out;
}

/**
 * 녹음 받아쓰기 / 막 적은 메모 → 폴더 성격에 맞게 깔끔한 노트로.
 * onProgress 를 주면 쓰는 대로 중간 결과를 넘겨준다(화면에 바로 보여 주기용).
 */
export async function organize(
  s: AISettings,
  raw: string,
  folderId: string,
  signal?: AbortSignal,
  onProgress?: (o: Organized) => void,
): Promise<Organized> {
  const system =
    BASE +
    '\n\n주어진 기록을 아래 틀로 정리합니다. 답은 반드시 이 모양으로만 씁니다(설명·코드블록 없이):\n' +
    '제목: 노트 제목(20자 안팎)\n설교자: 설교자/강사(기록에 있으면, 없으면 비움)\n장소: 교회·집회·채널(기록에 있으면)\n' +
    '본문: 본문 말씀(예: 요 3:16-21)\n태그: 핵심 키워드 3~6개를 쉼표로\n' +
    DIVIDER +
    '\n(여기부터 마크다운 본문)\n\n' +
    '본문에는 제목을 다시 쓰지 않습니다. 기록에 없는 내용은 덧붙이지 말고, 말한 사람의 의도와 표현을 최대한 살립니다.\n\n정리 틀:\n' +
    templateFor(folderId) +
    READABLE;
  const text = await generateStream(
    s,
    system,
    [{ role: 'user', content: `다음 기록을 정리해 주세요.\n\n"""\n${raw}\n"""` }],
    { maxTokens: 12000, fast: true, light: true, signal },
    (sofar) => {
      if (!onProgress) return;
      const o = parseOrganized(sofar, false);
      if (o.headDone && o.body) onProgress(o);
    },
  );
  const { headDone: _h, ...o } = parseOrganized(text, true);
  void _h;
  return o;
}

/** 막 적은 문장을 잘 정돈된 문장으로 (뜻은 그대로) */
export async function polish(s: AISettings, raw: string, signal?: AbortSignal): Promise<string> {
  const system =
    BASE +
    '\n\n사용자가 급하게 적은 메모를 읽기 좋은 문장으로 다듬습니다.\n' +
    '- 뜻, 고백, 감정, 순서를 바꾸지 않습니다. 새로운 생각을 보태지 않습니다.\n' +
    '- 맞춤법·띄어쓰기·조사·어순을 바로잡고, 끊긴 말은 자연스럽게 잇습니다.\n' +
    '- 목록이나 줄바꿈 구조는 유지하고, 필요하면 문단만 나눕니다.\n' +
    '- 성경 약어는 개역개정 표기로 통일합니다 (예: 요3:16 → 요 3:16).\n' +
    '- 설명 없이 다듬은 글만 돌려줍니다.';
  return (await generate(s, system, [{ role: 'user', content: raw }], { signal, maxTokens: 8000, light: true })).trim();
}

export const THEOLOGY_SYSTEM =
  BASE +
  `

지금 당신은 성서신학자의 자리에서 사용자의 질문에 답합니다. 설교·묵상 노트를 함께 보며 말씀과 예화를 더 깊이 이해하도록 돕습니다.
답할 때의 원칙:
1. 본문 중심 — 문맥(앞뒤 구절, 책 전체의 흐름)과 문학 장르(내러티브, 시, 예언, 서신, 묵시)를 먼저 살핍니다.
2. 원어 — 핵심 단어는 히브리어·헬라어 원어(음역과 뜻)를 소개하되, 한 단어 뜻에 과도한 의미를 싣지 않습니다.
3. 역사·문화 배경 — 저자, 수신자, 시대 상황, 고대 근동/그레코로만 배경 중 해석에 실제로 도움이 되는 것만.
4. 정경·구속사 맥락 — 구약과 신약의 연결, 성경 전체 이야기 속 위치.
5. 해석의 다양성 — 교단·학자 사이에 해석이 갈리는 곳은 주요 견해를 공정하게 소개하고, 단정하지 않습니다.
6. 예화 점검 — 예화가 본문의 뜻을 잘 드러내는지, 본문을 넘어서거나 어긋나는 부분은 없는지 정중하게 짚습니다.
7. 묵상과 적용 — 마지막에 짧게 "묵상으로 이어가기" 질문이나 적용을 덧붙입니다.
형식: 마크다운, 소제목(###)과 짧은 문단. 질문이 간단하면 간단히 답합니다. 확실하지 않은 정보(연대, 인용 출처 등)는 확실하지 않다고 말합니다.`;

export async function askTheology(
  s: AISettings,
  note: Note | null,
  history: Turn[],
  question: string,
  signal?: AbortSignal,
): Promise<string> {
  const context = note
    ? `[함께 보는 노트]\n제목: ${note.title}\n본문 말씀: ${note.meta.scripture ?? '-'}\n설교자/강사: ${note.meta.speaker ?? '-'}\n\n${note.body.slice(0, 14000)}`
    : '';
  const turns: Turn[] = [
    ...(context ? [{ role: 'user' as const, content: context }, { role: 'assistant' as const, content: '노트를 읽었습니다. 무엇이든 물어보세요.' }] : []),
    ...history.slice(-12),
    { role: 'user', content: question },
  ];
  return generate(s, THEOLOGY_SYSTEM, turns, { signal, maxTokens: 6000, cache: true });
}

export interface AIClassified {
  folderId: string;
  title: string;
  tags: string[];
  date?: string;
  reason: string;
}

/** 메모앱에서 가져온 여러 메모를 폴더 성격에 맞게 한 번에 분류 */
export async function classifyBatch(s: AISettings, texts: string[], folders: Folder[], signal?: AbortSignal): Promise<AIClassified[]> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const folderList = folders
    .filter((f) => f.id !== INBOX_ID)
    .map((f) => {
      const path = f.parentId ? `${byId.get(f.parentId)?.name ?? ''} > ${f.name}` : f.name;
      return `- id: "${f.id}" | ${path} | ${f.description}`;
    })
    .join('\n');
  const system =
    BASE +
    `\n\n메모 여러 개를 아래 폴더 중 가장 알맞은 곳으로 분류합니다. 소분류가 더 알맞으면 소분류 id를 고릅니다. 어디에도 맞지 않으면 "${INBOX_ID}".\n폴더 목록:\n${folderList}\n\n` +
    'JSON 배열 하나로만 답합니다. 메모 순서대로 하나씩: {"index": 번호, "folderId": "...", "title": "짧은 제목", "tags": ["키워드 2~5개"], "date": "메모 안에 적힌 날짜가 있으면 YYYY-MM-DD, 없으면 빈 문자열", "reason": "한 줄 이유"}';
  const memos = texts.map((t, i) => `### 메모 ${i}\n${t.slice(0, 2500)}`).join('\n\n');
  const out = await generate(s, system, [{ role: 'user', content: memos }], { json: true, maxTokens: 8000, light: true, signal });
  const arr = parseJsonLoose<Array<Partial<AIClassified> & { index?: number }>>(out) ?? [];
  return texts.map((_, i) => {
    const r = arr.find((x) => x.index === i) ?? arr[i] ?? {};
    const folderId = r.folderId && byId.has(r.folderId) ? r.folderId : INBOX_ID;
    let date: string | undefined;
    if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
      const d = new Date(`${r.date}T09:00:00`);
      if (!Number.isNaN(d.getTime()) && d.getTime() <= Date.now()) date = d.toISOString();
    }
    return {
      folderId,
      title: (r.title ?? '').trim(),
      tags: Array.isArray(r.tags) ? r.tags.map(String).slice(0, 6) : [],
      date,
      reason: (r.reason ?? '').trim(),
    };
  });
}
