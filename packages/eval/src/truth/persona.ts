import { Rng, type World, type WorldParams } from '@shadowsat/core';

/**
 * TEST/EVALUATION ONLY. A hidden ground-truth persona: the *real* behavioral
 * parameters we get to know because we generated them. Production code must never
 * import this (enforced by the import firewall). The truth generator intentionally
 * does NOT import the fitted-inference internals (twin fit) — it only produces
 * behavior, so recovery/regret measurements are not circular.
 */
export interface TruthPersona {
  readonly personaId: string;
  readonly byClass: ReadonlyMap<string, WorldParams>;
  readonly global: WorldParams;
}

export function definePersona(
  personaId: string,
  byClass: Record<string, WorldParams>,
  global: WorldParams,
): TruthPersona {
  return { personaId, byClass: new Map(Object.entries(byClass)), global };
}

export function personaParams(persona: TruthPersona, questionClass: string): WorldParams {
  return persona.byClass.get(questionClass) ?? persona.global;
}

/** The persona as a fixed (no-uncertainty) World — used by the oracle simulator. */
export function personaWorld(persona: TruthPersona): World {
  return { get: (questionClass: string) => personaParams(persona, questionClass) };
}

/** Sample a plausible persona deterministically from a seed over the given classes. */
export function samplePersona(
  personaId: string,
  seed: string,
  classes: readonly string[],
): TruthPersona {
  const rng = Rng.fromSeed(seed);
  const mk = (): WorldParams => ({
    pCorrect: 0.3 + rng.nextFloat() * 0.6, // 0.3–0.9
    logMean: Math.log(20_000 + rng.nextFloat() * 60_000), // 20–80s
    logSd: 0.25 + rng.nextFloat() * 0.35,
    pStall: rng.nextFloat() * 0.15,
  });
  const byClass: Record<string, WorldParams> = {};
  for (const c of classes) byClass[c] = mk();
  return definePersona(personaId, byClass, mk());
}
