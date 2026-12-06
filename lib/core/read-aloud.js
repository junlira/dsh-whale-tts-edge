/**
 * Read-aloud text preparation.
 *
 * Pure functions shared by the RPC layer and the unit tests: the host resolves
 * one finalized assistant message from the session log, turns Markdown source
 * into speech-friendly plain text, and splits it into provider-sized segments.
 */
/** Text blocks of an assistant message, joined with blank lines. */
function messageText(message) {
    if (message === null || typeof message !== 'object')
        return '';
    const content = message.content;
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const block of content) {
        if (block === null || typeof block !== 'object')
            continue;
        const candidate = block;
        if (candidate.type !== 'text' || typeof candidate.text !== 'string')
            continue;
        const text = candidate.text.trim();
        if (text !== '')
            parts.push(text);
    }
    return parts.join('\n\n');
}
/** Message id carried by an assistant/message event. */
function eventMessageId(event) {
    const data = event.data;
    if (data === null || typeof data !== 'object')
        return undefined;
    const message = data.message;
    if (message === null || typeof message !== 'object')
        return undefined;
    const id = message.id;
    return typeof id === 'string' ? id : undefined;
}
/**
 * Find one assistant message by durable id.
 *
 * `final` is true only when a later `turn/end` exists without another text
 * assistant message in between: auto-read uses it to skip intermediate
 * "let me check…" messages that precede tool calls.
 */
export function readAssistantMessage(events, messageId) {
    const index = events.findIndex((event) => isEvent(event) && event.type === 'assistant/message' && eventMessageId(event) === messageId);
    if (index < 0)
        return null;
    const event = events[index];
    const data = event.data;
    const text = messageText(data?.message).trim();
    if (text === '')
        return null;
    let final = false;
    for (let next = index + 1; next < events.length; next += 1) {
        const later = events[next];
        if (!isEvent(later))
            continue;
        if (later.type === 'turn/end') {
            final = true;
            break;
        }
        if (later.type === 'assistant/message' && messageText(later.data?.message) !== '') {
            final = false;
            break;
        }
    }
    return {
        text,
        time: typeof event.time === 'number' ? event.time : 0,
        seq: typeof event.seq === 'number' ? event.seq : 0,
        final,
    };
}
function isEvent(value) {
    return value !== null && typeof value === 'object';
}
/**
 * Make one inline-code token pronounceable.
 *
 * Inline code is usually an identifier, path or flag, and dropping it breaks
 * the sentence ("新增（…）和（…）"). Path/word separators become spaces so TTS
 * reads words instead of punctuation; URLs and very long snippets are dropped.
 */
function inlineCodeToSpeech(raw) {
    const text = raw.trim();
    if (text === '' || text.length > 120)
        return '';
    if (/^https?:\/\//i.test(text))
        return '';
    return text
        .replace(/[\\/]+/g, ' ')
        .replace(/_+/g, ' ')
        .replace(/-+/g, ' ')
        .replace(/\./g, (dot, offset, whole) => {
        const before = whole[offset - 1] ?? '';
        const after = whole[offset + 1] ?? '';
        return /\d/.test(before) && /\d/.test(after) ? dot : ' ';
    })
        .replace(/[`"'{}[\]()<>|,;=+*&^%$#@!?~]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
/**
 * Turn Markdown source into speech-friendly plain text.
 *
 * Fenced code blocks are dropped when `skipCode` is on (reading a code block
 * character by character is unusable). Inline code stays: it is normalized by
 * {@link inlineCodeToSpeech}, because dropping it leaves broken sentences.
 */
export function sanitizeForSpeech(text, options = {}) {
    const skipCode = options.skipCode !== false;
    let output = text;
    if (skipCode) {
        output = output.replace(/```[\s\S]*?```/g, ' ');
    }
    else {
        output = output.replace(/```[a-zA-Z0-9_-]*\n?/g, ' ');
    }
    output = output.replace(/`([^`\n]*)`/g, (_match, body) => ` ${inlineCodeToSpeech(body)} `);
    output = output
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/[^\s)）]+/g, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/^>\s?/gm, '')
        .replace(/^\s*[-*+]\s+/gm, '')
        .replace(/^\s*\d+[.)]\s+/gm, '')
        .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '')
        .replace(/[*_~]{1,3}/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    // 语音友好过滤：只在「念出来有意义」的内容上花钱。
    // ① URL、Windows 路径、注册表路径、文件后缀名残留
    output = output
        .replace(/\\\\[^\s，。；、）)]+/g, ' ')
        .replace(/[A-Za-z]:\\[^\s，。；、）)]*/g, ' ')
        .replace(/[\w.-]+\.(?:exe|dll|js|mjs|cjs|ts|tsx|jsx|py|json|ya?ml|toml|log|md|txt|png|jpe?g|gif|webp|svg|wav|mp3|ogg|zip|rar|7z|db|sqlite|asar|ps1|bat|cmd|sh|lock|map)\b/gi, ' ')
        // ② emoji / 特殊符号
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu, ' ')
        // ③ 技术标识符：带下划线的（mcp__windows__Screenshot、deepseek_v4）
        //    和超长纯英文串（20 位以上）才丢弃；DeepSeek、OpenAI 这类品牌名保留
        .replace(/\b[A-Za-z0-9]+(?:_+[A-Za-z0-9]+)+\b/g, ' ')
        .replace(/\b[A-Za-z][A-Za-z0-9]{19,}\b/g, ' ')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+/g, ' ');
    // ④ 逐行判定：表格行、纯符号行、完全没有中文的英文/代码行——直接丢弃。
    //    阈值用「一个中文都没有」而不是百分比：中英混排的技术说明句
    //    （"新增 src/core/read-aloud.ts 和 ctx.sessions"）要保留。
    const kept = [];
    for (const rawLine of output.split('\n')) {
        const line = rawLine.trim();
        if (line === '') {
            kept.push('');
            continue;
        }
        if (line.includes('|'))
            continue;
        if (/^[\[\]{}()<>+\-*/=#@!$%^&_.:;,'"`\\~\s]+$/.test(line))
            continue;
        const cjkCount = (line.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) ?? []).length;
        const visibleCount = line.replace(/\s/g, '').length;
        if (cjkCount === 0 && visibleCount >= 4)
            continue;
        kept.push(line);
    }
    output = kept
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]+/g, ' ')
        .trim();
    return output;
}
/**
 * 每个引擎的默认分段长度（字符）。
 *
 * 分段越短首响越快（合成完一段就能播），但请求次数和计费字符都会涨；
 * 免费引擎没有计费压力，可以用长段少请求。
 *
 * 返回值永远不超过 `configured`（用户在设置卡里选的值）和 `maxChars`。
 */
export function segmentBudgetFor(provider, configured, maxChars) {
    const byProvider = {
        deepseek: 120, // 合成慢、按段计费 → 短段首响快
        doubao: 300,
        edge: 600, // 免费、无首响压力 → 长段省请求
        sapi: 400, // 本地进程启动开销大 → 长段
    };
    const preferred = byProvider[provider] ?? 240;
    return Math.max(40, Math.min(preferred, configured, maxChars));
}
/** Sentence units used by {@link splitForSpeech}. */
function sentenceUnits(text) {
    const matches = text.match(/[^。！？!?；;\n]+[。！？!?；;]?/g);
    if (matches === null)
        return [];
    const units = [];
    for (const match of matches) {
        const unit = match.trim();
        if (unit !== '')
            units.push(unit);
    }
    return units;
}
/** Split text into provider-sized segments at sentence boundaries. */
export function splitForSpeech(text, maxChars) {
    const limit = Math.max(1, Math.floor(maxChars));
    const segments = [];
    let current = '';
    const flush = () => {
        const value = current.trim();
        if (value !== '')
            segments.push(value);
        current = '';
    };
    for (const unit of sentenceUnits(text)) {
        if (unit.length > limit) {
            flush();
            for (let offset = 0; offset < unit.length; offset += limit) {
                const piece = unit.slice(offset, offset + limit).trim();
                if (piece !== '')
                    segments.push(piece);
            }
            continue;
        }
        if (current === '') {
            current = unit;
        }
        else if (current.length + unit.length <= limit) {
            current += unit;
        }
        else {
            flush();
            current = unit;
        }
    }
    flush();
    return segments;
}
/** Resolve, sanitize and split one message in a single call. */
export function prepareSpeechSegments(text, options) {
    const clean = sanitizeForSpeech(text, { skipCode: options.skipCode });
    return splitForSpeech(clean, options.maxChars);
}
