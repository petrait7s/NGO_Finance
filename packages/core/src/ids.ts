/** UUID v7 (time-ordered) – sortable, sync-friendly primary keys. */
const hex = (n: number) => n.toString(16).padStart(2, '0');

export type RandomFn = () => number;

function randomBytes(n: number, rand?: RandomFn): Uint8Array {
  const b = new Uint8Array(n);
  if (rand) for (let i = 0; i < n; i++) b[i] = Math.floor(rand() * 256);
  else globalThis.crypto.getRandomValues(b);
  return b;
}

export function uuid7(ms: number = Date.now(), rand?: RandomFn): string {
  const b = randomBytes(16, rand);
  const ts = BigInt(ms);
  for (let i = 0; i < 6; i++) b[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, hex).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Deterministic PRNG (mulberry32) – used by the demo seeder so every demo looks identical. */
export function prng(seed: number): RandomFn {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(public readonly next: RandomFn) {}
  int(min: number, max: number) {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p: number) {
    return this.next() < p;
  }
  weighted<T>(items: readonly [T, number][]): T {
    const total = items.reduce((s, [, w]) => s + w, 0);
    let r = this.next() * total;
    for (const [v, w] of items) if ((r -= w) <= 0) return v;
    return items[items.length - 1][0];
  }
  digits(n: number) {
    let s = '';
    for (let i = 0; i < n; i++) s += String(this.int(0, 9));
    return s;
  }
}
