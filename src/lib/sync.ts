// 기기 간 동기화 (Firebase 로그인 + Firestore)
//
// - 노트는 언제나 이 기기(IndexedDB)에 먼저 저장되고, 로그인되어 있으면 Firestore로도 올라간다.
// - 다른 기기에서 바뀐 내용은 실시간으로 내려받아 더 최근 것(updatedAt)으로 맞춘다.
// - 삭제는 '지움 표시(deleted)'로 올려서 다른 기기에서도 지워지게 한다.
// - 인터넷이 끊겨도 쓰기는 Firestore가 기기에 쌓아 두었다가 연결되면 올린다.
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut as fbSignOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  getDoc,
  deleteDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { firebaseConfig } from '../firebase-config';
import type { AppData, Folder, Note } from './types';
import type { AISettings } from '../ai/client';

export const syncAvailable = !!firebaseConfig;

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let fs: Firestore | null = null;

function init() {
  if (!firebaseConfig) return null;
  if (!app) {
    const existing = getApps()[0]; // 개발 중 모듈을 다시 불러온 경우
    app = existing ?? initializeApp(firebaseConfig);
    // 로그인은 이 기기에 계속 남는다(로그아웃을 누르기 전까지).
    // IndexedDB가 막힌 환경에서는 localStorage에 남긴다.
    auth = existing ? getAuth(app) : initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
    fs = existing
      ? getFirestore(app)
      : initializeFirestore(app, {
          localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
          ignoreUndefinedProperties: true,
        });
  }
  return { auth: auth!, fs: fs! };
}

export function watchUser(cb: (u: User | null) => void): () => void {
  const f = init();
  if (!f) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(f.auth, cb);
}

const AUTH_MESSAGES: Record<string, string> = {
  'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않아요.',
  'auth/invalid-email': '이메일 형식을 확인해 주세요.',
  'auth/email-already-in-use': '이미 가입된 이메일이에요. 로그인을 눌러 주세요.',
  'auth/weak-password': '비밀번호는 6자 이상으로 해 주세요.',
  'auth/too-many-requests': '시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.',
  'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
  'auth/operation-not-allowed': 'Firebase 콘솔에서 이 로그인 방식을 켜 주세요.',
  'auth/unauthorized-domain': 'Firebase 콘솔 › Authentication › 승인된 도메인에 이 주소를 추가해 주세요.',
};

export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  return AUTH_MESSAGES[code] ?? `로그인하지 못했어요. (${code || (e as Error).message})`;
}

const LAST_EMAIL = 'mn:lastEmail';
/** 다시 로그인해야 할 때 이메일을 미리 채워 둔다 */
export const lastEmail = () => localStorage.getItem(LAST_EMAIL) ?? '';

export async function signInEmail(email: string, password: string, create: boolean) {
  const f = init()!;
  const cred = await (create
    ? createUserWithEmailAndPassword(f.auth, email, password)
    : signInWithEmailAndPassword(f.auth, email, password));
  localStorage.setItem(LAST_EMAIL, email);
  return cred;
}

export const resetPassword = (email: string) => sendPasswordResetEmail(init()!.auth, email);
export const signOut = () => fbSignOut(init()!.auth);

// ---------- 데이터 맞추기 ----------

import { planMerge, type Remote, type Stamped } from './merge';

export interface SyncTarget {
  /** 원격에서 온 변경을 로컬에 반영 (다시 올리지 않음) */
  applyNote: (n: Note) => void;
  dropNote: (id: string) => void;
  applyFolder: (f: Folder) => void;
  dropFolder: (id: string) => void;
}

export type SyncState = 'off' | 'syncing' | 'synced' | 'offline' | 'error';

export class Sync {
  private unsubs: Array<() => void> = [];
  constructor(
    private uid: string,
    private onState: (s: SyncState, detail?: string) => void,
  ) {}

  private col(kind: 'notes' | 'folders') {
    return collection(init()!.fs, 'users', this.uid, kind);
  }

  /** 처음 로그인했을 때: 양쪽을 비교해 더 최근 것으로 맞추고, 이후 실시간으로 받는다 */
  async start(local: AppData, target: SyncTarget) {
    this.onState('syncing');
    try {
      const [rn, rf] = await Promise.all([getDocs(this.col('notes')), getDocs(this.col('folders'))]);
      const batch = writeBatch(init()!.fs);
      let pending = 0;

      const merge = <T extends Stamped>(
        localItems: T[],
        remoteDocs: typeof rn,
        kind: 'notes' | 'folders',
        apply: (x: T) => void,
        drop: (id: string) => void,
      ) => {
        const remoteItems: Remote<T>[] = [];
        remoteDocs.forEach((d) => remoteItems.push({ ...(d.data() as Remote<T>), id: d.id }));
        const plan = planMerge(localItems, remoteItems);
        plan.push.forEach((l) => {
          batch.set(doc(this.col(kind), l.id), { ...l, deleted: false });
          pending++;
        });
        plan.apply.forEach(apply);
        plan.drop.forEach(drop);
      };
      merge(local.folders, rf, 'folders', target.applyFolder, target.dropFolder);
      merge(local.notes, rn, 'notes', target.applyNote, target.dropNote);
      if (pending) await batch.commit();

      // 실시간 반영
      const listen = <T>(kind: 'notes' | 'folders', apply: (x: T) => void, drop: (id: string) => void) =>
        onSnapshot(
          this.col(kind),
          { includeMetadataChanges: true },
          (snap) => {
            this.onState(snap.metadata.fromCache ? 'offline' : snap.metadata.hasPendingWrites ? 'syncing' : 'synced');
            for (const ch of snap.docChanges()) {
              if (ch.doc.metadata.hasPendingWrites || ch.type === 'removed') continue; // 내가 방금 쓴 것
              const data = ch.doc.data() as Remote<T>;
              if (data.deleted) drop(ch.doc.id);
              else {
                const { deleted: _d, ...clean } = data;
                void _d;
                apply(clean as unknown as T);
              }
            }
          },
          (err) => this.onState('error', err.message),
        );
      this.unsubs.push(listen<Folder>('folders', target.applyFolder, target.dropFolder));
      this.unsubs.push(listen<Note>('notes', target.applyNote, target.dropNote));
    } catch (e) {
      this.onState('error', (e as Error).message);
    }
  }

  stop() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
  }

  private write(kind: 'notes' | 'folders', id: string, data: object) {
    setDoc(doc(this.col(kind), id), data).catch((e) => this.onState('error', (e as Error).message));
  }

  putNote = (n: Note) => this.write('notes', n.id, { ...n, deleted: false });
  putFolder = (f: Folder) => this.write('folders', f.id, { ...f, deleted: false });
  deleteNote = (id: string) => this.write('notes', id, { id, deleted: true, createdAt: '', updatedAt: new Date().toISOString() });
  deleteFolder = (id: string) => this.write('folders', id, { id, deleted: true, createdAt: '', updatedAt: new Date().toISOString() });
}

// ---------- AI 키 (한 번 넣으면 모든 기기에서) ----------
// users/{uid}/settings/ai — firestore.rules 에 따라 본인만 읽고 쓸 수 있다.

const aiDoc = (uid: string) => doc(init()!.fs, 'users', uid, 'settings', 'ai');

export function watchAISettings(uid: string, cb: (s: Partial<AISettings> | null) => void): () => void {
  return onSnapshot(
    aiDoc(uid),
    (snap) => cb(snap.exists() ? (snap.data() as Partial<AISettings>) : null),
    () => {}, // 오프라인이면 이 기기 설정으로 계속 쓴다
  );
}

export function putAISettings(uid: string, s: AISettings) {
  return setDoc(aiDoc(uid), s).catch(() => {});
}

// ---------- 노트 공유 ----------
// shares/{id} — 링크(id)를 아는 사람은 누구나 읽을 수 있고, 만든 사람만 고치거나 지운다 (firestore.rules).
// id는 짐작할 수 없게 길게 만들고, 목록 조회는 막아 두어 링크를 받은 사람만 볼 수 있다.

export interface SharedNote {
  title: string;
  body: string;
  date: string;
  speaker?: string;
  place?: string;
  scripture?: string;
  tags: string[];
}

const shareDoc = (id: string) => doc(init()!.fs, 'shares', id);

export function putShare(uid: string, id: string, data: SharedNote) {
  return setDoc(shareDoc(id), { ...data, ownerUid: uid, updatedAt: new Date().toISOString() });
}

export function deleteShare(id: string) {
  return deleteDoc(shareDoc(id));
}

export async function getShare(id: string): Promise<(SharedNote & { updatedAt?: string }) | null> {
  if (!init()) return null;
  const snap = await getDoc(shareDoc(id));
  return snap.exists() ? (snap.data() as SharedNote & { updatedAt?: string }) : null;
}
