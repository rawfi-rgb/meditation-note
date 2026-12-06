import type { Folder, NoteStyle } from './types';

export const INBOX_ID = 'inbox';

interface Preset {
  id: string;
  name: string;
  icon: string;
  description: string;
  /** 자동 분류용 단서 단어 (AI가 없을 때 사용) */
  keywords: string[];
}

export const PRESET_FOLDERS: Preset[] = [
  {
    id: 'church',
    name: '우리 교회 설교',
    icon: '⛪',
    description: '내가 출석하는 교회의 주일·수요·새벽·금요 예배 설교 노트',
    keywords: ['주일예배', '주일 예배', '수요예배', '새벽기도', '새벽예배', '금요기도', '담임목사', '목사님 설교', '오늘 설교', '본문'],
  },
  {
    id: 'outside',
    name: '외부 사역',
    icon: '🧭',
    description: '집회, 수련회, 선교, 세미나, 컨퍼런스 등 외부 사역·외부 강사 말씀',
    keywords: ['수련회', '집회', '선교', '세미나', '컨퍼런스', '캠프', '부흥회', '초청', '사경회', '외부'],
  },
  {
    id: 'youtube',
    name: '유튜브 묵상',
    icon: '▶️',
    description: '유튜브·온라인 영상, 팟캐스트로 들은 설교와 묵상',
    keywords: ['유튜브', 'youtube', 'youtu.be', '영상', '채널', '팟캐스트', '온라인'],
  },
  {
    id: 'sudden',
    name: '떠오른 묵상',
    icon: '💡',
    description: '일상 중 갑자기 떠오른 깨달음, 짧은 묵상, 큐티',
    keywords: ['문득', '떠올', '깨달', '큐티', 'qt', '묵상', '오늘 아침', '생각났'],
  },
  {
    id: 'prayer-public',
    name: '대표기도문',
    icon: '🙏',
    description: '예배 대표기도, 공적 기도문 초안',
    keywords: ['대표기도', '대표 기도', '기도문', '사랑과 은혜가 풍성하신', '예배를 드리오니', '예수님의 이름으로 기도', '예수 그리스도의 이름으로'],
  },
  {
    id: 'prayer-list',
    name: '기도제목',
    icon: '📿',
    description: '개인·가정·교회·중보 기도제목 목록과 응답 기록',
    keywords: ['기도제목', '기도 제목', '중보', '응답', '위해 기도', '기도해주세요', '기도 부탁'],
  },
  {
    id: 'worship-setlist',
    name: '찬양 콘티',
    icon: '🎵',
    description: '찬양 콘티, 송리스트, 키·흐름 메모',
    keywords: ['콘티', '찬양', '송리스트', '키:', 'key', '인도', '찬송가', '후렴', '브릿지', 'capo'],
  },
  {
    id: 'sermon-draft',
    name: '설교문',
    icon: '📜',
    description: '직접 준비하는 설교 원고, 설교 개요, 대지',
    keywords: ['설교문', '설교 원고', '대지', '서론', '결론', '적용', '설교 준비', '개요'],
  },
  {
    id: 'testimony',
    name: '간증',
    icon: '✨',
    description: '나와 다른 사람의 간증, 은혜 받은 경험',
    keywords: ['간증', '은혜를 받', '하나님이 하셨', '체험', '응답받', '고백'],
  },
  {
    id: 'reading',
    name: '독서',
    icon: '📚',
    description: '신앙 서적, 신학 서적 독서 기록과 인용',
    keywords: ['독서', '책', '저자', '읽고', '읽은', '페이지', 'p.', '챕터', '장 요약'],
  },
  {
    id: 'class',
    name: '수업 기록',
    icon: '🎓',
    description: '신학교 수업, 성경공부, 제자훈련, 강의 노트',
    keywords: ['수업', '강의', '성경공부', '제자훈련', '교수', '과제', '신학교', '훈련', '교재'],
  },
];

export const INBOX_KEYWORDS: string[] = [];

// 기본 폴더는 모든 기기에서 같은 id·같은 시각으로 만들어서,
// 새 기기를 연결해도 다른 기기에서 바꾼 폴더 이름을 덮어쓰지 않게 한다.
export const DEFAULT_STAMP = '2000-01-01T00:00:00.000Z';

export function defaultFolders(now = DEFAULT_STAMP): Folder[] {
  const top: Folder[] = [
    {
      id: INBOX_ID,
      name: '미분류',
      icon: '📥',
      parentId: null,
      description: '아직 분류하지 않은 노트',
      order: 0,
      createdAt: now,
    },
    ...PRESET_FOLDERS.map((p, i) => ({
      id: p.id,
      name: p.name,
      icon: p.icon,
      parentId: null,
      description: p.description,
      order: i + 1,
      createdAt: now,
    })),
  ];
  // 예시 소분류 — 바로 쓸 수 있게 몇 개만 만들어 둔다
  const subs: Array<[string, string, string]> = [
    ['church', '주일예배', '주일 대예배 설교'],
    ['church', '수요·금요예배', '주중 예배 설교'],
    ['church', '새벽기도', '새벽기도회 말씀'],
    ['prayer-list', '가정', '가족을 위한 기도'],
    ['prayer-list', '교회·공동체', '교회와 공동체를 위한 기도'],
    ['prayer-list', '응답된 기도', '응답받은 기도 기록'],
  ];
  subs.forEach(([parentId, name, description], i) =>
    top.push({
      id: `${parentId}--${i}`,
      name,
      icon: '',
      parentId,
      description,
      order: i,
      createdAt: now,
    }),
  );
  return top;
}

export function presetKeywords(folderId: string): string[] {
  return PRESET_FOLDERS.find((p) => p.id === folderId)?.keywords ?? [];
}

/** 처음부터 간단 메모로 여는 폴더 — 제목·설교자가 필요 없는 기록 */
export const MEMO_FOLDERS = new Set(['prayer-list', 'worship-setlist']);

/** 폴더의 노트 형식: 직접 정한 값 → 상위 폴더 → 기본값 */
export function folderStyle(folders: Folder[], id: string): NoteStyle {
  const f = folders.find((x) => x.id === id);
  if (f?.noteStyle) return f.noteStyle;
  if (f?.parentId) return folderStyle(folders, f.parentId);
  return MEMO_FOLDERS.has(id) ? 'memo' : 'full';
}

/** 간단 메모의 제목은 첫 줄에서 만든다 */
export function titleFromBody(body: string): string {
  const line = body.split('\n').find((l) => l.trim()) ?? '';
  const t = line.replace(/^\s*(#+|>|[-*]\s*\[[ xX]\]|[-*]|\d+[.)])\s*/, '').trim();
  return t.length > 40 ? t.slice(0, 40) + '…' : t;
}
