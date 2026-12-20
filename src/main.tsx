import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { SharedView } from './components/SharedView';
// 화면에서 읽기 좋은 한글 글꼴 — 필요한 글자 묶음만 그때그때 받는다
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';

// ?s=공유id 로 열면 공유받은 노트만 읽기 전용으로 보여 준다
const sharedId = new URLSearchParams(location.search).get('s');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{sharedId ? <SharedView id={sharedId} /> : <App />}</React.StrictMode>,
);

// 브라우저가 저장 공간을 정리할 때 이 앱의 노트는 지우지 않도록 요청
navigator.storage?.persist?.().catch(() => {});

// 오프라인에서도 열리도록 (배포된 https 주소에서만)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
