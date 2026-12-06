import { type BackupFileInfo, type AudioFormat, type DesignCandidate, type KeyInfo, type KeySource, type KeyType, type LoggerLike, type ProviderAdapter, type ProviderCapabilities, type ResolvedVoice, type SynthesisOutcome, type TtsStatus, type VoiceCatalog, type VoiceProfile, type VoiceProfileKind, type BackupImportResult } from '../types.js';
import { type Config, type ConfigSnapshot } from '../config.js';
import { KeyResolver, defaultBaseURLFor, type CredentialBridge } from '../credentials.js';
import { VoiceStore, type VoiceProfileInput } from './voices.js';
/** Construction options. Everything machine-specific is injectable for tests. */
export interface TtsServiceOptions {
    readonly config: Config;
    readonly logger: LoggerLike;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly home?: string;
    readonly tmp?: string;
    readonly platform?: NodeJS.Platform;
    readonly fetch?: typeof fetch;
    readonly credentials?: CredentialBridge;
    readonly adapters?: ReadonlyMap<string, ProviderAdapter>;
    /** Override the state directory (`$DSH_HOME/whale-tts`) in tests. */
    readonly stateDir?: string;
}
/** One synthesis request from a tool, the card or the Remote API. */
export interface SynthesizeInput {
    readonly text: string;
    readonly provider?: string;
    readonly voice?: string;
    readonly format?: AudioFormat;
    readonly style?: string;
    readonly filename?: string;
}
/** A produced audio file shown as a playable preview. */
export interface PreviewResult {
    readonly path: string;
    readonly file: string;
    readonly relativePath: string;
    readonly format: AudioFormat;
    readonly provider: string;
    readonly voice: string;
    readonly bytes: number;
    readonly elapsedMs: number;
}
/** Result of the settings card's "test connection" action. */
export interface ConnectionTestResult {
    readonly ok: boolean;
    readonly provider: string;
    readonly keyConfigured: boolean;
    readonly keyType: KeyType;
    readonly latencyMs: number;
    readonly error?: {
        readonly kind: string;
        readonly message: string;
    };
}
/** Build a `data:` URL for a cloned voice sample. */
export declare function sampleDataUrl(sample: {
    data: Uint8Array;
    mime: string;
}): string;
/**
 * Stable token describing the voice for cache keys. Clone samples are keyed by
 * profile id (not by their bytes) so the key stays small.
 */
export declare function cacheVoiceToken(resolved: ResolvedVoice, voice: string | undefined): string;
/** Resolve the format a provider will actually emit. */
export declare function resolveFormat(capabilities: ProviderCapabilities | undefined, requested: string | undefined): AudioFormat;
/** Clamp a candidate count into the supported 2..5 (or 1..5) range. */
export declare function clampCandidateCount(value: number): number;
/** Format marker written into every export; imports reject anything else. */
export declare const BACKUP_FORMAT = "dsh-whale-tts-backup";
/** TTS service. */
export declare class TtsService {
    readonly voices: VoiceStore;
    readonly keys: KeyResolver;
    private readonly options;
    private readonly logger;
    private readonly env;
    private readonly platform;
    private readonly adapters;
    private readonly fetchImpl;
    private readonly stateDir;
    /** Refs this plugin wrote itself; only those may be cleared from the card. */
    private readonly ownedKeys;
    private readonly inflight;
    private initPromise;
    private initialized;
    constructor(options: TtsServiceOptions);
    /** Create directories and load the voice store (idempotent, cached promise). */
    init(): Promise<void>;
    private initInternal;
    /**
     * Snapshot of the live configuration.
     *
     * `shared-control.json` is the cross-profile voice decision. Overlay it on
     * every read so a settings-card switch in desktop reaches qqbot (and vice
     * versa) without a restart. Local fields (output, limits, keys) are untouched.
     */
    snapshot(): ConfigSnapshot;
    /**
     * Publish the local provider + voice pointer to the shared document.
     *
     * Called after settings mutations and voice-profile activation. Pass an
     * explicit `activeProfileId` when the pointer changed without a config write.
     */
    publishSharedControl(options?: {
        readonly provider?: string;
        readonly activeProfileId?: string | null;
        readonly presetVoiceId?: string;
        readonly customVoiceId?: string;
    }): Promise<void>;
    /** Called when the plugin unloads. */
    dispose(): void;
    private environment;
    private adapterMap;
    /** The bundled SAPI script next to the installed package. */
    private sapiScript;
    private runtime;
    private outputDirectory;
    private cacheOptions;
    private previewDirectory;
    /** Credential ref for a provider: the card override wins for the active provider. */
    private credentialRefFor;
    /** Build the per-request provider table (key ref + BaseURL overrides). */
    private effectiveProviders;
    /** Resolve the voice for a synthesis attempt. */
    private resolveVoice;
    /** Prepare a provider request (shared by synthesis, design and connection test). */
    private prepare;
    /** Run the provider chain for a prepared request. */
    private runPrepared;
    /**
     * Synthesise text into a new audio file under `output.dir`.
     *
     * @param input - text plus optional overrides.
     * @param signal - cancellation from the tool call or the HTTP request.
     */
    synthesize(input: SynthesizeInput, signal: AbortSignal): Promise<SynthesisOutcome>;
    private synthesizeInternal;
    private logSynthesis;
    /**
     * Synthesise into the preview directory so the card can play it without
     * writing into the consumer's audio library.
     */
    preview(input: {
        text?: string;
        voice?: string;
        signal: AbortSignal;
    }): Promise<PreviewResult>;
    /** Synthesise a short sentence and classify the failure for the connection test. */
    testConnection(options: {
        readonly provider?: string;
        readonly signal: AbortSignal;
    }): Promise<ConnectionTestResult>;
    /**
     * Generate voice-design candidates with the configured design model.
     * Candidates land in `design/` until adopted or cleaned up.
     */
    designCandidates(options: {
        readonly signal: AbortSignal;
        /** Override the configured description (settings card draft). */
        readonly description?: string;
        /** Override the configured candidate count. */
        readonly count?: number;
        /** Override the configured sample sentence. */
        readonly sampleText?: string;
    }): Promise<DesignCandidate[]>;
    /** Generate design candidates and adopt one in a single call. */
    adoptCandidate(candidateId: string, name: string, description?: string, binding?: {
        readonly provider?: string;
        readonly providerSettings?: import('../types.js').VoiceProfileProviderSettings;
    }): Promise<VoiceProfile>;
    /** Status for `tts_status` and the settings card. Never contains secrets or text. */
    status(): Promise<TtsStatus>;
    /** Capability and voice listing for `tts_list_voices`. */
    listVoices(): Promise<VoiceCatalog>;
    /** Effective output directory, exposed for the settings card. */
    outputDirectoryForCard(): {
        dir: string;
        cacheDir: string;
        stateDir: string;
    };
    /** List preview files currently on disk (for cleanup / diagnostics). */
    listPreviews(): Promise<string[]>;
    private cleanupPreviews;
    private prunePreviews;
    /** List stored voice profiles. */
    listProfiles(): Promise<readonly VoiceProfile[]>;
    /** @see VoiceStore.save */
    saveProfile(input: VoiceProfileInput): Promise<VoiceProfile>;
    /** @see VoiceStore.remove */
    deleteProfile(id: string): Promise<{
        ok: true;
        activeProfileId: string | null;
        removedSamples: string[];
    }>;
    /** @see VoiceStore.activate */
    activateProfile(id: string | null): Promise<{
        activeProfileId: string | null;
    }>;
    /** @see VoiceStore.duplicate */
    duplicateProfile(id: string, name?: string): Promise<VoiceProfile>;
    /** Store an uploaded reference sample and return its relative file name. */
    uploadSample(data: Uint8Array, mime: string, extension: 'wav' | 'mp3'): Promise<{
        sampleFile: string;
        sampleBytes: number;
        sampleMime: string;
    }>;
    /** Candidates currently on disk. */
    listCandidates(): Promise<readonly DesignCandidate[]>;
    /** Discard design candidates (all when `ids` is omitted). */
    discardCandidates(ids?: readonly string[]): Promise<number>;
    /** Read a sample for playback by the settings card. */
    readSample(sampleFile: string): Promise<{
        data: Uint8Array;
        mime: string;
    }>;
    /** Bytes of a preview file for the settings card player. */
    readPreview(file: string): Promise<{
        data: Uint8Array;
        mime: string;
    }>;
    /** Bytes of a design candidate for the settings card player. */
    readDesign(file: string): Promise<{
        data: Uint8Array;
        mime: string;
    }>;
    private readAudioUnder;
    /** Voice profile kinds this provider supports (for the card's model selector). */
    providerCapabilities(): ReadonlyMap<string, ProviderCapabilities>;
    /** Kind of a resolved profile, for the card. */
    static profileKind(profile: VoiceProfile): VoiceProfileKind;
    /** Key metadata for a ref, without the secret. */
    describeKey(ref: string): Promise<KeyInfo>;
    /** Candidate credential refs and their status, scoped to one provider. */
    credentialCandidates(provider?: string): Promise<{
        owned: boolean;
        ref: string;
        configured: boolean;
        source: KeySource;
        keyType: KeyType;
    }[]>;
    /**
     * Store a key entered through the settings card.
     *
     * The ref is recorded as plugin-owned so the card may later clear exactly the
     * keys it wrote, and never a credential that only DSH owns.
     */
    setKey(ref: string, value: string): Promise<KeyInfo>;
    /** Delete a plugin-owned key; shared DSH credentials are refused. */
    clearKey(ref: string): Promise<KeyInfo>;
    /** Default BaseURLs for the current key families. */
    static readonly defaultBaseURLFor: typeof defaultBaseURLFor;
    /** Directory holding exported backup documents. */
    private backupDirectory;
    /**
     * Export the whole voice library (profiles, samples, candidates) plus a
     * non-secret configuration snapshot into one JSON backup file.
     *
     * Credential *values* are never written; only reference names are recorded.
     */
    exportBackup(): Promise<BackupFileInfo>;
    /** Backup files on disk, newest first (metadata only). */
    listBackups(): Promise<readonly BackupFileInfo[]>;
    /**
     * Import a backup document.
     *
     * The current library is exported to a safety backup first, then the document
     * is applied (`merge` appends, `replace` clears first). Configuration in the
     * document is reported but never applied; credentials are never part of a
     * backup.
     */
    importBackup(options: {
        readonly mode?: 'merge' | 'replace';
        readonly base64?: string;
        readonly path?: string;
    }): Promise<BackupImportResult>;
    /** Keep only the newest {@link MAX_BACKUPS} backup documents. */
    private pruneBackups;
    /** Source of the last resolved key, for diagnostics. */
    static keySourceLabel(source: KeySource | undefined): string;
}
