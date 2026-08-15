import type {
  ContentManifest,
  ContentManifestEntry,
  ContentVersion,
  Question,
} from '@shadowsat/contracts';
import { digest, questionDigest } from '@shadowsat/core';

/**
 * Build the content-addressed manifest for a bank. The bank digest is stable under
 * question reordering only if the entries are sorted; we sort by questionId so the
 * manifest is a pure function of the content set, not its authoring order.
 */
export function buildManifest(
  questions: readonly Question[],
  contentVersion: ContentVersion,
): ContentManifest {
  const entries: ContentManifestEntry[] = questions
    .map((q) => ({
      questionId: q.questionId,
      questionClass: q.questionClass,
      section: q.section,
      digest: questionDigest(q),
    }))
    .sort((a, b) => (a.questionId < b.questionId ? -1 : a.questionId > b.questionId ? 1 : 0));

  const bankDigest = digest({
    contentVersion,
    entries: entries.map((e) => [e.questionId, e.digest]),
  });

  return { contentVersion, count: entries.length, entries, bankDigest };
}
