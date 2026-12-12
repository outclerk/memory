import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EXTRACTION_JSON_SCHEMA,
  EXTRACTION_SYSTEM_PROMPT,
  extractionUserMessage,
} from '../../../../src/extraction/prompt/index.ts';

/** An en or em dash, from code points so this file holds neither. */
const DASH = new RegExp(
  `[${String.fromCodePoint(0x2013)}${String.fromCodePoint(0x2014)}]`,
);

describe('EXTRACTION_SYSTEM_PROMPT', () => {
  it('is read from system.md', () => {
    const markdown = readFileSync(
      new URL('../../../../src/extraction/prompt/system.md', import.meta.url),
      'utf8',
    );
    expect(EXTRACTION_SYSTEM_PROMPT).toBe(markdown.trim());
  });

  it('explains tool turns and forbids keeping secrets from them', () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/tool turns/i);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/never to remember/i);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(
      /secrets[^\n]*even when a tool printed them/i,
    );
  });

  it('asks for relative dates resolved against the turn date', () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/relative/i);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/YYYY-MM-DD/);
  });

  it('asks to correct a shown memory that led the run astray', () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/shown to this run/);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/supersedes/);
  });

  it('holds no em or en dash', () => {
    expect(EXTRACTION_SYSTEM_PROMPT).not.toMatch(DASH);
  });
});

describe('prompt entry point', () => {
  it('also hands out the answer schema and the user message', () => {
    expect(EXTRACTION_JSON_SCHEMA.required).toEqual([
      'add',
      'invalidate',
      'summary',
    ]);
    expect(typeof extractionUserMessage).toBe('function');
  });
});
