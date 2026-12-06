/**
 * Host ↔ client transport.
 *
 * The browser half talks to the host over the DSH connection RPC channel
 * (`ctx.connection.rpc.handle` on the host, `ctx.connection.rpc.call` in the
 * browser). That channel is what the DSH Connection service registers as an
 * authenticated `/api`-style route, so the plugin never implements its own
 * authentication.
 *
 * Every failure is reported with a stable `tts/...` code; the browser half
 * branches on `code` instead of on error classes.
 */
import { type KeyInfo } from '../types.js';
import type { ConfigSnapshot } from '../config.js';
import type { TtsService } from '../core/service.js';
import type { LoggerLike } from '../types.js';
/** Wire namespace of the plugin's RPC channel. */
export declare const REMOTE_CHANNEL = "/dsh-whale-tts";
/** Config namespace (equals the loader entry id). */
export declare const CONFIG_NAMESPACE = "whale-tts";
/** Stable failure codes returned to the browser half. */
export declare const REMOTE_CODES: {
    readonly badRequest: "tts/bad-request";
    readonly notFound: "tts/not-found";
    readonly conflict: "tts/conflict";
    readonly keyMissing: "tts/key-missing";
    readonly provider: "tts/provider";
    readonly unsupported: "tts/unsupported";
    readonly notImplemented: "tts/not-implemented";
    readonly aborted: "tts/aborted";
    readonly internal: "tts/internal";
};
/** Failure code type. */
export type RemoteCode = (typeof REMOTE_CODES)[keyof typeof REMOTE_CODES];
/** Successful wire result. */
export interface RpcSuccess<T> {
    readonly ok: true;
    readonly value: T;
}
/** Failed wire result. */
export interface RpcFailure {
    readonly ok: false;
    readonly error: {
        readonly code: RemoteCode;
        readonly message: string;
        readonly details: Readonly<Record<string, unknown>>;
    };
}
/** Raw RPC result as the connection service transports it. */
export type RpcResult<T = unknown> = RpcSuccess<T> | RpcFailure;
/** One settings path operation (mirrors `ctx.settings.SettingsPathOp`). */
export type SettingsPathOp = {
    readonly op: 'set';
    readonly path: readonly string[];
    readonly value: unknown;
} | {
    readonly op: 'unset';
    readonly path: readonly string[];
};
/** Subset of `ctx.settings` the plugin uses. */
export interface SettingsBridge {
    describe(options?: {
        redactSecrets?: boolean;
    }): Promise<readonly {
        readonly ns: string;
        readonly revision?: number;
        readonly value?: unknown;
        readonly writable?: boolean;
        readonly autoGenerate?: boolean;
    }[]>;
    mutate(ns: string, operations: readonly SettingsPathOp[], expectedRevision?: number): Promise<void>;
}
/** Late-bound session store used only to resolve read-aloud message text. */
export interface ReadAloudSessions {
    get(sessionId: string): {
        snapshotEvents(): readonly unknown[];
    } | undefined;
}
/** Dependencies of the RPC handler. */
export interface RpcHandlerOptions {
    readonly service: TtsService;
    readonly settings?: SettingsBridge;
    readonly sessions?: ReadAloudSessions;
    readonly logger?: LoggerLike;
    /** Inject a fresh-abort signal factory for tests. */
    readonly platform?: NodeJS.Platform;
}
/** Map a thrown value to a stable wire failure. */
export declare function toFailure(error: unknown): RpcFailure;
/** Map an error to its wire code. */
export declare function codeFor(error: unknown): RemoteCode;
/** Payload helpers: read a required string field. */
export declare function requireString(payload: unknown, field: string): string;
/** Read an optional string field. */
export declare function optionalString(payload: unknown, field: string): string | undefined;
/** Read an optional finite number field. */
export declare function optionalNumber(payload: unknown, field: string): number | undefined;
/** Status payload the settings card reads on open. */
export interface StatusPayload {
    readonly status: Awaited<ReturnType<TtsService['status']>>;
    readonly output: ReturnType<TtsService['outputDirectoryForCard']>;
    readonly keys: readonly KeyInfo[];
    readonly config: ConfigSnapshot;
    readonly revision?: number;
    readonly writable: boolean;
    readonly providers: readonly string[];
}
/**
 * Build the RPC handler the host registers on {@link REMOTE_CHANNEL}.
 *
 * The handler never throws: every failure becomes an `RpcFailure` so the
 * browser half can branch on stable codes.
 */
export declare function createRpcHandler(options: RpcHandlerOptions): (endpoint: string, payload: unknown, signal: AbortSignal) => Promise<RpcResult<unknown>>;
