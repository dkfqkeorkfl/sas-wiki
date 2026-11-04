import type * as ts from 'typescript';
export interface ImportedBinding {
    module: string;
    exportName: string;
}
export interface MemberAccess {
    object: ts.Expression;
    name: string;
    location: ts.Node;
}
/**
 * Extract Class keeps binding resolution separate from effect propagation.
 * Compiler symbols retain lexical shadowing and the exact imported export.
 */
export declare class SourceScanBindings {
    readonly compiler: typeof ts;
    private readonly referencesBySource;
    private readonly symbolsByNode;
    readonly checker: ts.TypeChecker;
    constructor(compiler: typeof ts, program: ts.Program);
    private referenceIndex;
    private referenceNames;
    private scanReferences;
    unwrap(node: ts.Expression | undefined): ts.Expression | undefined;
    symbol(node: ts.Node): ts.Symbol | undefined;
    target(symbol: ts.Symbol | undefined): ts.Symbol | undefined;
    importDeclarationBinding(declaration: ts.Declaration): ImportedBinding | undefined;
    declarationBinding(declaration: ts.Declaration, seen: Set<ts.Symbol>): ImportedBinding | undefined;
    imported(expression: ts.Expression, seen?: Set<ts.Symbol>): ImportedBinding | undefined;
    memberAccess(node: ts.Expression): MemberAccess | undefined;
    literal(expression: ts.Expression | undefined): string | undefined;
    references(symbol: ts.Symbol, source: ts.SourceFile): ts.Identifier[];
    argumentOwner(expression: ts.Expression): ts.Node;
}
