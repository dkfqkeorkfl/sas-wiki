import { Ajv } from 'ajv';
export function createValidator(schema, isStrictTuples = true) {
    return new Ajv({ strict: true, strictTuples: isStrictTuples, allErrors: true }).compile(schema);
}
export function compareText(left, right) {
    if (left === right)
        return 0;
    return left < right ? -1 : 1;
}
export function sortDiagnostics(diagnostics) {
    return diagnostics.toSorted((left, right) => compareText(left.path, right.path) ||
        compareText(left.code, right.code) ||
        compareText(left.message, right.message));
}
export function schemaDiagnostics(errors, prefix) {
    return sortDiagnostics((errors ?? []).map((error) => {
        const property = error.params.additionalProperty ?? error.params.missingProperty;
        const suffix = typeof property === 'string'
            ? `/${property.replaceAll('~', '~0').replaceAll('/', '~1')}`
            : '';
        return {
            code: `${prefix}/${error.keyword}`,
            path: `${error.instancePath}${suffix}`,
            message: error.message ?? 'Invalid schema value.',
        };
    }));
}
