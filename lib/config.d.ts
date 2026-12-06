/**
 * Plugin configuration schema.
 *
 * Every user-adjustable knob lives here (the "no hardcoded tunables" rule:
 * changing only `cordis.patch.yml` must change behaviour). The settings card
 * writes these fields through the DSH settings form, so each field is marked
 * volatile: the Loader updates the live reference in place and emits
 * `loader/volatile-update` instead of remounting the plugin.
 *
 * `.volatile()` only exists in the schemastery build shipped by DSH 0.2.1;
 * the `^3.18.1` range can resolve to a build without it. `volatileSchema()`
 * therefore degrades to the equivalent `.extra('volatile', true)` metadata,
 * which the Loader understands in both builds.
 */
import z from '@deepseek-ai/schemastery';
import type { Volatile } from '@deepseek-ai/cordis';
import type { AudioFormat, KeyType, ProviderConfig } from './types.js';
/** Output format choice: `auto` follows the provider's default format. */
export type FormatChoice = AudioFormat | 'auto';
/** Which parameter area the settings card shows. */
export type StudioMode = 'preset' | 'design' | 'clone';
/** How the settings card stores the API key. */
export type KeySourceMode = 'reuse' | 'manual';
/** Key-type choice; `auto` derives it from the key prefix. */
export type KeyTypeChoice = KeyType | 'auto';
/** Default provider blocks. Users restate the whole `providers` dict to change one. */
export declare const DEFAULT_PROVIDERS: {
    'openai-compatible': {
        enabled: false;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "mp3";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    mimo: {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "wav";
        timeoutMs: number;
        retry: number;
        style: string;
        designOptimizeText: true;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    minimax: {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "mp3";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    siliconflow: {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "mp3";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    'qwen-local': {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "wav";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    qwen: {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "wav";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    doubao: {
        enabled: true;
        baseURL: string;
        resourceId: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "mp3";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    deepseek: {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        designModel: string;
        cloneModel: string;
        voice: string;
        format: "wav";
        timeoutMs: number;
        retry: number;
        style: string;
        filterMarkdown: true;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
    sapi: {
        enabled: true;
        baseURL: string;
        apiKeyEnv: string;
        model: string;
        voice: string;
        format: "wav";
        timeoutMs: number;
        retry: number;
        style: string;
        headers: {};
        voiceName: string;
        scriptPath: string;
        rate: number;
    };
};
/**
 * Plugin configuration.
 *
 * Fields typed `Volatile<T>` must be read with `.get()` at the start of an
 * operation; `snapshot()` below does that for the whole config at once.
 */
export interface Config {
    /** Default provider id. */
    provider: Volatile<string>;
    /** Providers tried in order when the primary fails with a retryable error. */
    fallback: Volatile<string[]>;
    /** Per-provider blocks (deployment configuration; not edited by the card). */
    providers: Record<string, ProviderConfig>;
    output: {
        /** Output directory template, e.g. `${DSH_HOME}/whale-tts`. */
        dir: Volatile<string>;
        /** File-name template without extension. */
        filename: Volatile<string>;
        /** Requested output format; `auto` follows each provider's default. */
        format: Volatile<FormatChoice>;
        /** Overwrite an existing file instead of failing. */
        overwrite: Volatile<boolean>;
    };
    cache: {
        enabled: Volatile<boolean>;
        /** Cache directory template; empty means `<output.dir>/.cache`. */
        dir: Volatile<string>;
        maxAgeDays: Volatile<number>;
    };
    limits: {
        /** Hard cap on characters per synthesis request. */
        maxChars: Volatile<number>;
    };
    readAloud: {
        /** Read newly finalized assistant replies automatically. */
        auto: Volatile<boolean>;
        /** Drop fenced/inline code instead of voicing it. */
        skipCode: Volatile<boolean>;
        /** Target characters per speech segment (capped by limits.maxChars). */
        segmentChars: Volatile<number>;
        /** Playback rate for read-aloud audio (1 = normal speed). */
        rate: Volatile<number>;
    };
    log: {
        /** Log the text being synthesised. Off by default (privacy). */
        text: Volatile<boolean>;
    };
    /** Share provider + voice pointer across DSH profiles. */
    sharedControl: {
        enabled: Volatile<boolean>;
    };
    /** Active voice profile id; empty means "provider default voice". */
    activeProfileId: Volatile<string>;
    /** Which parameter area the card shows. */
    studioMode: Volatile<StudioMode>;
    /** Preset voice id used when no profile is active. */
    presetVoiceId: Volatile<string>;
    /** Custom voice id (free-form, for private/new preset ids). */
    customVoiceId: Volatile<string>;
    /** Voice-design description (workshop input). */
    designDescription: Volatile<string>;
    /** Number of candidates to generate (2..5). */
    designCandidateCount: Volatile<number>;
    /** Sentence spoken by design candidates and clone previews. */
    sampleText: Volatile<string>;
    /** Sentence used by the card's "preview" button and connection test. */
    previewText: Volatile<string>;
    /** Credential reference name for the active provider. */
    apiKeyEnv: Volatile<string>;
    /** Whether the key is reused from DSH or entered manually. */
    keySource: Volatile<KeySourceMode>;
    /** Base URL override for the active provider (empty = provider default). */
    baseURLOverride: Volatile<string>;
    /** Key-type override; `auto` derives it from the prefix. */
    keyType: Volatile<KeyTypeChoice>;
}
/** Plugin configuration schema. */
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    provider: z<string, string, "defined">;
    fallback: z<string[], string[], "defined">;
    providers: z<import("@deepseek-ai/cosmokit").Dict<{
        enabled?: boolean | null | undefined;
        baseURL?: string | null | undefined;
        resourceId?: string | null | undefined;
        apiKeyEnv?: string | null | undefined;
        model?: string | null | undefined;
        designModel?: string | null | undefined;
        cloneModel?: string | null | undefined;
        voice?: string | null | undefined;
        format?: "wav" | "mp3" | null | undefined;
        timeoutMs?: number | null | undefined;
        retry?: number | null | undefined;
        style?: string | null | undefined;
        filterMarkdown?: boolean | null | undefined;
        designOptimizeText?: boolean | null | undefined;
        headers?: import("@deepseek-ai/cosmokit").Dict<string, string> | null | undefined;
        voiceName?: string | null | undefined;
        scriptPath?: string | null | undefined;
        rate?: number | null | undefined;
    } & import("@deepseek-ai/cosmokit").Dict, string>, import("@deepseek-ai/cosmokit").Dict<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        baseURL: z<string, string, "defined">;
        resourceId: z<string, string, "defined">;
        apiKeyEnv: z<string, string, "defined">;
        model: z<string, string, "defined">;
        designModel: z<string, string, "defined">;
        cloneModel: z<string, string, "defined">;
        voice: z<string, string, "defined">;
        format: z<"wav" | "mp3", "wav" | "mp3", "defined">;
        timeoutMs: z<number, number, "defined">;
        retry: z<number, number, "defined">;
        style: z<string, string, "defined">;
        filterMarkdown: z<boolean, boolean, "defined">;
        designOptimizeText: z<boolean, boolean, "defined">;
        headers: z<import("@deepseek-ai/cosmokit").Dict<string, string>, import("@deepseek-ai/cosmokit").Dict<string, string>, "defined">;
        voiceName: z<string, string, "defined">;
        scriptPath: z<string, string, "defined">;
        rate: z<number, number, "defined">;
    }>>, string>, "defined">;
    output: z<Schemastery.ObjectS<NoInfer<{
        dir: z<string, string, "defined">;
        filename: z<string, string, "defined">;
        format: z<"wav" | "mp3" | "auto", "wav" | "mp3" | "auto", "defined">;
        overwrite: z<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        dir: z<string, string, "defined">;
        filename: z<string, string, "defined">;
        format: z<"wav" | "mp3" | "auto", "wav" | "mp3" | "auto", "defined">;
        overwrite: z<boolean, boolean, "defined">;
    }>>, "plain">;
    cache: z<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        dir: z<string, string, "defined">;
        maxAgeDays: z<number, number, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        dir: z<string, string, "defined">;
        maxAgeDays: z<number, number, "defined">;
    }>>, "plain">;
    limits: z<Schemastery.ObjectS<NoInfer<{
        maxChars: z<number, number, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        maxChars: z<number, number, "defined">;
    }>>, "plain">;
    readAloud: z<Schemastery.ObjectS<NoInfer<{
        auto: z<boolean, boolean, "defined">;
        skipCode: z<boolean, boolean, "defined">;
        segmentChars: z<number, number, "defined">;
        rate: z<number, number, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        auto: z<boolean, boolean, "defined">;
        skipCode: z<boolean, boolean, "defined">;
        segmentChars: z<number, number, "defined">;
        rate: z<number, number, "defined">;
    }>>, "plain">;
    log: z<Schemastery.ObjectS<NoInfer<{
        text: z<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        text: z<boolean, boolean, "defined">;
    }>>, "plain">;
    /** Share provider + voice pointer across DSH profiles (default on). */
    sharedControl: z<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
    }>>, "plain">;
    activeProfileId: z<string, string, "defined">;
    studioMode: z<"preset" | "clone" | "design", "preset" | "clone" | "design", "defined">;
    presetVoiceId: z<string, string, "defined">;
    customVoiceId: z<string, string, "defined">;
    designDescription: z<string, string, "defined">;
    designCandidateCount: z<number, number, "defined">;
    sampleText: z<string, string, "defined">;
    previewText: z<string, string, "defined">;
    apiKeyEnv: z<string, string, "defined">;
    keySource: z<"reuse" | "manual", "reuse" | "manual", "defined">;
    baseURLOverride: z<string, string, "defined">;
    keyType: z<"pay-as-you-go" | "token-plan" | "token-plan-team" | "custom" | "auto", "pay-as-you-go" | "token-plan" | "token-plan-team" | "custom" | "auto", "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    provider: z<string, string, "defined">;
    fallback: z<string[], string[], "defined">;
    providers: z<import("@deepseek-ai/cosmokit").Dict<{
        enabled?: boolean | null | undefined;
        baseURL?: string | null | undefined;
        resourceId?: string | null | undefined;
        apiKeyEnv?: string | null | undefined;
        model?: string | null | undefined;
        designModel?: string | null | undefined;
        cloneModel?: string | null | undefined;
        voice?: string | null | undefined;
        format?: "wav" | "mp3" | null | undefined;
        timeoutMs?: number | null | undefined;
        retry?: number | null | undefined;
        style?: string | null | undefined;
        filterMarkdown?: boolean | null | undefined;
        designOptimizeText?: boolean | null | undefined;
        headers?: import("@deepseek-ai/cosmokit").Dict<string, string> | null | undefined;
        voiceName?: string | null | undefined;
        scriptPath?: string | null | undefined;
        rate?: number | null | undefined;
    } & import("@deepseek-ai/cosmokit").Dict, string>, import("@deepseek-ai/cosmokit").Dict<Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        baseURL: z<string, string, "defined">;
        resourceId: z<string, string, "defined">;
        apiKeyEnv: z<string, string, "defined">;
        model: z<string, string, "defined">;
        designModel: z<string, string, "defined">;
        cloneModel: z<string, string, "defined">;
        voice: z<string, string, "defined">;
        format: z<"wav" | "mp3", "wav" | "mp3", "defined">;
        timeoutMs: z<number, number, "defined">;
        retry: z<number, number, "defined">;
        style: z<string, string, "defined">;
        filterMarkdown: z<boolean, boolean, "defined">;
        designOptimizeText: z<boolean, boolean, "defined">;
        headers: z<import("@deepseek-ai/cosmokit").Dict<string, string>, import("@deepseek-ai/cosmokit").Dict<string, string>, "defined">;
        voiceName: z<string, string, "defined">;
        scriptPath: z<string, string, "defined">;
        rate: z<number, number, "defined">;
    }>>, string>, "defined">;
    output: z<Schemastery.ObjectS<NoInfer<{
        dir: z<string, string, "defined">;
        filename: z<string, string, "defined">;
        format: z<"wav" | "mp3" | "auto", "wav" | "mp3" | "auto", "defined">;
        overwrite: z<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        dir: z<string, string, "defined">;
        filename: z<string, string, "defined">;
        format: z<"wav" | "mp3" | "auto", "wav" | "mp3" | "auto", "defined">;
        overwrite: z<boolean, boolean, "defined">;
    }>>, "plain">;
    cache: z<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        dir: z<string, string, "defined">;
        maxAgeDays: z<number, number, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
        dir: z<string, string, "defined">;
        maxAgeDays: z<number, number, "defined">;
    }>>, "plain">;
    limits: z<Schemastery.ObjectS<NoInfer<{
        maxChars: z<number, number, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        maxChars: z<number, number, "defined">;
    }>>, "plain">;
    readAloud: z<Schemastery.ObjectS<NoInfer<{
        auto: z<boolean, boolean, "defined">;
        skipCode: z<boolean, boolean, "defined">;
        segmentChars: z<number, number, "defined">;
        rate: z<number, number, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        auto: z<boolean, boolean, "defined">;
        skipCode: z<boolean, boolean, "defined">;
        segmentChars: z<number, number, "defined">;
        rate: z<number, number, "defined">;
    }>>, "plain">;
    log: z<Schemastery.ObjectS<NoInfer<{
        text: z<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        text: z<boolean, boolean, "defined">;
    }>>, "plain">;
    /** Share provider + voice pointer across DSH profiles (default on). */
    sharedControl: z<Schemastery.ObjectS<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        enabled: z<boolean, boolean, "defined">;
    }>>, "plain">;
    activeProfileId: z<string, string, "defined">;
    studioMode: z<"preset" | "clone" | "design", "preset" | "clone" | "design", "defined">;
    presetVoiceId: z<string, string, "defined">;
    customVoiceId: z<string, string, "defined">;
    designDescription: z<string, string, "defined">;
    designCandidateCount: z<number, number, "defined">;
    sampleText: z<string, string, "defined">;
    previewText: z<string, string, "defined">;
    apiKeyEnv: z<string, string, "defined">;
    keySource: z<"reuse" | "manual", "reuse" | "manual", "defined">;
    baseURLOverride: z<string, string, "defined">;
    keyType: z<"pay-as-you-go" | "token-plan" | "token-plan-team" | "custom" | "auto", "pay-as-you-go" | "token-plan" | "token-plan-team" | "custom" | "auto", "defined">;
}>>, "plain">;
/** Plain snapshot of the whole configuration, taken once per operation. */
export interface ConfigSnapshot {
    provider: string;
    fallback: string[];
    providers: Record<string, ProviderConfig>;
    output: {
        dir: string;
        filename: string;
        format: FormatChoice;
        overwrite: boolean;
    };
    cache: {
        enabled: boolean;
        dir: string;
        maxAgeDays: number;
    };
    limits: {
        maxChars: number;
    };
    readAloud: {
        auto: boolean;
        skipCode: boolean;
        segmentChars: number;
        rate: number;
    };
    log: {
        text: boolean;
    };
    sharedControl: {
        enabled: boolean;
    };
    activeProfileId: string;
    studioMode: StudioMode;
    presetVoiceId: string;
    customVoiceId: string;
    designDescription: string;
    designCandidateCount: number;
    sampleText: string;
    previewText: string;
    apiKeyEnv: string;
    keySource: KeySourceMode;
    baseURLOverride: string;
    keyType: KeyTypeChoice;
}
/** Wrap a possibly-volatile config into a plain object. */
export declare function snapshot(config: Config): ConfigSnapshot;
