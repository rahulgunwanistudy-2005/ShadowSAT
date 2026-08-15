import type { QuestionId, ContentVersion, Sha256Hex } from './brand.js';

/** The two SAT-style sections ShadowSAT models. */
export type Section = 'reading-writing' | 'math';

/** Multiple-choice, or student-produced numeric response ("grid-in"). */
export type QuestionKind = 'mcq' | 'grid-in';

export type ChoiceId = 'A' | 'B' | 'C' | 'D';
export const CHOICE_IDS: readonly ChoiceId[] = ['A', 'B', 'C', 'D'];

export type Difficulty = 1 | 2 | 3 | 4 | 5;

export interface ChoiceOption {
  readonly id: ChoiceId;
  readonly text: string;
}

/** Inclusive band of expected solve time (seconds), used for time-band features. */
export interface TimeBandSec {
  readonly min: number;
  readonly max: number;
}

interface QuestionCommon {
  readonly questionId: QuestionId;
  readonly contentVersion: ContentVersion;
  readonly section: Section;
  /** Broad domain, e.g. "algebra", "standard-english-conventions". */
  readonly domain: string;
  /** Specific skill, e.g. "linear-equations", "boundaries". */
  readonly skill: string;
  /**
   * Behaviorally meaningful grouping the twin/policy operate over (coarser than
   * skill). E.g. "math.linear", "rw.boundaries". Stable across content versions.
   */
  readonly questionClass: string;
  readonly difficulty: Difficulty;
  readonly estimatedTime: TimeBandSec;
  /** Whether a calculator/tool is available AND meaningful for this item. */
  readonly toolEligible: boolean;
  /** Free-form representation/context tags, e.g. "graph", "word-problem". */
  readonly representationTags: readonly string[];
  readonly provenance: 'original';
  readonly prompt: string;
  /** Optional stimulus/passage shown above the prompt. */
  readonly passage?: string;
}

export interface McqQuestion extends QuestionCommon {
  readonly kind: 'mcq';
  readonly choices: readonly ChoiceOption[];
  readonly answerKey: { readonly correctChoiceId: ChoiceId };
}

export interface GridInQuestion extends QuestionCommon {
  readonly kind: 'grid-in';
  readonly answerKey: {
    /** Canonical acceptable answer strings (already normalized forms welcome). */
    readonly acceptable: readonly string[];
    /** Absolute numeric tolerance for decimal answers; 0 = exact. */
    readonly numericTolerance?: number;
  };
}

export type Question = McqQuestion | GridInQuestion;

/** A submitted answer as it leaves the client: a choice id, a grid-in string, or unanswered. */
export type SubmittedAnswer =
  | { readonly kind: 'mcq'; readonly choiceId: ChoiceId }
  | { readonly kind: 'grid-in'; readonly value: string }
  | { readonly kind: 'unanswered' };

/** Per-question entry in the content manifest: the question's content address. */
export interface ContentManifestEntry {
  readonly questionId: QuestionId;
  readonly questionClass: string;
  readonly section: Section;
  readonly digest: Sha256Hex;
}

/** Content-addressed manifest of the whole bank. */
export interface ContentManifest {
  readonly contentVersion: ContentVersion;
  readonly count: number;
  readonly entries: readonly ContentManifestEntry[];
  /** Digest over the ordered entry digests + contentVersion. */
  readonly bankDigest: Sha256Hex;
}
