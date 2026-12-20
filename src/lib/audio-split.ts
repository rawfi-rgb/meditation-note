// 긴 녹음을 몇 분씩 잘라 동시에 받아쓰기 위한 도구.
// 브라우저에서 소리를 풀어(16kHz 모노) 토막마다 WAV 파일로 만든다.

const RATE = 16000;

/** 휴대폰·태블릿은 긴 녹음을 풀면 메모리가 모자랄 수 있어 자르지 않는다 */
export function canSplitAudio(blob: Blob): boolean {
  if (typeof AudioContext === 'undefined') return false;
  const mobile = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  return !mobile && blob.size <= 60 * 1024 * 1024;
}

/** 소리를 풀어 chunkSec 초씩 자른 WAV 목록. 풀지 못하면 null */
export async function splitAudio(blob: Blob, chunkSec: number): Promise<Blob[] | null> {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext({ sampleRate: RATE });
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const mono = toMono(buf);
    const size = chunkSec * RATE;
    const out: Blob[] = [];
    for (let i = 0; i < mono.length; i += size) out.push(wav(mono.subarray(i, Math.min(mono.length, i + size))));
    return out;
  } catch {
    return null;
  } finally {
    ctx?.close().catch(() => {});
  }
}

function toMono(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

/** 소리를 한 번 풀어 [시작, 끝] 초 구간들을 WAV로 잘라 낸다. 풀지 못하면 null */
export async function sliceAudio(blob: Blob, ranges: [number, number][]): Promise<Blob[] | null> {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext({ sampleRate: RATE });
    const mono = toMono(await ctx.decodeAudioData(await blob.arrayBuffer()));
    return ranges.map(([a, b]) => {
      // 경계에서 말이 잘리지 않게 앞뒤로 2초씩 겹쳐 자른다
      const from = Math.max(0, Math.floor((a - 2) * RATE));
      const to = Math.min(mono.length, Math.ceil((b + 2) * RATE));
      return wav(mono.subarray(from, Math.max(from, to)));
    });
  } catch {
    return null;
  } finally {
    ctx?.close().catch(() => {});
  }
}

/** WAV 토막의 길이(초) */
export const wavSeconds = (b: Blob) => Math.max(0, (b.size - 44) / 2 / RATE);

/** 16비트 PCM WAV */
export function wav(samples: Float32Array): Blob {
  const b = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(b);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Blob([b], { type: 'audio/wav' });
}

/** 여러 일을 한 번에 limit 개까지만 돌린다. 결과는 넣은 순서대로 */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
