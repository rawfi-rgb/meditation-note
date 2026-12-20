export interface Folder {
  id: string;
  name: string;
  /** null = 최상위 폴더. 값이 있으면 그 폴더의 소분류 */
  parentId: string | null;
  icon: string;
  /** AI 자동 분류에 쓰는 폴더 성격 설명 */
  description: string;
  order: number;
  createdAt: string;
  updatedAt?: string;
  /** 'memo' = 제목·설교자 없이 바로 적는 간단 메모. 비어 있으면 상위 폴더나 기본값을 따른다 */
  noteStyle?: NoteStyle;
}

export type NoteStyle = 'full' | 'memo';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export interface NoteMeta {
  /** 설교자 / 강사 / 저자 */
  speaker?: string;
  /** 교회·장소·채널·책 제목 등 */
  place?: string;
  /** 성경 본문 (예: 요 3:16-21) */
  scripture?: string;
  /** 원본 링크 (유튜브 등) */
  url?: string;
}

export interface Note {
  id: string;
  folderId: string;
  title: string;
  body: string;
  /** 처음 기록한 날짜 — 생성 후 바뀌지 않음 (ISO) */
  createdAt: string;
  updatedAt: string;
  /** 다른 곳(메모앱 등)에서 가져온 경우 가져온 시각 */
  importedAt?: string;
  tags: string[];
  meta: NoteMeta;
  /** 녹음 받아쓰기 원문 */
  transcript?: string;
  audioId?: string;
  chat: ChatMessage[];
  pinned?: boolean;
  /** 공유 링크로 열어 둔 경우 그 id (shares/{id}) */
  shareId?: string;
  /** 공유할 때 '들으며 적은 메모'도 함께 보여 줄지 */
  shareMemo?: boolean;
}

export interface AppData {
  folders: Folder[];
  notes: Note[];
}
