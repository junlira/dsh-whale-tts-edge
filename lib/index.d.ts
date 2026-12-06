/**
 * dsh-whale-tts — provider-agnostic text-to-speech tools for DeepSeek Harness.
 *
 * The plugin registers three model-facing tools and one connection RPC channel
 * for its settings card. It intentionally owns no UI of its own beyond the
 * client bundle (`./client`), and it never sends, plays or uploads audio:
 * consumers decide what to do with the returned file path.
 */
import type { Context } from '@deepseek-ai/cordis';
import { Config } from './config.js';
import type { Config as ConfigValue } from './config.js';
/** Cordis plugin name (settings namespace is the loader entry id, `whale-tts`). */
export declare const name = "whale-tts";
/**
 * Hard dependency: without `ctx.tools` the plugin has nothing to contribute.
 * `credentials`, `settings` and `connection` are optional and resolved lazily,
 * so the plugin still loads in a headless profile that has no Web connection.
 */
export declare const inject: string[];
/** Re-exported so the profile patch and the settings form share one schema. */
export { Config };
/**
 * Mount the plugin.
 *
 * @param ctx - plugin context.
 * @param config - validated configuration (volatile fields are live references).
 */
export declare function apply(ctx: Context, config: ConfigValue): void;
