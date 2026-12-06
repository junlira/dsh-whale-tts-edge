import { type AudioFormat } from '../types.js';
/**
 * Detect the container from its magic bytes.
 *
 * @param data - audio payload.
 * @returns `wav` for RIFF/WAVE, `mp3` for ID3 or a raw MPEG frame header,
 *          or `undefined` when the payload is not recognisable audio.
 */
export declare function detectAudioFormat(data: Uint8Array): AudioFormat | undefined;
/**
 * Validate that the payload looks like the requested format.
 *
 * @param data - audio payload.
 * @param expected - format the provider was asked for.
 * @param provider - provider id, for the error message.
 * @returns the validated format.
 */
export declare function validateAudio(data: Uint8Array, expected: AudioFormat, provider?: string): AudioFormat;
/** Options for {@link buildFilename}. */
export interface FilenameOptions {
    /** Template from Config; supports `{timestamp}` and `{rand}`. */
    readonly template: string;
    /** Output format, appended as the extension. */
    readonly format: AudioFormat;
    /** Clock override for tests. */
    readonly now?: Date;
    /** Random-token override for tests. */
    readonly random?: string;
}
/** Format a date as `YYYYMMDD-HHmmss` in local time. */
export declare function timestampToken(now: Date): string;
/**
 * Build a safe ASCII file name (no path separators) from the template.
 *
 * Empty or fully-sanitised-away templates fall back to `tts-{timestamp}-{rand}`.
 */
export declare function buildFilename(options: FilenameOptions): string;
/** Absolute path of a file inside a directory, rejecting directory escapes. */
export declare function joinInside(directory: string, fileName: string): string;
/** Whether a path exists. */
export declare function pathExists(target: string): Promise<boolean>;
/**
 * Write audio bytes atomically: write a `.tmp` sibling, then rename.
 *
 * @param directory - output directory (created when missing).
 * @param fileName - target file name.
 * @param data - bytes to write.
 * @param overwrite - whether an existing file may be replaced.
 * @returns absolute path of the written file.
 */
export declare function writeAudioFile(directory: string, fileName: string, data: Uint8Array, overwrite?: boolean): Promise<string>;
/** File size in bytes, or 0 when missing. */
export declare function fileBytes(target: string): Promise<number>;
/** Split an absolute path into `{ dir, file }` (helper for tool results). */
export declare function splitPath(absolute: string): {
    dir: string;
    file: string;
};
/** Open a file handle for streaming (used by the preview route). */
export declare function readFileBytes(target: string): Promise<Uint8Array>;
