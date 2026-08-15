/**
 * Nominal ("branded") type helper. Prevents mixing structurally-identical ids
 * (e.g. a QuestionId used where an AttemptId is expected) at compile time.
 */
declare const brand: unique symbol;

export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type QuestionId = Brand<string, 'QuestionId'>;
export type AttemptId = Brand<string, 'AttemptId'>;
export type SessionId = Brand<string, 'SessionId'>;
export type EventId = Brand<string, 'EventId'>;
export type LearnerId = Brand<string, 'LearnerId'>;
export type ContentVersion = Brand<string, 'ContentVersion'>;
export type Sha256Hex = Brand<string, 'Sha256Hex'>;

/** Assert-and-brand helpers. These do not validate; callers own validation. */
export const asQuestionId = (s: string): QuestionId => s as QuestionId;
export const asAttemptId = (s: string): AttemptId => s as AttemptId;
export const asSessionId = (s: string): SessionId => s as SessionId;
export const asEventId = (s: string): EventId => s as EventId;
export const asLearnerId = (s: string): LearnerId => s as LearnerId;
export const asContentVersion = (s: string): ContentVersion => s as ContentVersion;
export const asSha256Hex = (s: string): Sha256Hex => s as Sha256Hex;
