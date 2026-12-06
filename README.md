# 묵상노트

설교·묵상 기록을 더 깊이 새기기 위한 노트 앱 (웹앱/PWA — 맥, 아이패드, 아이폰 브라우저에서 동작, 홈 화면에 추가 가능)

## 실행

```bash
npm install
npm run dev      # http://localhost:5200
npm test         # 성경 구절 인식·검색·자동 분류 테스트
npm run build    # dist/ 에 배포용 파일
```

## 기능

| 기능 | 위치 |
| --- | --- |
| 설교 녹음 → 받아쓰기(Gemini) → 폴더 성격에 맞는 노트로 정리 | `src/components/Recorder.tsx`, `src/ai/` |
| 성서신학 질문 (원어·배경·문맥·구속사·해석의 다양성·예화 점검) | `src/components/SidePanel.tsx`, `THEOLOGY_SYSTEM` |
| 폴더 11개 + 소분류 (추가·이름 변경·삭제) | `src/lib/defaults.ts`, `Sidebar.tsx` |
| ✨ 문장 다듬기 (뜻은 그대로, 선택한 부분만도 가능) | `src/ai/tasks.ts` `polish` |
| 개역개정·새번역 찾기 (나란히 비교 가능) — 역본별 파일을 넣으면 앱 안에서, 없으면 대한성서공회 온라인 성경으로 연결 | `src/lib/bible.ts` |
| 처음 기록한 날짜 고정 (수정해도 바뀌지 않음, 가져온 메모는 본문 속 날짜를 사용) | `src/lib/store.ts` |
| 키워드·성경 구절 검색 (요 3:16 ↔ 요한복음 3장 16절, 범위 포함) | `src/lib/search.ts` |
| 메모앱 가져오기 → AI(또는 단어 기반) 자동 폴더 분류 | `src/components/Importer.tsx`, `src/lib/classify.ts` |

## 알아 둘 점

- 데이터는 기기 브라우저(IndexedDB)에 저장됩니다. 기기 간 이동은 설정 › 백업 파일(iCloud Drive에 저장)로 합니다.
- API 키는 기기에만 저장되고 Anthropic / Google로 직접 요청합니다.
- 개역개정·새번역 본문은 대한성서공회 저작물이라 앱에 포함하지 않습니다.

## 주소 · 아이폰 설치

- 주소: https://rawfi-rgb.github.io/meditation-note/
- 아이폰: 사파리로 위 주소 열기 → 공유 버튼 → **홈 화면에 추가**
- `main`에 올리면 GitHub Actions가 테스트·빌드 후 자동 배포합니다.

## 기기 간 동기화 켜기 (Firebase, 무료)

1. https://console.firebase.google.com → **프로젝트 추가** (예: `meditation-note`, 애널리틱스는 꺼도 됨)
2. **Authentication** → 시작하기 → 로그인 방법 → **이메일/비밀번호** 사용 설정
3. **Authentication › 설정 › 승인된 도메인** → `rawfi-rgb.github.io` 추가
4. **Firestore Database** → 데이터베이스 만들기 → 위치 `asia-northeast3 (서울)` → 프로덕션 모드
   → **규칙** 탭에 이 저장소의 `firestore.rules` 내용을 붙여 넣고 게시
5. 프로젝트 설정(⚙) › 일반 › 내 앱 → 웹 앱(`</>`) 등록 → 나오는 `firebaseConfig` 값을 `src/firebase-config.ts`에 넣고 배포

무료 요금제(Spark)로 충분합니다: 저장 1GB, 하루 읽기 5만·쓰기 2만 번. 녹음 파일·AI 키·성경 파일은 동기화하지 않고 각 기기에만 둡니다.
