/** Environment used for template expansion; injectable for tests. */
export interface TemplateEnvironment {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly home?: string;
    readonly tmp?: string;
}
/** The DSH home directory (`DSH_HOME` or `~/.dsh`). */
export declare function dshHome(environment: TemplateEnvironment): string;
/** Expand `${VAR}` references in a path template. */
export declare function expandTemplate(template: string, environment: TemplateEnvironment): string;
/**
 * Expand and require an absolute directory path.
 *
 * @param template - configured path, possibly containing template variables.
 * @param environment - environment used for expansion.
 * @param label - field name used in the error message.
 */
export declare function resolveDirectory(template: string, environment: TemplateEnvironment, label?: string): string;
/** Create a directory (recursively) and return it. */
export declare function ensureDirectory(directory: string): Promise<string>;
/** The plugin state directory (`<DSH_HOME>/whale-tts`) that holds voices and samples. */
export declare function stateDirectory(environment: TemplateEnvironment): string;
/** Join a POSIX-style relative path so consumers on every platform can use it. */
export declare function toPosixRelative(from: string, target: string): string;
