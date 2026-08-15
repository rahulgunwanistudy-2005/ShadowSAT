import {
  SCHEMA_VERSION,
  asEventId,
  type AttemptId,
  type ContentVersion,
  type EventEnvelope,
  type LearnerId,
  type NavigationDirection,
  type ProvidedAnswer,
  type QuestionId,
  type SessionId,
  type ShadowEvent,
  type ToolKind,
  type AttemptEndReason,
} from '@shadowsat/contracts';

/** Each event's payload minus the envelope, distributed across the event union. */
type DistributiveOmitEnvelope<T> = T extends unknown ? Omit<T, keyof EventEnvelope> : never;
type EventPayload = DistributiveOmitEnvelope<ShadowEvent>;

export interface LedgerBuilderOptions {
  readonly attemptId: AttemptId;
  readonly sessionId: SessionId;
  readonly learnerId: LearnerId;
  readonly moduleId: string;
  readonly contentVersion: ContentVersion;
  readonly plannedQuestionIds: readonly QuestionId[];
  readonly deployedPolicyId?: string;
  /** Starting monotonic clock value (ms). */
  readonly startMonotonicMs?: number;
  readonly eventIdPrefix?: string;
  /** Audit-only wall-clock source. Kept injectable so the core stays Date-free and
   *  deterministic; the web app supplies `() => new Date().toISOString()`. */
  readonly nowIso?: () => string;
}

/**
 * Fluent, deterministic builder for a primitive event ledger. Assigns contiguous
 * sequences, monotonic timestamps, and stable event ids. Used by the web runner,
 * the CLI, and reconstruction tests to emit exactly the events a real attempt does.
 */
export class LedgerBuilder {
  private readonly events: ShadowEvent[] = [];
  private seq = 0;
  private clock: number;
  private readonly prefix: string;
  private readonly nowIso: () => string;
  private readonly plannedIndex = new Map<string, number>();

  constructor(private readonly opts: LedgerBuilderOptions) {
    this.clock = opts.startMonotonicMs ?? 0;
    this.prefix = opts.eventIdPrefix ?? 'evt';
    this.nowIso = opts.nowIso ?? (() => '1970-01-01T00:00:00.000Z');
    opts.plannedQuestionIds.forEach((q, i) => this.plannedIndex.set(q as string, i));
    this.push({
      type: 'AttemptStarted',
      learnerId: opts.learnerId,
      moduleId: opts.moduleId,
      contentVersion: opts.contentVersion,
      plannedQuestionIds: opts.plannedQuestionIds,
      ...(opts.deployedPolicyId !== undefined ? { deployedPolicyId: opts.deployedPolicyId } : {}),
    });
  }

  /** Advance the monotonic clock by `ms`. */
  wait(ms: number): this {
    this.clock += ms;
    return this;
  }

  private envelope(): EventEnvelope {
    return {
      eventId: asEventId(`${this.prefix}-${this.seq}`),
      sessionId: this.opts.sessionId,
      attemptId: this.opts.attemptId,
      sequence: this.seq,
      schemaVersion: SCHEMA_VERSION,
      clientMonotonicMs: this.clock,
      createdAt: this.nowIso(),
    };
  }

  private push(payload: EventPayload): void {
    this.events.push({ ...this.envelope(), ...payload } as ShadowEvent);
    this.seq += 1;
  }

  present(questionId: QuestionId): this {
    const position = this.plannedIndex.get(questionId as string) ?? 0;
    this.push({ type: 'QuestionPresented', questionId, position });
    return this;
  }

  select(questionId: QuestionId, answer: ProvidedAnswer): this {
    this.push({ type: 'AnswerSelected', questionId, answer });
    return this;
  }

  change(questionId: QuestionId, previous: ProvidedAnswer, next: ProvidedAnswer): this {
    this.push({ type: 'AnswerChanged', questionId, previous, next });
    return this;
  }

  flag(questionId: QuestionId, flagged: boolean): this {
    this.push({ type: 'FlagChanged', questionId, flagged });
    return this;
  }

  navigate(
    toQuestionId: QuestionId,
    direction: NavigationDirection,
    fromQuestionId?: QuestionId,
  ): this {
    this.push({
      type: 'NavigationOccurred',
      toQuestionId,
      direction,
      ...(fromQuestionId !== undefined ? { fromQuestionId } : {}),
    });
    return this;
  }

  tool(questionId: QuestionId, tool: ToolKind): this {
    this.push({ type: 'ToolInvoked', questionId, tool });
    return this;
  }

  confidence(questionId: QuestionId, confidence: number): this {
    this.push({ type: 'ConfidenceRecorded', questionId, confidence });
    return this;
  }

  submitQuestion(questionId: QuestionId, finalAnswer?: ProvidedAnswer): this {
    this.push({
      type: 'QuestionSubmitted',
      questionId,
      ...(finalAnswer !== undefined ? { finalAnswer } : {}),
    });
    return this;
  }

  submitAttempt(reason: AttemptEndReason): readonly ShadowEvent[] {
    this.push({
      type: 'AttemptSubmitted',
      reason,
      plannedCount: this.opts.plannedQuestionIds.length,
    });
    return this.build();
  }

  build(): readonly ShadowEvent[] {
    return [...this.events];
  }
}
