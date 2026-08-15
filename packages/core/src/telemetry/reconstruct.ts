import {
  ENGINE_VERSION,
  SCHEMA_VERSION,
  EVIDENCE_CLASS,
  type EvidenceClass,
  type ProvidedAnswer,
  type Question,
  type QuestionId,
  type QuestionRecord,
  type SealedAttempt,
  type ShadowEvent,
  type SubmittedAnswer,
} from '@shadowsat/contracts';
import { digest } from '../canonical/digest.js';
import { gradeQuestion } from '../grading/grader.js';

/** Resolves immutable content for grading/reconstruction (injected; core stays content-agnostic). */
export interface QuestionResolver {
  getQuestion(id: QuestionId): Question | undefined;
}

export interface LedgerProblem {
  readonly code: string;
  readonly message: string;
  readonly sequence?: number;
}

export type ReconstructionResult =
  | { readonly ok: true; readonly sealed: SealedAttempt }
  | { readonly ok: false; readonly problems: readonly LedgerProblem[] };

export interface ReconstructOptions {
  /** Evidence class of the produced attempt. Defaults to observed-user-telemetry. */
  readonly evidenceClass?: EvidenceClass;
}

/**
 * Validate the ledger's structural + tamper invariants. Returns every problem
 * found. An empty result means the ledger is safe to reconstruct.
 */
export function validateLedger(
  events: readonly ShadowEvent[],
  resolver: QuestionResolver,
): LedgerProblem[] {
  const problems: LedgerProblem[] = [];
  if (events.length === 0) {
    problems.push({ code: 'empty-ledger', message: 'Ledger has no events' });
    return problems;
  }

  const ordered = [...events].sort((a, b) => a.sequence - b.sequence);
  const first = ordered[0]!;
  const attemptId = first.attemptId;
  const sessionId = first.sessionId;

  // Duplicate ids / sequences and contiguity.
  const seenIds = new Set<string>();
  const seenSeq = new Set<number>();
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i]!;
    if (seenIds.has(e.eventId as string)) {
      problems.push({
        code: 'duplicate-event-id',
        message: `Duplicate eventId ${e.eventId}`,
        sequence: e.sequence,
      });
    }
    seenIds.add(e.eventId as string);
    if (seenSeq.has(e.sequence)) {
      problems.push({
        code: 'duplicate-sequence',
        message: `Duplicate sequence ${e.sequence}`,
        sequence: e.sequence,
      });
    }
    seenSeq.add(e.sequence);
    if (e.sequence !== i) {
      problems.push({
        code: 'non-contiguous-sequence',
        message: `Expected sequence ${i}, got ${e.sequence}`,
        sequence: e.sequence,
      });
    }
    if (e.schemaVersion !== SCHEMA_VERSION) {
      problems.push({
        code: 'schema-mismatch',
        message: `Unsupported schemaVersion ${e.schemaVersion}`,
        sequence: e.sequence,
      });
    }
    if (e.attemptId !== attemptId) {
      problems.push({
        code: 'attempt-id-mismatch',
        message: `Mixed attemptId at sequence ${e.sequence}`,
        sequence: e.sequence,
      });
    }
    if (e.sessionId !== sessionId) {
      problems.push({
        code: 'session-id-mismatch',
        message: `Mixed sessionId at sequence ${e.sequence}`,
        sequence: e.sequence,
      });
    }
    if (!Number.isFinite(e.clientMonotonicMs) || e.clientMonotonicMs < 0) {
      problems.push({
        code: 'bad-monotonic',
        message: `Invalid clientMonotonicMs at sequence ${e.sequence}`,
        sequence: e.sequence,
      });
    }
    if (i > 0 && e.clientMonotonicMs < ordered[i - 1]!.clientMonotonicMs) {
      problems.push({
        code: 'non-monotonic-time',
        message: `clientMonotonicMs decreased at sequence ${e.sequence}`,
        sequence: e.sequence,
      });
    }
  }

  // Boundary event invariants.
  if (first.type !== 'AttemptStarted') {
    problems.push({
      code: 'missing-start',
      message: 'First event must be AttemptStarted',
      sequence: first.sequence,
    });
  }
  const starts = ordered.filter((e) => e.type === 'AttemptStarted');
  if (starts.length > 1)
    problems.push({ code: 'multiple-starts', message: 'More than one AttemptStarted' });
  const last = ordered[ordered.length - 1]!;
  if (last.type !== 'AttemptSubmitted') {
    problems.push({
      code: 'missing-submit',
      message: 'Last event must be AttemptSubmitted',
      sequence: last.sequence,
    });
  }
  const submits = ordered.filter((e) => e.type === 'AttemptSubmitted');
  if (submits.length > 1)
    problems.push({ code: 'multiple-submits', message: 'More than one AttemptSubmitted' });

  // Content references must be planned + resolvable (tamper / unknown-content guard).
  const started = starts[0];
  const planned = new Set<string>(
    started?.type === 'AttemptStarted' ? started.plannedQuestionIds.map((q) => q as string) : [],
  );
  for (const e of ordered) {
    if ('questionId' in e) {
      const qid = e.questionId as string;
      if (!planned.has(qid)) {
        problems.push({
          code: 'unplanned-question',
          message: `Event references unplanned question ${qid}`,
          sequence: e.sequence,
        });
      } else if (!resolver.getQuestion(e.questionId)) {
        problems.push({
          code: 'unknown-content',
          message: `Question ${qid} not resolvable`,
          sequence: e.sequence,
        });
      }
    }
  }

  return problems;
}

interface Mutable {
  questionId: QuestionId;
  questionClass: string;
  position: number;
  visits: number;
  firstPresentedMonotonicMs: number;
  lastPresentedMonotonicMs: number;
  activeMs: number;
  answerSelections: number;
  answerChanges: number;
  flaggedAtEnd: boolean;
  flagToggles: number;
  toolInvocations: number;
  confidence?: number;
  latestAnswer?: ProvidedAnswer;
  submittedFinal?: ProvidedAnswer;
  wasSubmitted: boolean;
}

/**
 * Deterministically reconstruct and seal an attempt from its raw event ledger.
 * Grades every planned question with the trusted grader. Two identical ledgers
 * always produce byte-identical sealed digests.
 */
export function reconstructAttempt(
  events: readonly ShadowEvent[],
  resolver: QuestionResolver,
  opts: ReconstructOptions = {},
): ReconstructionResult {
  const problems = validateLedger(events, resolver);
  if (problems.length > 0) return { ok: false, problems };

  const ordered = [...events].sort((a, b) => a.sequence - b.sequence);
  const started = ordered[0];
  const ended = ordered[ordered.length - 1];
  if (started?.type !== 'AttemptStarted' || ended?.type !== 'AttemptSubmitted') {
    return {
      ok: false,
      problems: [{ code: 'invariant', message: 'Boundary events missing after validation' }],
    };
  }

  const records = new Map<string, Mutable>();
  started.plannedQuestionIds.forEach((qid, position) => {
    const q = resolver.getQuestion(qid)!;
    records.set(qid as string, {
      questionId: qid,
      questionClass: q.questionClass,
      position,
      visits: 0,
      firstPresentedMonotonicMs: 0,
      lastPresentedMonotonicMs: 0,
      activeMs: 0,
      answerSelections: 0,
      answerChanges: 0,
      flaggedAtEnd: false,
      flagToggles: 0,
      toolInvocations: 0,
      wasSubmitted: false,
    });
  });

  let openVisit: { qid: string; start: number } | undefined;
  const closeVisit = (end: number): void => {
    if (openVisit) {
      const rec = records.get(openVisit.qid);
      if (rec) rec.activeMs += Math.max(0, end - openVisit.start);
      openVisit = undefined;
    }
  };

  for (const e of ordered) {
    switch (e.type) {
      case 'QuestionPresented': {
        closeVisit(e.clientMonotonicMs);
        const rec = records.get(e.questionId as string)!;
        if (rec.visits === 0) rec.firstPresentedMonotonicMs = e.clientMonotonicMs;
        rec.lastPresentedMonotonicMs = e.clientMonotonicMs;
        rec.visits += 1;
        openVisit = { qid: e.questionId as string, start: e.clientMonotonicMs };
        break;
      }
      case 'AnswerSelected': {
        const rec = records.get(e.questionId as string)!;
        rec.answerSelections += 1;
        rec.latestAnswer = e.answer;
        break;
      }
      case 'AnswerChanged': {
        const rec = records.get(e.questionId as string)!;
        rec.answerChanges += 1;
        rec.latestAnswer = e.next;
        break;
      }
      case 'FlagChanged': {
        const rec = records.get(e.questionId as string)!;
        rec.flagToggles += 1;
        rec.flaggedAtEnd = e.flagged;
        break;
      }
      case 'ToolInvoked': {
        records.get(e.questionId as string)!.toolInvocations += 1;
        break;
      }
      case 'ConfidenceRecorded': {
        records.get(e.questionId as string)!.confidence = e.confidence;
        break;
      }
      case 'QuestionSubmitted': {
        const rec = records.get(e.questionId as string)!;
        rec.wasSubmitted = true;
        if (e.finalAnswer) rec.submittedFinal = e.finalAnswer;
        break;
      }
      case 'NavigationOccurred':
      case 'AttemptStarted':
        break;
      case 'AttemptSubmitted':
        closeVisit(e.clientMonotonicMs);
        break;
    }
  }
  closeVisit(ended.clientMonotonicMs);

  const questions: QuestionRecord[] = [...records.values()]
    .sort((a, b) => a.position - b.position)
    .map((m) => {
      const committed: SubmittedAnswer = m.submittedFinal ??
        m.latestAnswer ?? { kind: 'unanswered' };
      const question = resolver.getQuestion(m.questionId)!;
      const outcome = gradeQuestion(question, committed);
      const base: QuestionRecord = {
        questionId: m.questionId,
        questionClass: m.questionClass,
        position: m.position,
        visits: m.visits,
        firstPresentedMonotonicMs: m.firstPresentedMonotonicMs,
        lastPresentedMonotonicMs: m.lastPresentedMonotonicMs,
        activeMs: m.activeMs,
        answerSelections: m.answerSelections,
        answerChanges: m.answerChanges,
        flaggedAtEnd: m.flaggedAtEnd,
        flagToggles: m.flagToggles,
        toolInvocations: m.toolInvocations,
        outcome,
      };
      return m.confidence === undefined ? base : { ...base, confidence: m.confidence };
    });

  const eventsDigest = digest(ordered);
  const evidenceClass = opts.evidenceClass ?? EVIDENCE_CLASS.observed;

  const withoutDigest = {
    attemptId: started.attemptId,
    sessionId: started.sessionId,
    learnerId: started.learnerId,
    moduleId: started.moduleId,
    contentVersion: started.contentVersion,
    schemaVersion: SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    startedMonotonicMs: started.clientMonotonicMs,
    endedMonotonicMs: ended.clientMonotonicMs,
    endReason: ended.reason,
    ...(started.deployedPolicyId !== undefined
      ? { deployedPolicyId: started.deployedPolicyId }
      : {}),
    questions,
    eventCount: ordered.length,
    eventsDigest,
    evidenceClass,
  } satisfies Omit<SealedAttempt, 'sealedDigest'>;

  const sealed: SealedAttempt = { ...withoutDigest, sealedDigest: digest(withoutDigest) };
  return { ok: true, sealed };
}
