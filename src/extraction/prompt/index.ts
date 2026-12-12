import system from './system.md?raw';

export { extractionUserMessage } from './message.ts';
export { EXTRACTION_JSON_SCHEMA } from './schema.ts';

/**
 * The instructions every extractor sends, whatever the model, written in
 * `system.md` beside this file and inlined by the build. Change it only with
 * `yarn eval` run before and after.
 */
export const EXTRACTION_SYSTEM_PROMPT: string = system.trim();
