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
export const unknownSuppressionPrefixes = ['oxlint-disable', 'biome-ignore'];
export function isSupportedInlineSuppressionType(type) {
    return supportedInlineTypes.has(type);
}
