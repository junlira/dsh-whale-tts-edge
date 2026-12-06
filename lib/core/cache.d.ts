import type { AudioFormat } from '../types.js';
/** Cache options. */
export interface CacheOptions {
    readonly enabled: boolean;
    readonly dir: string;
    readonly maxAgeDays: number;
}
/** Cache statistics. */
export interface CacheStats {
    readonly files: number;
    readonly bytes: number;
}
/** One cache hit. */
export interface CacheHit {
    readonly data: Uint8Array;
    readonly format: AudioFormat;
}
/** A content-addressed synthesis cache. */
export declare class SynthesisCache {
    private readonly options;
    constructor(options: CacheOptions);
    /** Whether caching is active. */
    get enabled(): boolean;
    /** Directory holding cache files. */
    get dir(): string;
    private fileFor;
    /** Read a cached payload, if present. */
    get(key: string, format: AudioFormat): Promise<CacheHit | undefined>;
    /** Store a payload; failures are swallowed (caching is best-effort). */
    put(key: string, format: AudioFormat, data: Uint8Array): Promise<void>;
    /** Remove cache files older than `maxAgeDays`. Returns the number removed. */
    cleanup(now?: Date): Promise<number>;
    /** Count files and bytes currently cached. */
    stats(): Promise<CacheStats>;
}
