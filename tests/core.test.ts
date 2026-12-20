declare const process: { exit(code: number): never };
import { parseReference, formatReference, findReferences, parseBibleFile, lookupVerses, bskoreaUrl, BOOKS } from '../src/lib/bible';
// @ts-ignore 노드 전용
import { readFileSync } from 'node:fs';
import { searchNotes } from '../src/lib/search';
import { classifyLocally, splitNotes, htmlToText } from '../src/lib/classify';
import { defaultFolders, folderStyle, titleFromBody } from '../src/lib/defaults';
import { detectDate, guessTitle } from '../src/lib/util';
import { parseJsonLoose, pickSettings, withCurrentModels, quotaResetLabel } from '../src/ai/client';
import type { Note } from '../src/lib/types';
import { planMerge } from '../src/lib/merge';
import { joinSegments, gapMarker, findGaps } from '../src/lib/segments';
import { listMarks, toggleMark, findInSource, isMarked } from '../src/lib/marks';
import { parseOrganized } from '../src/ai/tasks';
import { shareBody, hasMemo, shareText, newShareId } from '../src/lib/share';
import { mapLimit } from '../src/lib/audio-split';

let failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`}`);
}

// --- 성경 구절 ---
const r = (s: string) => {
  const x = parseReference(s);
  return x ? [x.book.code, x.chapter, x.verseStart ?? null, x.verseEnd ?? null] : null;
};
eq('요 3:16', r('요 3:16'), ['jhn', 3, 16, null]);
eq('요한복음 3장 16절', r('요한복음 3장 16절'), ['jhn', 3, 16, null]);
eq('요일 4:8 (요한일서)', r('요일 4:8'), ['1jn', 4, 8, null]);
eq('롬8:28-30', r('롬8:28-30'), ['rom', 8, 28, 30]);
eq('시편 23편', r('시편 23편'), ['psa', 23, null, null]);
eq('사도행전 2:1', r('사도행전 2:1'), ['act', 2, 1, null]);
eq('사 40:31 (이사야)', r('사 40:31'), ['isa', 40, 31, null]);
eq('없는 장 거부', r('룻 9:1'), null);
eq('formatReference', formatReference(parseReference('롬 8:28-30')!), '로마서 8:28-30');
eq('시편 장 표기', formatReference(parseReference('시 23')!), '시편 23편');
eq('bskorea url', bskoreaUrl(parseReference('요 3:16')!), 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=jhn&chap=3&sec=16');
eq('새번역 url', bskoreaUrl(parseReference('요 3:16')!, 'SAENEW'), 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=SAENEW&book=jhn&chap=3&sec=16');
eq(
  '본문 속 구절 찾기',
  findReferences('오늘 본문은 요한복음 15:1-5 그리고 갈 5:22 말씀. 사랑 3명').map((x) => formatReference(x.ref)),
  ['요한복음 15:1-5', '갈라디아서 5:22'],
);

const bible = parseBibleFile('창1:1 태초에 하나님이 천지를 창조하시니라\n창1:2 땅이 혼돈하고\n요한복음 3:16 하나님이 세상을');
eq('성경 파일(줄 형식)', lookupVerses(bible, parseReference('창 1')!).length, 2);
eq('성경 파일 요한복음', lookupVerses(bible, parseReference('요 3:16')!)[0]?.text, '하나님이 세상을');
const bibleJson = parseBibleFile(JSON.stringify({ '창1:1': '태초에', '창1:2': '땅이' }));
eq('성경 파일(JSON)', Object.keys(bibleJson), ['gen.1.1', 'gen.1.2']);

// --- 검색 ---
const folders = defaultFolders('2026-01-01T00:00:00.000Z');
const note = (id: string, title: string, body: string, extra: Partial<Note> = {}): Note => ({
  id,
  folderId: 'church',
  title,
  body,
  createdAt: '2026-01-0' + id + 'T00:00:00.000Z',
  updatedAt: '',
  tags: [],
  meta: {},
  chat: [],
  ...extra,
});
const notes = [
  note('1', '포도나무와 가지', '예수님 안에 거하라는 말씀', { meta: { scripture: '요 15:1-8' } }),
  note('2', '성령의 열매', '사랑과 희락과 화평 갈라디아서 5:22', { tags: ['성령'] }),
  note('3', '새벽 묵상', '필요한 것은 기도. 요한복음 3장 16절을 묵상했다'),
];
eq('키워드 검색', searchNotes(notes, folders, '성령').map((h) => h.note.id), ['2']);
eq('여러 단어 AND', searchNotes(notes, folders, '예수님 말씀').map((h) => h.note.id), ['1']);
eq('구절 검색 (범위 포함)', searchNotes(notes, folders, '요한복음 15:5').map((h) => h.note.id), ['1']);
eq('구절 검색 (장절 표기 다름)', searchNotes(notes, folders, '요 3:16').map((h) => h.note.id), ['3']);
eq('폴더명으로 검색', searchNotes(notes, folders, '우리 교회').length, 3);

// --- 자동 분류 ---
eq('대표기도 분류', classifyLocally('사랑과 은혜가 풍성하신 하나님 아버지, 이 시간 예배를 드리오니… 예수님의 이름으로 기도드립니다', folders).folderId, 'prayer-public');
eq('콘티 분류', classifyLocally('주일 찬양 콘티\n1. 주의 이름 높이며 (G key)\n2. 은혜 (A)\n브릿지 반복', folders).folderId, 'worship-setlist');
eq('유튜브 분류', classifyLocally('유튜브에서 들은 설교 https://youtu.be/abc 정리', folders).folderId, 'youtube');
eq('기도제목 소분류', classifyLocally('기도제목\n- 가정 평안\n- 아버지 건강을 위해 기도\n응답된 기도: 취업', folders).folderId.startsWith('prayer-list'), true);
eq('단서 없음 → 미분류', classifyLocally('장보기 우유 계란', folders).folderId, 'inbox');

// --- 가져오기 ---
eq('구분선으로 나누기', splitNotes('첫 메모\n---\n둘째 메모\n***\n셋째', 'auto').length, 3);
eq('한 노트로', splitNotes('첫 메모\n---\n둘째', 'single').length, 1);
eq('HTML → 텍스트', htmlToText('<div>제목</div><div>내용&nbsp;입니다<br></div>'), '제목\n내용 입니다');
eq('날짜 찾기', detectDate('2024.3.10 주일설교')?.slice(0, 10) !== undefined, true);
eq('날짜 없음', detectDate('그냥 메모'), undefined);
eq('제목 추측', guessTitle('\n\n# 오늘의 말씀\n본문'), '오늘의 말씀');
eq('JSON 느슨하게', parseJsonLoose<{ a: number }>('```json\n{"a":1}\n```')?.a, 1);

// --- 동기화 병합 ---
{
  const L = (id: string, t: string) => ({ id, createdAt: '2026-01-01', updatedAt: t });
  const p = planMerge(
    [L('a', '2026-02-01'), L('b', '2026-01-05'), L('c', '2026-01-05'), L('d', '2026-03-01'), L('e', '2026-01-01')],
    [
      { ...L('a', '2026-01-10') }, // 로컬이 더 최근 → 올림
      { ...L('b', '2026-01-20') }, // 원격이 더 최근 → 받음
      { ...L('c', '2026-01-09'), deleted: true }, // 원격에서 나중에 지움 → 로컬도 지움
      { ...L('d', '2026-02-01'), deleted: true }, // 지운 뒤 로컬에서 다시 고침 → 로컬 유지, 올림
      { ...L('f', '2026-01-02') }, // 원격에만 있음 → 받음
      { ...L('g', '2026-01-02'), deleted: true }, // 이미 없는 노트의 지움 표시 → 무시
    ],
  );
  eq('병합: 올릴 것', p.push.map((x) => x.id), ['a', 'd', 'e']);
  eq('병합: 받을 것', p.apply.map((x) => x.id), ['b', 'f']);
  eq('병합: 지울 것', p.drop, ['c']);
  eq('병합: 지움 표시 필드 제거', 'deleted' in (p.apply[0] as object), false);
  const fresh = defaultFolders();
  eq('기본 폴더는 고정 시각 (다른 기기 이름 변경을 덮지 않음)', planMerge(fresh, [{ ...fresh[1], name: '우리교회', updatedAt: '2026-05-01T00:00:00.000Z' }]).apply.length, 1);
}

// --- 간단 메모 ---
{
  const fs = defaultFolders();
  eq('기도제목은 간단 메모', folderStyle(fs, 'prayer-list'), 'memo');
  eq('찬양 콘티는 간단 메모', folderStyle(fs, 'worship-setlist'), 'memo');
  eq('교회 설교는 자세히', folderStyle(fs, 'church'), 'full');
  eq('소분류는 상위 폴더를 따름', folderStyle(fs, 'prayer-list--3'), 'memo');
  const changed = fs.map((f) => (f.id === 'church' ? { ...f, noteStyle: 'memo' as const } : f));
  eq('직접 바꾼 형식이 우선', folderStyle(changed, 'church--0'), 'memo');
  eq('첫 줄이 제목', titleFromBody('\n- [ ] 어머니 건강\n- [ ] 교회 수련회'), '어머니 건강');
  eq('번호 목록 기호 제거', titleFromBody('1. 주의 친절한 팔에 안기세'), '주의 친절한 팔에 안기세');
}


// --- AI 키 기기 간 동기화 ---
{
  const base = { provider: 'gemini' as const, claudeKey: '', geminiKey: '', claudeModel: 'm', geminiModel: 'g' };
  const l = { ...base, geminiKey: 'a', updatedAt: '2026-02-01' };
  eq('계정에만 키 → 받아 옴', pickSettings(base, { ...base, geminiKey: 'AIza1', updatedAt: '2026-01-01' }), 'remote');
  eq('이 기기에만 키 → 올림', pickSettings({ ...base, claudeKey: 'sk' }, null), 'local');
  eq('계정 문서에 키 없음 → 올림', pickSettings({ ...base, claudeKey: 'sk' }, { ...base }), 'local');
  eq('계정이 더 최근 → 받아 옴', pickSettings(l, { ...base, geminiKey: 'b', updatedAt: '2026-03-01' }), 'remote');
  eq('이 기기가 더 최근 → 올림', pickSettings(l, { ...base, geminiKey: 'b', updatedAt: '2026-01-01' }), 'local');
  eq('같으면 그대로', pickSettings(l, { ...l }), 'same');
  eq('예전 기기(시각 없음)는 계정 것을 따름', pickSettings({ ...base, geminiKey: 'old' }, { ...base, geminiKey: 'new', updatedAt: '2026-01-01' }), 'remote');
  eq('둘 다 키 없음', pickSettings(base, null), 'same');
  eq('종료된 Gemini 2.5 → 현재 모델', withCurrentModels({ geminiModel: 'gemini-2.5-flash' }).geminiModel, 'gemini-3.8-flash');
  eq('현재 모델은 그대로', withCurrentModels({ geminiModel: 'gemini-3.6-flash' }).geminiModel, 'gemini-3.6-flash');
}

// --- 녹음하면서 받아쓰기 토막 잇기 ---
eq('토막 순서대로 잇기', joinSegments(['첫째', '둘째']), '첫째\n\n둘째');
eq('말 없는 토막 건너뛰기', joinSegments(['첫째', '', '셋째']), '첫째\n\n셋째');
eq('진행 중 토막은 … 하나로', joinSegments(['첫째', null, null]), '첫째\n\n…');
eq('늦게 끝난 토막도 제자리', joinSegments([null, '둘째']), '…\n\n둘째');

// --- 정리 결과 읽기 (흘려 받는 중에도) ---
{
  const full = '제목: 포도나무와 가지\n설교자: 김목사\n장소: \n본문: 요 15:1-8\n태그: 열매, 붙어 있음, 기도\n===\n## 핵심 메시지\n붙어 있으면 열매 맺는다';
  const o = parseOrganized(full);
  eq('정리 머리 읽기', [o.title, o.speaker, o.place, o.scripture, o.tags], ['포도나무와 가지', '김목사', undefined, '요 15:1-8', ['열매', '붙어 있음', '기도']]);
  eq('정리 본문 읽기', o.body, '## 핵심 메시지\n붙어 있으면 열매 맺는다');
  eq('머리 쓰는 중이면 본문 없음', parseOrganized('제목: 포도나무', false).body, '');
  eq('본문 쓰는 중', parseOrganized('제목: 가\n===\n## 핵심', false).body, '## 핵심');
  eq('형식 없는 답은 전체가 본문', parseOrganized('## 그냥 정리\n내용').body, '## 그냥 정리\n내용');
  eq('코드블록으로 감싼 답', parseOrganized('```\n제목: 가\n===\n본문\n```').body, '본문');
}

// --- 표시(==형광펜==) ---
{
  const b = '나는 포도나무요 너희는 가지라';
  const s = b.indexOf('포도나무');
  const m = toggleMark(b, s, s + 4);
  eq('표시하기', m, '나는 ==포도나무==요 너희는 가지라');
  eq('표시 목록', listMarks(m + '\n==가지== ==포도나무=='), ['포도나무', '가지']);
  eq('표시 안쪽을 고르면 표시됨으로 봄', isMarked(m, m.indexOf('포도'), m.indexOf('포도') + 4), true);
  eq('다시 누르면 표시 지우기', toggleMark(m, m.indexOf('포도'), m.indexOf('포도') + 4), b);
  eq('앞뒤 공백은 표시 밖에', toggleMark('가 나 다', 1, 4), '가 ==나== 다');
  eq('여러 줄은 줄마다(목록 기호 유지)', toggleMark('- 첫째\n- 둘째', 0, 9), '- ==첫째==\n- ==둘째==');
  eq('읽기 화면 글자 찾기', findInSource('말씀 **붙어 있음** 열매', '붙어 있음 열매'), { start: 5, end: 15 });
  eq('못 찾으면 null', findInSource('가나다', '라마'), null);
}

// 앱에 담은 개역한글: 66권 모두 파일이 있고 장 수가 맞는지, 대표 구절이 그대로인지
{
  const bad = BOOKS.filter((b) => {
    try {
      const chs = JSON.parse(readFileSync(`public/bible/krv/${b.code}.json`, 'utf8')) as string[][];
      return chs.length !== b.chapters || chs.some((c) => c.length === 0 || c.some((v) => !v.trim()));
    } catch {
      return true;
    }
  });
  eq('개역한글 66권 장 수', bad.map((b) => b.code), []);
  const jhn = JSON.parse(readFileSync('public/bible/krv/jhn.json', 'utf8')) as string[][];
  eq('개역한글 요 3:16', jhn[2][15].startsWith('하나님이 세상을 이처럼 사랑하사'), true);
  eq('개역한글 사이트 코드', bskoreaUrl({ book: BOOKS[42], chapter: 3 }, 'KRV').includes('version=HAN'), true);
}

// 받아쓰지 못한 구간 표시 — 적고, 다시 찾는다
{
  const m = gapMarker(305, 612.4);
  eq('구간 표시', m, '[받아쓰지 못한 구간 5:05–10:12]');
  eq('구간 찾기', findGaps(`앞 글\n\n${m}\n\n뒤 글 ${gapMarker(3600, 3900)}`).map((g) => [g.start, g.end]), [
    [305, 612],
    [3600, 3900],
  ]);
  eq('구간 없음', findGaps('그냥 받아쓴 글 [찬양]').length, 0);
  // 한국 시각 12월 20일 13:00 = 미국 서부 19일 20:00 → 4시간 뒤(오늘 오후 5시)에 한도가 찬다
  const label = quotaResetLabel(new Date('2026-12-20T04:00:00Z'));
  eq('한도 다시 차는 때', /^(오늘|내일) /.test(label), true);
}

// 노트 공유 — 메모 빼기, 형광펜 벗기기, 카톡용 글
{
  const body = '## 핵심 메시지\n==붙어 있으면== 열매\n\n## 기도\n아멘\n\n## 들으며 적은 메모\n개인 메모\n### 작은 제목\n더 적은 것';
  eq('메모 있음', hasMemo(body), true);
  eq('공유본 — 메모 빼기', shareBody(body, false), '## 핵심 메시지\n붙어 있으면 열매\n\n## 기도\n아멘');
  eq('공유본 — 메모 넣기', shareBody(body, true).endsWith('### 작은 제목\n더 적은 것'), true);
  eq('메모 뒤 다른 소제목은 남김', shareBody('## 들으며 적은 메모\n비밀\n\n## 적용\n- 하기', false), '## 적용\n- 하기');
  eq(
    '카톡용 글',
    shareText({ title: '붙어 있는 삶', body: '## 핵심\n**붙어** 있기\n- [ ] 말씀 읽기\n> 요 15:5 나는 포도나무요', date: '', scripture: '요 15:1-8', tags: [] }, 'https://x/?s=a'),
    '《붙어 있는 삶》\n요 15:1-8\n\n■ 핵심\n붙어 있기\n☐ 말씀 읽기\n  요 15:5 나는 포도나무요\n\n전체 보기: https://x/?s=a',
  );
  const id = newShareId();
  eq('공유 id 20자', /^[A-Za-z0-9]{20}$/.test(id) && id !== newShareId(), true);
}

if (failed) {
  console.log(`\n${failed}개 실패`);
  process.exit(1);
}
console.log('\n모두 통과');


// 동시 처리 순서 확인 (비동기)
mapLimit([30, 10, 20], 2, (ms, i) => new Promise<number>((r) => setTimeout(() => r(i), ms))).then((res) => {
  eq('동시에 돌려도 순서대로', res, [0, 1, 2]);
  if (failed) process.exit(1);
});
