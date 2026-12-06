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
const JSON_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object']);
function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function typeMatches(node, value) {
    const type = node['type'];
    if (type === 'string')
        return typeof value === 'string';
    if (type === 'number')
        return typeof value === 'number' && Number.isFinite(value);
    if (type === 'integer')
        return typeof value === 'number' && Number.isInteger(value);
    if (type === 'boolean')
        return typeof value === 'boolean';
    if (type === 'null')
        return value === null;
    if (type === 'array')
        return Array.isArray(value);
    if (type === 'object')
        return isRecord(value);
    return true;
}
function checkNode(node, value, path, violations) {
    if (!isRecord(node))
        return;
    const oneOf = node['oneOf'];
    if (Array.isArray(oneOf)) {
        const matched = oneOf.some((branch) => {
            const local = [];
            if (isRecord(branch))
                checkNode(branch, value, path, local);
            return local.length === 0;
        });
        if (!matched)
            violations.push(`${path} must match exactly one allowed shape`);
        return;
    }
    if (typeof node['type'] === 'string' && JSON_TYPES.has(node['type']) && !typeMatches(node, value)) {
        violations.push(`${path} must be ${String(node['type'])}`);
        return;
    }
    const allowed = node['enum'];
    if (Array.isArray(allowed) && !allowed.some((entry) => entry === value)) {
        violations.push(`${path} must be one of ${allowed.map(String).join(', ')}`);
        return;
    }
    if (node['const'] !== undefined && node['const'] !== value) {
        violations.push(`${path} must equal ${String(node['const'])}`);
        return;
    }
    if (Array.isArray(value) && Array.isArray(node['items']))
        return;
    if (Array.isArray(value) && isRecord(node['items'])) {
        value.forEach((entry, index) => {
            checkNode(node['items'], entry, `${path}[${index}]`, violations);
        });
        return;
    }
    if (isRecord(value) && isRecord(node['properties'])) {
        const properties = node['properties'];
        const required = Array.isArray(node['required']) ? node['required'].filter((key) => typeof key === 'string') : [];
        for (const key of required) {
            if (value[key] === undefined)
                violations.push(`${path}.${key} is required`);
        }
        for (const [key, child] of Object.entries(properties)) {
            if (value[key] === undefined)
                continue;
            checkNode(child, value[key], path === '' ? key : `${path}.${key}`, violations);
        }
    }
}
/**
 * Validate model-generated arguments against a raw JSON Schema object.
 *
 * @param parameters - the tool's parameter schema.
 * @param args - candidate arguments.
 * @returns path-qualified violations; empty means valid.
 */
export function validateArguments(parameters, args) {
    const violations = [];
    if (!isRecord(args))
        return ['arguments must be an object'];
    checkNode(parameters, args, '', violations);
    return violations;
}
/**
 * Build a registry-ready tool definition without `defineTool`.
 *
 * @param options - name, schemas, renderer, presenters and executor.
 * @returns the definition object `ctx.tools.register()` accepts.
 */
export function defineLocalTool(options) {
    const { name, description, parameters, outputSchema, render, timeoutMs } = options;
    if (typeof name !== 'string' || name.trim() === '') {
        throw new Error('defineLocalTool: name must be a non-empty string');
    }
    if (typeof description !== 'string' || description.trim() === '') {
        throw new Error(`defineLocalTool(${name}): description must be a non-empty string`);
    }
    if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
        throw new Error(`defineLocalTool(${name}): timeoutMs must be a positive finite number`);
    }
    const definition = {
        name,
        description,
        parameters,
        output: {
            schema: outputSchema,
            render: render,
        },
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        ...(options.presentCall === undefined
            ? {}
            : {
                presentCall: ((args) => {
                    const violations = validateArguments(parameters, args);
                    if (violations.length > 0)
                        return undefined;
                    return options.presentCall?.(args);
                }),
            }),
        ...(options.presentResult === undefined
            ? {}
            : {
                presentResult: ((args, result) => {
                    const violations = validateArguments(parameters, args);
                    if (violations.length > 0)
                        return undefined;
                    return options.presentResult?.(args, result);
                }),
            }),
        async execute(args, exec) {
            const violations = validateArguments(parameters, args);
            if (violations.length > 0) {
                throw new Error(`invalid arguments: ${violations.join('; ')}`);
            }
            return options.execute(args, exec);
        },
    };
    return definition;
}
