import path from 'node:path';
import { checkFilenameExportMatch } from '#common-ts/core/pure/naming';
import { loadCompiler } from '#common-ts/core/collect/compiler';
import { collectExportFacts } from '../exportFacts.js';
import { documentationUrl, isCodeFilename, physicalFilename, reportDiagnostics, } from '../rulePaths.js';
function hasTypeServices(value) {
    if (typeof value !== 'object' ||
        value === null ||
        !('program' in value) ||
        !('esTreeNodeToTSNodeMap' in value))
        return false;
    const program = value.program;
    const map = value.esTreeNodeToTSNodeMap;
    return (typeof program === 'object' &&
        program !== null &&
        'getTypeChecker' in program &&
        typeof program.getTypeChecker === 'function' &&
        'getSourceFile' in program &&
        typeof program.getSourceFile === 'function' &&
        typeof map === 'object' &&
        map !== null &&
        'get' in map &&
        typeof map.get === 'function');
}
const rule = {
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Match filename identity to TypeScript value exports.',
            url: documentationUrl('filename-export-match'),
        },
        schema: [],
        messages: { missingExport: '{{detail}}', mismatchedExport: '{{detail}}' },
    },
    create(context) {
        const filename = physicalFilename(context);
        if (filename === undefined || !isCodeFilename(filename))
            return {};
        const services = context.sourceCode.parserServices;
        if (!hasTypeServices(services))
            throw new Error('The filename-export-match rule requires parser services with a TypeScript program.');
        const compiler = loadCompiler();
        const sourceFile = services.esTreeNodeToTSNodeMap.get(context.sourceCode.ast);
        if (!sourceFile || !compiler.isSourceFile(sourceFile))
            throw new Error('The parser program must provide the linted TypeScript source file.');
        const facts = collectExportFacts({ program: services.program, sourceFile });
        if (!facts.ok)
            throw new Error(facts.diagnostics.map((diagnostic) => diagnostic.message).join('\n'));
        return {
            Program(node) {
                const result = checkFilenameExportMatch({
                    path: path.posix.basename(filename),
                    exports: facts.value,
                });
                if (!result.ok)
                    reportDiagnostics(context, node, result.diagnostics, 'missingExport');
            },
        };
    },
};
export default rule;
