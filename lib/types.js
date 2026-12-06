/**
 * Shared types for dsh-whale-tts.
 *
 * This module is deliberately free of DSH runtime imports so that the unit
 * tests, the provider adapters, the voice-profile store and the browser half
 * (type-only imports) can all share one vocabulary.
 */
/**
 * Error raised by providers and the synthesis pipeline.
 *
 * Messages never contain secrets or the text being synthesised: callers build
 * user-facing summaries from `message` (already redacted) and `provider`.
 */
export class TtsError extends Error {
    kind;
    provider;
    status;
    retryable;
    detail;
    constructor(kind, message, options = {}) {
        super(message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'TtsError';
        this.kind = kind;
        this.provider = options.provider;
        this.status = options.status;
        this.retryable = options.retryable ?? DEFAULT_RETRYABLE.has(kind);
        this.detail = options.detail;
    }
}
const DEFAULT_RETRYABLE = new Set([
    'timeout',
    'network',
    'rate-limit',
    'server',
]);
/** True when a thrown value is a TtsError. */
export function isTtsError(value) {
    return value instanceof TtsError;
}
/** Coerce any thrown value into a TtsError without leaking internals. */
export function asTtsError(value, fallbackProvider) {
    if (isTtsError(value))
        return value;
    const message = value instanceof Error ? value.message : String(value);
    return new TtsError('provider', redact(message), {
        provider: fallbackProvider,
        cause: value,
    });
}
/**
 * Strip obvious secret material from a message before it reaches logs, the
 * model, or the browser. Keys never appear in our own messages; this is a
 * defensive net for provider payloads echoed back to us.
 */
export function redact(text) {
    return text
        .replace(/\b(sk|tp|ttp)-[A-Za-z0-9_-]{6,}/g, '$1-***')
        .replace(/("?(?:api[-_]?key|authorization|token|secret)"?\s*[:=]\s*"?)([^\s",}]{4,})/gi, '$1***')
        .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer ***');
}
