import type { Policy, PolicyRule } from '@shadowsat/contracts';
import { canonicalize } from '../canonical/canonical.js';
import { digest } from '../canonical/digest.js';

/**
 * Construct a canonicalized, content-addressed policy. Rules are sorted by their
 * canonical form so two policies with the same rule set (any authoring order) get
 * the same digest and policyId — a policy is a *set* of rules.
 */
export function definePolicy(name: string, rules: readonly PolicyRule[]): Policy {
  const sorted = [...rules].sort((a, b) => {
    const ca = canonicalize(a);
    const cb = canonicalize(b);
    return ca < cb ? -1 : ca > cb ? 1 : 0;
  });
  const policyDigest = digest({ rules: sorted });
  return { policyId: `policy-${policyDigest.slice(0, 12)}`, name, rules: sorted, policyDigest };
}

/** The "natural" policy: no imposed rules — the learner's default protocol. */
export const NATURAL_POLICY: Policy = definePolicy('Natural (no imposed rules)', []);
