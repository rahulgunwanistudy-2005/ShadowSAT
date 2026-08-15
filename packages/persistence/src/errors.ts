/** Thrown when a stored record cannot be parsed or fails its shape guard. */
export class CorruptRecordError extends Error {
  constructor(
    readonly key: string,
    readonly detail: string,
  ) {
    super(`Corrupt record at "${key}": ${detail}`);
    this.name = 'CorruptRecordError';
  }
}

/** Thrown when an import bundle is malformed or from an incompatible schema. */
export class ImportError extends Error {
  constructor(detail: string) {
    super(`Import failed: ${detail}`);
    this.name = 'ImportError';
  }
}
