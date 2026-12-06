/**
 * 流式朗读的 host 侧累积器。
 *
 * 宿主把 `agent/assistant-stream` 的 text-delta 折叠成「已经说完的句子」，
 * 浏览器按 cursor 拉增量，边生成边念，不用等整条回复落定。
 *
 * 几条硬规则：
 * - 只收正文文本（调用方只喂 text-delta），思考过程不念；
 * - 代码围栏（``` / ~~~）里的行直接丢弃，不做逐字符朗读；
 * - 每句先过 {@link sanitizeForSpeech}，路径、URL、表格、emoji 不会念出来；
 * - 没有句末标点的长句超过预算时强制切开，避免长时间一声不吭。
 */
import { sanitizeForSpeech } from './read-aloud.js';
/** 句子边界：中文/英文句末标点与换行。 */
const SENTENCE_END = /[。！？!?；;\n]/;
/** 一行开头是这些字符时先不并入句子，等换行再判断是不是围栏。 */
const FENCE_HEAD = /^[`~]/;
/** 每个会话最多保留这么多段，防止异常长输出把内存吃满。 */
const MAX_SEGMENTS = 4000;
/**
 * 首段目标长度（字符）：短一点，让第一声尽快出来。
 * 30 字约 5-7 秒音频，合成 1-2 秒，先响起来再慢慢追。
 */
const FIRST_CHUNK_CHARS = 30;
/**
 * 后续段目标长度：一段要覆盖十几秒音频。
 *
 * 之前一句一段（10-30 字），每段都要单独合成、串行等结果，听感是
 * 「读一句停好几秒」；合并到 120 字后一次合成覆盖 20 秒左右，
 * 配合客户端预取，段与段之间基本无缝。
 */
const CHUNK_CHARS = 120;
/** 没有标点时的硬上限：再长就不能等了。 */
const MAX_CHUNK_CHARS = 240;
/** 把一段文本按句末标点切成句子（保留标点）。 */
function sentenceUnits(text) {
    const matches = text.match(/[^。！？!?；;\n]+[。！？!?；;\n]?/g);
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
export class AssistantStreamReader {
    entries = new Map();
    budget;
    sanitize;
    constructor(options) {
        const maxChars = options.maxChars;
        this.budget = typeof maxChars === 'function' ? maxChars : () => maxChars;
        this.sanitize = options.sanitize ?? ((text) => sanitizeForSpeech(text));
    }
    /** 新一次生成开始：清掉旧的句子与围栏状态。 */
    begin(sessionId, attemptId) {
        if (sessionId === '' || attemptId === '')
            return;
        this.entries.set(sessionId, {
            attemptId,
            buffer: '',
            carry: '',
            tail: '',
            fence: false,
            segments: [],
            done: false,
            updatedAt: Date.now(),
        });
    }
    /** 追加一段正文增量；attempt 不匹配（旧的迟到帧）直接忽略。 */
    append(sessionId, attemptId, text) {
        const entry = this.entries.get(sessionId);
        if (entry === undefined || entry.done)
            return;
        if (entry.attemptId !== attemptId)
            return;
        if (typeof text !== 'string' || text === '')
            return;
        entry.updatedAt = Date.now();
        this.absorb(entry, text);
        this.flush(entry);
    }
    /** 生成结束：把没说完的尾巴也交出来，并标记 done。 */
    end(sessionId, attemptId) {
        const entry = this.entries.get(sessionId);
        if (entry === undefined)
            return;
        if (entry.attemptId !== attemptId)
            return;
        if (entry.done)
            return;
        if (!entry.fence) {
            if (entry.tail !== '')
                this.carry(entry, entry.tail);
            entry.tail = '';
            this.flush(entry, true);
        }
        entry.done = true;
        entry.updatedAt = Date.now();
    }
    /** 读 `cursor` 之后的句子；会话不存在时返回终止态。 */
    read(sessionId, cursor) {
        const start = Number.isFinite(cursor) ? Math.max(0, Math.floor(cursor)) : 0;
        const entry = this.entries.get(sessionId);
        if (entry === undefined) {
            return { active: false, done: true, attemptId: '', segments: [], cursor: start };
        }
        const segments = entry.segments.slice(start);
        return {
            active: !entry.done,
            done: entry.done,
            attemptId: entry.attemptId,
            segments,
            cursor: entry.segments.length,
        };
    }
    /** 会话被清理（例如 agent 释放）时丢掉累积状态。 */
    drop(sessionId) {
        this.entries.delete(sessionId);
    }
    /** 插件卸载时清空所有会话。 */
    clear() {
        this.entries.clear();
    }
    /** 按行吸收增量：维护围栏状态，把围栏外的整行并入 carry。 */
    absorb(entry, text) {
        entry.tail += text;
        const lines = entry.tail.split('\n');
        entry.tail = lines.pop() ?? '';
        for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed === '')
                continue;
            if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
                entry.fence = !entry.fence;
                continue;
            }
            if (entry.fence)
                continue;
            this.carry(entry, line);
            this.carry(entry, '\n');
        }
    }
    /** 把可朗读文本并入 carry。 */
    carry(entry, text) {
        entry.carry += text;
    }
    /**
     * 从 carry 里切出完整句子，再把句子合并成「够长的一段」。
     *
     * 合并是必须的：一句一段会让每段都单独合成、串行等待，听感就是
     * 「读一句停好几秒」。首段保持短（尽快出声），后续段攒到 CHUNK_CHARS。
     *
     * @param entry - 累积状态。
     * @param final - true 表示生成本身结束，剩下的尾巴也交出去。
     */
    flush(entry, final = false) {
        // 行首是 ``` / ~~~ 的尾巴先不参与切句，等它收到换行再判断是不是围栏。
        if (!entry.fence && entry.tail !== '' && !FENCE_HEAD.test(entry.tail)) {
            this.carry(entry, entry.tail);
            entry.tail = '';
        }
        let rest = entry.carry;
        if (final) {
            rest = rest.replace(/\s+$/, '');
            if (rest !== '')
                this.appendBuffer(entry, rest);
            entry.carry = '';
            this.flushBuffer(entry, true);
            return;
        }
        // 找最后一个句末标点，之前的部分已经说完。
        let boundary = -1;
        for (let index = rest.length - 1; index >= 0; index -= 1) {
            if (SENTENCE_END.test(rest[index] ?? '')) {
                boundary = index;
                break;
            }
        }
        if (boundary >= 0) {
            const complete = rest.slice(0, boundary + 1);
            rest = rest.slice(boundary + 1);
            for (const unit of sentenceUnits(complete))
                this.appendBuffer(entry, unit);
        }
        entry.carry = rest;
        // 没有标点的超长文本：攒到硬上限就切一段发出去，不能一直等。
        while (entry.carry.length >= MAX_CHUNK_CHARS) {
            const piece = entry.carry.slice(0, CHUNK_CHARS);
            entry.carry = entry.carry.slice(CHUNK_CHARS);
            this.appendBuffer(entry, piece);
            this.flushBuffer(entry, true);
        }
        this.flushBuffer(entry, false);
    }
    /** 把一句并入当前缓冲。 */
    appendBuffer(entry, text) {
        entry.buffer += text;
    }
    /**
     * 缓冲够长就发一段。
     *
     * @param entry - 累积状态。
     * @param force - true 表示强制发出（生成结束 / 超长兜底）。
     */
    flushBuffer(entry, force) {
        if (entry.buffer === '')
            return;
        // 用户设置的分段长度是上限：设置卡里调小了就跟着变短。
        const cap = Math.max(60, Math.floor(this.budget()));
        const target = entry.segments.length === 0
            ? Math.min(FIRST_CHUNK_CHARS, cap)
            : Math.min(CHUNK_CHARS, cap);
        if (!force && entry.buffer.length < target)
            return;
        const chunk = entry.buffer;
        entry.buffer = '';
        this.push(entry, chunk);
    }
    /** 清洗后追加一句；清洗结果为空就不念。 */
    push(entry, text) {
        const clean = this.sanitize(text).replace(/[ \t]+/g, ' ').trim();
        if (clean === '')
            return;
        if (entry.segments.length >= MAX_SEGMENTS)
            return;
        entry.segments.push(clean);
    }
}
