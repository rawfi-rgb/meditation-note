// 성경 구절 인식 · 개역개정/새번역 조회
//
// 개역개정·새번역 본문의 저작권은 대한성서공회에 있어 앱에 본문을 넣어 배포하지 않는다.
// 1) 사용자가 가진 역본별 텍스트 파일을 '가져오기' 하면 기기 안에서 바로 본문을 보여주고
// 2) 파일이 없으면 대한성서공회 온라인 성경의 해당 장으로 바로 연결한다.

export interface Book {
  code: string; // 대한성서공회 URL 코드
  name: string; // 정식 이름
  abbr: string; // 개역개정 약어
  chapters: number;
  aliases?: string[];
}

export const BOOKS: Book[] = [
  { code: 'gen', name: '창세기', abbr: '창', chapters: 50 },
  { code: 'exo', name: '출애굽기', abbr: '출', chapters: 40 },
  { code: 'lev', name: '레위기', abbr: '레', chapters: 27 },
  { code: 'num', name: '민수기', abbr: '민', chapters: 36 },
  { code: 'deu', name: '신명기', abbr: '신', chapters: 34 },
  { code: 'jos', name: '여호수아', abbr: '수', chapters: 24 },
  { code: 'jdg', name: '사사기', abbr: '삿', chapters: 21 },
  { code: 'rut', name: '룻기', abbr: '룻', chapters: 4 },
  { code: '1sa', name: '사무엘상', abbr: '삼상', chapters: 31 },
  { code: '2sa', name: '사무엘하', abbr: '삼하', chapters: 24 },
  { code: '1ki', name: '열왕기상', abbr: '왕상', chapters: 22 },
  { code: '2ki', name: '열왕기하', abbr: '왕하', chapters: 25 },
  { code: '1ch', name: '역대상', abbr: '대상', chapters: 29 },
  { code: '2ch', name: '역대하', abbr: '대하', chapters: 36 },
  { code: 'ezr', name: '에스라', abbr: '스', chapters: 10 },
  { code: 'neh', name: '느헤미야', abbr: '느', chapters: 13 },
  { code: 'est', name: '에스더', abbr: '에', chapters: 10 },
  { code: 'job', name: '욥기', abbr: '욥', chapters: 42 },
  { code: 'psa', name: '시편', abbr: '시', chapters: 150 },
  { code: 'pro', name: '잠언', abbr: '잠', chapters: 31 },
  { code: 'ecc', name: '전도서', abbr: '전', chapters: 12 },
  { code: 'sng', name: '아가', abbr: '아', chapters: 8 },
  { code: 'isa', name: '이사야', abbr: '사', chapters: 66 },
  { code: 'jer', name: '예레미야', abbr: '렘', chapters: 52 },
  { code: 'lam', name: '예레미야애가', abbr: '애', chapters: 5 },
  { code: 'ezk', name: '에스겔', abbr: '겔', chapters: 48 },
  { code: 'dan', name: '다니엘', abbr: '단', chapters: 12 },
  { code: 'hos', name: '호세아', abbr: '호', chapters: 14 },
  { code: 'jol', name: '요엘', abbr: '욜', chapters: 3 },
  { code: 'amo', name: '아모스', abbr: '암', chapters: 9 },
  { code: 'oba', name: '오바댜', abbr: '옵', chapters: 1 },
  { code: 'jnh', name: '요나', abbr: '욘', chapters: 4 },
  { code: 'mic', name: '미가', abbr: '미', chapters: 7 },
  { code: 'nam', name: '나훔', abbr: '나', chapters: 3 },
  { code: 'hab', name: '하박국', abbr: '합', chapters: 3 },
  { code: 'zep', name: '스바냐', abbr: '습', chapters: 3 },
  { code: 'hag', name: '학개', abbr: '학', chapters: 2 },
  { code: 'zec', name: '스가랴', abbr: '슥', chapters: 14 },
  { code: 'mal', name: '말라기', abbr: '말', chapters: 4 },
  { code: 'mat', name: '마태복음', abbr: '마', chapters: 28, aliases: ['마태'] },
  { code: 'mrk', name: '마가복음', abbr: '막', chapters: 16, aliases: ['마가'] },
  { code: 'luk', name: '누가복음', abbr: '눅', chapters: 24, aliases: ['누가'] },
  { code: 'jhn', name: '요한복음', abbr: '요', chapters: 21 },
  { code: 'act', name: '사도행전', abbr: '행', chapters: 28 },
  { code: 'rom', name: '로마서', abbr: '롬', chapters: 16 },
  { code: '1co', name: '고린도전서', abbr: '고전', chapters: 16 },
  { code: '2co', name: '고린도후서', abbr: '고후', chapters: 13 },
  { code: 'gal', name: '갈라디아서', abbr: '갈', chapters: 6 },
  { code: 'eph', name: '에베소서', abbr: '엡', chapters: 6 },
  { code: 'php', name: '빌립보서', abbr: '빌', chapters: 4 },
  { code: 'col', name: '골로새서', abbr: '골', chapters: 4 },
  { code: '1th', name: '데살로니가전서', abbr: '살전', chapters: 5 },
  { code: '2th', name: '데살로니가후서', abbr: '살후', chapters: 3 },
  { code: '1ti', name: '디모데전서', abbr: '딤전', chapters: 6 },
  { code: '2ti', name: '디모데후서', abbr: '딤후', chapters: 4 },
  { code: 'tit', name: '디도서', abbr: '딛', chapters: 3 },
  { code: 'phm', name: '빌레몬서', abbr: '몬', chapters: 1 },
  { code: 'heb', name: '히브리서', abbr: '히', chapters: 13 },
  { code: 'jas', name: '야고보서', abbr: '약', chapters: 5 },
  { code: '1pe', name: '베드로전서', abbr: '벧전', chapters: 5 },
  { code: '2pe', name: '베드로후서', abbr: '벧후', chapters: 3 },
  { code: '1jn', name: '요한일서', abbr: '요일', chapters: 5, aliases: ['요한1서'] },
  { code: '2jn', name: '요한이서', abbr: '요이', chapters: 1, aliases: ['요한2서'] },
  { code: '3jn', name: '요한삼서', abbr: '요삼', chapters: 1, aliases: ['요한3서'] },
  { code: 'jud', name: '유다서', abbr: '유', chapters: 1 },
  { code: 'rev', name: '요한계시록', abbr: '계', chapters: 22, aliases: ['계시록'] },
];

// 긴 이름부터 맞춰야 '요일'이 '요'로, '사도행전'이 '사'로 잘못 잡히지 않는다
const NAME_INDEX: Array<[string, Book]> = BOOKS.flatMap((b) =>
  [b.name, b.abbr, ...(b.aliases ?? [])].map((n) => [n, b] as [string, Book]),
).sort((a, b) => b[0].length - a[0].length);

const NAMES_RE = NAME_INDEX.map(([n]) => n).join('|');

export interface BibleRef {
  book: Book;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
}

const REF_RE = new RegExp(
  `(${NAMES_RE})\\s*(\\d{1,3})\\s*(?:(?:장|편)\\s*(\\d{1,3})?\\s*절?|:\\s*(\\d{1,3}))?(?:\\s*[-~–]\\s*(\\d{1,3})\\s*절?)?`,
);

export function bookByName(name: string): Book | undefined {
  return NAME_INDEX.find(([n]) => n === name)?.[1];
}

/** "요 3:16", "요한복음 3장 16절", "시편 23편", "롬8:28-30" 등을 읽는다 */
export function parseReference(input: string): BibleRef | null {
  const m = input.trim().match(REF_RE);
  if (!m) return null;
  const book = bookByName(m[1]);
  if (!book) return null;
  const chapter = Number(m[2]);
  if (chapter < 1 || chapter > book.chapters) return null;
  const vs = m[3] ?? m[4];
  const verseStart = vs ? Number(vs) : undefined;
  const verseEnd = m[5] && verseStart ? Math.max(verseStart, Number(m[5])) : undefined;
  return { book, chapter, verseStart, verseEnd };
}

/** 검색 비교용 표준 표기. 예: "jhn 3:16" — 구절이 아니면 null */
export function normalizeReference(input: string): string | null {
  const r = parseReference(input);
  if (!r) return null;
  return `${r.book.code} ${r.chapter}` + (r.verseStart ? `:${r.verseStart}` : '');
}

export function formatReference(r: BibleRef): string {
  let s = `${r.book.name} ${r.chapter}`;
  if (r.verseStart) s += `:${r.verseStart}`;
  if (r.verseEnd && r.verseEnd !== r.verseStart) s += `-${r.verseEnd}`;
  else if (!r.verseStart) s += r.book.code === 'psa' ? '편' : '장';
  return s;
}

/** 찾아볼 수 있는 역본 (id = 대한성서공회 사이트의 version 값).
 *  개역한글(KRV)은 저작재산권이 끝난 본문이라 앱에 담아 두고, 나머지는 사이트를 띄우거나 가져온 파일을 쓴다 */
export const VERSIONS = [
  { id: 'GAE', name: '개역개정' },
  { id: 'SAENEW', name: '새번역' },
  { id: 'KRV', name: '개역한글' },
] as const;
/** 사용자가 파일로 넣을 수 있는 역본 */
export const IMPORTABLE = VERSIONS.filter((v) => v.id !== 'KRV');
export type VersionId = (typeof VERSIONS)[number]['id'];
/** 역본별로 가져온 본문. 개역개정은 예전 저장 이름('bible')을 그대로 쓴다 */
export type Bibles = Partial<Record<VersionId, BibleText>>;
export const bibleStoreKey = (v: VersionId) => (v === 'GAE' ? 'bible' : `bible:${v}`);
export type BibleView = VersionId | 'both';

export const versionName = (v: VersionId) => VERSIONS.find((x) => x.id === v)?.name ?? v;

/** 대한성서공회 온라인 성경의 해당 장 링크 */
export function bskoreaUrl(r: BibleRef, version: VersionId = 'GAE'): string {
  if (version === 'KRV') version = 'HAN' as VersionId; // 사이트의 개역한글 코드
  const sec = r.verseStart ? `&sec=${r.verseStart}` : '';
  return `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=${version}&book=${r.book.code}&chap=${r.chapter}${sec}`;
}

/** 본문 텍스트 안의 성경 구절 위치를 모두 찾는다 (자동 링크용) */
export function findReferences(text: string): Array<{ index: number; length: number; ref: BibleRef }> {
  const out: Array<{ index: number; length: number; ref: BibleRef }> = [];
  const re = new RegExp(REF_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    // 단어 중간(예: '사랑 3:1' 의 '랑')이 아니어야 하고, 장/절 표기가 분명해야 한다
    const before = text[m.index - 1];
    if (before && /[가-힣A-Za-z]/.test(before)) continue;
    if (!/[:장편]/.test(m[0])) continue;
    const ref = parseReference(m[0]);
    if (ref) out.push({ index: m.index, length: m[0].length, ref });
  }
  return out;
}

// ---------- 사용자가 가져온 성경 본문 ----------

/** key: "jhn.3.16" → 본문 */
export type BibleText = Record<string, string>;

export const verseKey = (code: string, ch: number, v: number) => `${code}.${ch}.${v}`;

/**
 * 흔히 쓰이는 개역개정 텍스트 형식을 읽는다.
 *  - 줄 단위: "창1:1 태초에 하나님이…" / "창세기 1:1 태초에…" / "창 1:1 <제목> 태초에…"
 *  - JSON 객체: { "창1:1": "태초에…" }
 *  - JSON 배열: [{ book: "창세기", chapter: 1, verse: 1, text: "…" }]
 */
export function parseBibleFile(content: string): BibleText {
  const out: BibleText = {};
  const trimmed = content.trim().replace(/^﻿/, '');
  const add = (bookName: string, ch: number, v: number, text: string) => {
    const b = bookByName(bookName.trim());
    if (!b || !text.trim()) return;
    out[verseKey(b.code, ch, v)] = text.replace(/<[^>]*>/g, '').trim();
  };

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const data = JSON.parse(trimmed);
      if (Array.isArray(data)) {
        for (const row of data) {
          const name = row.book ?? row.book_name ?? row.b;
          const ch = Number(row.chapter ?? row.c);
          const v = Number(row.verse ?? row.v);
          const text = row.text ?? row.t;
          if (name && ch && v && typeof text === 'string') add(String(name), ch, v, text);
        }
      } else {
        for (const [k, text] of Object.entries(data)) {
          const m = k.match(/^\s*([1-3가-힣]+?)\s*(\d+)\s*:\s*(\d+)\s*$/);
          if (m && typeof text === 'string') add(m[1], Number(m[2]), Number(m[3]), text);
        }
      }
      return out;
    } catch {
      /* 줄 단위로 다시 시도 */
    }
  }

  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.match(/^\s*([1-3가-힣]+?)\s*(\d+)\s*:\s*(\d+)\s+(.+)$/);
    if (m) add(m[1], Number(m[2]), Number(m[3]), m[4]);
  }
  return out;
}

export function lookupVerses(bible: BibleText, r: BibleRef): Array<{ verse: number; text: string }> {
  const res: Array<{ verse: number; text: string }> = [];
  if (r.verseStart) {
    const end = r.verseEnd ?? r.verseStart;
    for (let v = r.verseStart; v <= end; v++) {
      const t = bible[verseKey(r.book.code, r.chapter, v)];
      if (t) res.push({ verse: v, text: t });
    }
  } else {
    for (let v = 1; v < 200; v++) {
      const t = bible[verseKey(r.book.code, r.chapter, v)];
      if (!t) break;
      res.push({ verse: v, text: t });
    }
  }
  return res;
}

/** 앱에 담긴 개역한글 본문을 책 단위로 불러온다 (한 번 받으면 기억하고, 서비스 워커가 오프라인용으로 보관) */
const krvBooks = new Map<string, Promise<void>>();
export const krvText: BibleText = {};
export function loadKrvBook(code: string): Promise<void> {
  let p = krvBooks.get(code);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}bible/krv/${code}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<string[][]>;
      })
      .then((chapters) => {
        chapters.forEach((vs, c) => vs.forEach((text, v) => (krvText[verseKey(code, c + 1, v + 1)] = text)));
      })
      .catch((e) => {
        krvBooks.delete(code);
        throw e;
      });
    krvBooks.set(code, p);
  }
  return p;
}
