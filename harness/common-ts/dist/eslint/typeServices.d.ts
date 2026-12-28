import type { SourceCode } from 'eslint';
import type * as ts from 'typescript';
import type { ModuleSpecifierSite } from './moduleSpecifiers.js';
export interface TypeServices<K extends keyof ts.Program> {
    program: Pick<ts.Program, K>;
    esTreeNodeToTSNodeMap: {
        get(node: unknown): ts.Node | undefined;
    };
}
export declare function hasTypeServices<K extends keyof ts.Program>(value: unknown, requiredProgramMethods: readonly K[]): value is TypeServices<K>;
export declare function requireTypeServices(sourceCode: SourceCode, compiler: typeof ts): {
    sourceFile: ts.SourceFile;
    program: Pick<ts.Program, "getCompilerOptions" | "getSourceFile" | "getRootFileNames" | "getModeForUsageLocation">;
    esTreeNodeToTSNodeMap: {
        get(node: unknown): ts.Node | undefined;
    };
};
export declare function currentImportNode(services: Pick<ReturnType<typeof requireTypeServices>, 'esTreeNodeToTSNodeMap' | 'sourceFile'>, site: ModuleSpecifierSite, compiler: typeof ts): ts.StringLiteralLike;
