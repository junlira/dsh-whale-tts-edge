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
/** Mark a schema node editable without remounting the plugin. */
function volatileSchema(schema) {
    const node = schema;
    if (typeof node.volatile === 'function')
        return node.volatile();
    if (typeof node.extra === 'function')
        return node.extra('volatile', true);
    return schema;
}
/** Shared provider block schema; adapter-specific defaults live in the registry. */
const ProviderSchema = z.object({
    enabled: z.boolean().default(true),
    baseURL: z.string().default(''),
    resourceId: z.string().default(''),
    apiKeyEnv: z.string().role('credential-ref').default(''),
    model: z.string().default(''),
    designModel: z.string().default(''),
    cloneModel: z.string().default(''),
    voice: z.string().default(''),
    format: z.union([z.const('wav'), z.const('mp3')]).default('wav'),
    /** Edge 语音输出格式（edge-tts 的 outputFormat 参数）。 */
    outputFormat: z.string().default(''),
    timeoutMs: z.number().min(1).max(600_000).step(1).default(30_000),
    retry: z.number().min(0).max(5).step(1).default(1),
    style: z.string().default(''),
    filterMarkdown: z.boolean().default(true),
    designOptimizeText: z.boolean().default(true),
    headers: z.dict(z.string()).default({}),
    voiceName: z.string().default(''),
    scriptPath: z.string().default(''),
    rate: z.number().min(-10).max(10).step(1).default(0),
});
/** 计费规则块（可在设置卡里改，不用改代码）。 */
const BillingRuleSchema = z.object({
    pricePer10kChars: z.number().min(0).max(10_000).step(0.01).default(0),
    hanCountsAsTwo: z.boolean().default(false),
    free: z.boolean().default(false),
    label: z.string().default(''),
});
/** Default provider blocks. Users restate the whole `providers` dict to change one. */
export const DEFAULT_PROVIDERS = {
    'openai-compatible': {
        enabled: false,
        baseURL: 'https://api.openai.com/v1',
        apiKeyEnv: 'OPENAI_API_KEY',
        model: 'gpt-4o-mini-tts',
        designModel: '',
        cloneModel: '',
        voice: 'alloy',
        format: 'mp3',
        timeoutMs: 30_000,
        retry: 1,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    mimo: {
        enabled: true,
        baseURL: 'https://api.xiaomimimo.com/v1',
        apiKeyEnv: 'MIMO_API_KEY',
        model: 'mimo-v2.5-tts',
        designModel: 'mimo-v2.5-tts-voicedesign',
        cloneModel: 'mimo-v2.5-tts-voiceclone',
        voice: '苏打',
        format: 'wav',
        timeoutMs: 30_000,
        retry: 1,
        style: '',
        designOptimizeText: true,
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    minimax: {
        enabled: true,
        baseURL: 'https://api.minimax.cn/v1',
        apiKeyEnv: 'MINIMAX_API_KEY',
        model: 'speech-2.8-turbo',
        designModel: '',
        cloneModel: '',
        voice: 'male-qn-jingying',
        format: 'mp3',
        timeoutMs: 30_000,
        retry: 1,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    siliconflow: {
        enabled: true,
        baseURL: 'https://api.siliconflow.cn/v1',
        apiKeyEnv: 'SILICONFLOW_API_KEY',
        model: 'FunAudioLLM/CosyVoice2-0.5B',
        designModel: '',
        cloneModel: '',
        voice: 'FunAudioLLM/CosyVoice2-0.5B:alex',
        format: 'mp3',
        timeoutMs: 30_000,
        retry: 1,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    'qwen-local': {
        enabled: true,
        baseURL: 'http://127.0.0.1:8000/v1',
        apiKeyEnv: '',
        model: 'Qwen/Qwen3-TTS-12Hz-0.6B',
        designModel: '',
        cloneModel: '',
        voice: 'Cherry',
        format: 'wav',
        timeoutMs: 120_000,
        retry: 1,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    qwen: {
        enabled: true,
        baseURL: 'https://dashscope.aliyuncs.com/api/v1',
        apiKeyEnv: 'DASHSCOPE_API_KEY',
        model: 'qwen3-tts-flash',
        designModel: '',
        cloneModel: '',
        voice: 'Cherry',
        format: 'wav',
        timeoutMs: 60_000,
        retry: 1,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    doubao: {
        enabled: true,
        baseURL: 'https://openspeech.bytedance.com/api/v3',
        resourceId: 'seed-tts-2.0',
        apiKeyEnv: 'DOUBAO_API_KEY',
        model: '',
        designModel: '',
        cloneModel: '',
        voice: 'zh_female_vv_uranus_bigtts',
        format: 'mp3',
        timeoutMs: 120_000,
        retry: 1,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    deepseek: {
        enabled: true,
        baseURL: 'https://api.deepseek.com',
        apiKeyEnv: 'DEEPSEEK_API_KEY',
        model: '',
        designModel: '',
        cloneModel: '',
        voice: 'stella',
        format: 'wav',
        timeoutMs: 120_000,
        retry: 1,
        style: '',
        filterMarkdown: true,
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    sapi: {
        enabled: true,
        baseURL: '',
        apiKeyEnv: '',
        model: '',
        voice: '',
        format: 'wav',
        timeoutMs: 60_000,
        retry: 0,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
    edge: {
        enabled: true,
        baseURL: '',
        apiKeyEnv: '',
        model: '',
        voice: 'zh-CN-XiaoxiaoNeural',
        format: 'mp3',
        outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
        timeoutMs: 90_000,
        retry: 0,
        style: '',
        headers: {},
        voiceName: '',
        scriptPath: '',
        rate: 0,
    },
};
/**
 * 默认单价表（2026-11-21 用户提供的官方定价页）。
 *
 * DeepSeek TTS：1.5 元/万计费字符（5 折价，刊例 3 元/万），汉字算 2 个。
 * 豆包/火山：字数包 10 万字 28 元 → 2.8 元/万字符（资源包价；按量价 4.5 可自行改）。
 * MiniMax：speech-2.8-turbo 2.0 元/万字符，speech-2.8-hd 3.5 元/万字符（默认 turbo）。
 * 通义千问：qwen-audio-3.1-tts-plus 1.4 元/万字符。
 * Edge / Windows SAPI / 本地 Qwen：免费。
 *
 * 这张表可以在设置卡里改，不用改代码。
 */
export const DEFAULT_BILLING_RULES = {
    deepseek: { pricePer10kChars: 1.5, hanCountsAsTwo: true, free: false, label: 'DeepSeek TTS' },
    doubao: { pricePer10kChars: 2.8, hanCountsAsTwo: false, free: false, label: '豆包/火山' },
    minimax: { pricePer10kChars: 2.0, hanCountsAsTwo: false, free: false, label: 'MiniMax' },
    qwen: { pricePer10kChars: 1.4, hanCountsAsTwo: false, free: false, label: '通义千问' },
    'qwen-local': { pricePer10kChars: 0, hanCountsAsTwo: false, free: true, label: '本地 Qwen' },
    edge: { pricePer10kChars: 0, hanCountsAsTwo: false, free: true, label: 'Edge 免费' },
    sapi: { pricePer10kChars: 0, hanCountsAsTwo: false, free: true, label: 'Windows 本地' },
};
/** Plugin configuration schema. */
export const Config = z.object({
    provider: volatileSchema(z.string().default('mimo')),
    fallback: volatileSchema(z.array(z.string()).default(['sapi'])),
    providers: z.dict(ProviderSchema).default(DEFAULT_PROVIDERS),
    output: z.object({
        dir: volatileSchema(z.string().default('${DSH_HOME}/whale-tts')),
        filename: volatileSchema(z.string().default('tts-{timestamp}-{rand}')),
        format: volatileSchema(z.union([z.const('auto'), z.const('wav'), z.const('mp3')]).default('auto')),
        overwrite: volatileSchema(z.boolean().default(false)),
    }),
    cache: z.object({
        enabled: volatileSchema(z.boolean().default(true)),
        dir: volatileSchema(z.string().default('${DSH_HOME}/whale-tts/.cache')),
        maxAgeDays: volatileSchema(z.number().min(1).max(3650).step(1).default(30)),
    }),
    limits: z.object({
        maxChars: volatileSchema(z.number().min(1).max(100_000).step(1).default(2000)),
    }),
    readAloud: z.object({
        auto: volatileSchema(z.boolean().default(false)),
        skipCode: volatileSchema(z.boolean().default(true)),
        segmentChars: volatileSchema(z.number().min(200).max(1800).step(100).default(600)),
        rate: volatileSchema(z.number().min(0.75).max(1.5).step(0.25).default(1)),
    }),
    billing: z.object({
        rules: z.dict(BillingRuleSchema).default(DEFAULT_BILLING_RULES),
    }),
    voiceTuning: z.object({
        rate: volatileSchema(z.number().min(-50).max(50).step(5).default(0)),
        pitch: volatileSchema(z.number().min(-50).max(50).step(5).default(0)),
        volume: volatileSchema(z.number().min(-50).max(50).step(5).default(0)),
    }),
    pet: z.object({
        followVoice: volatileSchema(z.boolean().default(true)),
    }),
    log: z.object({
        text: volatileSchema(z.boolean().default(false)),
    }),
    /** Share provider + voice pointer across DSH profiles (default on). */
    sharedControl: z.object({
        enabled: volatileSchema(z.boolean().default(true)),
    }),
    activeProfileId: volatileSchema(z.string().default('')),
    studioMode: volatileSchema(z.union([z.const('preset'), z.const('design'), z.const('clone')]).default('preset')),
    presetVoiceId: volatileSchema(z.string().default('苏打')),
    customVoiceId: volatileSchema(z.string().default('')),
    designDescription: volatileSchema(z.string().default('')),
    designCandidateCount: volatileSchema(z.number().min(2).max(5).step(1).default(3)),
    sampleText: volatileSchema(z.string().default('你好，我是魈。')),
    previewText: volatileSchema(z.string().default('你好，我是魈。')),
    apiKeyEnv: volatileSchema(z.string().default('')),
    keySource: volatileSchema(z.union([z.const('reuse'), z.const('manual')]).default('reuse')),
    baseURLOverride: volatileSchema(z.string().default('')),
    keyType: volatileSchema(z
        .union([
        z.const('auto'),
        z.const('pay-as-you-go'),
        z.const('token-plan'),
        z.const('token-plan-team'),
        z.const('custom'),
    ])
        .default('auto')),
});
/** Plain (unwrapped) view of one config value. */
function plain(value) {
    const maybe = value;
    return typeof maybe?.get === 'function' ? maybe.get() : value;
}
/** Wrap a possibly-volatile config into a plain object. */
export function snapshot(config) {
    return {
        provider: plain(config.provider),
        fallback: plain(config.fallback) ?? [],
        providers: config.providers ?? {},
        output: {
            dir: plain(config.output.dir),
            filename: plain(config.output.filename),
            format: plain(config.output.format),
            overwrite: plain(config.output.overwrite),
        },
        cache: {
            enabled: plain(config.cache.enabled),
            dir: plain(config.cache.dir),
            maxAgeDays: plain(config.cache.maxAgeDays),
        },
        limits: { maxChars: plain(config.limits.maxChars) },
        readAloud: {
            auto: plain(config.readAloud?.auto) ?? false,
            skipCode: plain(config.readAloud?.skipCode) ?? true,
            segmentChars: plain(config.readAloud?.segmentChars) ?? 600,
            rate: plain(config.readAloud?.rate) ?? 1,
        },
        log: { text: plain(config.log.text) },
        billing: {
            // 用户 patch 可能只写一家引擎的单价：用默认表兜底，缺的引擎不会变成「未定价」。
            rules: { ...DEFAULT_BILLING_RULES, ...(plain(config.billing?.rules) ?? {}) },
        },
        voiceTuning: {
            rate: plain(config.voiceTuning?.rate) ?? 0,
            pitch: plain(config.voiceTuning?.pitch) ?? 0,
            volume: plain(config.voiceTuning?.volume) ?? 0,
        },
        pet: { followVoice: plain(config.pet?.followVoice) ?? true },
        sharedControl: { enabled: plain(config.sharedControl?.enabled) ?? true },
        activeProfileId: plain(config.activeProfileId),
        studioMode: plain(config.studioMode),
        presetVoiceId: plain(config.presetVoiceId),
        customVoiceId: plain(config.customVoiceId),
        designDescription: plain(config.designDescription),
        designCandidateCount: plain(config.designCandidateCount),
        sampleText: plain(config.sampleText),
        previewText: plain(config.previewText),
        apiKeyEnv: plain(config.apiKeyEnv),
        keySource: plain(config.keySource),
        baseURLOverride: plain(config.baseURLOverride),
        keyType: plain(config.keyType),
    };
}
