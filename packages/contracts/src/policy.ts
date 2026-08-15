import type { Sha256Hex } from './brand.js';

/**
 * Deployable policy rules (§11). Every rule must be something the attempt runner
 * can actually cue/enforce — no prose-only advice. The candidate generator
 * (Phase 8) only emits rules from this typed set.
 */
export type PolicyRule =
  | {
      /** Cap time on a question (optionally class-scoped). On cap, guess or flag+skip. */
      readonly kind: 'time-cap';
      readonly questionClass?: string;
      readonly capSec: number;
      readonly onCap: 'guess' | 'skip-flag';
    }
  | {
      /** Reserve seconds at the end for a review pass over flagged/unanswered items. */
      readonly kind: 'reserve-review';
      readonly seconds: number;
    }
  | {
      /** When remaining time drops below the threshold, rapidly guess remaining items. */
      readonly kind: 'endgame-guess';
      readonly whenRemainingSec: number;
    }
  | {
      /** Prefer the tool first on eligible items of a class (only where supported). */
      readonly kind: 'tool-first';
      readonly questionClass: string;
    };

export type PolicyRuleKind = PolicyRule['kind'];

export interface Policy {
  readonly policyId: string;
  readonly name: string;
  readonly rules: readonly PolicyRule[];
  /** Content address of the canonicalized rule set. */
  readonly policyDigest: Sha256Hex;
}
