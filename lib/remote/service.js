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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { TtsError, isTtsError } from '../types.js';
import { DEFAULT_BILLING_RULES } from '../config.js';
import { prepareSpeechSegments, readAssistantMessage, sanitizeForSpeech } from '../core/read-aloud.js';
import { segmentBudgetFor } from '../core/read-aloud.js';
import { fetchEdgeVoices } from '../providers/edge.js';
// 分引擎账本用到的默认单价表（设置卡可覆盖），测试也直接引用它。
export { DEFAULT_BILLING_RULES } from '../config.js';
/** Wire namespace of the plugin's RPC channel. */
export const REMOTE_CHANNEL = '/dsh-whale-tts';
/** Config namespace (equals the loader entry id). */
export const CONFIG_NAMESPACE = 'whale-tts';
/** Stable failure codes returned to the browser half. */
export const REMOTE_CODES = {
    badRequest: 'tts/bad-request',
    notFound: 'tts/not-found',
    conflict: 'tts/conflict',
    keyMissing: 'tts/key-missing',
    provider: 'tts/provider',
    unsupported: 'tts/unsupported',
    notImplemented: 'tts/not-implemented',
    aborted: 'tts/aborted',
    internal: 'tts/internal',
};
/** Map a thrown value to a stable wire failure. */
export function toFailure(error) {
    const code = codeFor(error);
    const message = error instanceof Error ? redactMessage(error.message) : redactMessage(String(error));
    const details = isTtsError(error) && error.detail !== undefined ? { ...error.detail } : {};
    return { ok: false, error: { code, message, details } };
}
/** Map an error to its wire code. */
export function codeFor(error) {
    if (isTtsError(error)) {
        switch (error.kind) {
            case 'validation':
                return REMOTE_CODES.badRequest;
            case 'config':
                return REMOTE_CODES.badRequest;
            case 'auth':
                return REMOTE_CODES.keyMissing;
            case 'quota':
            case 'rate-limit':
            case 'content-filter':
            case 'timeout':
            case 'network':
            case 'server':
            case 'provider':
                return REMOTE_CODES.provider;
            case 'platform':
            case 'not-implemented':
                return REMOTE_CODES.unsupported;
            case 'aborted':
                return REMOTE_CODES.aborted;
            default:
                return REMOTE_CODES.internal;
        }
    }
    const name = error instanceof Error ? error.name : '';
    const text = error instanceof Error ? error.message : String(error);
    if (name === 'SettingsConflictError' || /revision/i.test(text))
        return REMOTE_CODES.conflict;
    if (/not found|no such|unknown .*profile|unknown profile/i.test(text)) {
        return REMOTE_CODES.notFound;
    }
    return REMOTE_CODES.internal;
}
/** Strip obvious secret material from a wire message. */
function redactMessage(message) {
    return message
        .replace(/\b(sk|tp|ttp)-[A-Za-z0-9_-]{6,}/g, '$1-***')
        .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer ***');
}
/** Payload helpers: read a required string field. */
export function requireString(payload, field) {
    const record = payload;
    const value = record?.[field];
    if (typeof value !== 'string' || value.trim() === '') {
        throw new TtsError('validation', `missing required field "${field}"`);
    }
    return value;
}
/** Read an optional string field. */
export function optionalString(payload, field) {
    const record = payload;
    const value = record?.[field];
    return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}
/** Read an optional finite number field. */
export function optionalNumber(payload, field) {
    const record = payload;
    const value = record?.[field];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
/**
 * Infer an old profile's provider when it is unambiguous.
 *
 * - preset: exactly one provider publishes that voice id;
 * - clone/design: exactly one provider advertises that capability.
 *
 * Anything ambiguous returns `undefined`; we never guess between providers.
 */
function inferProfileProvider(profile, catalog) {
    if (profile.kind === 'preset') {
        const voiceId = profile.presetVoiceId?.trim();
        if (voiceId === undefined || voiceId === '')
            return undefined;
        const matches = catalog.providers.filter((provider) => provider.capabilities.voices.some((voice) => voice.id === voiceId));
        return matches.length === 1 ? matches[0]?.id : undefined;
    }
    const capability = profile.kind === 'clone' ? 'voiceClone' : 'voiceDesign';
    const matches = catalog.providers.filter((provider) => provider.capabilities[capability] === true);
    return matches.length === 1 ? matches[0]?.id : undefined;
}
/** Config paths that define the cross-profile voice decision. */
const SHARED_CONTROL_PATHS = new Set(['provider', 'activeProfileId', 'presetVoiceId', 'customVoiceId']);
/** 账本文件：`<DSH_HOME>/whale-tts/usage.json`。 */
function usageFile() {
    const home = process.env['DSH_HOME'] !== undefined && process.env['DSH_HOME'] !== ''
        ? process.env['DSH_HOME']
        : join(homedir(), '.dsh');
    return join(home, 'whale-tts', 'usage.json');
}
function emptyBucket() {
    return { calls: 0, chars: 0, costYuan: 0 };
}
function emptyUsage() {
    return { version: 2, calls: 0, chars: 0, costYuan: 0, providers: {}, byDay: {}, updatedAt: '' };
}
/** 读账本；旧 v1 数据（没有分引擎字段）整体归到 deepseek 名下。 */
export function readUsage() {
    const empty = emptyUsage();
    try {
        const parsed = JSON.parse(readFileSync(usageFile(), 'utf8'));
        if (parsed === null || typeof parsed !== 'object')
            return empty;
        const providers = parsed['providers'] !== null && typeof parsed['providers'] === 'object'
            ? { ...parsed['providers'] }
            : {};
        const calls = typeof parsed['calls'] === 'number' ? parsed['calls'] : 0;
        if (Object.keys(providers).length === 0 && calls > 0) {
            providers['deepseek'] = {
                calls,
                chars: typeof parsed['chars'] === 'number' ? parsed['chars'] : 0,
                costYuan: typeof parsed['costYuan'] === 'number' ? parsed['costYuan'] : 0,
            };
        }
        const byDay = {};
        const rawByDay = parsed['byDay'] !== null && typeof parsed['byDay'] === 'object'
            ? parsed['byDay']
            : {};
        for (const [day, row] of Object.entries(rawByDay)) {
            if (row === null || typeof row !== 'object')
                continue;
            const dayProviders = row['providers'] !== null && typeof row['providers'] === 'object'
                ? { ...row['providers'] }
                : {};
            const dayCalls = typeof row['calls'] === 'number' ? row['calls'] : 0;
            if (Object.keys(dayProviders).length === 0 && dayCalls > 0) {
                dayProviders['deepseek'] = {
                    calls: dayCalls,
                    chars: typeof row['chars'] === 'number' ? row['chars'] : 0,
                    costYuan: typeof row['costYuan'] === 'number' ? row['costYuan'] : 0,
                };
            }
            byDay[day] = {
                calls: dayCalls,
                chars: typeof row['chars'] === 'number' ? row['chars'] : 0,
                costYuan: typeof row['costYuan'] === 'number' ? row['costYuan'] : 0,
                providers: dayProviders,
            };
        }
        return {
            version: 2,
            calls,
            chars: typeof parsed['chars'] === 'number' ? parsed['chars'] : 0,
            costYuan: typeof parsed['costYuan'] === 'number' ? parsed['costYuan'] : 0,
            providers,
            byDay,
            updatedAt: typeof parsed['updatedAt'] === 'string' ? parsed['updatedAt'] : '',
        };
    }
    catch {
        return empty;
    }
}
/** 计费字符数：汉字算 2 个（DeepSeek）或 1 个（豆包/其他）。 */
export function billingChars(text, rule) {
    let total = 0;
    for (const ch of text) {
        total += rule.hanCountsAsTwo && /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(ch) ? 2 : 1;
    }
    return total;
}
/** 写一份账本；记账失败不影响朗读。 */
function writeUsage(usage) {
    try {
        mkdirSync(dirname(usageFile()), { recursive: true });
        writeFileSync(usageFile(), `${JSON.stringify(usage, null, 2)}\n`, 'utf8');
    }
    catch {
        // 记账失败不影响朗读
    }
}
const roundYuan = (value) => Math.round(value * 1e6) / 1e6;
/** 记一次朗读；`rules` 来自当前配置（单价可在设置卡里改）。 */
export function recordUsage(text, provider, rules = DEFAULT_BILLING_RULES) {
    if (typeof text !== 'string' || text === '' || typeof provider !== 'string' || provider === '') {
        return undefined;
    }
    const rule = rules[provider];
    const chars = rule === undefined ? text.length : billingChars(text, rule);
    if (chars === 0)
        return undefined;
    const price = rule === undefined ? 0 : rule.pricePer10kChars / 10_000;
    const cost = chars * price;
    const usage = readUsage();
    const day = new Date().toISOString().slice(0, 10);
    usage.calls += 1;
    usage.chars += chars;
    usage.costYuan = roundYuan(usage.costYuan + cost);
    const bucket = usage.providers[provider] ?? emptyBucket();
    bucket.calls += 1;
    bucket.chars += chars;
    bucket.costYuan = roundYuan(bucket.costYuan + cost);
    usage.providers[provider] = bucket;
    const today = usage.byDay[day] ?? { calls: 0, chars: 0, costYuan: 0, providers: {} };
    today.calls += 1;
    today.chars += chars;
    today.costYuan = roundYuan(today.costYuan + cost);
    const dayBucket = today.providers[provider] ?? emptyBucket();
    dayBucket.calls += 1;
    dayBucket.chars += chars;
    dayBucket.costYuan = roundYuan(dayBucket.costYuan + cost);
    today.providers[provider] = dayBucket;
    usage.byDay[day] = today;
    usage.updatedAt = new Date().toISOString();
    writeUsage(usage);
    return usage;
}
// ------------------------------------------------------------ pet voice sync
/** 桌宠（dsh-pet）的用户级配置文件。 */
function petConfigFile() {
    const home = process.env['DSH_HOME'] !== undefined && process.env['DSH_HOME'] !== ''
        ? process.env['DSH_HOME']
        : join(homedir(), '.dsh');
    return join(home, 'dsh-pet', 'main-config.jsonc');
}
/**
 * 把音色写进桌宠配置（只替换 `voiceName` 一行，其余原样保留）。
 *
 * 桌宠只播 Edge 音色，所以调用方要先确认 provider 是 `edge`。
 */
export function syncPetVoice(voice, follow) {
    if (!follow)
        return { ok: true, applied: false, reason: 'followVoice 已关闭' };
    if (typeof voice !== 'string' || voice.trim() === '') {
        return { ok: false, applied: false, reason: '当前没有可用的音色' };
    }
    const file = petConfigFile();
    let text;
    try {
        text = readFileSync(file, 'utf8');
    }
    catch {
        return { ok: false, applied: false, reason: '找不到桌宠配置（dsh-pet/main-config.jsonc）' };
    }
    const pattern = /("voiceName"\s*:\s*)"(?:[^"\\]|\\.)*"/;
    if (!pattern.test(text)) {
        return { ok: false, applied: false, reason: '桌宠配置里没有 voiceName 字段' };
    }
    try {
        writeFileSync(file, text.replace(pattern, `$1${JSON.stringify(voice)}`), 'utf8');
    }
    catch {
        return { ok: false, applied: false, reason: '写入桌宠配置失败' };
    }
    return { ok: true, applied: true, voice };
}
/**
 * Build the RPC handler the host registers on {@link REMOTE_CHANNEL}.
 *
 * The handler never throws: every failure becomes an `RpcFailure` so the
 * browser half can branch on stable codes.
 */
export function createRpcHandler(options) {
    const service = options.service;
    const settings = options.settings;
    const streamBaseUrl = options.streamBaseUrl;
    const configState = async () => {
        const config = service.snapshot();
        if (settings === undefined)
            return { config, writable: false };
        try {
            const rows = await settings.describe({ redactSecrets: true });
            const row = rows.find((entry) => entry.ns === CONFIG_NAMESPACE);
            if (row === undefined)
                return { config, writable: false };
            return {
                config,
                revision: row.revision,
                writable: row.writable !== false,
                autoGenerate: row.autoGenerate,
            };
        }
        catch {
            return { config, writable: false };
        }
    };
    const handlers = {
        // ------------------------------------------------------------- status
        status: async () => {
            const [status, keys, state] = await Promise.all([
                service.status(),
                service.credentialCandidates(),
                configState(),
            ]);
            return {
                status,
                output: service.outputDirectoryForCard(),
                keys,
                config: state.config,
                revision: state.revision,
                writable: state.writable,
                providers: [...service.providerCapabilities().keys()],
            };
        },
        'config/get': async () => configState(),
        'config/mutate': async (payload) => {
            if (settings === undefined) {
                throw new TtsError('config', 'this deployment does not expose the settings service; edit cordis.patch.yml instead');
            }
            const record = payload;
            const operations = record?.operations;
            if (!Array.isArray(operations) || operations.length === 0) {
                throw new TtsError('validation', 'config/mutate requires a non-empty "operations" array');
            }
            try {
                await settings.mutate(CONFIG_NAMESPACE, operations, record?.expectedRevision);
            }
            catch (error) {
                const text = error instanceof Error ? error.message : String(error);
                if (!/overridden at patch|command-line overlay/i.test(text))
                    throw error;
                // 配置被 patch 层覆盖 → settings 只读。至少把 provider/音色指针写进
                // shared-control.json，snapshot() 每次操作都会覆盖这两个字段，UI 立刻生效。
            }
            const shared = {};
            let sharedTouched = false;
            for (const operation of operations) {
                const path = operation.path[0] ?? '';
                if (!SHARED_CONTROL_PATHS.has(path))
                    continue;
                sharedTouched = true;
                if (path === 'provider') {
                    if (operation.op === 'set' && typeof operation.value === 'string')
                        shared.provider = operation.value;
                    continue;
                }
                const value = operation.op === 'set' && typeof operation.value === 'string' ? operation.value : '';
                if (path === 'activeProfileId')
                    shared.activeProfileId = value;
                if (path === 'presetVoiceId')
                    shared.presetVoiceId = value;
                if (path === 'customVoiceId')
                    shared.customVoiceId = value;
            }
            if (sharedTouched)
                await service.publishSharedControl?.(shared);
            // 桌宠音色跟随：只要这次改动动了 provider/音色，就把音色同步给桌宠。
            let nextProvider;
            let nextVoice;
            for (const operation of operations) {
                if (operation.op !== 'set')
                    continue;
                const key = operation.path[0] ?? '';
                if (key === 'provider' && typeof operation.value === 'string')
                    nextProvider = operation.value;
                if (key === 'presetVoiceId' && typeof operation.value === 'string') {
                    nextVoice = operation.value;
                }
            }
            if (nextProvider !== undefined || nextVoice !== undefined) {
                const snap = service.snapshot();
                const provider = nextProvider ?? snap.provider;
                if (provider === 'edge' && snap.pet?.followVoice !== false) {
                    syncPetVoice(nextVoice ?? snap.presetVoiceId, true);
                }
            }
            return { ok: true };
        },
        // ------------------------------------------------------------ profiles
        'profiles/list': async () => service.listProfiles(),
        'profiles/save': async (payload) => {
            const record = payload;
            const profile = record?.profile;
            if (profile === undefined || typeof profile !== 'object') {
                throw new TtsError('validation', 'profiles/save requires a "profile" object');
            }
            return service.saveProfile(profile);
        },
        'profiles/delete': async (payload) => {
            const result = await service.deleteProfile(requireString(payload, 'id'));
            const active = await service.voices.active();
            await service.publishSharedControl?.({ activeProfileId: active?.id ?? null });
            return result;
        },
        'profiles/activate': async (payload) => {
            const result = await service.activateProfile(optionalString(payload, 'id') ?? null);
            await service.publishSharedControl?.({ activeProfileId: result.activeProfileId });
            return result;
        },
        /**
         * Activate a profile and, when it is bound to a provider, atomically switch
         * the provider plus its saved (non-secret) routing settings. Old profiles
         * without a provider are inferred only when exactly one provider matches;
         * otherwise we keep the current provider and just move the activation
         * pointer.
         */
        'profiles/use': async (payload) => {
            const id = requireString(payload, 'id');
            const profiles = await service.listProfiles();
            const profile = profiles.find((entry) => entry.id === id);
            if (profile === undefined) {
                throw new TtsError('validation', `voice profile not found: ${id}`);
            }
            const catalog = await service.listVoices();
            const boundProvider = profile.provider?.trim();
            const inferredProvider = boundProvider === undefined || boundProvider === ''
                ? inferProfileProvider(profile, catalog)
                : undefined;
            const providerId = boundProvider !== undefined && boundProvider !== ''
                ? boundProvider
                : inferredProvider;
            // Persist an unambiguous inference once, so the profile shows its
            // provider and later activations do not have to infer again.
            const rememberInference = async () => {
                if (inferredProvider === undefined)
                    return;
                await service.saveProfile({
                    id: profile.id,
                    name: profile.name,
                    kind: profile.kind,
                    provider: inferredProvider,
                    providerSettings: profile.providerSettings,
                    description: profile.description,
                    tags: profile.tags === undefined ? undefined : [...profile.tags],
                    presetVoiceId: profile.presetVoiceId,
                    sampleFile: profile.sampleFile,
                    sampleBytes: profile.sampleBytes,
                    sampleMime: profile.sampleMime,
                    designDescription: profile.designDescription,
                    designCandidates: profile.designCandidates === undefined ? undefined : [...profile.designCandidates],
                    styleInstruction: profile.styleInstruction,
                });
            };
            if (providerId === undefined) {
                const activated = await service.activateProfile(id);
                await service.publishSharedControl?.({ activeProfileId: activated.activeProfileId });
                return { activeProfileId: activated.activeProfileId, provider: null, switched: false };
            }
            const status = await service.status();
            const providerStatus = status.providers[providerId];
            if (providerStatus === undefined ||
                providerStatus.available === false ||
                providerStatus.selectable === false) {
                throw new TtsError('config', `profile "${profile.name}" is bound to provider "${providerId}", but that provider is not available or selectable`);
            }
            const catalogProvider = catalog.providers.find((entry) => entry.id === providerId);
            if (profile.kind === 'clone' && catalogProvider?.capabilities.voiceClone !== true) {
                throw new TtsError('config', `provider "${providerId}" cannot synthesise this clone profile`);
            }
            if (profile.kind === 'design' && catalogProvider?.capabilities.voiceDesign !== true) {
                throw new TtsError('config', `provider "${providerId}" cannot edit this design profile`);
            }
            if (settings === undefined) {
                if (service.snapshot().provider !== providerId) {
                    throw new TtsError('config', 'provider switching requires the settings service; activate the profile after configuring the provider manually');
                }
                const activated = await service.activateProfile(id);
                await service.publishSharedControl?.({ activeProfileId: activated.activeProfileId });
                await rememberInference();
                return {
                    activeProfileId: activated.activeProfileId,
                    provider: providerId,
                    switched: false,
                };
            }
            const state = await configState();
            const providerSettings = profile.providerSettings ?? {};
            const sameProvider = state.config.provider === providerId;
            // Old profiles predate providerSettings. If they already use this
            // provider, keep the user's current key ref/BaseURL/key type instead of
            // resetting them to provider defaults; when switching providers, reset
            // to that provider's defaults.
            const operations = [
                { op: 'set', path: ['provider'], value: providerId },
                { op: 'set', path: ['activeProfileId'], value: id },
                {
                    op: 'set',
                    path: ['presetVoiceId'],
                    value: profile.presetVoiceId ?? '',
                },
                { op: 'set', path: ['customVoiceId'], value: '' },
                {
                    op: 'set',
                    path: ['apiKeyEnv'],
                    value: providerSettings.apiKeyEnv ?? (sameProvider ? state.config.apiKeyEnv : ''),
                },
                {
                    op: 'set',
                    path: ['baseURLOverride'],
                    value: providerSettings.baseURLOverride ??
                        (sameProvider ? state.config.baseURLOverride : ''),
                },
                {
                    op: 'set',
                    path: ['keyType'],
                    value: providerSettings.keyType ?? (sameProvider ? state.config.keyType : 'auto'),
                },
            ];
            await settings.mutate(CONFIG_NAMESPACE, operations, state.revision);
            const activated = await service.activateProfile(id);
            await service.publishSharedControl?.({
                provider: providerId,
                activeProfileId: activated.activeProfileId,
                presetVoiceId: profile.presetVoiceId ?? '',
                customVoiceId: '',
            });
            await rememberInference();
            return {
                activeProfileId: activated.activeProfileId,
                provider: providerId,
                switched: state.config.provider !== providerId,
                inferred: inferredProvider !== undefined,
            };
        },
        'profiles/duplicate': async (payload) => service.duplicateProfile(requireString(payload, 'id'), optionalString(payload, 'name')),
        // ------------------------------------------------------------- samples
        'samples/upload': async (payload) => {
            const record = payload;
            const base64 = typeof record?.base64 === 'string' ? record.base64 : '';
            if (base64 === '')
                throw new TtsError('validation', 'samples/upload requires "base64"');
            const filename = typeof record?.filename === 'string' ? record.filename : '';
            const extension = filename.toLowerCase().endsWith('.mp3') ? 'mp3' : 'wav';
            const mime = typeof record?.mime === 'string' && record.mime !== ''
                ? record.mime
                : extension === 'mp3'
                    ? 'audio/mpeg'
                    : 'audio/wav';
            const data = Buffer.from(base64, 'base64');
            return service.uploadSample(data, mime, extension);
        },
        // -------------------------------------------------------------- design
        // Listing saved candidates is a distinct operation from generating new
        // ones: generation needs a description (and may hit the network), while the
        // card's initial refresh only wants the candidates already on disk.
        'design/list': async () => service.listCandidates(),
        'design/candidates': async (payload, signal) => {
            const record = payload;
            return service.designCandidates({
                signal,
                description: record?.description,
                count: record?.count,
                sampleText: record?.sampleText,
            });
        },
        'design/adopt': async (payload) => {
            const record = payload;
            const binding = typeof record?.provider === 'string' || record?.providerSettings !== undefined
                ? {
                    provider: typeof record?.provider === 'string' ? record.provider : undefined,
                    providerSettings: record?.providerSettings !== null &&
                        typeof record?.providerSettings === 'object'
                        ? record.providerSettings
                        : undefined,
                }
                : undefined;
            return service.adoptCandidate(requireString(payload, 'candidateId'), requireString(payload, 'name'), 
            // Fall back to the configured design description: an older client (or a
            // card whose draft was reset) may not resend it, but the adopted profile
            // must still keep the design prompt as its style instruction.
            optionalString(payload, 'description') ?? service.snapshot().designDescription, binding);
        },
        'design/discard': async (payload) => {
            const record = payload;
            const ids = Array.isArray(record?.ids)
                ? record.ids.filter((id) => typeof id === 'string')
                : undefined;
            const removed = await service.discardCandidates(ids);
            return { removed };
        },
        // ------------------------------------------------------------- preview
        preview: async (payload, signal) => {
            const text = optionalString(payload, 'text');
            const voice = optionalString(payload, 'voice');
            const result = await service.preview({ text, voice, signal });
            // 试听也花钱：按引擎记账（没定价的引擎记 0 元，但次数和字符照记）。
            recordUsage(typeof text === 'string' ? text : '', result.provider, service.snapshot().billing?.rules ?? DEFAULT_BILLING_RULES);
            return result;
        },
        // ------------------------------------------------------- usage ledger
        'usage/read': async () => {
            const usage = readUsage();
            const rules = service.snapshot().billing?.rules ?? DEFAULT_BILLING_RULES;
            const today = usage.byDay[new Date().toISOString().slice(0, 10)] ?? {
                calls: 0,
                chars: 0,
                costYuan: 0,
                providers: {},
            };
            // 每家的账分开列：金额大的排前面，没定价的引擎也列出来（金额 0 不等于免费）。
            const describe = (rows) => Object.entries(rows)
                .map(([id, row]) => {
                const rule = rules[id];
                return {
                    id,
                    label: rule?.label !== undefined && rule.label !== '' ? rule.label : id,
                    priced: rule !== undefined,
                    free: rule?.free === true,
                    calls: row.calls ?? 0,
                    chars: row.chars ?? 0,
                    costYuan: row.costYuan ?? 0,
                };
            })
                .sort((left, right) => right.costYuan - left.costYuan);
            return {
                ...usage,
                today,
                byProvider: describe(usage.providers),
                todayByProvider: describe(today.providers),
                prices: Object.fromEntries(Object.entries(rules).map(([id, rule]) => [id, rule.pricePer10kChars])),
            };
        },
        'usage/reset': async () => {
            const empty = { ...emptyUsage(), updatedAt: new Date().toISOString() };
            writeUsage(empty);
            return empty;
        },
        // ------------------------------------------------------- cache cleanup
        'cache/clear': async () => service.clearCache(),
        'audio/read': async (payload) => {
            const kind = requireString(payload, 'kind');
            const file = requireString(payload, 'file');
            if (kind === 'preview') {
                const { data, mime } = await service.readPreview(file);
                return { mime, bytes: data.byteLength, base64: Buffer.from(data).toString('base64') };
            }
            if (kind === 'sample') {
                const { data, mime } = await service.readSample(file);
                return { mime, bytes: data.byteLength, base64: Buffer.from(data).toString('base64') };
            }
            if (kind === 'design') {
                const { data, mime } = await service.readDesign(file);
                return { mime, bytes: data.byteLength, base64: Buffer.from(data).toString('base64') };
            }
            throw new TtsError('validation', `unknown audio kind "${kind}"`);
        },
        // --------------------------------------------------------- credentials
        'credentials/candidates': async () => service.credentialCandidates(),
        'credentials/set': async (payload) => {
            const ref = requireString(payload, 'ref');
            const record = payload;
            const value = typeof record?.value === 'string' ? record.value : '';
            if (value.trim() === '')
                throw new TtsError('validation', 'credentials/set requires "value"');
            const info = await service.setKey(ref, value);
            return { configured: info.configured, keyType: info.keyType, ref: info.ref };
        },
        // Ownership decides, not the client's mode: a credential this plugin wrote
        // may be cleared; a shared DSH credential never is (the service refuses).
        'credentials/clear': async (payload) => {
            const ref = requireString(payload, 'ref');
            const info = await service.clearKey(ref);
            return { configured: info.configured, ref: info.ref, keyType: info.keyType };
        },
        'credentials/test': async (payload, signal) => service.testConnection({
            provider: optionalString(payload, 'provider'),
            signal,
        }),
        // ------------------------------------------------------------- backup
        'backup/export': async () => service.exportBackup(),
        'backup/list': async () => service.listBackups(),
        'backup/import': async (payload) => {
            const record = payload;
            return service.importBackup({
                mode: record?.mode === 'replace' ? 'replace' : 'merge',
                base64: typeof record?.base64 === 'string' ? record.base64 : undefined,
                path: typeof record?.path === 'string' ? record.path : undefined,
            });
        },
        // ------------------------------------------------------- pet voice sync
        /** 把当前音色同步给桌宠（只支持 Edge 音色）。 */
        'pet/voice-sync': async () => {
            const snap = service.snapshot();
            const follow = snap.pet?.followVoice !== false;
            if (snap.provider !== 'edge') {
                return {
                    ok: true,
                    applied: false,
                    reason: `当前引擎是 ${snap.provider}，桌宠只播 Edge 音色`,
                };
            }
            return syncPetVoice(snap.presetVoiceId, follow);
        },
        // ---------------------------------------------------------- read aloud
        /** 流式播放端点：返回 host 中转 URL（不含密钥）。 */
        'stream/config': async () => {
            if (typeof streamBaseUrl !== 'function')
                return { url: '', voice: '' };
            const snap = service.snapshot();
            const providers = snap.providers ?? {};
            return {
                url: streamBaseUrl(),
                voice: providers['deepseek']?.voice ?? 'stella',
            };
        },
        'read-aloud/config': async () => {
            const snap = service.snapshot();
            return {
                auto: snap.readAloud.auto,
                skipCode: snap.readAloud.skipCode,
                segmentChars: snap.readAloud.segmentChars,
                rate: snap.readAloud.rate,
            };
        },
        'read-aloud/set-auto': async (payload) => {
            const record = payload;
            const value = record?.value === true;
            let persisted = false;
            // 1) 写 settings（持久化）。失败不致命，下一步用内存兜底。
            if (settings !== undefined) {
                try {
                    const rows = await settings.describe({ redactSecrets: true });
                    const row = rows.find((entry) => entry.ns === CONFIG_NAMESPACE);
                    if (row !== undefined) {
                        await settings.mutate(CONFIG_NAMESPACE, [{ op: 'set', path: ['readAloud', 'auto'], value }], row.revision);
                        persisted = true;
                    }
                }
                catch {
                    // 忽略：内存兜底
                }
            }
            // 2) 内存 live 引用同步更新，保证 snapshot() 立即返回新值
            //    （否则开关关了，自动朗读判定读到的还是旧的 true）。
            const live = service.options?.config;
            if (live?.readAloud !== undefined) {
                try {
                    live.readAloud.auto = value;
                }
                catch {
                    // ignore
                }
            }
            if (persisted)
                return { auto: value };
            if (live?.readAloud !== undefined)
                return { auto: live.readAloud.auto === true };
            throw new TtsError('config', 'failed to persist auto-read');
        },
        'read-aloud/prepare': async (payload) => {
            const sessionId = requireString(payload, 'sessionId');
            const messageId = requireString(payload, 'messageId');
            const session = options.sessions?.get(sessionId);
            if (session === undefined)
                return null;
            const message = readAssistantMessage(session.snapshotEvents(), messageId);
            if (message === null)
                return null;
            const snap = service.snapshot();
            // 分段长度按引擎调：DeepSeek 合成慢，短段首响快；Edge/SAPI 免费，长段省请求。
            const maxChars = segmentBudgetFor(snap.provider, snap.readAloud.segmentChars, snap.limits.maxChars);
            const cleanText = sanitizeForSpeech(message.text, { skipCode: snap.readAloud.skipCode });
            const segments = prepareSpeechSegments(message.text, {
                skipCode: snap.readAloud.skipCode,
                maxChars,
            });
            // 首响优化：把第一段切到「累计 >= 30 字的第一个句末」。这样首段音频约 4 秒，
            // 既能让第一声尽快出来，又够长——下一段合成期间不会断音。
            if (segments.length > 1) {
                const first = segments[0];
                if (first !== undefined && first.length > 55) {
                    let cut = -1;
                    for (let i = 0; i < first.length; i += 1) {
                        if (i + 1 >= 30 && /[。！？!?\n]/.test(first[i] ?? '')) {
                            cut = i;
                            break;
                        }
                    }
                    if (cut >= 0 && cut < first.length - 10) {
                        const head = first.slice(0, cut + 1).trim();
                        const tail = first.slice(cut + 1).trim();
                        if (head !== '' && tail !== '')
                            segments.splice(0, 1, head, tail);
                    }
                }
            }
            if (segments.length === 0)
                return null;
            return {
                messageId,
                segments,
                provider: snap.provider,
                text: cleanText,
                time: message.time,
                seq: message.seq,
                final: message.final,
                rate: snap.readAloud.rate,
            };
        },
        // 流式朗读：浏览器按 cursor 轮询，拿到「已经说完的句子」就去合成播放，
        // 不用等整条回复落定。流式文本只来自 host 侧的正文增量（不含思考）。
        'read-aloud/stream': async (payload) => {
            const sessionId = requireString(payload, 'sessionId');
            const record = payload;
            const rawCursor = record?.cursor;
            const cursor = typeof rawCursor === 'number' && Number.isFinite(rawCursor)
                ? Math.max(0, Math.floor(rawCursor))
                : 0;
            const reader = options.streamReader;
            if (reader === undefined) {
                return { active: false, done: true, attemptId: '', segments: [], cursor };
            }
            return reader.read(sessionId, cursor);
        },
        // ------------------------------------------------------------- misc
        'providers/list': async () => {
            const catalog = await service.listVoices();
            return catalog.providers;
        },
        /** Edge 全量音色（在线拉取 300+，6 小时缓存，失败退回内置表）。 */
        'edge/voices': async (payload) => {
            const record = payload;
            const locale = typeof record?.locale === 'string' && record.locale !== '' ? record.locale : 'zh';
            const voices = await fetchEdgeVoices(locale);
            return { voices };
        },
    };
    const logger = options.logger;
    return async (endpoint, payload, signal) => {
        const handler = handlers[endpoint];
        if (handler === undefined) {
            return {
                ok: false,
                error: {
                    code: REMOTE_CODES.notFound,
                    message: `unknown endpoint "${endpoint}"`,
                    details: { endpoint },
                },
            };
        }
        try {
            const value = await handler(payload, signal);
            return { ok: true, value };
        }
        catch (error) {
            const failure = toFailure(error);
            logger?.debug?.('[whale-tts] rpc %s failed: %s', endpoint, failure.error.code);
            return failure;
        }
    };
}
