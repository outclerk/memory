/**
 * How a run turned out, by a signal from outside the agent: a cancel, a
 * failure, a turn limit. The app decides what counts; the lib only keeps it
 * and shows it to the extractor.
 */
export type Outcome = {
  readonly result: 'pass' | 'fail';
  /** What said so, in a few words: "cancelled", "hit the turn limit". */
  readonly signal: string;
};

/**
 * One run, as a logbook entry: what happened, the memories that were in
 * play, and how it turned out. Read by id, session or date; never ranked.
 */
export type Episode = {
  /** The app's id for the run. Many runs can share one session. */
  readonly id: string;
  readonly scope: string;
  readonly session: string;
  readonly at: Date;
  /** One or two sentences: what was asked and what was done. */
  readonly summary: string;
  /** Ids of the memories the run was shown. */
  readonly shown: readonly string[];
  /** Absent: nobody said. */
  readonly outcome?: Outcome;
};
