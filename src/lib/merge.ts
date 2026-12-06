// 동기화 병합 규칙 (Firebase 없이 테스트할 수 있게 따로 둔다)

export type Remote<T> = T & { deleted?: boolean };
export type Stamped = { id: string; updatedAt?: string; createdAt: string };

/**
 * 처음 연결할 때 무엇을 올리고(push), 받고(apply), 지울지(drop) 정한다.
 * 더 최근에 바뀐 쪽이 이긴다. 원격의 '지움 표시'가 로컬보다 최근이면 로컬에서도 지운다.
 */
export function planMerge<T extends Stamped>(localItems: T[], remoteItems: Remote<T>[]) {
  const remote = new Map(remoteItems.map((r) => [r.id, r]));
  const local = new Map(localItems.map((l) => [l.id, l]));
  const push: T[] = [];
  const apply: T[] = [];
  const drop: string[] = [];
  for (const l of localItems) {
    const r = remote.get(l.id);
    if (!r || stamp(l) > stamp(r)) push.push(l);
  }
  for (const r of remoteItems) {
    const l = local.get(r.id);
    if (r.deleted) {
      if (l && stamp(r) >= stamp(l)) drop.push(r.id);
    } else if (!l || stamp(r) > stamp(l)) {
      const { deleted: _d, ...clean } = r;
      void _d;
      apply.push(clean as unknown as T);
    }
  }
  return { push, apply, drop };
}


const stamp = (x: { updatedAt?: string; createdAt: string }) => x.updatedAt || x.createdAt;
