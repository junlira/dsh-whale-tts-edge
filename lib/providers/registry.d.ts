/**
 * Provider registry: the built-in adapters, their default configuration and
 * the capability table exposed to `tts_list_voices` / `tts_status`.
 */
import type { ProviderAdapter, ProviderConfig } from '../types.js';
/**
 * Default provider blocks. Duplicated from `config.ts` defaults on purpose:
 * a user patch that restates the `providers` dict may omit keys, and the
 * adapters must still see their own defaults.
 */
export declare const BUILTIN_PROVIDER_DEFAULTS: Readonly<Record<string, ProviderConfig>>;
/**
 * Providers a user may pick as the primary provider.
 *
 * MiMo, SiliconFlow and MiniMax are wired end-to-end. OpenAI-compatible and
 * SAPI stay available internally (SAPI is the offline fallback) but are not
 * offered as primary choices until they are validated against a real key.
 */
export declare const SELECTABLE_PROVIDERS: ReadonlySet<string>;
/**
 * True when `id` may be chosen as the primary provider.
 *
 * Unknown ids return `true` so tests and third-party adapters keep working;
 * only known built-ins can be switched off.
 */
export declare function isProviderSelectable(id: string): boolean;
/** Every built-in adapter, keyed by provider id. */
export declare const BUILTIN_ADAPTERS: ReadonlyMap<string, ProviderAdapter>;
/** Look up an adapter (built-in by default; tests may pass their own table). */
export declare function getAdapter(id: string, adapters?: ReadonlyMap<string, ProviderAdapter>): ProviderAdapter | undefined;
/** All adapters in registration order. */
export declare function listAdapters(adapters?: ReadonlyMap<string, ProviderAdapter>): ProviderAdapter[];
/**
 * Merge the user's provider block over the adapter defaults.
 *
 * The plugin's Config schema fills every provider field with a default (mostly
 * `''`), so a partial `providers:` block in `cordis.patch.yml` reaches us as
 * "present but empty" values. Those must not shadow a non-empty built-in
 * default (`designModel`, `cloneModel`, `model`, `baseURL`, `voice`, ...):
 * otherwise a patch that only sets `enabled`/`apiKeyEnv` silently disables
 * voice design. An explicit non-empty value always wins.
 *
 * The returned object never contains `undefined` values, so adapters can use it
 * directly.
 */
export declare function providerConfigFor(id: string, providers?: Readonly<Record<string, ProviderConfig>>): ProviderConfig;
/**
 * Whether an adapter is usable on this platform. `sapi` is Windows-only; the
 * others are platform independent.
 */
export declare function adapterAvailable(adapter: ProviderAdapter, platform: NodeJS.Platform): boolean;
