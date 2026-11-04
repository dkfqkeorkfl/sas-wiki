import type * as ts from 'typescript';
import { SourceScanBindings, type ImportedBinding } from './SourceScanBindings.js';
import { type SourceScanGitArgument } from './sourceScanGit.js';
type ShellMode = 'direct' | 'shell' | 'unknown';
/**
 * Extract Class keeps static argv interpretation separate from effect propagation.
 * The active helper call context is shared without evaluating code.
 */
export declare class SourceScanArguments {
    readonly bindings: SourceScanBindings;
    readonly helperCalls: Map<ts.FunctionDeclaration, ts.CallExpression>;
    constructor(bindings: SourceScanBindings, helperCalls: Map<ts.FunctionDeclaration, ts.CallExpression>);
    isGitArgument(identifier: ts.Identifier): boolean;
    arrayLiteral(node: ts.ArrayLiteralExpression): SourceScanGitArgument[];
    forwardedArrays(parameter: ts.ParameterDeclaration): (SourceScanGitArgument[] | undefined)[] | undefined;
    appendArrayUses(symbol: ts.Symbol, declaration: ts.VariableDeclaration, call: ts.CallExpression, values: SourceScanGitArgument[]): boolean;
    isStraightAppend(append: ts.CallExpression, declaration: ts.VariableDeclaration, call: ts.CallExpression): boolean;
    executionContainer(node: ts.Node): ts.Node | undefined;
    constantArray(symbol: ts.Symbol, declaration: ts.Declaration, call: ts.CallExpression): SourceScanGitArgument[] | undefined;
    arrays(expression: ts.Expression | undefined, call: ts.CallExpression): (SourceScanGitArgument[] | undefined)[];
    shellPrefix(expression: ts.Expression | undefined): string | undefined;
    shellCandidates(expression: ts.Expression | undefined): (SourceScanGitArgument[] | undefined)[] | undefined;
    shellOptions(expression: ts.Expression | undefined): ShellMode;
    staticPropertyName(name: ts.PropertyName): string | undefined;
    shellProperty(property: ts.ObjectLiteralElementLike): ShellMode;
    processCandidates(call: ts.CallExpression, binding: ImportedBinding): (SourceScanGitArgument[] | undefined)[] | undefined;
}
export {};
