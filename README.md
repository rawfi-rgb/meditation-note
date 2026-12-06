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
