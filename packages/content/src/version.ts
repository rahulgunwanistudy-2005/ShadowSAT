import { asContentVersion, type ContentVersion } from '@shadowsat/contracts';

/** Bump when any question content changes; drives content-digest stability. */
export const CONTENT_VERSION: ContentVersion = asContentVersion('2026.08.1');
