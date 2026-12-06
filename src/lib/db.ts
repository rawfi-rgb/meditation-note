// IndexedDB 저장소 — 노트/폴더/녹음 파일을 기기 안에 보관한다.
import type { AppData, Folder, Note } from './types';
import { defaultFolders } from './defaults';

const DB_NAME = 'rawfi-meditation-note';
const DB_VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio');
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const db = () => (dbPromise ??= open());

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const s = t.objectStore(store);
        const r = fn(s);
        t.oncomplete = () => resolve(r ? (r.result as T) : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export async function loadAll(): Promise<AppData> {
  let folders = await tx<Folder[]>('folders', 'readonly', (s) => s.getAll());
  const notes = await tx<Note[]>('notes', 'readonly', (s) => s.getAll());
  if (folders.length === 0) {
    folders = defaultFolders();
    await tx('folders', 'readwrite', (s) => {
      folders.forEach((f) => s.put(f));
    });
  }
  return { folders, notes };
}

export const putNote = (n: Note) => tx('notes', 'readwrite', (s) => s.put(n));
export const deleteNote = (id: string) => tx('notes', 'readwrite', (s) => s.delete(id));
export const putFolder = (f: Folder) => tx('folders', 'readwrite', (s) => s.put(f));
export const deleteFolder = (id: string) => tx('folders', 'readwrite', (s) => s.delete(id));

export const putAudio = (id: string, blob: Blob) => tx('audio', 'readwrite', (s) => s.put(blob, id));
export const getAudio = (id: string) => tx<Blob | undefined>('audio', 'readonly', (s) => s.get(id));
export const deleteAudio = (id: string) => tx('audio', 'readwrite', (s) => s.delete(id));

export const kvGet = <T>(key: string) => tx<T | undefined>('kv', 'readonly', (s) => s.get(key));
export const kvSet = (key: string, value: unknown) => tx('kv', 'readwrite', (s) => s.put(value, key));
export const kvDelete = (key: string) => tx('kv', 'readwrite', (s) => s.delete(key));

/** 백업 파일을 통째로 복원 (기존 데이터는 교체) */
export async function replaceAll(data: AppData) {
  await tx('folders', 'readwrite', (s) => {
    s.clear();
    data.folders.forEach((f) => s.put(f));
  });
  await tx('notes', 'readwrite', (s) => {
    s.clear();
    data.notes.forEach((n) => s.put(n));
  });
}
