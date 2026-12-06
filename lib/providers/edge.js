/**
 * `edge` provider adapter: Microsoft Edge 的免费在线语音（edge-tts 协议）。
 *
 * 不需要 key、不需要账号、不需要 Python —— 走 profile 里已装好的纯 JS 库
 * `@andresaya/edge-tts`（它会自己跟进微软的握手参数）。
 *
 * 这个库是**可选依赖**：即使没装（或版本不兼容），也只是这个 provider 报错，
 * 插件本体照常加载 —— 不能因为一个免费引擎把整个语音模块拖挂。
 */
import { validateAudio } from '../core/audio.js';
import { TtsError, redact } from '../types.js';
/** Provider id; also the `provider` field of every error it raises. */
const PROVIDER = 'edge';
const DEFAULTS = {
    voice: 'zh-CN-XiaoxiaoNeural',
    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
    timeoutMs: 90_000,
};
const MAX_TIMEOUT_MS = 600_000;
const FORMAT = 'mp3';
/**
 * 内置音色表（zh-CN 普通话 + 方言 + 港台）。
 *
 * 这只是「离线也知道的部分」，用来在设置卡没联网时也能下拉；
 * 完整 300+ 音色由 {@link fetchEdgeVoices} 在线拉取（见 `edge/voices` RPC）。
 */
const VOICES = [
    { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓', description: 'Edge 免费在线 · 女声，最自然' },
    { id: 'zh-CN-XiaoyiNeural', label: '晓伊', description: 'Edge 免费在线 · 女声，偏活泼' },
    { id: 'zh-CN-YunxiNeural', label: '云希', description: 'Edge 免费在线 · 男声，偏年轻' },
    { id: 'zh-CN-YunyangNeural', label: '云扬', description: 'Edge 免费在线 · 男声，偏播音' },
    { id: 'zh-CN-YunjianNeural', label: '云健', description: 'Edge 免费在线 · 男声，偏雄浑' },
    { id: 'zh-CN-YunxiaNeural', label: '云夏', description: 'Edge 免费在线 · 男声，少年感' },
    { id: 'zh-CN-liaoning-XiaobeiNeural', label: '晓北', description: 'Edge 免费在线 · 女声，东北话' },
    { id: 'zh-CN-shaanxi-XiaoniNeural', label: '晓妮', description: 'Edge 免费在线 · 女声，陕西话' },
    { id: 'zh-HK-HiuGaaiNeural', label: '曉佳', description: 'Edge 免费在线 · 粤语女声' },
    { id: 'zh-HK-HiuMaanNeural', label: '曉曼', description: 'Edge 免费在线 · 粤语女声' },
    { id: 'zh-HK-WanLungNeural', label: '雲龍', description: 'Edge 免费在线 · 粤语男声' },
    { id: 'zh-TW-HsiaoChenNeural', label: '曉臻', description: 'Edge 免费在线 · 台湾女声' },
    { id: 'zh-TW-HsiaoYuNeural', label: '曉雨', description: 'Edge 免费在线 · 台湾女声' },
    { id: 'zh-TW-YunJheNeural', label: '雲哲', description: 'Edge 免费在线 · 台湾男声' },
];
const CAPABILITIES = {
    speech: true,
    singing: false,
    formats: [FORMAT],
    voices: VOICES,
    requiresKey: false,
    voiceDesign: false,
    voiceClone: false,
    tuning: { rate: true, pitch: true, volume: true },
};
/** Cached constructor; `undefined` means "not resolved yet". */
let cachedConstructor;
/** First non-empty trimmed string. */
function firstNonEmpty(...values) {
    for (const value of values) {
        if (typeof value === 'string' && value.trim() !== '')
            return value.trim();
    }
    return undefined;
}
function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}
function timeoutFor(config) {
    const value = config.timeoutMs;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
        return DEFAULTS.timeoutMs;
    return Math.max(1, Math.min(Math.floor(value), MAX_TIMEOUT_MS));
}
/** 调音值是否真的要求改变（0 = 不传，避免覆盖 provider 默认）。 */
function hasTuning(value) {
    return typeof value === 'number' && Number.isFinite(value) && value !== 0;
}
/** 调音值夹到 -50..50 并取整。 */
function clampTuning(value) {
    return Math.max(-50, Math.min(50, Math.round(value)));
}
/** Resolve the optional dependency once, with a message that says how to fix it. */
async function loadEdgeTts() {
    if (cachedConstructor !== undefined)
        return cachedConstructor;
    let mod;
    try {
        // 用变量而不是字面量：这是可选依赖，只有 profile 里装了才存在，
        // 让 TypeScript 不去解析它（否则源码仓库没装依赖时连编译都过不了）。
        const moduleId = '@andresaya/edge-tts';
        mod = (await import(moduleId));
    }
    catch (error) {
        throw new TtsError('config', 'edge 引擎需要 @andresaya/edge-tts：在 profile 目录执行 pnpm add @andresaya/edge-tts', { provider: PROVIDER, retryable: false, cause: error });
    }
    const nested = mod?.['default'];
    const candidate = mod?.['EdgeTTS'] ?? nested?.['EdgeTTS'];
    if (typeof candidate !== 'function') {
        throw new TtsError('config', 'edge 引擎的 @andresaya/edge-tts 版本不兼容（缺少 EdgeTTS 导出）', { provider: PROVIDER, retryable: false });
    }
    cachedConstructor = candidate;
    return cachedConstructor;
}
/** Concatenate the chunk array the library collected into one Buffer. */
function joinChunks(chunks) {
    const parts = [];
    for (const chunk of Array.isArray(chunks) ? chunks : []) {
        if (chunk === null || chunk === undefined)
            continue;
        parts.push(Buffer.from(chunk));
    }
    return Buffer.concat(parts);
}
export const edgeAdapter = {
    id: PROVIDER,
    capabilities: CAPABILITIES,
    async synthesize(request, config, runtime) {
        if (request.signal.aborted) {
            throw new TtsError('aborted', 'synthesis aborted', { provider: PROVIDER });
        }
        const voice = firstNonEmpty(request.voice, config.voice, DEFAULTS.voice) ?? DEFAULTS.voice;
        const outputFormat = firstNonEmpty(config.outputFormat, DEFAULTS.outputFormat) ?? DEFAULTS.outputFormat;
        const timeoutMs = timeoutFor(config);
        const EdgeTTS = await loadEdgeTts();
        const tts = new EdgeTTS();
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error('timeout'));
        }, timeoutMs);
        const onAbort = () => controller.abort(new Error('aborted'));
        request.signal.addEventListener('abort', onAbort, { once: true });
        runtime.logger?.debug?.(`[whale-tts] edge synthesising (voice=${voice} format=${outputFormat})`);
        // 统一调音：Edge 原生就是 rate(%) / pitch(Hz) / volume(%)，直接透传。
        const tuningOptions = {};
        if (hasTuning(config.tuningRate))
            tuningOptions.rate = clampTuning(config.tuningRate);
        if (hasTuning(config.tuningPitch))
            tuningOptions.pitch = clampTuning(config.tuningPitch);
        if (hasTuning(config.tuningVolume))
            tuningOptions.volume = clampTuning(config.tuningVolume);
        try {
            await tts.synthesize(request.text, voice, {
                outputFormat,
                signal: controller.signal,
                ...tuningOptions,
            });
        }
        catch (error) {
            if (request.signal.aborted) {
                throw new TtsError('aborted', 'synthesis aborted', { provider: PROVIDER, cause: error });
            }
            if (timedOut) {
                throw new TtsError('timeout', `${PROVIDER} request timed out after ${timeoutMs}ms`, { provider: PROVIDER, retryable: true, cause: error });
            }
            const detail = redact(messageOf(error)).slice(0, 200);
            throw new TtsError('provider', `${PROVIDER} 合成失败：${detail}`, {
                provider: PROVIDER,
                retryable: true,
                cause: error,
            });
        }
        finally {
            clearTimeout(timer);
            request.signal.removeEventListener('abort', onAbort);
        }
        const buffer = joinChunks(tts.audio_stream);
        if (buffer.byteLength === 0) {
            throw new TtsError('provider', `${PROVIDER} 没有返回音频（可能是微软接口变动，可切回系统自带引擎）`, { provider: PROVIDER, retryable: true });
        }
        const validated = validateAudio(new Uint8Array(buffer), FORMAT, PROVIDER);
        return {
            data: new Uint8Array(buffer),
            format: validated,
            voice,
            meta: { bytes: buffer.byteLength, outputFormat },
        };
    },
};
let voiceCache = null;
const VOICE_CACHE_TTL = 6 * 60 * 60 * 1000;
/**
 * 在线拉取 Edge 的全量音色（300+ 条），按 locale 过滤。
 *
 * 结果缓存 6 小时；失败时退回内置的 {@link VOICES}，不让设置卡因此打不开。
 */
export async function fetchEdgeVoices(localePrefix = 'zh') {
    const now = Date.now();
    if (voiceCache !== null && now - voiceCache.at < VOICE_CACHE_TTL) {
        return voiceCache.rows.filter((row) => row.locale.startsWith(localePrefix));
    }
    try {
        const EdgeTTS = await loadEdgeTts();
        const tts = new EdgeTTS();
        if (typeof tts.getVoices !== 'function')
            throw new Error('getVoices 不可用');
        const raw = (await tts.getVoices());
        const rows = [];
        for (const item of Array.isArray(raw) ? raw : []) {
            const id = item.ShortName;
            if (typeof id !== 'string' || id === '')
                continue;
            rows.push({
                id,
                label: typeof item.FriendlyName === 'string' && item.FriendlyName !== '' ? item.FriendlyName : id,
                locale: typeof item.Locale === 'string' ? item.Locale : '',
                gender: typeof item.Gender === 'string' ? item.Gender : '',
            });
        }
        if (rows.length > 0) {
            voiceCache = { at: now, rows };
            return rows.filter((row) => row.locale.startsWith(localePrefix));
        }
    }
    catch {
        // 在线失败就用内置表兜底。
    }
    return VOICES.filter((row) => row.id.startsWith(localePrefix)).map((row) => ({
        id: row.id,
        label: row.label,
        locale: row.id.split('-').slice(0, 2).join('-'),
        gender: '',
    }));
}
