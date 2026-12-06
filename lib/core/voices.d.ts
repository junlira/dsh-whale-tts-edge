import { type AudioFormat, type DesignCandidate, type LoggerLike, type ResolvedVoice, type VoiceProfile, type VoiceProfileKind, type VoiceProfileProviderSettings, type VoiceState } from '../types.js';
/** Construction options. `dir` is `<store.dir>` (e.g. `$DSH_HOME/whale-tts`). */
export interface VoiceStoreOptions {
    dir: string;
    /** Maximum number of stored profiles; defaults to 50. */
    maxProfiles?: number;
    /** Maximum size of one sample or candidate in bytes; defaults to 10 MiB. */
    maxSampleBytes?: number;
    logger?: LoggerLike;
}
/** Create or update one profile. Omit `id` to create; pass an existing id to update. */
export interface VoiceProfileInput {
    id?: string;
    name: string;
    kind: VoiceProfileKind;
    /** Provider this profile belongs to; omitted for old/unbound profiles. */
    provider?: string;
    /** Non-secret provider settings captured at save time. */
    providerSettings?: VoiceProfileProviderSettings;
    description?: string;
    tags?: string[];
    /** `preset`: provider voice id. */
    presetVoiceId?: string;
    /** `clone`: sample file name relative to `voices/`. */
    sampleFile?: string;
    sampleBytes?: number;
    sampleMime?: string;
    /** `design`: the description the candidates were generated from. */
    designDescription?: string;
    /** `design`: candidate ids kept as history. */
    designCandidates?: string[];
    /** Default style instruction applied whenever this profile is active. */
    styleInstruction?: string;
}
/**
 * Inputs for {@link VoiceStore.resolveVoice}.
 *
 * `activeProfileId` is the activation pointer supplied by the caller (the
 * service passes the config value). A non-empty value wins; when it is empty the
 * store's own `voices.json` pointer is used, so an activation done through the
 * store still takes effect. An empty string means "nothing active".
 */
export interface VoiceResolutionInput {
    activeProfileId: string;
    presetVoiceId: string;
    customVoiceId: string;
    /** Model id used for preset/custom voices. */
    presetModel?: string;
    /** Model id used for clone samples. */
    cloneModel?: string;
}
/** One sample file carried inside an export bundle (base64 to stay JSON-safe). */
export interface VoiceSampleBlob {
    /** File name relative to `<store>/voices/`. */
    readonly file: string;
    readonly mime: string;
    readonly base64: string;
}
/** One design candidate carried inside an export bundle. */
export interface VoiceCandidateBlob {
    /** File name relative to `<store>/design/`. */
    readonly file: string;
    readonly format: AudioFormat;
    readonly base64: string;
}
/** Whole-store export payload. */
export interface VoiceExportData {
    readonly profiles: readonly VoiceProfile[];
    readonly samples: readonly VoiceSampleBlob[];
    readonly candidates: readonly VoiceCandidateBlob[];
    readonly activeProfileId: string | null;
}
/** One profile to import (its sample bytes already decoded). */
export interface VoiceImportProfile {
    readonly name: string;
    readonly kind: VoiceProfileKind;
    readonly provider?: string;
    readonly providerSettings?: VoiceProfileProviderSettings;
    readonly description?: string;
    readonly tags?: readonly string[];
    readonly presetVoiceId?: string;
    readonly styleInstruction?: string;
    readonly designDescription?: string;
    /** Required for `clone` profiles. */
    readonly sample?: {
        readonly data: Uint8Array;
        readonly mime: string;
    };
}
/** Import request assembled by the service from a backup document. */
export interface VoiceImportRequest {
    readonly mode: 'merge' | 'replace';
    readonly profiles: readonly VoiceImportProfile[];
    readonly candidates: readonly {
        readonly data: Uint8Array;
        readonly format: AudioFormat;
    }[];
    /** Index into `profiles` to activate; `null`/omitted keeps the current pointer. */
    readonly activeProfileIndex?: number | null;
}
/** Result of one import. */
export interface VoiceImportResult {
    readonly importedProfiles: number;
    readonly importedCandidates: number;
    readonly activeProfileId: string | null;
}
/**
 * Persistent voice-profile library.
 *
 * Reads always come from disk (so another process or another instance cannot be
 * overwritten by a stale in-memory copy); writes run inside one mutex and end
 * with an atomic `voices.json` replace.
 */
export declare class VoiceStore {
    /** Absolute store directory (`<store.dir>`). */
    readonly dir: string;
    private readonly maxProfiles;
    private readonly maxSampleBytes;
    private readonly logger;
    private initialized;
    private pending;
    /** Tail of the process-wide write chain. */
    private tail;
    constructor(options: VoiceStoreOptions);
    private get stateFile();
    private get voicesDir();
    private get designDir();
    /**
     * Create the storage directories and load (repairing when needed)
     * `voices.json`. A missing file is replaced with the empty state; a corrupt
     * JSON document raises `TtsError('config')` naming the file.
     */
    init(): Promise<void>;
    private loadAndRepair;
    private readState;
    /** Atomic replace of `voices.json` (temp sibling + rename). */
    private writeState;
    /** Latest state from disk (initialising first when needed). */
    private loadState;
    /** Run `work` after every previously queued write has settled. */
    private exclusive;
    /** Frozen snapshot of the whole state. */
    state(): Promise<VoiceState>;
    /** Every stored profile, in insertion order. */
    list(): Promise<readonly VoiceProfile[]>;
    /** One profile by id. */
    get(id: string): Promise<VoiceProfile | undefined>;
    /** The activated profile, or `undefined` when the pointer is `null`/dangling. */
    active(): Promise<VoiceProfile | undefined>;
    /**
     * Move the single activation pointer. `null` clears it (provider default).
     *
     * @throws TtsError('validation') when `id` names no stored profile.
     */
    activate(id: string | null): Promise<VoiceState>;
    /**
     * Create a profile (no `id`) or update one (existing `id`).
     *
     * `createdAt` is preserved on update; `updatedAt` always moves to now. The
     * profile cap is enforced on creation only. Names may repeat — ids are unique.
     */
    save(input: VoiceProfileInput): Promise<VoiceProfile>;
    /**
     * Delete a profile and the sample file it owns.
     *
     * When the removed profile was active the pointer falls back to `null`.
     *
     * @returns `removedSamples` — relative names of sample files actually deleted.
     */
    remove(id: string): Promise<{
        ok: true;
        activeProfileId: string | null;
        removedSamples: string[];
    }>;
    /**
     * Derive a copy of a profile (fresh id, own sample file, `name` defaulting to
     * `"<source name> 副本"`). The copy is not activated.
     */
    duplicate(id: string, name?: string): Promise<VoiceProfile>;
    /**
     * Store a clone sample under `voices/<slug>-<rand>.<ext>`.
     *
     * The payload must match `extension` by magic bytes and stay within
     * `maxSampleBytes`.
     */
    saveSample(data: Uint8Array, mime: string, extension: 'wav' | 'mp3'): Promise<{
        sampleFile: string;
        sampleBytes: number;
        sampleMime: string;
    }>;
    /**
     * Read a sample by its relative file name (basename only).
     *
     * @throws TtsError('validation') for unsafe names or missing files.
     */
    readSample(sampleFile: string): Promise<{
        data: Uint8Array;
        mime: string;
    }>;
    private readSampleFile;
    /** Write one sample file and return its relative name. */
    private writeSampleFile;
    /** Store one temporary design candidate under `design/<timestamp>-<rand>.<ext>`. */
    saveCandidate(data: Uint8Array, format: AudioFormat): Promise<DesignCandidate>;
    /** Candidates that still exist on disk, newest first. */
    listCandidates(): Promise<readonly DesignCandidate[]>;
    /**
     * Promote a design candidate into a `clone` profile: the file moves from
     * `design/` to `voices/`, a profile is created and the new profile becomes
     * active.
     *
     * @throws TtsError('validation') when the candidate is gone or the name is bad.
     */
    adoptCandidate(candidateId: string, name: string, description?: string, binding?: {
        readonly provider?: string;
        readonly providerSettings?: VoiceProfileProviderSettings;
    }): Promise<VoiceProfile>;
    /**
     * Delete design candidates. With `ids` omitted every candidate is removed.
     *
     * @returns the number of files actually deleted.
     */
    discardCandidates(ids?: readonly string[]): Promise<number>;
    /** Delete candidates whose mtime is older than `maxAgeDays`. */
    cleanupCandidates(maxAgeDays: number): Promise<number>;
    /** Counts for the settings card (`samples` is the on-disk truth). */
    stats(): Promise<{
        profiles: number;
        samples: number;
        sampleBytes: number;
        candidates: number;
    }>;
    /**
     * Decide what the next synthesis should use.
     *
     * Order: the active profile (when it still exists) → `customVoiceId` →
     * `presetVoiceId` → `{}` (provider default). The activation pointer comes from
     * `input.activeProfileId` when non-empty and from the store's own pointer
     * otherwise. A dangling id is treated as "nothing active" and logged.
     *
     * @throws TtsError('validation') for `design` profiles (they cannot synthesise
     *         until a candidate is adopted) and for broken clone profiles.
     */
    resolveVoice(input: VoiceResolutionInput): Promise<ResolvedVoice>;
    /**
     * Read the whole store into one JSON-safe export payload.
     *
     * Samples and candidates are base64 so the result can be written as a single
     * `.json` backup file; profile ids and file names are kept as references so a
     * restore can remap them safely.
     */
    exportData(): Promise<VoiceExportData>;
    /**
     * Import profiles/candidates from a backup.
     *
     * `merge` appends to the current library; `replace` clears it first. Imported
     * profiles always get fresh ids and sample file names, so ids from another
     * machine never collide. The state file is written before stale files of a
     * replace are removed, so a failure leaves the old store intact.
     */
    importData(request: VoiceImportRequest): Promise<VoiceImportResult>;
    /** Validate an optional caller-supplied profile id. */
    private requestedProfileId;
}
