const supportedInlineTypes = new Set([
    'eslint',
    'stylelint',
    'stryker',
    'coverage',
    'typescript',
    'jscpd',
    'knip',
]);
export const coverageIgnorePrefixes = ['v8', 'c8', 'istanbul', 'node:coverage'];
export function isSupportedInlineSuppressionType(type) {
    return supportedInlineTypes.has(type);
}
