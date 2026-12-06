// Firebase 웹 앱 설정 — Firebase 콘솔 › 프로젝트 설정 › 내 앱 › SDK 설정 및 구성 에서 복사해 붙여 넣는다.
// 이 값들은 비밀번호가 아니라 '어느 프로젝트에 연결할지' 알려주는 공개 정보라 저장소에 올려도 된다.
// 데이터 보호는 firestore.rules (본인 노트만 읽고 쓰기) 가 맡는다.
// 비어 있으면 동기화 없이 이 기기에만 저장한다.

export const firebaseConfig: {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
} | null = {
  apiKey: 'AIzaSyD5GG5qBMxfIpzbibPOhFi7a6hjBoU5AbQ',
  authDomain: 'meditation-note.firebaseapp.com',
  projectId: 'meditation-note',
  storageBucket: 'meditation-note.firebasestorage.app',
  messagingSenderId: '363544535277',
  appId: '1:363544535277:web:bac5eed4ead9e49dff2ce4',
};
