import type { LoggerLike } from '../types.js';
/** Construction options for {@link OwnedKeyStore}. */
export interface OwnedKeyStoreOptions {
    /** Absolute path of the JSON state file. */
    readonly file: string;
    readonly logger?: LoggerLike;
}
/** Persistent record of credential refs written by this plugin. */
export declare class OwnedKeyStore {
    private readonly file;
    private readonly logger?;
    private refs;
    private queue;
    constructor(options: OwnedKeyStoreOptions);
    /** Load (once) and return the recorded refs. */
    load(): Promise<ReadonlySet<string>>;
    /** Whether `ref` was written by this plugin. */
    has(ref: string): Promise<boolean>;
    /** Recorded refs, sorted (for status/card projections). */
    list(): Promise<string[]>;
    /** Record that this plugin wrote `ref`. */
    add(ref: string): Promise<void>;
    /** Drop `ref` from the record (after it was deleted). */
    remove(ref: string): Promise<void>;
    /** Read the state file, tolerating a missing or corrupt one. */
    private read;
    /** Serialize one mutation and persist the result. */
    private mutate;
    /** Atomically write the state file. */
    private write;
}
