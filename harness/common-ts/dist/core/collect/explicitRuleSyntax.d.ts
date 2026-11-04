import type * as ts from 'typescript';
import type { SourceSyntax } from './sourceSyntax.js';
import { SourceScanBindings } from './SourceScanBindings.js';
export interface ExplicitRuleSyntax extends SourceSyntax {
    constants: Map<string, ts.Expression>;
    providers: Map<string, string>;
    wrappers: Set<string>;
    bindings: SourceScanBindings;
    references: Map<ts.Symbol, ts.Identifier[]>;
}
export declare function explicitRuleSyntax(syntax: SourceSyntax): ExplicitRuleSyntax;
export declare function hasUnsafeExplicitReferences(expressions: readonly ts.Expression[], syntax: ExplicitRuleSyntax): boolean;
export declare function resolveExplicitExpression(expression: ts.Expression, syntax: ExplicitRuleSyntax): ts.Expression | undefined;
export declare function explicitPropertyName(name: ts.PropertyName, compiler: typeof ts): string | undefined;
export declare function explicitProperty(object: ts.ObjectLiteralExpression, name: string, syntax: ExplicitRuleSyntax): ts.Expression | undefined;
export declare function exportedExplicitBlocks(syntax: ExplicitRuleSyntax): ts.ObjectLiteralExpression[];
export declare function explicitApplicability(block: ts.ObjectLiteralExpression, targetFiles: readonly string[], syntax: ExplicitRuleSyntax): boolean | undefined;
export declare function hasAmbiguousExplicitProperties(object: ts.ObjectLiteralExpression, syntax: ExplicitRuleSyntax): boolean;
