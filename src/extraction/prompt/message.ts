import type { Memory, Turn } from '../../memory.ts';

/** Longest turn shown to the model; tool output can run to whole files. */
const MAX_TURN_CHARS = 2_000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * The user message: known memories, then the numbered turns, each fenced in
 * its own tag so the model reads them as data.
 */
export function extractionUserMessage(
  turns: readonly Turn[],
  known: readonly Memory[],
): string {
  const knownLines =
    known.length === 0
      ? '(none)'
      : known.map((m) => `- id ${m.id}: ${m.text}`).join('\n');
  const turnLines = turns.map(
    (t, i) => `[${i}] ${speaker(t)}${dated(t)}: ${cut(t.text)}`,
  );
  return [
    `Known memories:\n<known_memories>\n${knownLines}\n</known_memories>`,
    `Conversation:\n<conversation>\n${turnLines.join('\n')}\n</conversation>`,
  ].join('\n\n');
}

const speaker = (turn: Turn): string =>
  turn.role === 'tool' ? `tool ${turn.tool ?? 'unknown'}` : turn.role;

/** " (2026-03-10 Tue)" in UTC, so the model can resolve "next Friday". */
const dated = ({ at }: Turn): string =>
  at && !Number.isNaN(at.getTime())
    ? ` (${at.toISOString().slice(0, 10)} ${WEEKDAYS[at.getUTCDay()]})`
    : '';

const cut = (text: string): string =>
  text.length > MAX_TURN_CHARS
    ? `${text.slice(0, MAX_TURN_CHARS)} [truncated]`
    : text;
