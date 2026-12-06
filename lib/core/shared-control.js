/**
 * Cross-profile voice control.
 *
 * Desktop and qqbot are separate DSH profiles: each has its own plugin config
 * (output dir, limits, keys, fallback), but the voice choice should be one
 * decision. This file is the single writer/reader of a tiny JSON document under
 * the shared plugin state directory:
 *
 *   <DSH_HOME>/whale-tts/shared-control.json
 *
 * It contains only the provider + voice pointer. Output paths, credentials and
 * limits stay local to each profile. `TtsService.snapshot()` overlays these
 * fields on every operation, so a switch in one profile takes effect in the
 * other without a restart.
 */
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
/** File name under the plugin state directory. */
export const SHARED_CONTROL_FILE = 'shared-control.json';
function optionalText(value) {
    return typeof value === 'string' ? value : undefined;
}
function parse(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return undefined;
    const record = value;
    const provider = optionalText(record.provider)?.trim();
    if (provider === undefined || provider === '')
        return undefined;
    const activeProfileId = optionalText(record.activeProfileId);
    const presetVoiceId = optionalText(record.presetVoiceId);
    const customVoiceId = optionalText(record.customVoiceId);
    return {
        provider,
        ...(activeProfileId === undefined ? {} : { activeProfileId }),
        ...(presetVoiceId === undefined ? {} : { presetVoiceId }),
        ...(customVoiceId === undefined ? {} : { customVoiceId }),
    };
}
/** Synchronous read used by the hot path (`snapshot()` is synchronous). */
export function readSharedControl(dir, logger) {
    const file = join(dir, SHARED_CONTROL_FILE);
    try {
        return parse(JSON.parse(readFileSync(file, 'utf8')));
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return undefined;
        logger?.warn('[whale-tts] ignored unreadable %s: %s', SHARED_CONTROL_FILE, error.message);
        return undefined;
    }
}
/** Atomic write of the shared document. */
export async function writeSharedControl(dir, value) {
    const file = join(dir, SHARED_CONTROL_FILE);
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    const document = {
        version: 1,
        updatedAt: new Date().toISOString(),
        ...value,
    };
    try {
        await writeFile(temp, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
        await rename(temp, file);
    }
    catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        throw error;
    }
}
