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
import {
  getOrCreateLearner,
  newLearner,
  openRepo,
  resetLearner,
  setCurrentLearner,
} from './store.js';
import { analyze, runDemo, sealAndStore, tryVerifyRetest, type DemoProgress } from './engine.js';
import { AttemptRunner, clearInProgress } from './AttemptRunner.js';
import { Badge, Icon, IntervalMeter, Meter, Stat, useCountUp } from './ui.js';

type Screen = 'dashboard' | 'attempt' | 'shadow' | 'policy' | 'receipt' | 'retest';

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
const secs = (ms: number): string => `${(ms / 1000).toFixed(0)}s`;

export function App(): JSX.Element {
  const [state, setState] = useState<State | null>(null);
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [busy, setBusy] = useState<string | null>(null);
  const [demo, setDemo] = useState<DemoProgress | null>(null);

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

  if (!state) {
    return (
      <div className="shell">
        <div />
        <main className="main">
          <div className="empty reveal">Booting the ShadowSAT engine…</div>
        </main>
      </div>
    );
  }

  const s = state;

  async function onComplete(events: readonly ShadowEvent[]): Promise<void> {
    setBusy('Sealing attempt · fitting twin · simulating policies');
    setScreen('shadow');
    try {
      await sealAndStore(s.repo, s.learnerId, events);
      await analyze(s.repo, s.learnerId);
      await tryVerifyRetest(s.repo, s.learnerId);
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function onDemo(): Promise<void> {
    clearInProgress();
    const id = await newLearner();
    await load();
    setDemo({ step: 'Starting demo', index: 0, total: 8 });
    try {
      await runDemo(s.repo, id, 5, (p) => setDemo(p));
      await load();
      setScreen('policy');
    } finally {
      setDemo(null);
    }
  }

  async function exportData(): Promise<void> {
    const bundle = await s.repo.exportLearner(s.learnerId);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shadowsat-${String(s.learnerId).slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importData(file: File): Promise<void> {
    const bundle = JSON.parse(await file.text()) as Awaited<
      ReturnType<typeof s.repo.exportLearner>
    >;
    if (await s.repo.hasLearner(bundle.learnerId)) await s.repo.deleteLearner(bundle.learnerId);
    await s.repo.importLearner(bundle);
    setCurrentLearner(bundle.learnerId as string);
    await load();
    setScreen('dashboard');
  }

  if (screen === 'attempt') {
    return (
      <div className="shell">
        <Sidebar
          screen={screen}
          setScreen={setScreen}
          state={s}
          onDemo={() => void onDemo()}
          onExport={() => void exportData()}
          onImport={(f) => void importData(f)}
          onReset={() => {
            clearInProgress();
            resetLearner();
            void load();
            setScreen('dashboard');
          }}
        />
        <main className="main">
          <AttemptRunner
            repo={s.repo}
            learnerId={s.learnerId}
            deployedPolicy={s.deployedPolicy}
            onComplete={(e) => void onComplete(e)}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="shell">
      <Sidebar
        screen={screen}
        setScreen={setScreen}
        state={s}
        onDemo={() => void onDemo()}
        onExport={() => void exportData()}
        onImport={(f) => void importData(f)}
        onReset={() => {
          clearInProgress();
          resetLearner();
          void load();
          setScreen('dashboard');
        }}
      />
      <main className="main">
        {screen === 'dashboard' && <Dashboard s={s} go={setScreen} onDemo={() => void onDemo()} />}
        {screen === 'shadow' && <Shadow s={s} />}
        {screen === 'policy' && <PolicyLab s={s} />}
        {screen === 'receipt' && <Receipt s={s} />}
        {screen === 'retest' && <Retest s={s} go={setScreen} />}
      </main>

      {busy && (
        <div className="toast">
          <span className="spinner" /> {busy}…
        </div>
      )}
      {demo && (
        <div className="toast">
          <span className="spinner" /> Demo · {demo.step} ({demo.index}/{demo.total})
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Sidebar */

function NavBtn({
  active,
  disabled,
  icon,
  label,
  live,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  icon: JSX.Element;
  label: string;
  live?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      className={`navitem${active ? ' active' : ''}`}
      disabled={disabled}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
    >
      {icon}
      <span className="lbl">{label}</span>
      {live && <span className="dot" />}
    </button>
  );
}

function Sidebar({
  screen,
  setScreen,
  state,
  onDemo,
  onExport,
  onImport,
  onReset,
}: {
  screen: Screen;
  setScreen: (s: Screen) => void;
  state: State;
  onDemo: () => void;
  onExport: () => void;
  onImport: (f: File) => void;
  onReset: () => void;
}): JSX.Element {
  const hasTwin = !!state.twin;
  const hasReceipt = !!state.receipt;
  const hasVerify = !!state.verification;
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="glyph">
          <span>S</span>
        </div>
        <div>
          <b>ShadowSAT</b>
          <small>Behavioral Twin</small>
        </div>
      </div>

      <NavBtn
        active={screen === 'dashboard'}
        icon={<Icon.dashboard />}
        label="Dashboard"
        onClick={() => setScreen('dashboard')}
      />
      <NavBtn
        active={screen === 'attempt'}
        icon={<Icon.play />}
        label="Attempt"
        onClick={() => setScreen('attempt')}
      />
      <div className="nav-section">Engine</div>
      <NavBtn
        active={screen === 'shadow'}
        disabled={!hasTwin}
        icon={<Icon.shadow />}
        label="Shadow twin"
        onClick={() => setScreen('shadow')}
      />
      <NavBtn
        active={screen === 'policy'}
        disabled={!hasReceipt}
        icon={<Icon.policy />}
        label="Policy Lab"
        onClick={() => setScreen('policy')}
      />
      <NavBtn
        active={screen === 'receipt'}
        disabled={!hasReceipt}
        icon={<Icon.receipt />}
        label="Receipt"
        onClick={() => setScreen('receipt')}
      />
      <NavBtn
        active={screen === 'retest'}
        disabled={!hasVerify && state.sealedCount < 2}
        icon={<Icon.retest />}
        label="Retest"
        live={hasVerify}
        onClick={() => setScreen('retest')}
      />

      <div className="spacer" />

      <button className="navitem" onClick={onDemo}>
        <Icon.spark />
        <span className="lbl">Demo mode</span>
      </button>
      <div className="learner-chip">
        learner <b>{String(state.learnerId).slice(0, 8)}</b>
        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
          <button className="btn ghost sm" onClick={onExport}>
            <Icon.download /> Export
          </button>
          <label className="btn ghost sm" style={{ cursor: 'pointer' }}>
            <Icon.upload /> Import
            <input
              type="file"
              accept="application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImport(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <button className="btn ghost sm" style={{ marginTop: 6, width: '100%' }} onClick={onReset}>
          New learner
        </button>
      </div>
    </aside>
  );
}

/* ---------------------------------------------------------------- Dashboard */

function Dashboard({
  s,
  go,
  onDemo,
}: {
  s: State;
  go: (x: Screen) => void;
  onDemo: () => void;
}): JSX.Element {
  const answered = useCountUp(s.twin?.totalAnswered ?? 0);
  const correct = useCountUp(s.twin?.totalCorrect ?? 0);
  return (
    <>
      <div className="topbar">
        <div className="eyebrow reveal">Local-first · offline · zero-PII</div>
        <Badge variant="dim">engine {s.receipt?.engineVersion ?? '0.0.0'}</Badge>
      </div>

      <section className="card hero reveal" style={{ ['--i' as string]: 0 }}>
        <div className="eyebrow">Behavioral twin & counterfactual policy engine</div>
        <h1 className="display" style={{ margin: '10px 0 14px' }}>
          Watch how you actually
          <br />
          behave under the clock.
        </h1>
        <p className="muted" style={{ maxWidth: 560, margin: 0 }}>
          ShadowSAT observes your real timed practice, fits an uncertainty-aware twin from your own
          behavior, simulates thousands of counterfactual futures under interpretable test-taking
          policies, and makes an auditable decision — then verifies it on your next attempt.
        </p>
        <div style={{ display: 'flex', gap: 12, marginTop: 24, flexWrap: 'wrap' }}>
          <button className="btn primary lg" onClick={() => go('attempt')}>
            <Icon.play />
            {s.sealedCount === 0 ? 'Take the baseline module' : 'Take another timed module'}
          </button>
          <button className="btn lg" onClick={onDemo}>
            <Icon.spark /> Run demo loop
          </button>
        </div>
      </section>

      <div className="grid c4" style={{ marginTop: 18 }}>
        <Stat i={1} label="Timed attempts" value={s.sealedCount} sub="observed telemetry" />
        <Stat i={2} label="Answered" value={answered} sub={`${correct} correct`} />
        <Stat
          i={3}
          label="Evidence"
          value={<span style={{ fontSize: 20 }}>{s.twin?.evidenceLevel ?? 'NONE'}</span>}
          sub={
            s.fidelity
              ? `fidelity ${s.fidelity.status.replace(/_/g, ' ').toLowerCase()}`
              : 'no fit yet'
          }
        />
        <Stat
          i={4}
          label="Decision"
          value={
            <span style={{ fontSize: 18 }}>
              {(s.receipt?.action ?? 'PENDING').replace(/_/g, ' ')}
            </span>
          }
          sub={s.receipt ? `${s.receipt.worlds} worlds` : 'awaiting evidence'}
        />
      </div>

      {s.receipt ? (
        <section className="card reveal" style={{ ['--i' as string]: 5 }}>
          <div className="card-hd">
            <h2>Current policy</h2>
            <Badge variant="solid">{s.receipt.action.replace(/_/g, ' ')}</Badge>
          </div>
          <p style={{ fontSize: 18, margin: '0 0 6px' }}>{s.receipt.selectedPolicy.name}</p>
          <p className="reasons">{s.receipt.reasonCodes.join('; ')}</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
            <button className="btn ghost" onClick={() => go('shadow')}>
              Inspect twin <Icon.arrow />
            </button>
            <button className="btn ghost" onClick={() => go('policy')}>
              Policy Lab <Icon.arrow />
            </button>
            <button className="btn ghost" onClick={() => go('receipt')}>
              Receipt <Icon.arrow />
            </button>
          </div>
        </section>
      ) : (
        <section className="empty reveal" style={{ ['--i' as string]: 5, marginTop: 18 }}>
          No evidence yet. Take a timed module — or run the demo loop to watch the full pipeline fit
          a twin and reach a real, auditable decision.
        </section>
      )}

      <footer className="disclaimer reveal" style={{ ['--i' as string]: 6 }}>
        ShadowSAT reports only what it observed for <em>this</em> learner under the configured model
        — never an SAT score, a score gain, or a causal claim. All computation is local; your data
        never leaves this device unless you export it.
      </footer>
    </>
  );
}

/* ------------------------------------------------------------------- Shadow */

function Shadow({ s }: { s: State }): JSX.Element {
  const t = s.twin;
  if (!t) return <div className="empty">No twin yet.</div>;
  const f = s.fidelity;
  return (
    <>
      <ScreenHead
        eyebrow="Behavioral twin"
        title="Shadow"
        note="Fit only from this learner's own sealed attempts. Every estimate carries its uncertainty; unsupported dimensions are declared, not faked."
      />

      <div className="grid c4">
        <Stat
          label="Evidence level"
          value={<span style={{ fontSize: 18 }}>{t.evidenceLevel}</span>}
        />
        <Stat
          label="Fidelity"
          value={<span style={{ fontSize: 16 }}>{f?.status.replace(/_/g, ' ') ?? '—'}</span>}
          sub={f?.metrics.brier !== undefined ? `Brier ${f.metrics.brier.toFixed(3)}` : undefined}
        />
        <Stat label="Answered" value={t.totalAnswered} sub={`${t.totalCorrect} correct`} />
        <Stat label="Attempts" value={t.attemptCount} sub={`${t.totalEngaged} engaged`} />
      </div>

      {t.correctnessByClass.length > 0 && (
        <section className="card">
          <div className="card-hd">
            <h2>Predictive correctness by class</h2>
            <span className="subtle">shrunk toward global · 90% interval</span>
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>Class</th>
                <th style={{ width: 70 }}>n</th>
                <th style={{ width: '46%' }}>P(correct)</th>
                <th style={{ width: 90 }}>mean</th>
              </tr>
            </thead>
            <tbody>
              {t.correctnessByClass.map((c) => (
                <tr key={c.questionClass}>
                  <td className="mono">{c.questionClass}</td>
                  <td className="muted">{c.answered}</td>
                  <td>
                    <IntervalMeter
                      mean={c.posterior.mean}
                      lo={c.posterior.interval.lo}
                      hi={c.posterior.interval.hi}
                    />
                  </td>
                  <td className="mono">{pct(c.posterior.mean)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="grid c2">
        <section className="card">
          <div className="card-hd">
            <h2>Supported</h2>
          </div>
          <ul className="dimlist">
            {t.supportedDimensions.map((d) => (
              <li key={d}>
                <span style={{ color: 'var(--white)' }}>
                  <Icon.check />
                </span>
                <span className="tag">{d}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <div className="card-hd">
            <h2>Needs more evidence</h2>
          </div>
          <ul className="dimlist">
            {t.unsupportedDimensions.map((d) => (
              <li key={d.dimension} className="off">
                <span className="tag">{d.dimension}</span>
                <span className="why">{d.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {t.responseTimeByClass.length > 0 && (
        <section className="card">
          <div className="card-hd">
            <h2>Response time</h2>
            <span className="subtle">median · hierarchical source</span>
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>Class</th>
                <th>Median</th>
                <th>Source</th>
                <th>n</th>
              </tr>
            </thead>
            <tbody>
              {t.responseTimeByClass.map((r) => (
                <tr key={r.key}>
                  <td className="mono">{r.key}</td>
                  <td className="mono">{secs(r.medianMs)}</td>
                  <td>
                    <Badge variant="dim">{r.source}</Badge>
                  </td>
                  <td className="muted">{r.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- PolicyLab */

function PolicyLab({ s }: { s: State }): JSX.Element {
  const r = s.receipt;
  if (!r) return <div className="empty">No decision yet.</div>;
  if (!r.gateAllowed || r.rankings.length === 0) {
    return (
      <>
        <ScreenHead
          eyebrow="Counterfactual search"
          title="Policy Lab"
          note="Policy search is gated by measured predictive fidelity."
        />
        <section className="empty">
          Fidelity is <b>{r.fidelityStatus.replace(/_/g, ' ')}</b> — the engine abstained rather
          than personalize on thin evidence. {r.reasonCodes.join('; ')}. Collect a few more timed
          attempts to unlock policy search.
        </section>
      </>
    );
  }
  const maxU = Math.max(...r.rankings.map((x) => x.utility));
  const minU = Math.min(...r.rankings.map((x) => x.utility));
  const span = maxU - minU || 1;
  return (
    <>
      <ScreenHead
        eyebrow="Counterfactual search"
        title="Policy Lab"
        note={`${r.worlds} seeded posterior worlds · robust utility U = E(correct) − λ·penalties`}
      />
      <div className="grid c3">
        <Stat
          label="Decision"
          value={<span style={{ fontSize: 16 }}>{r.action.replace(/_/g, ' ')}</span>}
        />
        <Stat
          label="Switch probability"
          value={pct(r.switchProbability)}
          sub="paired, vs current"
        />
        <Stat
          label="Δ utility"
          value={r.expectedUtilityDelta.toFixed(2)}
          sub="selected − current"
        />
      </div>
      <section className="card">
        <div className="card-hd">
          <h2>Candidate ranking</h2>
          <span className="subtle">by robust utility</span>
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th>Policy</th>
              <th style={{ width: '32%' }}>Utility</th>
              <th>E[correct]</th>
              <th>Completion</th>
              <th>SD</th>
            </tr>
          </thead>
          <tbody>
            {r.rankings.map((p) => (
              <tr key={p.policyId} className={p.policyId === r.selectedPolicyId ? 'sel' : ''}>
                <td>
                  {p.policyName}
                  {p.policyId === r.selectedPolicyId && (
                    <>
                      {' '}
                      <Badge variant="solid">selected</Badge>
                    </>
                  )}
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Meter value={(p.utility - minU) / span} />
                    <span className="mono" style={{ width: 46 }}>
                      {p.utility.toFixed(2)}
                    </span>
                  </div>
                </td>
                <td className="mono">{p.correctMean.toFixed(2)}</td>
                <td className="mono">{pct(p.completionMean)}</td>
                <td className="mono muted">{p.correctSd.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ Receipt */

function DigestRow({ k, v }: { k: string; v: string }): JSX.Element {
  return (
    <tr>
      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
        {k}
      </td>
      <td className="digest">{v}</td>
    </tr>
  );
}

function Receipt({ s }: { s: State }): JSX.Element {
  const r = s.receipt;
  if (!r) return <div className="empty">No receipt yet.</div>;
  return (
    <>
      <ScreenHead
        eyebrow="Immutable · content-addressed"
        title="Decision receipt"
        note="Every input digest is bound to the decision. The CLI can replay this from persisted evidence and regenerate the hash."
      />
      <section className="card">
        <div className="card-hd">
          <h2>{r.selectedPolicy.name}</h2>
          <Badge variant="solid">{r.action.replace(/_/g, ' ')}</Badge>
        </div>
        <div className="grid c3" style={{ marginBottom: 8 }}>
          <Stat label="Worlds" value={r.worlds} />
          <Stat
            label="Fidelity"
            value={<span style={{ fontSize: 15 }}>{r.fidelityStatus.replace(/_/g, ' ')}</span>}
          />
          <Stat label="Gate" value={r.gateAllowed ? 'OPEN' : 'CLOSED'} />
        </div>
        <p className="reasons">{r.reasonCodes.join('; ')}</p>
      </section>

      <section className="card">
        <div className="card-hd">
          <h2>Provenance</h2>
          <span className="subtle">SHA-256, canonical</span>
        </div>
        <table className="tbl">
          <tbody>
            <DigestRow k="receipt" v={r.receiptDigest} />
            <DigestRow k="learner evidence" v={r.learnerEvidenceDigest} />
            <DigestRow k="twin" v={r.twinDigest} />
            <DigestRow k="fidelity" v={r.fidelityDigest} />
            <DigestRow k="blueprint" v={r.blueprintDigest} />
            <DigestRow k="candidate set" v={r.candidateSetDigest} />
            <DigestRow k="sim config" v={r.simConfigDigest} />
            <DigestRow k="seed base" v={r.seedBase} />
          </tbody>
        </table>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------- Retest */

function Retest({ s, go }: { s: State; go: (x: Screen) => void }): JSX.Element {
  const v = s.verification;
  if (!v) {
    return (
      <>
        <ScreenHead
          eyebrow="Close the loop"
          title="Retest & verification"
          note="Deploy the selected policy, take another real timed module, and compare observed behavior with what the engine predicted."
        />
        <section className="empty">
          No verification yet. Take a second policy-aware timed module — the deployed policy will
          cue you during the attempt, then ShadowSAT compares your observed behavior against the
          prior decision (retain / revise / revoke).
          <div style={{ marginTop: 18 }}>
            <button className="btn primary" onClick={() => go('attempt')}>
              <Icon.play /> Take a policy-aware module
            </button>
          </div>
        </section>
      </>
    );
  }
  return (
    <>
      <ScreenHead
        eyebrow="Close the loop"
        title="Retest verification"
        note="Observed vs. predicted — reported as behavior change, never as a causal or score claim."
      />
      <div className="grid c3">
        <Stat
          label="Verdict"
          value={<span style={{ fontSize: 17 }}>{v.verdict.replace(/_/g, ' ')}</span>}
        />
        <Stat label="Observed correct" value={v.observedCorrect} />
        <Stat label="Within prediction" value={v.withinPrediction ? 'yes' : 'no'} />
      </div>
      <section className="card">
        <div className="card-hd">
          <h2>Observed change</h2>
          <span className="subtle">before → after</span>
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Before</th>
              <th>After</th>
              <th>Δ</th>
            </tr>
          </thead>
          <tbody>
            {v.changes.map((c) => (
              <tr key={c.metric}>
                <td className="mono">{c.metric}</td>
                <td className="mono">{c.before.toFixed(2)}</td>
                <td className="mono">{c.after.toFixed(2)}</td>
                <td className="mono muted">
                  {(c.after - c.before >= 0 ? '+' : '') + (c.after - c.before).toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="reasons">{v.reasonCodes.join('; ')}</p>
      </section>
    </>
  );
}

/* -------------------------------------------------------------------- Shared */

function ScreenHead({
  eyebrow,
  title,
  note,
}: {
  eyebrow: string;
  title: string;
  note: string;
}): JSX.Element {
  return (
    <div className="reveal" style={{ marginBottom: 22 }}>
      <div className="eyebrow">{eyebrow}</div>
      <h1 className="display" style={{ fontSize: 34, margin: '8px 0 8px' }}>
        {title}
      </h1>
      <p className="muted" style={{ maxWidth: 640, margin: 0 }}>
        {note}
      </p>
    </div>
  );
}
