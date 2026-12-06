/**
 * The synthesis service: the single place that turns text into an audio file.
 *
 * Tools, Remote endpoints and previews all go through this class so caching,
 * voice-profile resolution, credential handling, provider fallback and output
 * writing behave identically everywhere.
 */
import { basename, dirname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TtsError, asTtsError, } from '../types.js';
import { snapshot } from '../config.js';
import { KeyResolver, credentialRefsFor, defaultBaseURLFor, } from '../credentials.js';
import { VoiceStore } from './voices.js';
import { readSharedControl, writeSharedControl } from './shared-control.js';
import { OwnedKeyStore } from './owned-keys.js';
import { SynthesisCache } from './cache.js';
import { assertText, cacheKey, normalizeStyle } from './text.js';
import { buildFilename, fileBytes, joinInside, readFileBytes, timestampToken, writeAudioFile, } from './audio.js';
import { ensureDirectory, resolveDirectory, stateDirectory, toPosixRelative, } from './paths.js';
import { adapterAvailable, getAdapter, isProviderSelectable, listAdapters, providerConfigFor, } from '../providers/registry.js';
import { runChain } from './chain.js';
/** Directory names under the plugin state directory. */
const PREVIEW_DIR = 'preview';
const MAX_PREVIEW_FILES = 20;
/** Build a `data:` URL for a cloned voice sample. */
export function sampleDataUrl(sample) {
    return `data:${sample.mime};base64,${Buffer.from(sample.data).toString('base64')}`;
}
/**
 * Stable token describing the voice for cache keys. Clone samples are keyed by
 * profile id (not by their bytes) so the key stays small.
 */
export function cacheVoiceToken(resolved, voice) {
    if (resolved.profileId !== undefined)
        return `profile:${resolved.profileId}`;
    return voice ?? '';
}
/** Resolve the format a provider will actually emit. */
export function resolveFormat(capabilities, requested) {
    const supported = capabilities?.formats ?? ['wav', 'mp3'];
    const wanted = requested === 'wav' || requested === 'mp3' ? requested : undefined;
    if (wanted !== undefined && supported.includes(wanted))
        return wanted;
    return (supported[0] ?? 'wav');
}
/** Clamp a candidate count into the supported 2..5 (or 1..5) range. */
export function clampCandidateCount(value) {
    const number = Number.isFinite(value) ? Math.trunc(value) : 3;
    return Math.min(5, Math.max(1, number));
}
/* ---- backup document -------------------------------------------------- */
/** Format marker written into every export; imports reject anything else. */
export const BACKUP_FORMAT = 'dsh-whale-tts-backup';
/** Current backup document version. */
const BACKUP_VERSION = 1;
/** Sub-directory of the state dir holding exported backups. */
const BACKUP_DIRECTORY = 'backups';
/** How many backup documents to keep (older ones are pruned on export). */
const MAX_BACKUPS = 10;
/** Upper bound for one uploaded/read backup document. */
const MAX_BACKUP_BYTES = 256 * 1024 * 1024;
/** Base64 text length that corresponds to {@link MAX_BACKUP_BYTES}. */
const MAX_BACKUP_BASE64_CHARS = Math.ceil((MAX_BACKUP_BYTES * 4) / 3) + 1024;
/** True for plain JSON objects (not arrays, not null). */
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Trimmed non-empty string or `undefined`. */
function optionalStringValue(value) {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}
/** TTS service. */
export class TtsService {
    voices;
    keys;
    options;
    logger;
    env;
    platform;
    adapters;
    fetchImpl;
    stateDir;
    /** Refs this plugin wrote itself; only those may be cleared from the card. */
    ownedKeys;
    inflight = new Map();
    initPromise;
    initialized = false;
    constructor(options) {
        this.options = options;
        this.logger = options.logger;
        this.env = options.env ?? process.env;
        this.platform = options.platform ?? process.platform;
        this.adapters = options.adapters ?? new Map();
        this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
        const environment = this.environment();
        this.stateDir = options.stateDir ?? stateDirectory(environment);
        this.voices = new VoiceStore({ dir: this.stateDir, logger: this.logger });
        this.ownedKeys = new OwnedKeyStore({
            file: join(this.stateDir, 'keys-owned.json'),
            logger: this.logger,
        });
        this.keys = new KeyResolver({
            credentials: options.credentials,
            env: this.env,
        });
    }
    /** Create directories and load the voice store (idempotent, cached promise). */
    async init() {
        if (this.initPromise === undefined) {
            this.initPromise = this.initInternal().catch((error) => {
                // Allow a later call to retry after a transient filesystem failure.
                this.initPromise = undefined;
                throw error;
            });
        }
        return this.initPromise;
    }
    async initInternal() {
        if (this.initialized)
            return;
        await ensureDirectory(this.stateDir);
        await this.voices.init();
        this.initialized = true;
        await this.cleanupPreviews();
        try {
            await new SynthesisCache({ ...this.cacheOptions(this.snapshot()), enabled: true }).cleanup();
        }
        catch (error) {
            this.logger.warn('[whale-tts] cache cleanup skipped: %s', error.message);
        }
    }
    /**
     * Snapshot of the live configuration.
     *
     * `shared-control.json` is the cross-profile voice decision. Overlay it on
     * every read so a settings-card switch in desktop reaches qqbot (and vice
     * versa) without a restart. Local fields (output, limits, keys) are untouched.
     */
    snapshot() {
        const local = snapshot(this.options.config);
        if (!local.sharedControl.enabled)
            return local;
        const shared = readSharedControl(this.stateDir, this.logger);
        if (shared === undefined)
            return local;
        return {
            ...local,
            ...(shared.provider === undefined ? {} : { provider: shared.provider }),
            ...(shared.activeProfileId === undefined ? {} : { activeProfileId: shared.activeProfileId }),
            ...(shared.presetVoiceId === undefined ? {} : { presetVoiceId: shared.presetVoiceId }),
            ...(shared.customVoiceId === undefined ? {} : { customVoiceId: shared.customVoiceId }),
        };
    }
    /**
     * Publish the local provider + voice pointer to the shared document.
     *
     * Called after settings mutations and voice-profile activation. Pass an
     * explicit `activeProfileId` when the pointer changed without a config write.
     */
    async publishSharedControl(options = {}) {
        const local = snapshot(this.options.config);
        if (!local.sharedControl.enabled)
            return;
        const activeProfileId = options.activeProfileId === undefined
            ? local.activeProfileId
            : (options.activeProfileId ?? '');
        await writeSharedControl(this.stateDir, {
            provider: (options.provider ?? local.provider).trim(),
            activeProfileId,
            presetVoiceId: options.presetVoiceId ?? local.presetVoiceId,
            customVoiceId: options.customVoiceId ?? local.customVoiceId,
        });
    }
    /** Called when the plugin unloads. */
    dispose() {
        this.inflight.clear();
    }
    // ---------------------------------------------------------------- helpers
    environment() {
        return {
            env: this.env,
            home: this.options.home,
            tmp: this.options.tmp,
        };
    }
    adapterMap() {
        return this.adapters.size > 0
            ? this.adapters
            : new Map(listAdapters().map((adapter) => [adapter.id, adapter]));
    }
    /** The bundled SAPI script next to the installed package. */
    sapiScript() {
        return fileURLToPath(new URL('../../scripts/sapi.ps1', import.meta.url));
    }
    runtime() {
        return {
            fetch: this.fetchImpl,
            resolveKey: async (ref) => (await this.keys.resolve(ref))?.value,
            logger: this.logger,
            env: this.env,
            platform: this.platform,
            paths: { sapiScript: this.sapiScript(), stateDir: this.stateDir },
        };
    }
    outputDirectory(snap) {
        return resolveDirectory(snap.output.dir, this.environment(), 'output.dir');
    }
    cacheOptions(snap) {
        const outputDir = this.outputDirectory(snap);
        const configured = snap.cache.dir.trim();
        const dir = configured === ''
            ? join(outputDir, '.cache')
            : resolveDirectory(configured, this.environment(), 'cache.dir');
        return {
            enabled: snap.cache.enabled,
            dir,
            maxAgeDays: snap.cache.maxAgeDays,
        };
    }
    previewDirectory() {
        return join(this.stateDir, PREVIEW_DIR);
    }
    /** Credential ref for a provider: the card override wins for the active provider. */
    credentialRefFor(providerId, snap, providerConfig) {
        const override = snap.apiKeyEnv.trim();
        if (override !== '' && providerId === snap.provider)
            return override;
        return providerConfig.apiKeyEnv ?? '';
    }
    /** Build the per-request provider table (key ref + BaseURL overrides). */
    effectiveProviders(providerId, snap, providerConfig, keyType) {
        const baseURL = snap.baseURLOverride.trim() !== ''
            ? snap.baseURLOverride.trim()
            : (defaultBaseURLFor(providerId, keyType) ?? providerConfig.baseURL ?? '');
        const override = {
            ...providerConfig,
            apiKeyEnv: this.credentialRefFor(providerId, snap, providerConfig),
            baseURL,
        };
        return { ...snap.providers, [providerId]: override };
    }
    /** Resolve the voice for a synthesis attempt. */
    async resolveVoice(snap, providerConfig) {
        return this.voices.resolveVoice({
            activeProfileId: snap.activeProfileId,
            presetVoiceId: snap.presetVoiceId,
            customVoiceId: snap.customVoiceId,
            presetModel: providerConfig.model ?? '',
            cloneModel: providerConfig.cloneModel ?? '',
        });
    }
    /** Prepare a provider request (shared by synthesis, design and connection test). */
    async prepare(input, signal, options = {}) {
        const snap = this.snapshot();
        const text = assertText(input.text, snap.limits.maxChars);
        const providerId = (input.provider ?? snap.provider).trim() || snap.provider;
        const adapter = getAdapter(providerId, this.adapterMap());
        if (adapter === undefined) {
            const known = [...this.adapterMap().keys()].join(', ');
            throw new TtsError('config', `unknown provider "${providerId}"; available: ${known}`);
        }
        if (!isProviderSelectable(providerId)) {
            throw new TtsError('config', `provider "${providerId}" is not available yet; choose an implemented provider (offline SAPI remains available as a fallback)`, { detail: { provider: providerId } });
        }
        const providerConfig = {
            ...providerConfigFor(providerId, snap.providers),
            // 统一调音：全局 ±50 归一化值，由各 adapter 映射到自己的原生参数。
            tuningRate: snap.voiceTuning?.rate ?? 0,
            tuningPitch: snap.voiceTuning?.pitch ?? 0,
            tuningVolume: snap.voiceTuning?.volume ?? 0,
        };
        const ref = this.credentialRefFor(providerId, snap, providerConfig);
        const keyInfo = ref === '' ? undefined : await this.keys.resolve(ref);
        const keyType = snap.keyType !== 'auto' ? snap.keyType : (keyInfo?.keyType ?? 'unknown');
        let resolvedVoice = options.ignoreVoice === true
            ? {}
            : await this.resolveVoice(snap, providerConfig);
        if (resolvedVoice.sample !== undefined && adapter.capabilities.voiceClone !== true) {
            // A clone/design profile activated on MiMo stays in voices.json when the
            // user switches to a provider without cloning. Fall back to that
            // provider's configured preset voice instead of failing every synthesis.
            this.logger.warn('[whale-tts] provider %s does not support cloning; ignoring active voice profile %s', providerId, resolvedVoice.profileId ?? '(unknown)');
            resolvedVoice = {};
            await this.voices.activate(null).catch(() => undefined);
        }
        let voice = resolvedVoice.voice;
        if (resolvedVoice.sample !== undefined)
            voice = sampleDataUrl(resolvedVoice.sample);
        if (voice === undefined && input.voice !== undefined && input.voice.trim() !== '') {
            voice = input.voice.trim();
        }
        const format = resolveFormat(adapter.capabilities, input.format ??
            (snap.output.format !== 'auto' ? snap.output.format : undefined) ??
            providerConfig.format);
        // Style precedence: explicit call options (design generation / tool
        // override) → the active profile's stored style instruction → provider
        // default. Keeping the profile style here is what preserves a designed
        // voice's delivery after it is frozen into a clone profile.
        const style = normalizeStyle(options.style ?? input.style ?? resolvedVoice.style ?? providerConfig.style);
        const model = (options.model ?? resolvedVoice.model ?? providerConfig.model ?? '').trim();
        const request = {
            text,
            voice,
            format,
            style,
            model: model === '' ? undefined : model,
            signal,
        };
        const providers = this.effectiveProviders(providerId, snap, providerConfig, keyType);
        return {
            snap,
            providerId,
            adapter,
            providerConfig,
            request,
            providers,
            keyType,
            keyConfigured: keyInfo !== undefined,
            resolvedVoice,
        };
    }
    /** Run the provider chain for a prepared request. */
    async runPrepared(prepared, options = {}) {
        const chain = await runChain({
            provider: prepared.providerId,
            fallback: options.fallback ?? prepared.snap.fallback,
            providers: prepared.providers,
            request: prepared.request,
            runtime: this.runtime(),
            adapters: this.adapterMap(),
            logger: this.logger,
        });
        return { result: chain.result, provider: chain.provider };
    }
    // -------------------------------------------------------------- synthesis
    /**
     * Synthesise text into a new audio file under `output.dir`.
     *
     * @param input - text plus optional overrides.
     * @param signal - cancellation from the tool call or the HTTP request.
     */
    async synthesize(input, signal) {
        const snap = this.snapshot();
        const dedupeKey = JSON.stringify([
            input.text,
            input.provider ?? snap.provider,
            input.voice ?? '',
            input.format ?? '',
            input.style ?? '',
            input.filename ?? '',
            snap.activeProfileId,
            snap.presetVoiceId,
            snap.customVoiceId,
            snap.apiKeyEnv,
        ]);
        const existing = this.inflight.get(dedupeKey);
        if (existing !== undefined)
            return existing;
        const promise = this.synthesizeInternal(input, signal).finally(() => {
            this.inflight.delete(dedupeKey);
        });
        this.inflight.set(dedupeKey, promise);
        return promise;
    }
    async synthesizeInternal(input, signal) {
        const startedAt = Date.now();
        const prepared = await this.prepare(input, signal);
        const { snap, request } = prepared;
        const cache = new SynthesisCache(this.cacheOptions(snap));
        const key = cacheKey({
            provider: prepared.providerId,
            model: request.model ?? '',
            voice: cacheVoiceToken(prepared.resolvedVoice, request.voice),
            format: request.format ?? 'wav',
            style: request.style,
            text: request.text,
        });
        const hit = await cache.get(key, request.format ?? 'wav');
        const outputDir = await ensureDirectory(this.outputDirectory(snap));
        if (hit !== undefined) {
            const cacheFile = join(cache.dir, `${key}.${hit.format}`);
            this.logSynthesis(prepared, request.text.length, true);
            return {
                ok: true,
                path: cacheFile,
                relativePath: toPosixRelative(outputDir, cacheFile),
                file: basename(cacheFile),
                format: hit.format,
                provider: prepared.providerId,
                voice: request.voice ?? prepared.providerConfig.voice ?? '',
                cached: true,
                bytes: hit.data.byteLength,
                elapsedMs: Date.now() - startedAt,
            };
        }
        // A cloned voice must be synthesised by the clone-capable provider itself:
        // a fallback would silently speak in a different voice and hide the failure.
        const { result, provider } = await this.runPrepared(prepared, {
            fallback: prepared.resolvedVoice.sample === undefined ? undefined : [],
        });
        const format = result.format;
        const template = input.filename !== undefined && input.filename.trim() !== ''
            ? input.filename
            : snap.output.filename;
        const filename = buildFilename({ template, format });
        const target = await writeAudioFile(outputDir, filename, result.data, snap.output.overwrite);
        await cache.put(key, format, result.data);
        this.logSynthesis(prepared, request.text.length, false);
        return {
            ok: true,
            path: target,
            relativePath: toPosixRelative(outputDir, target),
            file: basename(target),
            format,
            provider,
            voice: result.voice,
            cached: false,
            bytes: result.data.byteLength,
            elapsedMs: Date.now() - startedAt,
        };
    }
    logSynthesis(prepared, chars, cached) {
        const snap = prepared.snap;
        if (snap.log.text) {
            this.logger.info('[whale-tts] synthesised %d chars via %s (cached=%s)', chars, prepared.providerId, String(cached));
        }
        else {
            this.logger.debug?.('[whale-tts] synthesised %d chars via %s (cached=%s)', chars, prepared.providerId, String(cached));
        }
    }
    /**
     * Synthesise into the preview directory so the card can play it without
     * writing into the consumer's audio library.
     */
    async preview(input) {
        const snap = this.snapshot();
        const text = input.text !== undefined && input.text.trim() !== ''
            ? input.text
            : snap.previewText !== ''
                ? snap.previewText
                : '你好，我是这个声音。';
        const voiceOverride = input.voice?.trim() ?? '';
        const startedAt = Date.now();
        const prepared = await this.prepare({ text, ...(voiceOverride === '' ? {} : { voice: voiceOverride }) }, input.signal, 
        // A per-selection audition must not be overridden by the currently
        // active profile; the normal "current voice" preview still uses it.
        voiceOverride === '' ? undefined : { ignoreVoice: true });
        // 朗读/试听必须保持同一个音色：绝不允许悄悄回退到别的引擎（回退链默认
        // 是离线 SAPI，听感上就是「读着读着变成系统音」）。失败就把错误交给调用方，
        // 由朗读链路重试或跳过这一段。
        const { result, provider } = await this.runPrepared(prepared, { fallback: [] });
        const directory = await ensureDirectory(this.previewDirectory());
        const filename = buildFilename({
            template: 'preview-{timestamp}-{rand}',
            format: result.format,
        });
        const target = await writeAudioFile(directory, filename, result.data, true);
        await this.prunePreviews();
        return {
            path: target,
            file: basename(target),
            relativePath: toPosixRelative(directory, target),
            format: result.format,
            provider,
            voice: result.voice,
            bytes: result.data.byteLength,
            elapsedMs: Date.now() - startedAt,
        };
    }
    /** Synthesise a short sentence and classify the failure for the connection test. */
    async testConnection(options) {
        const startedAt = Date.now();
        const snap = this.snapshot();
        const providerId = (options.provider ?? snap.provider).trim() || snap.provider;
        const text = (snap.previewText || '连接测试呀').slice(0, 5);
        let keyConfigured = false;
        let keyType = 'unknown';
        try {
            const providerConfig = {
                ...providerConfigFor(providerId, snap.providers),
                tuningRate: snap.voiceTuning?.rate ?? 0,
                tuningPitch: snap.voiceTuning?.pitch ?? 0,
                tuningVolume: snap.voiceTuning?.volume ?? 0,
            };
            const ref = this.credentialRefFor(providerId, snap, providerConfig);
            const keyInfo = ref === '' ? undefined : await this.keys.resolve(ref);
            keyConfigured = keyInfo !== undefined;
            keyType = snap.keyType !== 'auto' ? snap.keyType : (keyInfo?.keyType ?? 'unknown');
            const adapter = getAdapter(providerId, this.adapterMap());
            if (adapter?.capabilities.requiresKey === true && !keyConfigured) {
                return {
                    ok: false,
                    provider: providerId,
                    keyConfigured,
                    keyType,
                    latencyMs: Date.now() - startedAt,
                    error: {
                        kind: 'auth',
                        message: ref === ''
                            ? 'no credential reference configured'
                            : `credential "${ref}" is not configured`,
                    },
                };
            }
            const prepared = await this.prepare({ text, provider: providerId }, options.signal, {
                // Credential/endpoint testing must not be masked by an active clone
                // profile left over from another provider.
                ignoreVoice: true,
            });
            // A connection test must test the selected provider, not silently pass
            // because the fallback (typically offline SAPI) succeeded.
            await this.runPrepared(prepared, { fallback: [] });
            return {
                ok: true,
                provider: providerId,
                keyConfigured,
                keyType,
                latencyMs: Date.now() - startedAt,
            };
        }
        catch (rawError) {
            const error = asTtsError(rawError, providerId);
            return {
                ok: false,
                provider: providerId,
                keyConfigured,
                keyType,
                latencyMs: Date.now() - startedAt,
                error: { kind: error.kind, message: error.message },
            };
        }
    }
    // ----------------------------------------------------------- voice design
    /**
     * Generate voice-design candidates with the configured design model.
     * Candidates land in `design/` until adopted or cleaned up.
     */
    async designCandidates(options) {
        const snap = this.snapshot();
        const description = (options.description ?? snap.designDescription).trim();
        if (description === '') {
            throw new TtsError('validation', 'design description is empty');
        }
        const providerId = snap.provider;
        const adapter = getAdapter(providerId, this.adapterMap());
        if (adapter === undefined) {
            throw new TtsError('config', `unknown provider "${providerId}"`);
        }
        if (adapter.capabilities.voiceDesign !== true) {
            throw new TtsError('validation', `provider "${providerId}" does not support voice design`);
        }
        const providerConfig = providerConfigFor(providerId, snap.providers);
        const model = (providerConfig.designModel ?? '').trim();
        if (model === '') {
            throw new TtsError('config', `provider "${providerId}" has no designModel configured`);
        }
        const configuredSample = (options.sampleText ?? snap.sampleText).trim();
        const sampleText = configuredSample !== '' ? configuredSample : snap.previewText.trim();
        if (sampleText === '') {
            throw new TtsError('validation', 'design sample sentence is empty');
        }
        const count = clampCandidateCount(options.count ?? snap.designCandidateCount);
        const candidates = [];
        for (let index = 0; index < count; index += 1) {
            if (options.signal.aborted) {
                throw new TtsError('aborted', 'voice design aborted');
            }
            const prepared = await this.prepare({ text: sampleText, provider: providerId }, options.signal, { model, style: description, ignoreVoice: true });
            // Voice design must come from the design model: falling back to another
            // provider would produce a candidate that silently ignores the
            // description (for example an offline SAPI voice).
            const { result } = await this.runPrepared(prepared, { fallback: [] });
            candidates.push(await this.voices.saveCandidate(result.data, result.format));
        }
        return candidates;
    }
    /** Generate design candidates and adopt one in a single call. */
    async adoptCandidate(candidateId, name, description, binding) {
        return this.voices.adoptCandidate(candidateId, name, description, binding);
    }
    // ------------------------------------------------------------- inspection
    /** Status for `tts_status` and the settings card. Never contains secrets or text. */
    /** Delete every cached synthesis file; used by the card's cleanup button. */
    async clearCache() {
        const snap = this.snapshot();
        // 清理不要求「缓存已启用」：用户点清理时，关掉缓存后残留的文件也要能删。
        const cache = new SynthesisCache({ ...this.cacheOptions(snap), enabled: true });
        return cache.clear();
    }
    async status() {
        const snap = this.snapshot();
        const adapters = this.adapterMap();
        const providers = {};
        for (const adapter of adapters.values()) {
            const providerConfig = providerConfigFor(adapter.id, snap.providers);
            const enabled = providerConfig.enabled !== false;
            const available = enabled && adapterAvailable(adapter, this.platform);
            const ref = this.credentialRefFor(adapter.id, snap, providerConfig);
            let keyConfigured = !adapter.capabilities.requiresKey;
            let keyType;
            let lastError;
            if (adapter.capabilities.requiresKey) {
                if (ref === '') {
                    keyConfigured = false;
                    lastError = 'no credential reference configured';
                }
                else {
                    const info = await this.keys.describe(ref);
                    keyConfigured = info.configured;
                    keyType = info.keyType;
                    if (!info.configured)
                        lastError = `credential ${ref} is not configured`;
                }
            }
            providers[adapter.id] = {
                configured: ref !== '' || !adapter.capabilities.requiresKey,
                enabled,
                keyRequired: adapter.capabilities.requiresKey,
                keyConfigured,
                keyType,
                keyRef: ref === '' ? undefined : ref,
                available,
                selectable: isProviderSelectable(adapter.id),
                model: providerConfig.model ?? '',
                voice: providerConfig.voice ?? '',
                baseURL: snap.baseURLOverride.trim() !== ''
                    ? snap.baseURLOverride.trim()
                    : (defaultBaseURLFor(adapter.id, keyType ?? 'unknown') ?? providerConfig.baseURL ?? ''),
                lastError,
            };
        }
        let outputDir = '';
        try {
            outputDir = this.outputDirectory(snap);
        }
        catch (error) {
            outputDir = snap.output.dir;
            this.logger.warn('[whale-tts] invalid output.dir: %s', error.message);
        }
        let cacheStats = { files: 0, bytes: 0 };
        try {
            cacheStats = await new SynthesisCache(this.cacheOptions(snap)).stats();
        }
        catch {
            // Status must never throw because of an unreadable cache directory.
        }
        const active = await this.voices.active();
        const resolvedOutput = resolve(outputDir);
        const looksLikeQqbotAudio = basename(resolvedOutput).toLowerCase() === 'audio' &&
            basename(dirname(resolvedOutput)).toLowerCase() === 'qq-bridge';
        let outputExists = false;
        let outputWritable = false;
        try {
            const info = await stat(resolvedOutput);
            outputExists = info.isDirectory();
            if (outputExists) {
                await access(resolvedOutput, fsConstants.W_OK);
                outputWritable = true;
            }
        }
        catch {
            // Missing output.dir is normal before the first synthesis; check whether
            // its parent can be written instead.
            try {
                await access(dirname(resolvedOutput), fsConstants.W_OK);
                outputWritable = true;
            }
            catch {
                outputWritable = false;
            }
        }
        const preflightWarning = !outputWritable
            ? 'output.dir is not writable'
            : !looksLikeQqbotAudio
                ? 'output.dir does not look like <qq-bridge>/audio; qq_send_voice may reject relativePath'
                : undefined;
        return {
            provider: snap.provider,
            fallback: snap.fallback,
            providers,
            activeProfileId: active?.id ?? null,
            activeVoice: active?.name ?? (snap.customVoiceId || snap.presetVoiceId || 'provider default'),
            cache: { enabled: snap.cache.enabled, files: cacheStats.files, bytes: cacheStats.bytes },
            outputDir,
            platform: this.platform,
            preflight: {
                exists: outputExists,
                writable: outputWritable,
                looksLikeQqbotAudio,
                ...(preflightWarning === undefined ? {} : { warning: preflightWarning }),
            },
        };
    }
    /** Capability and voice listing for `tts_list_voices`. */
    async listVoices() {
        const snap = this.snapshot();
        const state = await this.voices.state();
        const providers = [...this.adapterMap().values()].map((adapter) => ({
            id: adapter.id,
            capabilities: adapter.capabilities,
            voices: [...adapter.capabilities.voices],
        }));
        return {
            providers,
            profiles: state.profiles,
            activeProfileId: state.activeProfileId,
        };
    }
    /** Effective output directory, exposed for the settings card. */
    outputDirectoryForCard() {
        const snap = this.snapshot();
        return {
            dir: this.outputDirectory(snap),
            cacheDir: this.cacheOptions(snap).dir,
            stateDir: this.stateDir,
        };
    }
    // -------------------------------------------------------- preview files
    /** List preview files currently on disk (for cleanup / diagnostics). */
    async listPreviews() {
        try {
            const entries = await readdir(this.previewDirectory());
            return entries.filter((entry) => entry.endsWith('.wav') || entry.endsWith('.mp3'));
        }
        catch {
            return [];
        }
    }
    async cleanupPreviews() {
        try {
            const entries = await readdir(this.previewDirectory());
            for (const entry of entries) {
                await rm(join(this.previewDirectory(), entry), { force: true });
            }
        }
        catch {
            // Nothing to clean.
        }
    }
    async prunePreviews() {
        try {
            const directory = this.previewDirectory();
            const entries = await readdir(directory);
            if (entries.length <= MAX_PREVIEW_FILES)
                return;
            const stats = await Promise.all(entries.map(async (entry) => ({
                entry,
                mtime: (await stat(join(directory, entry))).mtimeMs,
            })));
            stats.sort((a, b) => a.mtime - b.mtime);
            for (const item of stats.slice(0, stats.length - MAX_PREVIEW_FILES)) {
                await rm(join(directory, item.entry), { force: true });
            }
        }
        catch {
            // Best effort.
        }
    }
    // ----------------------------------------------------------- voice store
    /** List stored voice profiles. */
    async listProfiles() {
        return this.voices.list();
    }
    /** @see VoiceStore.save */
    async saveProfile(input) {
        return this.voices.save(input);
    }
    /** @see VoiceStore.remove */
    async deleteProfile(id) {
        return this.voices.remove(id);
    }
    /** @see VoiceStore.activate */
    async activateProfile(id) {
        const state = await this.voices.activate(id);
        return { activeProfileId: state.activeProfileId };
    }
    /** @see VoiceStore.duplicate */
    async duplicateProfile(id, name) {
        return this.voices.duplicate(id, name);
    }
    /** Store an uploaded reference sample and return its relative file name. */
    async uploadSample(data, mime, extension) {
        return this.voices.saveSample(data, mime, extension);
    }
    /** Candidates currently on disk. */
    async listCandidates() {
        return this.voices.listCandidates();
    }
    /** Discard design candidates (all when `ids` is omitted). */
    async discardCandidates(ids) {
        return this.voices.discardCandidates(ids);
    }
    /** Read a sample for playback by the settings card. */
    async readSample(sampleFile) {
        return this.voices.readSample(sampleFile);
    }
    /** Bytes of a preview file for the settings card player. */
    async readPreview(file) {
        return this.readAudioUnder(this.previewDirectory(), file, 'preview');
    }
    /** Bytes of a design candidate for the settings card player. */
    async readDesign(file) {
        return this.readAudioUnder(join(this.stateDir, 'design'), file, 'design candidate');
    }
    async readAudioUnder(directory, file, label) {
        const safe = basename(file);
        const target = join(directory, safe);
        const bytes = await fileBytes(target);
        if (bytes <= 0) {
            throw new TtsError('validation', `${label} file not found: ${safe}`);
        }
        const data = await readFileBytes(target);
        return { data, mime: safe.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav' };
    }
    /** Voice profile kinds this provider supports (for the card's model selector). */
    providerCapabilities() {
        return new Map([...this.adapterMap().entries()].map(([id, adapter]) => [id, adapter.capabilities]));
    }
    /** Kind of a resolved profile, for the card. */
    static profileKind(profile) {
        return profile.kind;
    }
    /** Key metadata for a ref, without the secret. */
    async describeKey(ref) {
        return this.keys.describe(ref);
    }
    /** Candidate credential refs and their status, scoped to one provider. */
    async credentialCandidates(provider) {
        const snap = this.snapshot();
        const providerId = (provider ?? snap.provider).trim() || snap.provider;
        const providerConfig = providerConfigFor(providerId, snap.providers);
        const configuredRef = providerId === snap.provider && snap.apiKeyEnv.trim() !== ''
            ? snap.apiKeyEnv
            : (providerConfig.apiKeyEnv ?? '');
        const refs = await this.ownedKeys.list();
        const rows = await this.keys.candidates(credentialRefsFor(providerId, configuredRef));
        return rows.map((row) => ({ ...row, owned: refs.includes(row.ref) }));
    }
    /**
     * Store a key entered through the settings card.
     *
     * The ref is recorded as plugin-owned so the card may later clear exactly the
     * keys it wrote, and never a credential that only DSH owns.
     */
    async setKey(ref, value) {
        const info = await this.keys.set(ref, value);
        await this.ownedKeys.add(info.ref);
        return info;
    }
    /** Delete a plugin-owned key; shared DSH credentials are refused. */
    async clearKey(ref) {
        const name = (ref ?? '').trim();
        if (!(await this.ownedKeys.has(name))) {
            throw new TtsError('validation', `凭据「${name}」不是由本插件写入的 DSH 共享凭据，这里不会删除；请到 DSH 凭据设置中移除`, { detail: { ref: name } });
        }
        const info = await this.keys.clear(name);
        await this.ownedKeys.remove(name);
        return info;
    }
    /** Default BaseURLs for the current key families. */
    static defaultBaseURLFor = defaultBaseURLFor;
    /* ---- backup / restore ---------------------------------------------- */
    /** Directory holding exported backup documents. */
    backupDirectory() {
        return join(this.stateDir, BACKUP_DIRECTORY);
    }
    /**
     * Export the whole voice library (profiles, samples, candidates) plus a
     * non-secret configuration snapshot into one JSON backup file.
     *
     * Credential *values* are never written; only reference names are recorded.
     */
    async exportBackup() {
        await this.init();
        await ensureDirectory(this.backupDirectory());
        const data = await this.voices.exportData();
        const snap = this.snapshot();
        const createdAt = new Date().toISOString();
        const document = {
            format: BACKUP_FORMAT,
            version: BACKUP_VERSION,
            createdAt,
            app: 'dsh-whale-tts',
            config: {
                provider: snap.provider,
                fallback: [...snap.fallback],
                apiKeyEnv: snap.apiKeyEnv,
                keySource: snap.keySource,
                keyType: snap.keyType,
                baseURLOverride: snap.baseURLOverride,
                presetVoiceId: snap.presetVoiceId,
                customVoiceId: snap.customVoiceId,
                designDescription: snap.designDescription,
                activeProfileId: snap.activeProfileId,
                output: { dir: snap.output.dir, format: snap.output.format },
                limits: { maxChars: snap.limits.maxChars },
                readAloud: {
                    auto: snap.readAloud.auto,
                    skipCode: snap.readAloud.skipCode,
                    segmentChars: snap.readAloud.segmentChars,
                    rate: snap.readAloud.rate,
                },
            },
            keyRefs: await this.ownedKeys.list(),
            activeProfileId: data.activeProfileId,
            profiles: data.profiles,
            samples: data.samples,
            candidates: data.candidates,
        };
        const file = `whale-tts-backup-${timestampToken(new Date())}-${randomBytes(3).toString('hex')}.json`;
        const target = joinInside(this.backupDirectory(), file);
        const raw = `${JSON.stringify(document, null, 2)}\n`;
        const temporary = `${target}.tmp-${randomBytes(4).toString('hex')}`;
        try {
            await writeFile(temporary, raw, 'utf8');
            await rename(temporary, target);
        }
        catch (error) {
            await rm(temporary, { force: true }).catch(() => undefined);
            throw new TtsError('config', `cannot write backup file: ${target}`, { cause: error });
        }
        await this.pruneBackups();
        this.logger.info('[whale-tts] backup exported; file=%s bytes=%d profiles=%d candidates=%d', file, Buffer.byteLength(raw), data.profiles.length, data.candidates.length);
        return {
            path: target,
            file,
            bytes: Buffer.byteLength(raw),
            createdAt,
            profiles: data.profiles.length,
            candidates: data.candidates.length,
        };
    }
    /** Backup files on disk, newest first (metadata only). */
    async listBackups() {
        await this.init();
        const directory = this.backupDirectory();
        let entries;
        try {
            entries = await readdir(directory);
        }
        catch {
            return [];
        }
        const files = [];
        for (const entry of entries) {
            if (!entry.toLowerCase().endsWith('.json'))
                continue;
            try {
                const info = await stat(joinInside(directory, entry));
                if (!info.isFile())
                    continue;
                files.push({
                    path: joinInside(directory, entry),
                    file: entry,
                    bytes: info.size,
                    createdAt: info.mtime.toISOString(),
                });
            }
            catch {
                // vanished between readdir and stat
            }
        }
        return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    /**
     * Import a backup document.
     *
     * The current library is exported to a safety backup first, then the document
     * is applied (`merge` appends, `replace` clears first). Configuration in the
     * document is reported but never applied; credentials are never part of a
     * backup.
     */
    async importBackup(options) {
        await this.init();
        const mode = options.mode === 'replace' ? 'replace' : 'merge';
        let raw;
        if (typeof options.base64 === 'string' && options.base64.trim() !== '') {
            const encoded = options.base64.trim();
            if (encoded.length > MAX_BACKUP_BASE64_CHARS) {
                throw new TtsError('validation', 'backup upload is too large', {
                    detail: { maxBytes: MAX_BACKUP_BYTES },
                });
            }
            raw = Buffer.from(encoded, 'base64').toString('utf8');
        }
        else if (typeof options.path === 'string' && options.path.trim() !== '') {
            const target = resolve(options.path.trim());
            const info = await stat(target).catch(() => undefined);
            if (info === undefined || !info.isFile()) {
                throw new TtsError('validation', `backup file not found: ${options.path}`);
            }
            if (info.size > MAX_BACKUP_BYTES) {
                throw new TtsError('validation', 'backup file is too large', {
                    detail: { bytes: info.size, maxBytes: MAX_BACKUP_BYTES },
                });
            }
            raw = await readFile(target, 'utf8');
        }
        else {
            throw new TtsError('validation', 'import requires "base64" or "path"');
        }
        let document;
        try {
            document = JSON.parse(raw);
        }
        catch {
            throw new TtsError('validation', 'backup file is not valid JSON');
        }
        if (!isRecord(document) ||
            document.format !== BACKUP_FORMAT ||
            typeof document.version !== 'number') {
            throw new TtsError('validation', 'backup format is not recognised');
        }
        if (document.version > BACKUP_VERSION) {
            throw new TtsError('validation', `backup version ${String(document.version)} is newer than this plugin supports`);
        }
        const samples = new Map();
        for (const sample of Array.isArray(document.samples) ? document.samples : []) {
            if (!isRecord(sample) || typeof sample.file !== 'string' || typeof sample.base64 !== 'string') {
                continue;
            }
            const data = Buffer.from(sample.base64, 'base64');
            if (data.byteLength === 0)
                continue;
            samples.set(sample.file, {
                data: new Uint8Array(data),
                mime: typeof sample.mime === 'string' && sample.mime !== '' ? sample.mime : 'audio/wav',
            });
        }
        const candidates = [];
        for (const candidate of Array.isArray(document.candidates) ? document.candidates : []) {
            if (!isRecord(candidate) || typeof candidate.base64 !== 'string')
                continue;
            const data = Buffer.from(candidate.base64, 'base64');
            if (data.byteLength === 0)
                continue;
            candidates.push({
                data: new Uint8Array(data),
                format: candidate.format === 'mp3' ? 'mp3' : 'wav',
            });
        }
        const profilesInput = [];
        let activeProfileIndex = null;
        for (const profile of Array.isArray(document.profiles) ? document.profiles : []) {
            if (!isRecord(profile))
                continue;
            const kind = profile.kind;
            if (kind !== 'preset' && kind !== 'clone' && kind !== 'design')
                continue;
            const input = {
                name: typeof profile.name === 'string' ? profile.name : '',
                kind,
                provider: optionalStringValue(profile.provider),
                providerSettings: isRecord(profile.providerSettings)
                    ? profile.providerSettings
                    : undefined,
                description: optionalStringValue(profile.description),
                tags: Array.isArray(profile.tags)
                    ? profile.tags.filter((tag) => typeof tag === 'string')
                    : undefined,
                presetVoiceId: optionalStringValue(profile.presetVoiceId),
                styleInstruction: optionalStringValue(profile.styleInstruction),
                designDescription: optionalStringValue(profile.designDescription),
            };
            if (kind === 'clone') {
                const sampleFile = typeof profile.sampleFile === 'string' ? profile.sampleFile : '';
                const sample = samples.get(sampleFile);
                if (sample === undefined) {
                    throw new TtsError('validation', `backup is missing the sample for clone profile "${input.name}"`);
                }
                profilesInput.push({ ...input, sample });
            }
            else {
                profilesInput.push(input);
            }
            if (typeof document.activeProfileId === 'string' && profile.id === document.activeProfileId) {
                activeProfileIndex = profilesInput.length - 1;
            }
        }
        // Safety net: snapshot the current state before touching it.
        const safetyBackup = await this.exportBackup();
        const result = await this.voices.importData({
            mode,
            profiles: profilesInput,
            candidates,
            activeProfileIndex,
        });
        this.logger.info('[whale-tts] backup imported; mode=%s profiles=%d candidates=%d safety=%s', mode, result.importedProfiles, result.importedCandidates, safetyBackup.file);
        return {
            mode,
            importedProfiles: result.importedProfiles,
            importedCandidates: result.importedCandidates,
            activeProfileId: result.activeProfileId,
            safetyBackup,
            warnings: document.config === undefined
                ? []
                : ['backup config is for reference only; the current plugin configuration was not changed'],
        };
    }
    /** Keep only the newest {@link MAX_BACKUPS} backup documents. */
    async pruneBackups() {
        const directory = this.backupDirectory();
        const entries = await readdir(directory).catch(() => []);
        const candidates = entries.filter((entry) => entry.toLowerCase().endsWith('.json'));
        if (candidates.length <= MAX_BACKUPS)
            return;
        const withTime = [];
        for (const file of candidates) {
            try {
                const info = await stat(joinInside(directory, file));
                withTime.push({ file, mtime: info.mtimeMs });
            }
            catch {
                // ignore
            }
        }
        withTime.sort((a, b) => b.mtime - a.mtime);
        for (const stale of withTime.slice(MAX_BACKUPS)) {
            await rm(joinInside(directory, stale.file), { force: true }).catch(() => undefined);
        }
    }
    /** Source of the last resolved key, for diagnostics. */
    static keySourceLabel(source) {
        if (source === 'environment')
            return 'environment';
        if (source === 'credentials')
            return 'credentials';
        return 'missing';
    }
}
