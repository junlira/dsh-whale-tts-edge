/**
 * Which credential references this plugin wrote itself.
 *
 * The plugin reuses DSH credentials, so a reference can exist without the
 * plugin ever touching it. Only refs recorded here may be deleted from the
 * settings card; anything else belongs to DSH and is left alone. The record is a
 * small JSON file under the plugin state directory, written atomically and
 * serialized through one promise chain.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
/** State file version; bumps mean a migration is needed. */
const STATE_VERSION = 1;
/** Persistent record of credential refs written by this plugin. */
export class OwnedKeyStore {
    file;
    logger;
    refs;
    queue = Promise.resolve();
    constructor(options) {
        this.file = options.file;
        this.logger = options.logger;
    }
    /** Load (once) and return the recorded refs. */
    async load() {
        if (this.refs !== undefined)
            return this.refs;
        this.refs = await this.read();
        return this.refs;
    }
    /** Whether `ref` was written by this plugin. */
    async has(ref) {
        const name = (ref ?? '').trim();
        if (name === '')
            return false;
        return (await this.load()).has(name);
    }
    /** Recorded refs, sorted (for status/card projections). */
    async list() {
        return [...(await this.load())].sort();
    }
    /** Record that this plugin wrote `ref`. */
    async add(ref) {
        const name = (ref ?? '').trim();
        if (name === '')
            return;
        await this.mutate((refs) => refs.add(name));
    }
    /** Drop `ref` from the record (after it was deleted). */
    async remove(ref) {
        const name = (ref ?? '').trim();
        if (name === '')
            return;
        await this.mutate((refs) => refs.delete(name));
    }
    /** Read the state file, tolerating a missing or corrupt one. */
    async read() {
        try {
            const raw = await readFile(this.file, 'utf8');
            const parsed = JSON.parse(raw);
            const refs = Array.isArray(parsed?.refs)
                ? parsed.refs.filter((entry) => typeof entry === 'string' && entry.trim() !== '')
                : [];
            return new Set(refs.map((entry) => entry.trim()));
        }
        catch (error) {
            const code = error.code;
            if (code !== 'ENOENT') {
                this.logger?.warn?.('[whale-tts] cannot read owned-key state %s: %s', this.file, error.message);
            }
            return new Set();
        }
    }
    /** Serialize one mutation and persist the result. */
    async mutate(change) {
        const next = this.queue.then(async () => {
            const refs = new Set(await this.load());
            change(refs);
            await this.write(refs);
            this.refs = refs;
        });
        this.queue = next.catch(() => undefined);
        return next;
    }
    /** Atomically write the state file. */
    async write(refs) {
        const payload = {
            version: STATE_VERSION,
            refs: [...refs].sort(),
        };
        const target = this.file;
        const temporary = `${target}.tmp-${randomBytes(4).toString('hex')}`;
        await mkdir(dirname(target), { recursive: true });
        try {
            await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
            await rename(temporary, target);
        }
        catch (error) {
            await rm(temporary, { force: true }).catch(() => undefined);
            throw error;
        }
    }
}
