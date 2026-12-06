import { type ProviderAdapter } from '../types.js';
/** Inputs for {@link buildSapiInvocation}. */
export interface SapiInvocationOptions {
    /** Absolute path of `sapi.ps1`. */
    readonly scriptPath: string;
    /** Temporary UTF-8 file holding the text to speak. */
    readonly textFile: string;
    /** Temporary WAV file the script writes. */
    readonly outFile: string;
    /** SAPI voice name; empty/omitted means "system default". */
    readonly voiceName?: string;
    /** SAPI rate in -10..10; `0`/omitted means "script default". */
    readonly rate?: number;
    /** Environment used to locate `powershell.exe`, injectable for tests. */
    readonly env?: Readonly<Record<string, string | undefined>>;
}
/** One deterministic process invocation. */
export interface SapiInvocation {
    readonly command: string;
    readonly args: string[];
}
/**
 * Build the deterministic PowerShell invocation for one synthesis.
 *
 * Kept free of random names/clock reads so the arguments can be asserted by
 * unit tests. Voice and rate flags only appear when they carry a value.
 *
 * @param options - script and temporary file paths plus optional overrides.
 * @returns the command and its argument list.
 */
export declare function buildSapiInvocation(options: SapiInvocationOptions): SapiInvocation;
/**
 * Windows SAPI adapter.
 *
 * Runs the bundled script with the text in a temporary UTF-8 file, then reads
 * the produced WAV back and validates its magic bytes. Never available off
 * Windows and never requires a credential.
 */
export declare const sapiAdapter: ProviderAdapter;
