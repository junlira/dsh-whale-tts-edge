import type { LoggerLike } from '../types.js';
/** File name under the plugin state directory. */
export declare const SHARED_CONTROL_FILE = "shared-control.json";
/** The fields shared by every profile. */
export interface SharedVoiceControl {
    readonly provider?: string;
    readonly activeProfileId?: string;
    readonly presetVoiceId?: string;
    readonly customVoiceId?: string;
}
/** On-disk document; `version` allows a future migration. */
export interface SharedControlDocument extends SharedVoiceControl {
    readonly version: 1;
    readonly updatedAt: string;
}
/** Synchronous read used by the hot path (`snapshot()` is synchronous). */
export declare function readSharedControl(dir: string, logger?: LoggerLike): SharedVoiceControl | undefined;
/** Atomic write of the shared document. */
export declare function writeSharedControl(dir: string, value: SharedVoiceControl): Promise<void>;
