import type { Outcome } from '../../episode.ts';
import type { Memory, Turn } from '../../memory.ts';
import type { ExtractionRequest } from '../extractor.ts';

/** Longest turn shown to the model; tool output can run to whole files. */
const MAX_TURN_CHARS = 2_000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * The user message: known memories, how this run turned out, then the
 * numbered turns. Each part is fenced in its own tag so the model reads it
 * as data.
 */
export function extractionUserMessage({
  turns,
  known,
  shown = [],
  outcome,
}: ExtractionRequest): string {
  const wasShown = new Set(shown);
  const knownLines =
    known.length === 0
      ? '(none)'
      : known.map((m) => knownLine(m, wasShown.has(m.id))).join('\n');
  const turnLines = turns.map(
    (t, i) => `[${i}] ${speaker(t)}${dated(t)}: ${cut(t.text)}`,
  );
  return [
    fenced('Known memories', 'known_memories', knownLines),
    fenced(
      'How this run turned out',
      'outcome',
      outcome ? outcomeText(outcome) : 'unknown',
    ),
    fenced('Conversation', 'conversation', turnLines.join('\n')),
  ].join('\n\n');
}

const fenced = (label: string, tag: string, body: string): string =>
  `${label}:\n<${tag}>\n${body}\n</${tag}>`;

const knownLine = (m: Memory, shown: boolean): string =>
  `- id ${m.id} (${m.kind}${shown ? ', shown to this run' : ''}): ${m.text}`;

const outcomeText = ({ result, signal }: Outcome): string =>
  `${result}: ${signal}`;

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
