import { Config, snapshot } from './config.js';
import { TtsService } from './core/service.js';
import { AssistantStreamReader } from './core/stream-read.js';
import { createSynthesizeTool } from './tools/synthesize.js';
import { createListVoicesTool } from './tools/list-voices.js';
import { createStatusTool } from './tools/status.js';
import { REMOTE_CHANNEL, createRpcHandler, } from './remote/service.js';
/** Cordis plugin name (settings namespace is the loader entry id, `whale-tts`). */
export const name = 'whale-tts';
/**
 * Hard dependency: without `ctx.tools` the plugin has nothing to contribute.
 * `credentials`, `settings` and `connection` are optional and resolved lazily,
 * so the plugin still loads in a headless profile that has no Web connection.
 */
export const inject = ['tools'];
/** Re-exported so the profile patch and the settings form share one schema. */
export { Config };
/**
 * Late-bound session bridge: the web session store may mount after this plugin,
 * and a headless profile may not have it at all.
 */
function sessionsBridge(ctx) {
    const service = () => ctx.get('sessions');
    return {
        get(sessionId) {
            const current = service();
            return current === undefined ? undefined : current.get(sessionId);
        },
    };
}
/** Late-bound credential bridge: the service may appear after this plugin. */
function credentialBridge(ctx) {
    const service = () => ctx.get('credentials');
    return {
        async resolve(ref) {
            const current = service();
            return current === undefined ? undefined : current.resolve(ref);
        },
        async describe(ref) {
            const current = service();
            return current === undefined
                ? { configured: false, writable: false }
                : current.describe(ref);
        },
        async set(ref, value) {
            const current = service();
            if (current === undefined) {
                throw new Error('the credentials service is not available in this profile');
            }
            return current.set(ref, value);
        },
        async unset(ref) {
            const current = service();
            if (current === undefined)
                return;
            return current.unset(ref);
        },
    };
}
/**
 * Late-bound settings bridge for the settings-card config endpoints.
 *
 * The bridge is always returned (instead of checking `ctx.get('settings')` once
 * here): the settings service may mount after this plugin, and the card must
 * start working when it does. When it is still absent, `describe` reports no
 * rows (the card shows a read-only hint) and `mutate` fails with a clear message.
 */
function settingsBridge(ctx) {
    const read = () => ctx.get('settings');
    return {
        async describe(options) {
            const current = read();
            return current === undefined ? [] : current.describe(options);
        },
        async mutate(ns, operations, expectedRevision) {
            const current = read();
            if (current === undefined) {
                throw new Error('the DSH settings service is not available in this profile; edit cordis.patch.yml instead');
            }
            return current.mutate(ns, operations, expectedRevision);
        },
    };
}
/**
 * Seed one already-injected service as a direct property of a child context.
 *
 * Cordis's traceable service proxy evaluates service getters against a *shadow*
 * of the consumer context, so hand-written host code that reads
 * `owner.webServer` directly needs `webServer` visible where the service was
 * read. In-tree plugins seed the value the same way before calling
 * `connection.rpc.handle()`.
 *
 * @param child - the child context created by `ctx.inject`.
 * @param name - service name to seed.
 * @returns the child context, extended when the runtime supports it.
 */
function extendWithService(child, name) {
    const like = child;
    const value = typeof like.get === 'function' ? like.get(name) : undefined;
    if (value !== undefined && typeof like.extend === 'function') {
        return like.extend({ [name]: value });
    }
    return child;
}
/**
 * Mount the plugin.
 *
 * @param ctx - plugin context.
 * @param config - validated configuration (volatile fields are live references).
 */
export function apply(ctx, config) {
    const logger = ctx.logger('whale-tts');
    const service = new TtsService({
        config,
        logger,
        env: process.env,
        credentials: credentialBridge(ctx),
    });
    // Initialise once; tools await this promise so a corrupt state file surfaces
    // as a tool error instead of a silently broken plugin.
    const ready = service.init().catch((error) => {
        logger.error('[whale-tts] initialisation failed: %s', error.message);
        throw error;
    });
    const tools = ctx.tools;
    tools.register(createSynthesizeTool(service));
    tools.register(createListVoicesTool(service));
    tools.register(createStatusTool(service));
    // Dispose the service with the plugin fiber (works even when the RPC child
    // below never activates, e.g. in a headless profile without a web server).
    ctx.effect(() => () => service.dispose(), 'whale-tts: service lifecycle');
    // ------------------------------------------------------- 流式朗读累积
    // agent/assistant-stream 是 host 侧的正文增量（text-delta）。把它折成一句句
    // 已完成的话，浏览器按 cursor 拉走合成播放——这就是「边生成边念」的数据源。
    // 只收正文，思考（reasoning-delta）一律跳过。
    const streamReader = new AssistantStreamReader({
        maxChars: () => snapshot(config).readAloud.segmentChars,
    });
    const onAgentStream = (payload) => {
        if (payload === null || typeof payload !== 'object')
            return;
        const { agent, frame } = payload;
        const sessionId = agent?.session?.id;
        if (typeof sessionId !== 'string' || sessionId === '')
            return;
        if (frame === null || frame === undefined)
            return;
        const attemptId = typeof frame.attemptId === 'string' ? frame.attemptId : '';
        if (attemptId === '')
            return;
        if (frame.type === 'start') {
            streamReader.begin(sessionId, attemptId);
            return;
        }
        if (frame.type === 'chunk') {
            const chunk = frame.chunk;
            if (chunk?.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text !== '') {
                streamReader.append(sessionId, attemptId, chunk.text);
            }
            return;
        }
        if (frame.type === 'end')
            streamReader.end(sessionId, attemptId);
    };
    const onAgentDisposed = (payload) => {
        if (payload === null || typeof payload !== 'object')
            return;
        const sessionId = payload.agent?.session?.id;
        if (typeof sessionId === 'string' && sessionId !== '')
            streamReader.drop(sessionId);
    };
    // `agent/*` 事件由 @deepseek-ai/dsh-agent 声明，本插件不依赖它的类型；
    // 传 global: true 才收得到别的上下文发出的事件（与官方 session-controller 一致）。
    // headless/mock 上下文可能没有事件总线，拿不到 on 就安静降级（只有流式朗读缺席）。
    const streamBus = ctx;
    const subscribe = (event, listener) => {
        if (typeof streamBus.on !== 'function')
            return undefined;
        try {
            return streamBus.on(event, listener, { global: true });
        }
        catch {
            return undefined;
        }
    };
    const disposeAgentStream = subscribe('agent/assistant-stream', onAgentStream);
    const disposeAgentDisposed = subscribe('agent/disposed', onAgentDisposed);
    ctx.effect(() => () => {
        if (typeof disposeAgentStream === 'function')
            disposeAgentStream();
        if (typeof disposeAgentDisposed === 'function')
            disposeAgentDisposed();
        streamReader.clear();
    }, 'whale-tts: stream read-aloud');
    // The settings card talks to the host over the DSH connection RPC channel.
    // `ctx.inject` creates a child fiber that activates once the services exist.
    //
    // Both `connection` AND `webServer` are required: cordis's traceable service
    // proxy runs `connection.rpc.handle()` against a shadow of this context, and
    // the host implementation registers the HTTP route through
    // `owner.webServer.register(route)`. Without `webServer` in this context the
    // child fiber throws `cannot get property "webServer" without inject` and the
    // channel silently never appears (the card then gets HTTP 405).
    ctx.inject(['connection', 'webServer'], (child) => {
        // Mirror the in-tree registration helper: seed `webServer` as a direct
        // property so the shadow created by the traceable proxy always finds it.
        const scoped = extendWithService(child, 'webServer');
        const connection = scoped.connection;
        const webServer = scoped.webServer;
        // ------------------------------------------------------ streaming relay
        // DeepSeek 整段合成很慢（400 字约 10 秒），官方另有 WebSocket 流式接口。
        // 这里做一个 HTTP 中转：连官方 wss，把 PCM 边收边写回响应，浏览器边下边播，
        // 首句 1 秒多就出声，不用等整段。密钥只在本进程内，不发给浏览器。
        const streamRoute = {
            kind: 'exact',
            path: '/dsh-whale-tts/stream',
            handler: async (req, res) => {
                const WebSocketCtor = globalThis['WebSocket'];
                if (WebSocketCtor === undefined) {
                    res.writeHead(500, { 'content-type': 'text/plain' });
                    res.end('WebSocket unavailable');
                    return;
                }
                let ws = null;
                const ended = { value: false };
                const finish = (code, message) => {
                    if (ended.value)
                        return;
                    if (!res.headersSent)
                        res.writeHead(code, { 'content-type': 'text/plain' });
                    res.end(message ?? '');
                };
                try {
                    const target = new URL(req.url ?? '/', 'http://x');
                    const text = target.searchParams.get('text');
                    const voice = target.searchParams.get('voice') ?? 'stella';
                    if (text === null || text === '') {
                        finish(400, 'missing text');
                        return;
                    }
                    const keyInfo = await credentialBridge(ctx).resolve('DEEPSEEK_API_KEY');
                    const key = keyInfo !== undefined && keyInfo !== null ? keyInfo.value : undefined;
                    if (typeof key !== 'string' || key === '') {
                        finish(500, 'no api key');
                        return;
                    }
                    res.writeHead(200, {
                        'content-type': 'application/octet-stream',
                        'cache-control': 'no-store',
                        'x-content-type-options': 'nosniff',
                        'access-control-allow-origin': '*',
                    });
                    const wsUrl = `wss://api.deepseek.com/v1/tools/tts?voice_id=${encodeURIComponent(voice)}&format=pcm`;
                    ws = new WebSocketCtor(wsUrl, ['tts', `bearer.${key}`]);
                    ws.binaryType = 'arraybuffer';
                    const closeWs = () => {
                        try {
                            ws?.close();
                        }
                        catch {
                            // ignore
                        }
                    };
                    const endOk = () => {
                        if (ended.value)
                            return;
                        ended.value = true;
                        try {
                            res.end();
                        }
                        catch {
                            // ignore
                        }
                    };
                    ws.onmessage = (event) => {
                        if (ended.value)
                            return;
                        if (typeof event.data === 'string') {
                            endOk();
                            return;
                        }
                        try {
                            res.write(Buffer.from(event.data));
                        }
                        catch {
                            endOk();
                        }
                    };
                    ws.onerror = () => endOk();
                    ws.onclose = () => endOk();
                    ws.onopen = () => {
                        try {
                            ws?.send(JSON.stringify({ event: 'text', text }));
                            ws?.send(JSON.stringify({ event: 'finish_text' }));
                        }
                        catch {
                            endOk();
                        }
                    };
                    req.on('close', () => closeWs());
                }
                catch {
                    finish(500, 'stream failed');
                }
            },
        };
        const disposeStream = webServer.register(streamRoute);
        const streamBaseUrl = () => `${webServer.getOrigin()}${streamRoute.path}`;
        const handler = createRpcHandler({
            service,
            settings: settingsBridge(ctx),
            sessions: sessionsBridge(ctx),
            streamReader,
            logger,
            streamBaseUrl,
        });
        const dispose = connection.rpc.handle(REMOTE_CHANNEL, async (endpoint, payload, signal) => {
            await ready;
            return handler(endpoint, payload, signal);
        });
        return () => {
            if (typeof dispose === 'function')
                dispose();
            if (typeof disposeStream === 'function')
                disposeStream();
        };
    });
    logger.info('[whale-tts] mounted; provider=%s', String(snapshot(config).provider));
}
