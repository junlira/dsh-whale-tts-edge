/**
 * Credential resolution and key typing.
 *
 * The plugin never stores secret values in its Config, never logs them, and
 * never sends them to the browser. It stores a *reference name* and resolves
 * the value through `ctx.credentials` (falling back to `process.env` when the
 * service is absent).
 *
 * Xiaomi MiMo keys carry a billing family in their prefix; the family selects
 * the default BaseURL (`sk-` pay-as-you-go vs `tp-` / `ttp-` Token Plan).
 */
import { type KeyInfo, type KeySource, type KeyType } from './types.js';
/** Subset of `ctx.credentials` the plugin relies on. */
export interface CredentialBridge {
    resolve(ref: string): Promise<{
        value: string;
        source?: string;
    } | undefined>;
    describe(ref: string): Promise<{
        configured: boolean;
        source?: string;
        writable?: boolean;
    }>;
    set(ref: string, value: string): Promise<void>;
    unset(ref: string): Promise<void>;
}
/** Resolution result carrying the secret (host-internal only). */
export interface KeyResolution {
    readonly value: string;
    readonly keyType: KeyType;
    readonly source: KeySource;
}
/** Xiaomi MiMo BaseURLs selected by key family. */
export declare const MIMO_BASE_URLS: {
    readonly 'pay-as-you-go': "https://api.xiaomimimo.com/v1";
    readonly 'token-plan': "https://token-plan-cn.xiaomimimo.com/v1";
    readonly 'token-plan-team': "https://token-plan-cn.xiaomimimo.com/v1";
};
/** Credential references the settings card offers for reuse, by provider. */
export declare const PROVIDER_CREDENTIAL_REFS: Readonly<Record<string, readonly string[]>>;
/**
 * Refs to offer for one provider. A configured custom ref is appended so a
 * user who set `apiKeyEnv` manually can always select it again; empty means
 * the provider's built-in refs only.
 */
export declare function credentialRefsFor(provider: string, configuredRef?: string): readonly string[];
/** All known refs, kept for callers that do not scope by provider. */
export declare const CANDIDATE_REFS: readonly string[];
/**
 * Derive the billing family from a key prefix.
 *
 * @param key - secret value (never leaves the host).
 * @returns the family; `unknown` for an empty value, `custom` for other shapes.
 */
export declare function detectKeyType(key: string): KeyType;
/**
 * Default BaseURL for a provider/key family pair.
 *
 * @returns the mapped URL, or `undefined` when the provider has no mapping.
 */
export declare function defaultBaseURLFor(provider: string, keyType: KeyType): string | undefined;
/** Options for {@link KeyResolver}. */
export interface KeyResolverOptions {
    /** `ctx.credentials`, when the profile provides it. */
    readonly credentials?: CredentialBridge;
    /** Process environment (injectable for tests). */
    readonly env: Readonly<Record<string, string | undefined>>;
}
/**
 * Resolves credential references and describes them without leaking values.
 */
export declare class KeyResolver {
    private readonly credentials?;
    private readonly env;
    constructor(options: KeyResolverOptions);
    /** Resolve a ref to its secret plus metadata, or `undefined` when unset. */
    resolve(ref: string): Promise<KeyResolution | undefined>;
    /** Non-secret description of a ref. */
    describe(ref: string): Promise<KeyInfo>;
    /** Store a secret value for a ref (requires the credentials service). */
    set(ref: string, value: string): Promise<KeyInfo>;
    /** Remove a stored secret (environment fallback may still provide it). */
    clear(ref: string): Promise<KeyInfo>;
    /** Status of every candidate reference, without exposing values. */
    candidates(refs?: readonly string[]): Promise<readonly KeyInfo[]>;
}
