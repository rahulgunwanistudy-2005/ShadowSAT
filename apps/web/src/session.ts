import {
  SCHEMA_VERSION,
  asEventId,
  type AttemptEndReason,
  type AttemptId,
  type ContentVersion,
  type EventEnvelope,
  type LearnerId,
  type NavigationDirection,
  type ProvidedAnswer,
  type QuestionId,
  type SessionId,
  type ShadowEvent,
} from '@shadowsat/contracts';

export interface AttemptView {
  readonly index: number;
  readonly position: number;
  readonly questionId: QuestionId;
  readonly answers: Record<string, ProvidedAnswer>;
  readonly flags: Record<string, boolean>;
  readonly confidences: Record<string, number>;
  readonly submitted: readonly string[];
  readonly finished: boolean;
  readonly plannedCount: number;
}

export interface SessionParams {
  readonly attemptId: AttemptId;
  readonly sessionId: SessionId;
  readonly learnerId: LearnerId;
  readonly moduleId: string;
  readonly contentVersion: ContentVersion;
  readonly plannedQuestionIds: readonly QuestionId[];
  readonly totalTimeSec: number;
  readonly deployedPolicyId?: string;
}

type DistributiveOmitEnvelope<T> = T extends unknown ? Omit<T, keyof EventEnvelope> : never;
type EmitPayload = DistributiveOmitEnvelope<ShadowEvent>;

/**
 * Live attempt state machine. Emits primitive events with monotonic timestamps
 * (performance.now) and persists each new event immediately via `onEvents`. Can be
 * resumed from previously persisted events after a refresh/crash.
 */
export class AttemptSession {
  private events: ShadowEvent[] = [];
  private seq = 0;
  private index = 0;
  private finished = false;
  private readonly answers = new Map<string, ProvidedAnswer>();
  private readonly flags = new Map<string, boolean>();
  private readonly confidences = new Map<string, number>();
  private readonly submitted = new Set<string>();

  private readonly perfOrigin = performance.now();
  private baseMs = 0; // elapsed carried over on resume

  private constructor(
    private readonly params: SessionParams,
    private onEvents: (events: readonly ShadowEvent[]) => void,
  ) {}

  static start(
    params: SessionParams,
    onEvents: (e: readonly ShadowEvent[]) => void,
  ): AttemptSession {
    const s = new AttemptSession(params, onEvents);
    s.emit({
      type: 'AttemptStarted',
      learnerId: params.learnerId,
      moduleId: params.moduleId,
      contentVersion: params.contentVersion,
      plannedQuestionIds: params.plannedQuestionIds,
      ...(params.deployedPolicyId !== undefined
        ? { deployedPolicyId: params.deployedPolicyId }
        : {}),
    });
    s.present(0);
    return s;
  }

  /** Resume from persisted events; returns null if the attempt already finished. */
  static resume(
    params: SessionParams,
    existing: readonly ShadowEvent[],
    onEvents: (e: readonly ShadowEvent[]) => void,
  ): AttemptSession | null {
    if (existing.some((e) => e.type === 'AttemptSubmitted')) return null;
    if (existing.length === 0) return AttemptSession.start(params, onEvents);
    const s = new AttemptSession(params, () => {});
    for (const e of existing) s.fold(e);
    s.events = [...existing];
    s.seq = existing.length;
    s.baseMs = existing[existing.length - 1]!.clientMonotonicMs;
    // Swap in the real persistence callback now that history is loaded.
    s.onEvents = onEvents;
    return s;
  }

  private nowMs(): number {
    return this.baseMs + (performance.now() - this.perfOrigin);
  }

  private envelope(): EventEnvelope {
    return {
      eventId: asEventId(`${this.params.attemptId as string}-${this.seq}`),
      sessionId: this.params.sessionId,
      attemptId: this.params.attemptId,
      sequence: this.seq,
      schemaVersion: SCHEMA_VERSION,
      clientMonotonicMs: this.nowMs(),
      createdAt: new Date().toISOString(),
    };
  }

  private emit(payload: EmitPayload): void {
    const event = { ...this.envelope(), ...payload } as ShadowEvent;
    this.events.push(event);
    this.seq += 1;
    this.fold(event);
    this.onEvents([event]);
  }

  /** Update view state from an event (used live and on resume). */
  private fold(e: ShadowEvent): void {
    switch (e.type) {
      case 'QuestionPresented':
        this.index = this.params.plannedQuestionIds.indexOf(e.questionId);
        break;
      case 'AnswerSelected':
        this.answers.set(e.questionId as string, e.answer);
        break;
      case 'AnswerChanged':
        this.answers.set(e.questionId as string, e.next);
        break;
      case 'FlagChanged':
        this.flags.set(e.questionId as string, e.flagged);
        break;
      case 'ConfidenceRecorded':
        this.confidences.set(e.questionId as string, e.confidence);
        break;
      case 'QuestionSubmitted':
        this.submitted.add(e.questionId as string);
        break;
      case 'AttemptSubmitted':
        this.finished = true;
        break;
      default:
        break;
    }
  }

  private present(index: number): void {
    const questionId = this.params.plannedQuestionIds[index]!;
    this.emit({ type: 'QuestionPresented', questionId, position: index });
  }

  private currentId(): QuestionId {
    return this.params.plannedQuestionIds[this.index]!;
  }

  select(answer: ProvidedAnswer): void {
    if (this.finished) return;
    const id = this.currentId();
    const prev = this.answers.get(id as string);
    if (prev === undefined) this.emit({ type: 'AnswerSelected', questionId: id, answer });
    else this.emit({ type: 'AnswerChanged', questionId: id, previous: prev, next: answer });
  }

  toggleFlag(): void {
    if (this.finished) return;
    const id = this.currentId();
    this.emit({
      type: 'FlagChanged',
      questionId: id,
      flagged: !(this.flags.get(id as string) ?? false),
    });
  }

  setConfidence(confidence: number): void {
    if (this.finished) return;
    this.emit({ type: 'ConfidenceRecorded', questionId: this.currentId(), confidence });
  }

  submitCurrent(): void {
    if (this.finished) return;
    const id = this.currentId();
    const answer = this.answers.get(id as string);
    this.emit({
      type: 'QuestionSubmitted',
      questionId: id,
      ...(answer ? { finalAnswer: answer } : {}),
    });
  }

  goTo(index: number, direction: NavigationDirection): void {
    if (this.finished || index < 0 || index >= this.params.plannedQuestionIds.length) return;
    const from = this.currentId();
    const to = this.params.plannedQuestionIds[index]!;
    this.emit({ type: 'NavigationOccurred', toQuestionId: to, fromQuestionId: from, direction });
    this.present(index);
  }

  next(): void {
    this.goTo(this.index + 1, 'next');
  }
  prev(): void {
    this.goTo(this.index - 1, 'previous');
  }

  finish(reason: AttemptEndReason): readonly ShadowEvent[] {
    if (!this.finished) {
      this.emit({
        type: 'AttemptSubmitted',
        reason,
        plannedCount: this.params.plannedQuestionIds.length,
      });
    }
    return [...this.events];
  }

  remainingSec(): number {
    return Math.max(0, this.params.totalTimeSec - this.nowMs() / 1000);
  }
  isFinished(): boolean {
    return this.finished;
  }
  allEvents(): readonly ShadowEvent[] {
    return [...this.events];
  }

  get view(): AttemptView {
    return {
      index: this.index,
      position: this.index,
      questionId: this.currentId(),
      answers: Object.fromEntries(this.answers),
      flags: Object.fromEntries(this.flags),
      confidences: Object.fromEntries(this.confidences),
      submitted: [...this.submitted],
      finished: this.finished,
      plannedCount: this.params.plannedQuestionIds.length,
    };
  }
}
