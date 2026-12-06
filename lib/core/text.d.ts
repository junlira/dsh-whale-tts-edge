/** Remove control characters (keeping newlines/tabs) and collapse whitespace. */
export declare function normalizeText(raw: string): string;
/** Throw when the text cannot be synthesised as configured. */
export declare function assertText(text: string, maxChars: number): string;
/** Count characters the way the limit is enforced (Unicode code points). */
export declare function charLength(text: string): number;
/** Trim a style instruction; empty means "no style". */
export declare function normalizeStyle(style: string | undefined): string | undefined;
/** Inputs that fully determine the audio bytes. */
export interface CacheKeyInput {
    readonly provider: string;
    readonly model: string;
    readonly voice: string;
    readonly format: string;
    readonly style?: string;
    readonly text: string;
}
/** Stable SHA-256 cache key over the synthesis inputs. */
export declare function cacheKey(input: CacheKeyInput): string;
/** ASCII-safe slug used for derived voice/profile file names. */
export declare function slugify(input: string, fallback?: string): string;
