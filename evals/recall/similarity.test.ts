import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '../../src/embedding/embedder.ts';
import { providersFromEnv } from '../../src/env.ts';
import { similarityFloor } from '../../src/reads/floor.ts';

/**
 * Whether the recall cutoff fits the embedding model the environment names:
 * a memory that answers the question scores above it, any other below. When
 * this fails, the printed scores say what the model's `minSimilarity` should
 * be, if one value can separate them at all.
 */
const PAIRS = [
  ['What should I offer them to drink?', 'The user only drinks tea.'],
  ['Which city do they live in?', 'The user moved to Lisbon in March.'],
  ['How do I install packages here?', 'The project uses yarn, not npm.'],
  ['What language should I reply in?', 'Prefers replies in Portuguese.'],
  ['When does the billing page ship?', 'Billing launches on Friday.'],
] as const;

describe('recall cutoff', () => {
  it('separates the memory that answers from the ones that do not', async () => {
    const { embedder } = providersFromEnv();
    const queries = await embedder.embed(PAIRS.map(([query]) => query));
    const memories = await embedder.embed(PAIRS.map(([, text]) => text));
    const scores = queries.flatMap((query, q) =>
      memories.map((memory, m) => ({
        related: q === m,
        similarity: cosineSimilarity(query, memory),
      })),
    );
    const of = (related: boolean) =>
      scores.filter((s) => s.related === related).map((s) => s.similarity);
    const lowestRelated = Math.min(...of(true));
    const highestUnrelated = Math.max(...of(false));
    const floor = similarityFloor({ embedder });
    const report = `${embedder.id}: related from ${lowestRelated.toFixed(2)}, unrelated to ${highestUnrelated.toFixed(2)}, cutoff ${floor}`;

    expect(lowestRelated, report).toBeGreaterThanOrEqual(floor);
    expect(highestUnrelated, report).toBeLessThan(floor);
  });
});
