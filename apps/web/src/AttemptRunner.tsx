import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChoiceId, Policy, ShadowEvent } from '@shadowsat/contracts';
import { CONTENT_VERSION, getQuestion } from '@shadowsat/content';
import type { LearnerRepository } from '@shadowsat/persistence';
import { asAttemptId, asSessionId, type LearnerId } from '@shadowsat/contracts';
import { AttemptSession } from './session.js';
import { BASELINE_QUESTION_IDS, BASELINE_TOTAL_SEC } from './module.js';
import { Icon } from './ui.js';

const IN_PROGRESS_KEY = 'shadowsat.inProgressAttempt';

function uuid(): string {
  return typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `id-${Date.now()}`;
}

/** Human-readable cues the deployed policy imposes on this attempt. */
function policyCues(policy: Policy | undefined): string[] {
  if (!policy || policy.rules.length === 0) return [];
  return policy.rules.map((r) => {
    switch (r.kind) {
      case 'time-cap':
        return `Cap ${r.capSec}s${r.questionClass ? ` on ${r.questionClass}` : ''}, then ${r.onCap === 'guess' ? 'guess' : 'flag & move on'}`;
      case 'reserve-review':
        return `Reserve ${r.seconds}s at the end for review`;
      case 'endgame-guess':
        return `Under ${r.whenRemainingSec}s left: guess remaining items`;
      case 'tool-first':
        return `Use the tool first on ${r.questionClass}`;
    }
  });
}

export function AttemptRunner(props: {
  repo: LearnerRepository;
  learnerId: LearnerId;
  deployedPolicy: Policy | undefined;
  onComplete: (events: readonly ShadowEvent[]) => void;
}): JSX.Element {
  const { repo, learnerId, deployedPolicy, onComplete } = props;
  const sessionRef = useRef<AttemptSession | null>(null);
  const [, setTick] = useState(0);
  const [remaining, setRemaining] = useState(BASELINE_TOTAL_SEC);
  const rerender = (): void => setTick((t) => t + 1);
  const cues = useMemo(() => policyCues(deployedPolicy), [deployedPolicy]);

  useEffect(() => {
    let cancelled = false;
    const persist = (events: readonly ShadowEvent[]): void => {
      const attemptId = localStorage.getItem(IN_PROGRESS_KEY);
      if (attemptId) void repo.appendEvents(learnerId, asAttemptId(attemptId), events);
    };
    async function init(): Promise<void> {
      const existingId = localStorage.getItem(IN_PROGRESS_KEY);
      const deployedId =
        deployedPolicy && deployedPolicy.rules.length > 0 ? deployedPolicy.policyId : undefined;
      if (existingId) {
        const prior = await repo.getEvents(learnerId, asAttemptId(existingId));
        const resumed = AttemptSession.resume(
          {
            attemptId: asAttemptId(existingId),
            sessionId: asSessionId(existingId),
            learnerId,
            moduleId: 'baseline',
            contentVersion: CONTENT_VERSION,
            plannedQuestionIds: BASELINE_QUESTION_IDS,
            totalTimeSec: BASELINE_TOTAL_SEC,
            ...(deployedId ? { deployedPolicyId: deployedId } : {}),
          },
          prior,
          persist,
        );
        if (resumed) {
          if (cancelled) return;
          sessionRef.current = resumed;
          rerender();
          return;
        }
        localStorage.removeItem(IN_PROGRESS_KEY);
      }
      const attemptId = uuid();
      localStorage.setItem(IN_PROGRESS_KEY, attemptId);
      const session = AttemptSession.start(
        {
          attemptId: asAttemptId(attemptId),
          sessionId: asSessionId(attemptId),
          learnerId,
          moduleId: 'baseline',
          contentVersion: CONTENT_VERSION,
          plannedQuestionIds: BASELINE_QUESTION_IDS,
          totalTimeSec: BASELINE_TOTAL_SEC,
          ...(deployedId ? { deployedPolicyId: deployedId } : {}),
        },
        persist,
      );
      if (cancelled) return;
      sessionRef.current = session;
      rerender();
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const s = sessionRef.current;
      if (!s || s.isFinished()) return;
      const rem = s.remainingSec();
      setRemaining(rem);
      if (rem <= 0) finish('time-expired');
    }, 500);
    return () => clearInterval(timer);
  }, []);

  function finish(reason: 'completed' | 'time-expired'): void {
    const s = sessionRef.current;
    if (!s || s.isFinished()) return;
    const events = s.finish(reason);
    localStorage.removeItem(IN_PROGRESS_KEY);
    onComplete(events);
  }

  const session = sessionRef.current;
  if (!session) return <p>Loading attempt…</p>;
  const view = session.view;
  const question = getQuestion(view.questionId);
  if (!question) return <p>Content error.</p>;
  const current = view.answers[view.questionId as string];
  const mins = Math.floor(remaining / 60);
  const secs = Math.floor(remaining % 60);

  const R = 15;
  const C = 2 * Math.PI * R;
  const frac = Math.max(0, Math.min(1, remaining / BASELINE_TOTAL_SEC));
  const danger = remaining < 30;
  const flagged = !!view.flags[view.questionId as string];

  return (
    <div className="runner reveal">
      <div className="runner-top">
        <div
          className="progress-dots"
          aria-label={`Question ${view.index + 1} of ${view.plannedCount}`}
        >
          {Array.from({ length: view.plannedCount }).map((_, i) => (
            <i key={i} className={i === view.index ? 'cur' : i < view.index ? 'done' : ''} />
          ))}
        </div>
        <div className={danger ? 'clockring danger' : 'clockring'}>
          <svg width="34" height="34" viewBox="0 0 34 34">
            <circle className="track" cx="17" cy="17" r={R} fill="none" strokeWidth="3" />
            <circle
              className="fill"
              cx="17"
              cy="17"
              r={R}
              fill="none"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - frac)}
            />
          </svg>
          {mins}:{secs.toString().padStart(2, '0')}
        </div>
      </div>

      {cues.length > 0 && (
        <div className="cues">
          <div className="eyebrow">Deployed policy · cues</div>
          <ul>
            {cues.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      {question.passage && <p className="passage">{question.passage}</p>}
      <p className="prompt">{question.prompt}</p>

      {question.kind === 'mcq' ? (
        <div className="choices">
          {question.choices.map((c) => {
            const selected = current?.kind === 'mcq' && current.choiceId === c.id;
            return (
              <button
                key={c.id}
                className={selected ? 'choice selected' : 'choice'}
                onClick={() => {
                  session.select({ kind: 'mcq', choiceId: c.id as ChoiceId });
                  rerender();
                }}
              >
                <span className="key">{c.id}</span>
                <span>{c.text}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <input
          className="gridin"
          placeholder="Type your answer"
          value={current?.kind === 'grid-in' ? current.value : ''}
          onChange={(e) => {
            session.select({ kind: 'grid-in', value: e.target.value });
            rerender();
          }}
        />
      )}

      <div className="confbar">
        <span>Confidence</span>
        {(
          [
            ['Low', 0.2],
            ['Med', 0.5],
            ['High', 0.75],
            ['Sure', 0.9],
          ] as const
        ).map(([label, v]) => (
          <button
            key={label}
            className={view.confidences[view.questionId as string] === v ? 'chip selected' : 'chip'}
            onClick={() => {
              session.setConfidence(v);
              rerender();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="runner-actions">
        <button
          className={flagged ? 'btn' : 'btn ghost'}
          onClick={() => {
            session.toggleFlag();
            rerender();
          }}
        >
          <Icon.flag /> {flagged ? 'Flagged' : 'Flag'}
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            session.prev();
            rerender();
          }}
          disabled={view.index === 0}
        >
          Prev
        </button>
        <button
          className="btn grow"
          onClick={() => {
            session.submitCurrent();
            session.next();
            rerender();
          }}
          disabled={view.index === view.plannedCount - 1}
        >
          Submit & next <Icon.arrow />
        </button>
        <button
          className="btn primary"
          onClick={() => {
            session.submitCurrent();
            finish('completed');
          }}
        >
          Finish module
        </button>
      </div>
    </div>
  );
}

/** Clears any in-progress attempt marker (used on hard reset). */
export function clearInProgress(): void {
  localStorage.removeItem(IN_PROGRESS_KEY);
}
