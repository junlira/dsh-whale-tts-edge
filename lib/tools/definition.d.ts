/**
 * Local tool-definition builder.
 *
 * The plugin deliberately does **not** import `@deepseek-ai/dsh-tools` at
 * runtime. Inside a profile, that bare specifier is resolved by Node from the
 * profile's `node_modules` chain, which on machines with an older global DSH
 * install can yield an incompatible copy (for example 0.1.0-rc.8 while the
 * runtime is 0.2.1-rc.5). The tool registry only needs a plain definition
 * object, so this module builds one:
 *
 *   { name, description, parameters: <raw JSON Schema>, output: { schema, render },
 *     timeoutMs?, execute, presentCall?, presentResult? }
 *
 * `parameters` is a raw JSON Schema object (supported subset:
 * type / oneOf / properties / required / additionalProperties / items /
 * enum / const + annotations). `output.schema` is validated by the registry on
 * registration; `output.render` is model-visible content only.
 *
 * Arguments are validated here because the runtime's own `defineTool` wrapper
 * is not available; the shapes are small and fixed.
 */
/** Raw JSON Schema node (the subset DSH's registry supports). */
export type JsonSchemaNode = Record<string, unknown>;
/** One model-visible content block. */
export interface TextContentBlock {
    readonly type: 'text';
    readonly text: string;
}
/** Subset of the tool execution context this plugin uses. */
export interface ToolExecutionLike {
    readonly signal: AbortSignal;
    readonly agent?: unknown;
}
/** Result shape handed to `presentResult`. */
export interface ToolResultLike {
    readonly content: readonly TextContentBlock[];
    readonly isError: boolean;
    readonly meta?: unknown;
}
/** Opaque UI render intent; the host maps it to a card. */
export type ToolCallView = Record<string, unknown>;
/** Opaque completed-card render intent. */
export type ToolResultView = Record<string, unknown>;
/** Options accepted by {@link defineLocalTool}. */
export interface LocalToolOptions<Args extends Record<string, unknown>> {
    readonly name: string;
    readonly description: string;
    /** Object-rooted raw JSON Schema of the model-visible parameters. */
    readonly parameters: JsonSchemaNode;
    readonly outputSchema: JsonSchemaNode;
    readonly render: (args: Args, value: never) => readonly TextContentBlock[];
    readonly timeoutMs?: number;
    readonly presentCall?: (args: Args) => ToolCallView | undefined;
    readonly presentResult?: (args: Args, result: ToolResultLike) => ToolResultView | undefined;
    readonly execute: (args: Args, exec: ToolExecutionLike) => Promise<unknown>;
}
/** A definition shaped for `ctx.tools.register(definition)`. */
export interface LocalToolDefinition {
    readonly name: string;
    readonly description: string;
    readonly parameters: JsonSchemaNode;
    readonly output: {
        readonly schema: JsonSchemaNode;
        readonly render: (args: never, value: never) => readonly TextContentBlock[];
        readonly presentationMeta?: (args: never, value: never) => unknown;
    };
    readonly timeoutMs?: number;
    readonly presentCall?: (args: never) => ToolCallView | undefined;
    readonly presentResult?: (args: never, result: ToolResultLike) => ToolResultView | undefined;
    readonly execute: (args: never, exec: ToolExecutionLike) => Promise<unknown>;
}
/**
 * Validate model-generated arguments against a raw JSON Schema object.
 *
 * @param parameters - the tool's parameter schema.
 * @param args - candidate arguments.
 * @returns path-qualified violations; empty means valid.
 */
export declare function validateArguments(parameters: JsonSchemaNode, args: unknown): string[];
/**
 * Build a registry-ready tool definition without `defineTool`.
 *
 * @param options - name, schemas, renderer, presenters and executor.
 * @returns the definition object `ctx.tools.register()` accepts.
 */
export declare function defineLocalTool<Args extends Record<string, unknown>>(options: LocalToolOptions<Args>): LocalToolDefinition;
