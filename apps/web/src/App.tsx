import { useEffect, useState } from 'react';
import type {
  DecisionReceipt,
  FidelityReport,
  LearnerId,
  Policy,
  ShadowEvent,
  TwinSnapshot,
  VerificationReceipt,
} from '@shadowsat/contracts';
import { NATURAL_POLICY } from '@shadowsat/core';
import type { LearnerRepository } from '@shadowsat/persistence';
import { getOrCreateLearner, openRepo, resetLearner, setCurrentLearner } from './store.js';
import { analyze, sealAndStore, tryVerifyRetest } from './engine.js';
import { AttemptRunner, clearInProgress } from './AttemptRunner.js';

interface State {
  repo: LearnerRepository;
  learnerId: LearnerId;
  sealedCount: number;
  twin?: TwinSnapshot;
  fidelity?: FidelityReport;
  receipt?: DecisionReceipt;
  verification?: VerificationReceipt;
  deployedPolicy: Policy;
}

const pct = (x: number): string => `${(x * 100).toFixed(0)}%`;

export function App(): JSX.Element {
  const [state, setState] = useState<State | null>(null);
  const [screen, setScreen] = useState<'home' | 'attempt'>('home');
  const [busy, setBusy] = useState(false);

  async function load(): Promise<void> {
    const repo = await openRepo();
    const learnerId = await getOrCreateLearner();
    const sealed = await repo.listSealed(learnerId);
    const [twin, fidelity, receipt, verifications, deployed] = await Promise.all([
      repo.getLatestTwin(learnerId),
      repo.getLatestFidelity(learnerId),
      repo.getLatestReceipt(learnerId),
      repo.listVerifications(learnerId),
      repo.getDeployedPolicy(learnerId),
    ]);
    setState({
      repo,
      learnerId,
      sealedCount: sealed.length,
      ...(twin ? { twin } : {}),
      ...(fidelity ? { fidelity } : {}),
      ...(receipt ? { receipt } : {}),
      ...(verifications.length > 0
        ? { verification: verifications[verifications.length - 1] }
        : {}),
      deployedPolicy: deployed ?? NATURAL_POLICY,
    });
  }

  useEffect(() => {
    void load();
  }, []);

  if (!state) return <main className="app">Loading ShadowSAT…</main>;

  async function onComplete(events: readonly ShadowEvent[]): Promise<void> {
    if (!state) return;
    setBusy(true);
    setScreen('home');
    try {
      await sealAndStore(state.repo, state.learnerId, events);
      await analyze(state.repo, state.learnerId);
      await tryVerifyRetest(state.repo, state.learnerId);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function exportData(): Promise<void> {
    if (!state) return;
    const bundle = await state.repo.exportLearner(state.learnerId);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shadowsat-${String(state.learnerId).slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importData(file: File): Promise<void> {
    if (!state) return;
    const bundle = JSON.parse(await file.text()) as Awaited<
      ReturnType<typeof state.repo.exportLearner>
    >;
    if (await state.repo.hasLearner(bundle.learnerId)) {
      await state.repo.deleteLearner(bundle.learnerId);
    }
    await state.repo.importLearner(bundle);
    setCurrentLearner(bundle.learnerId as string);
    await load();
  }

  if (screen === 'attempt') {
    return (
      <main className="app">
        <AttemptRunner
          repo={state.repo}
          learnerId={state.learnerId}
          deployedPolicy={state.deployedPolicy}
          onComplete={(e) => void onComplete(e)}
        />
      </main>
    );
  }

  const { twin, fidelity, receipt, verification, sealedCount } = state;
  return (
    <main className="app">
      <header>
        <h1>ShadowSAT</h1>
        <p className="sub">Local-first behavioral twin &amp; counterfactual policy engine</p>
      </header>

      <section className="card">
        <h2>Evidence</h2>
        <p>
          ShadowSAT has observed <b>{sealedCount}</b> timed attempt{sealedCount === 1 ? '' : 's'}{' '}
          from this learner.
        </p>
        <button className="primary" disabled={busy} onClick={() => setScreen('attempt')}>
          {sealedCount === 0 ? 'Take the baseline module' : 'Take another timed module'}
        </button>
        {busy && <span className="busy"> analyzing…</span>}
      </section>

      {twin && fidelity && (
        <section className="card">
          <h2>Shadow — behavioral twin</h2>
          <p>
            Evidence level: <b>{twin.evidenceLevel}</b> · fidelity: <b>{fidelity.status}</b>
            {fidelity.metrics.brier !== undefined && (
              <> · Brier {fidelity.metrics.brier.toFixed(3)}</>
            )}
          </p>
          <p>
            Observed: {twin.totalAnswered} answered, {twin.totalCorrect} correct across{' '}
            {twin.attemptCount} attempts.
          </p>
          <div className="cols">
            <div>
              <h3>Supported</h3>
              <ul>
                {twin.supportedDimensions.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Unsupported (need more evidence)</h3>
              <ul>
                {twin.unsupportedDimensions.map((d) => (
                  <li key={d.dimension}>
                    {d.dimension} — <i>{d.reason}</i>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {twin.correctnessByClass.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Answered</th>
                  <th>P(correct)</th>
                  <th>90% interval</th>
                </tr>
              </thead>
              <tbody>
                {twin.correctnessByClass.map((c) => (
                  <tr key={c.questionClass}>
                    <td>{c.questionClass}</td>
                    <td>{c.answered}</td>
                    <td>{pct(c.posterior.mean)}</td>
                    <td>
                      {pct(c.posterior.interval.lo)}–{pct(c.posterior.interval.hi)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {receipt && (
        <section className="card">
          <h2>Policy Lab &amp; decision receipt</h2>
          <p>
            Decision: <b>{receipt.action}</b> ({receipt.worlds} simulated worlds)
          </p>
          <p>
            Deployed policy: <b>{receipt.selectedPolicy.name}</b>
          </p>
          {receipt.gateAllowed && receipt.rankings.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Policy</th>
                  <th>Utility</th>
                  <th>E[correct]</th>
                  <th>Completion</th>
                </tr>
              </thead>
              <tbody>
                {receipt.rankings.slice(0, 5).map((r) => (
                  <tr
                    key={r.policyId}
                    className={r.policyId === receipt.selectedPolicyId ? 'sel' : ''}
                  >
                    <td>{r.policyName}</td>
                    <td>{r.utility.toFixed(2)}</td>
                    <td>{r.correctMean.toFixed(2)}</td>
                    <td>{pct(r.completionMean)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="reasons">{receipt.reasonCodes.join('; ')}</p>
          <code className="digest">receipt {receipt.receiptDigest.slice(0, 16)}…</code>
        </section>
      )}

      {verification && (
        <section className="card">
          <h2>Retest verification</h2>
          <p>
            Verdict: <b>{verification.verdict}</b>
          </p>
          <ul>
            {verification.changes.map((c) => (
              <li key={c.metric}>
                {c.metric}: {c.before.toFixed(2)} → {c.after.toFixed(2)}
              </li>
            ))}
          </ul>
          <p className="reasons">{verification.reasonCodes.join('; ')}</p>
        </section>
      )}

      <section className="card muted">
        <button onClick={() => void exportData()}>Export my data</button>
        <label className="importbtn">
          Import
          <input
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importData(f);
              e.target.value = '';
            }}
          />
        </label>
        <button
          onClick={() => {
            clearInProgress();
            resetLearner();
            void load();
          }}
        >
          New local learner
        </button>
        <span className="learner">learner {String(state.learnerId).slice(0, 8)}…</span>
      </section>

      <footer className="disclaimer">
        ShadowSAT reports only what it observed for <em>this</em> learner under the configured model
        — never an SAT score, a score gain, or a causal claim. All computation is local; your data
        never leaves this device unless you export it.
      </footer>
    </main>
  );
}
