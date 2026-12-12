import type { Embedder } from '../../embedding/embedder.ts';

const DEFAULT_DIMS = 64;

/** FNV-1a: a small, stable string hash. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const words = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function embedOne(text: string, dims: number): number[] {
  const vector = new Array<number>(dims).fill(0);
  for (const word of words(text)) {
    const h = hash(word);
    const sign = h & 1 ? 1 : -1;
    vector[h % dims] = (vector[h % dims] ?? 0) + sign;
  }
  return vector;
}

/**
 * A deterministic embedder with no network: each word lands in one bucket,
 * so texts that share words score as similar. For tests only.
 */
export function fakeEmbedder({
  dims = DEFAULT_DIMS,
}: {
  dims?: number;
} = {}): Embedder {
  return {
    id: `fake-${dims}`,
    dims,
    embed: async (texts) => texts.map((text) => embedOne(text, dims)),
  };
}
