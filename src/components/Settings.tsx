import { useState } from 'react';
import type { AppData } from '../lib/types';
import type { Store } from '../lib/store';
import { DEFAULT_SETTINGS, type AISettings } from '../ai/client';
import { bibleStoreKey, parseBibleFile, VERSIONS, IMPORTABLE, type Bibles, type VersionId } from '../lib/bible';
import { kvDelete, kvSet } from '../lib/db';
import { download } from '../lib/util';

interface Props {
  settings: AISettings;
  setSettings: (s: AISettings) => void;
  signedIn: boolean;
  data: AppData;
  store: Store;
  bibles: Bibles;
  setBibles: (fn: (b: Bibles) => Bibles) => void;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

export function Settings({ settings, setSettings, signedIn, data, store, bibles, setBibles, onClose, toast }: Props) {
  const [s, setS] = useState(settings);
  const [show, setShow] = useState(false);

  const save = () => {
    setSettings(s);
    toast(signedIn ? '설정을 저장했어요. 같은 계정으로 로그인한 기기에도 적용돼요.' : '설정을 저장했어요.');
    onClose();
  };

  const importBible = async (v: VersionId, file: File | undefined) => {
    if (!file) return;
    const parsed = parseBibleFile(await file.text());
    const n = Object.keys(parsed).length;
    if (n < 10) return toast('성경 본문을 읽지 못했어요. "창1:1 태초에…" 같은 줄 형식이나 JSON 파일인지 확인해 주세요.', true);
    await kvSet(bibleStoreKey(v), parsed);
    setBibles((b) => ({ ...b, [v]: parsed }));
    toast(`${VERSIONS.find((x) => x.id === v)?.name} ${n.toLocaleString()}절을 가져왔어요.`);
  };
  const removeBible = async (v: VersionId) => {
    await kvDelete(bibleStoreKey(v));
    setBibles((b) => {
      const next = { ...b };
      delete next[v];
      return next;
    });
  };

  const backup = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    download(`묵상노트-백업-${stamp}.json`, JSON.stringify({ app: 'rawfi-meditation-note', version: 1, exportedAt: new Date().toISOString(), ...data }, null, 2));
  };

  const restore = async (file: File | undefined) => {
    if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (!Array.isArray(j.folders) || !Array.isArray(j.notes)) throw new Error('백업 파일 형식이 아니에요.');
      if (!confirm(`백업(노트 ${j.notes.length}개)으로 지금 기기의 노트를 모두 바꿀까요?`)) return;
      await store.replaceAll({ folders: j.folders, notes: j.notes });
      toast('복원했어요.');
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>설정 · 백업</h2>

        <section className="set-sec">
          <h3>AI 연결</h3>
          <p className="muted">
            {signedIn
              ? '키는 내 계정에 저장되어, 같은 계정으로 로그인한 아이폰·맥에서도 다시 넣지 않고 쓸 수 있어요. 계정 주인만 읽을 수 있고, 요청은 Anthropic(Claude)·Google(Gemini)로 바로 갑니다.'
              : '키는 이 기기 안에만 저장돼요. 로그인하면 다른 기기에서도 한 번에 쓸 수 있어요. 요청은 Anthropic(Claude)·Google(Gemini)로 바로 갑니다.'} 녹음 받아쓰기는 Gemini가, 정리·문장 다듬기·질문은 아래에서 고른 AI가 맡아요.
          </p>
          <div className="seg wide">
            <button className={s.provider === 'gemini' ? 'on' : ''} onClick={() => setS({ ...s, provider: 'gemini' })}>
              Gemini로 정리·질문
            </button>
            <button className={s.provider === 'claude' ? 'on' : ''} onClick={() => setS({ ...s, provider: 'claude' })}>
              Claude로 정리·질문
            </button>
          </div>
          <label className="field">
            <span>
              Gemini API 키 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">발급</a>
            </span>
            <input type={show ? 'text' : 'password'} value={s.geminiKey} onChange={(e) => setS({ ...s, geminiKey: e.target.value.trim() })} placeholder="AIza…" autoComplete="off" />
          </label>
          <label className="field">
            <span>
              Claude API 키 <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">발급</a>
            </span>
            <input type={show ? 'text' : 'password'} value={s.claudeKey} onChange={(e) => setS({ ...s, claudeKey: e.target.value.trim() })} placeholder="sk-ant-…" autoComplete="off" />
          </label>
          <label className="check-row">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> 키 보기
          </label>
          <details>
            <summary>모델 바꾸기</summary>
            <div className="two">
              <label className="field">
                <span>Gemini 모델</span>
                <input value={s.geminiModel} onChange={(e) => setS({ ...s, geminiModel: e.target.value.trim() })} />
              </label>
              <label className="field">
                <span>Claude 모델</span>
                <input value={s.claudeModel} onChange={(e) => setS({ ...s, claudeModel: e.target.value.trim() })} />
              </label>
              <label className="field">
                <span>Claude 가벼운 일 모델 (정리·다듬기·분류)</span>
                <input
                  value={s.claudeLightModel ?? DEFAULT_SETTINGS.claudeLightModel}
                  onChange={(e) => setS({ ...s, claudeLightModel: e.target.value.trim() })}
                />
              </label>
              <p className="fine">질문은 위의 Claude 모델이, 정리·다듬기는 훨씬 싼 가벼운 모델이 맡아요. 정리가 아쉬우면 여기에 위 모델 이름을 그대로 넣으세요.</p>
            </div>
          </details>
        </section>

        <section className="set-sec">
          <h3>성경 본문</h3>
          <p className="muted">
            개역한글은 앱에 들어 있어요. 개역개정·새번역은 대한성서공회 저작물이라 성경 탭에서 공회 온라인 성경을 그대로 띄워 보여 드려요. 가지고 계신 텍스트 파일(“창1:1 태초에…” 줄 형식 또는 JSON)을 역본별로 넣으면 오프라인에서도 바로 보고, 절마다 나란히 비교하고 고른 구절로 질문할 수 있어요.
          </p>
          {IMPORTABLE.map((v) => (
            <div key={v.id} className="file-row bible-row">
              <b className="ver-name">{v.name}</b>
              <label className="btn">
                파일 가져오기
                <input type="file" accept=".txt,.json,text/*" hidden onChange={(e) => importBible(v.id, e.target.files?.[0])} />
              </label>
              {bibles[v.id] ? (
                <span className="muted">
                  {Object.keys(bibles[v.id]!).length.toLocaleString()}절 들어 있음 ·{' '}
                  <button className="link" onClick={() => removeBible(v.id)}>
                    지우기
                  </button>
                </span>
              ) : (
                <span className="muted">공회 사이트로 보는 중</span>
              )}
            </div>
          ))}
        </section>

        <section className="set-sec">
          <h3>백업과 다른 기기로 옮기기</h3>
          <p className="muted">
            노트는 이 기기(브라우저) 안에 저장돼요. 백업 파일을 iCloud Drive에 저장해 두면 아이폰·맥 어디서든 ‘복원’으로 가져올 수 있어요. (녹음 파일은 백업에 들어가지 않아요)
          </p>
          <div className="file-row">
            <button className="btn" onClick={backup}>
              백업 파일 저장 ({data.notes.length}개 노트)
            </button>
            <label className="btn">
              백업에서 복원
              <input type="file" accept=".json,application/json" hidden onChange={(e) => restore(e.target.files?.[0])} />
            </label>
          </div>
        </section>

        <div className="modal-actions">
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            닫기
          </button>
          <button className="btn primary" onClick={save}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
