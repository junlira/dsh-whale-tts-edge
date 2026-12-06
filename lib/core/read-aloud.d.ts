/**
 * Read-aloud text preparation.
 *
 * Pure functions shared by the RPC layer and the unit tests: the host resolves
 * one finalized assistant message from the session log, turns Markdown source
 * into speech-friendly plain text, and splits it into provider-sized segments.
 */
/** One resolved assistant message ready for speech. */
export interface ReadAloudMessage {
    /** Plain text of the message's text blocks. */
    readonly text: string;
    /** Session event time (epoch ms); the client uses it for auto-read gating. */
    readonly time: number;
    /** Session sequence of the message event. */
    readonly seq: number;
    /** True when this is the closing text message of its turn. */
    readonly final: boolean;
}
/**
 * Find one assistant message by durable id.
 *
 * `final` is true only when a later `turn/end` exists without another text
 * assistant message in between: auto-read uses it to skip intermediate
 * "let me check…" messages that precede tool calls.
 */
export declare function readAssistantMessage(events: readonly unknown[], messageId: string): ReadAloudMessage | null;
/**
 * Turn Markdown source into speech-friendly plain text.
 *
 * Fenced code blocks are dropped when `skipCode` is on (reading a code block
 * character by character is unusable). Inline code stays: it is normalized by
 * {@link inlineCodeToSpeech}, because dropping it leaves broken sentences.
 */
export declare function sanitizeForSpeech(text: string, options?: {
    readonly skipCode?: boolean;
}): string;
/** Split text into provider-sized segments at sentence boundaries. */
export declare function splitForSpeech(text: string, maxChars: number): string[];
/** Resolve, sanitize and split one message in a single call. */
export declare function prepareSpeechSegments(text: string, options: {
    readonly skipCode?: boolean;
    readonly maxChars: number;
}): string[];
