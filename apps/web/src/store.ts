import { asLearnerId, type LearnerId } from '@shadowsat/contracts';
import { InMemoryKv, IndexedDbKv, LearnerRepository } from '@shadowsat/persistence';

const LEARNER_KEY = 'shadowsat.currentLearner';

let repoPromise: Promise<LearnerRepository> | undefined;

export function openRepo(): Promise<LearnerRepository> {
  if (!repoPromise) {
    const kv = typeof indexedDB !== 'undefined' ? new IndexedDbKv() : new InMemoryKv();
    repoPromise = LearnerRepository.open(kv);
  }
  return repoPromise;
}

/** The current local learner id, persisted in localStorage (no PII). */
export async function getOrCreateLearner(): Promise<LearnerId> {
  const repo = await openRepo();
  const existing = localStorage.getItem(LEARNER_KEY);
  if (existing && (await repo.hasLearner(asLearnerId(existing)))) {
    return asLearnerId(existing);
  }
  const id = await repo.createLearner();
  localStorage.setItem(LEARNER_KEY, id as string);
  return id;
}

export function resetLearner(): void {
  localStorage.removeItem(LEARNER_KEY);
}

export function setCurrentLearner(id: string): void {
  localStorage.setItem(LEARNER_KEY, id);
}

/** Always mint a brand-new local learner and make it current (used by Demo mode). */
export async function newLearner(): Promise<LearnerId> {
  const repo = await openRepo();
  const id = await repo.createLearner();
  localStorage.setItem(LEARNER_KEY, id as string);
  return id;
}
