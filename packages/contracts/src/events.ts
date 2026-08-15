import type {
  AttemptId,
  EventId,
  LearnerId,
  QuestionId,
  SessionId,
  ContentVersion,
} from './brand.js';
import type { ChoiceId } from './content.js';

/**
 * PRIMITIVE EVENT LEDGER (trust boundary §4).
 *
 * The browser emits only these primitive, append-only events. It NEVER submits a
 * correctness verdict or a precomputed behavioral summary — the core derives all
 * of that. Behavioral timing uses `clientMonotonicMs` (a monotonic clock, e.g.
 * performance.now), never wall-clock deltas. `createdAt` (wall clock) is audit-only.
 */

/** An answer the student actually provided (unanswered is represented by its absence). */
export type ProvidedAnswer =
  | { readonly kind: 'mcq'; readonly choiceId: ChoiceId }
  | { readonly kind: 'grid-in'; readonly value: string };

export type ToolKind = 'calculator' | 'reference';

export type NavigationDirection = 'next' | 'previous' | 'jump';

/** Reason an attempt ended. */
export type AttemptEndReason = 'completed' | 'time-expired' | 'abandoned';

export interface EventEnvelope {
  readonly eventId: EventId;
  readonly sessionId: SessionId;
  readonly attemptId: AttemptId;
  /** Monotonically increasing, contiguous from 0 within an attempt. */
  readonly sequence: number;
  readonly schemaVersion: number;
  /** Monotonic elapsed milliseconds since a fixed origin (e.g. performance.now). */
  readonly clientMonotonicMs: number;
  /** Wall-clock ISO timestamp — audit only, never used in behavioral math. */
  readonly createdAt: string;
}

export interface AttemptStartedEvent extends EventEnvelope {
  readonly type: 'AttemptStarted';
  readonly learnerId: LearnerId;
  readonly moduleId: string;
  readonly contentVersion: ContentVersion;
  /** Ordered question ids the module plans to present. */
  readonly plannedQuestionIds: readonly QuestionId[];
  /** Deployed policy id when this attempt runs under a policy (retest); else absent. */
  readonly deployedPolicyId?: string;
}

export interface QuestionPresentedEvent extends EventEnvelope {
  readonly type: 'QuestionPresented';
  readonly questionId: QuestionId;
  /** Index of this question within the planned module order. */
  readonly position: number;
}

export interface AnswerSelectedEvent extends EventEnvelope {
  readonly type: 'AnswerSelected';
  readonly questionId: QuestionId;
  readonly answer: ProvidedAnswer;
}

export interface AnswerChangedEvent extends EventEnvelope {
  readonly type: 'AnswerChanged';
  readonly questionId: QuestionId;
  readonly previous: ProvidedAnswer;
  readonly next: ProvidedAnswer;
}

export interface FlagChangedEvent extends EventEnvelope {
  readonly type: 'FlagChanged';
  readonly questionId: QuestionId;
  readonly flagged: boolean;
}

export interface NavigationOccurredEvent extends EventEnvelope {
  readonly type: 'NavigationOccurred';
  readonly toQuestionId: QuestionId;
  readonly fromQuestionId?: QuestionId;
  readonly direction: NavigationDirection;
}

export interface ToolInvokedEvent extends EventEnvelope {
  readonly type: 'ToolInvoked';
  readonly questionId: QuestionId;
  readonly tool: ToolKind;
}

export interface ConfidenceRecordedEvent extends EventEnvelope {
  readonly type: 'ConfidenceRecorded';
  readonly questionId: QuestionId;
  /** Student-supplied confidence in [0, 1]. Only present when explicitly recorded. */
  readonly confidence: number;
}

export interface QuestionSubmittedEvent extends EventEnvelope {
  readonly type: 'QuestionSubmitted';
  readonly questionId: QuestionId;
  /** The student's committed answer for this question, or absent if left blank. */
  readonly finalAnswer?: ProvidedAnswer;
}

export interface AttemptSubmittedEvent extends EventEnvelope {
  readonly type: 'AttemptSubmitted';
  readonly reason: AttemptEndReason;
  readonly plannedCount: number;
}

export type ShadowEvent =
  | AttemptStartedEvent
  | QuestionPresentedEvent
  | AnswerSelectedEvent
  | AnswerChangedEvent
  | FlagChangedEvent
  | NavigationOccurredEvent
  | ToolInvokedEvent
  | ConfidenceRecordedEvent
  | QuestionSubmittedEvent
  | AttemptSubmittedEvent;

export type ShadowEventType = ShadowEvent['type'];
