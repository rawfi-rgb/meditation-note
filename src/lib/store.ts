import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppData, Folder, Note } from './types';
import * as db from './db';
import { INBOX_ID } from './defaults';
import { uid } from './util';
import type { Sync, SyncTarget } from './sync';

export function useData() {
  const [data, setData] = useState<AppData | null>(null);
  const saveTimers = useRef(new Map<string, number>());
  /** 로그인되어 있으면 모든 저장이 이 동기화로도 올라간다 */
  const sync = useRef<Sync | null>(null);
  const saveNote = (n: Note) => {
    db.putNote(n);
    sync.current?.putNote(n);
  };
  const saveFolder = (f: Folder) => {
    db.putFolder(f);
    sync.current?.putFolder(f);
  };

  useEffect(() => {
    db.loadAll().then(setData);
  }, []);

  const createNote = useCallback((folderId: string, init: Partial<Note> = {}): Note => {
    const now = new Date().toISOString();
    const note: Note = {
      id: uid(),
      folderId,
      title: '',
      body: '',
      createdAt: now,
      updatedAt: now,
      tags: [],
      meta: {},
      chat: [],
      ...init,
    };
    setData((d) => (d ? { ...d, notes: [note, ...d.notes] } : d));
    saveNote(note);
    return note;
  }, []);

  /** createdAt 은 절대 바꾸지 않는다 (처음 기록한 날짜 보존) */
  const updateNote = useCallback((id: string, patch: Partial<Note>, opts: { immediate?: boolean } = {}) => {
    const { createdAt: _ignored, ...safe } = patch;
    void _ignored;
    setData((d) => {
      if (!d) return d;
      const notes = d.notes.map((n) => (n.id === id ? { ...n, ...safe, updatedAt: new Date().toISOString() } : n));
      const updated = notes.find((n) => n.id === id);
      if (updated) {
        const timers = saveTimers.current;
        clearTimeout(timers.get(id));
        if (opts.immediate) saveNote(updated);
        else timers.set(id, window.setTimeout(() => saveNote(updated), 600));
      }
      return { ...d, notes };
    });
  }, []);

  const removeNote = useCallback((id: string) => {
    setData((d) => {
      const n = d?.notes.find((x) => x.id === id);
      if (n?.audioId) db.deleteAudio(n.audioId);
      return d ? { ...d, notes: d.notes.filter((x) => x.id !== id) } : d;
    });
    db.deleteNote(id);
    sync.current?.deleteNote(id);
  }, []);

  const addNotes = useCallback((notes: Note[]) => {
    setData((d) => (d ? { ...d, notes: [...notes, ...d.notes] } : d));
    notes.forEach(saveNote);
  }, []);

  const createFolder = useCallback((name: string, parentId: string | null, icon = '') => {
    const f: Folder = {
      id: uid(),
      name,
      parentId,
      icon: icon || (parentId ? '' : '📁'),
      description: name,
      order: Date.now(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setData((d) => (d ? { ...d, folders: [...d.folders, f] } : d));
    saveFolder(f);
    return f;
  }, []);

  const updateFolder = useCallback((id: string, patch: Partial<Folder>) => {
    setData((d) => {
      if (!d) return d;
      const folders = d.folders.map((f) => (f.id === id ? { ...f, ...patch, updatedAt: new Date().toISOString() } : f));
      const f = folders.find((x) => x.id === id);
      if (f) saveFolder(f);
      return { ...d, folders };
    });
  }, []);

  /** 폴더를 지우면 안의 노트와 소분류는 상위 폴더(없으면 미분류)로 옮긴다 */
  const removeFolder = useCallback((id: string) => {
    if (id === INBOX_ID) return;
    setData((d) => {
      if (!d) return d;
      const target = d.folders.find((f) => f.id === id);
      const dest = target?.parentId ?? INBOX_ID;
      const childIds = new Set(d.folders.filter((f) => f.parentId === id).map((f) => f.id));
      const moveTo = (fid: string) => (fid === id || childIds.has(fid) ? dest : fid);
      const notes = d.notes.map((n) => {
        const folderId = moveTo(n.folderId);
        if (folderId !== n.folderId) {
          const nn = { ...n, folderId, updatedAt: new Date().toISOString() };
          saveNote(nn);
          return nn;
        }
        return n;
      });
      const folders = d.folders.filter((f) => f.id !== id && !childIds.has(f.id));
      for (const fid of [id, ...childIds]) {
        db.deleteFolder(fid);
        sync.current?.deleteFolder(fid);
      }
      return { folders, notes };
    });
  }, []);

  const replaceAll = useCallback(async (next: AppData) => {
    await db.replaceAll(next);
    setData(next);
    next.folders.forEach((f) => sync.current?.putFolder(f));
    next.notes.forEach((n) => sync.current?.putNote(n));
  }, []);

  /** 다른 기기에서 온 변경 — 더 최근 것만 받아들이고, 다시 올리지 않는다 */
  const remote: SyncTarget = {
    applyNote: (n) =>
      setData((d) => {
        if (!d) return d;
        const cur = d.notes.find((x) => x.id === n.id);
        if (cur && (cur.updatedAt || cur.createdAt) >= (n.updatedAt || n.createdAt)) return d;
        db.putNote(n);
        return { ...d, notes: cur ? d.notes.map((x) => (x.id === n.id ? n : x)) : [n, ...d.notes] };
      }),
    dropNote: (id) =>
      setData((d) => {
        if (!d?.notes.some((x) => x.id === id)) return d;
        db.deleteNote(id);
        return { ...d, notes: d.notes.filter((x) => x.id !== id) };
      }),
    applyFolder: (f) =>
      setData((d) => {
        if (!d) return d;
        const cur = d.folders.find((x) => x.id === f.id);
        if (cur && (cur.updatedAt || cur.createdAt) >= (f.updatedAt || f.createdAt)) return d;
        db.putFolder(f);
        return { ...d, folders: cur ? d.folders.map((x) => (x.id === f.id ? f : x)) : [...d.folders, f] };
      }),
    dropFolder: (id) =>
      setData((d) => {
        if (!d?.folders.some((x) => x.id === id)) return d;
        db.deleteFolder(id);
        return { ...d, folders: d.folders.filter((x) => x.id !== id) };
      }),
  };

  return { data, sync, remote, createNote, updateNote, removeNote, addNotes, createFolder, updateFolder, removeFolder, replaceAll };
}

export type Store = ReturnType<typeof useData>;
