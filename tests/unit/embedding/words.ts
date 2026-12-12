import type { Embedder } from '../../../src/embedding/embedder.ts';

/**
 * Test embedders, with no network. `wordEmbedder` puts each word in one
 * bucket, so texts that share words come out close. `tableEmbedder` returns
 * the vector listed for a text, for tests that need exact similarities.
 */

export function wordEmbedder(dims = 64, id = `words-${dims}`): Embedder {
  return {
    id,
    dims,
    embed: async (texts) =>
      texts.map((text) => {
        const vector = new Array<number>(dims).fill(0);
        for (const word of text.toLowerCase().match(/\w+/g) ?? []) {
          let h = 0;
          for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
          vector[h % dims] = (vector[h % dims] ?? 0) + 1;
        }
        return vector;
      }),
  };
}

export function tableEmbedder(
  table: Readonly<Record<string, number[]>>,
  dims: number,
): Embedder {
  return {
    id: 'table',
    dims,
    embed: async (texts) =>
      texts.map((text) => {
        const vector = table[text];
        if (!vector)
          throw new Error(`tableEmbedder has no vector for "${text}"`);
        return vector;
      }),
  };
}

/** A clock tests move by hand, for writes that stamp `validFrom`. */
export function testClock(start = '2026-01-01T00:00:00Z') {
  let now = new Date(start).getTime();
  return {
    now: () => new Date(now),
    set: (iso: string) => {
      now = new Date(iso).getTime();
    },
  };
}
