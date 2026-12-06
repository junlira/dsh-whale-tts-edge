/**
 * Provider resolution, retry policy and fallback chain.
 *
 * Contract (design §七):
 * - validation errors never retry and never fall back;
 * - retryable errors (timeout / network / 429 / 5xx) retry once per provider,
 *   then move along `fallback`;
 * - everything else (auth / quota / content-filter / platform / not-implemented)
 *   moves along `fallback` without retrying;
 * - when every provider fails, one aggregate `TtsError` names each reason.
 */
import type { LoggerLike, ProviderAdapter, ProviderConfig, ProviderRuntime, SynthesisRequest, SynthesisResult } from '../types.js';
import { TtsError, isTtsError } from '../types.js';
/** One provider attempt, as reported by the aggregate error. */
export interface ChainAttempt {
    readonly provider: string;
    readonly ok: boolean;
    readonly skipped?: 'disabled' | 'platform' | 'missing-key' | 'unknown-adapter';
    readonly error?: TtsError;
}
/** Successful chain outcome. */
export interface ChainSuccess {
    readonly result: SynthesisResult;
    readonly provider: string;
    readonly attempts: readonly ChainAttempt[];
}
/** Chain inputs. */
export interface ChainOptions {
    readonly provider: string;
    readonly fallback: readonly string[];
    readonly providers: Readonly<Record<string, ProviderConfig>>;
    readonly request: SynthesisRequest;
    readonly runtime: ProviderRuntime;
    readonly adapters?: ReadonlyMap<string, ProviderAdapter>;
    readonly logger?: LoggerLike;
    /** Inject a sleep for tests; defaults to a real timer. */
    readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}
/** Default retry delay: rate limits wait longer than transient failures. */
export declare function retryDelayMs(kind: string, attempt: number): number;
/** Real timer sleep that rejects with an aborted error. */
export declare function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void>;
/** Providers to try, primary first, deduplicated, empties removed. */
export declare function attemptOrder(provider: string, fallback: readonly string[]): string[];
/** Summary of a failed chain used to build the aggregate error message. */
export declare function describeFailures(attempts: readonly ChainAttempt[]): string;
/**
 * Synthesise through the provider chain.
 *
 * @param options - provider order, request, runtime and injected adapter table.
 * @returns the first successful result with its attempt log.
 * @throws TtsError when no provider succeeds (validation errors throw at once).
 */
export declare function runChain(options: ChainOptions): Promise<ChainSuccess>;
/** Re-exported for callers that need to classify a caught value. */
export { isTtsError };
