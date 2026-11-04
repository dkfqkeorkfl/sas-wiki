import { type TSESTree } from '@typescript-eslint/types';
import type { SourceCode } from 'eslint';
import { type BindingOrigin } from './bindings.js';
export declare function repositoryModuleOrigin(sourceCode: SourceCode, expression: TSESTree.Node, seen?: Set<import("eslint").Scope.Variable>, isAwaited?: boolean): BindingOrigin | undefined;
export declare function globMemberPath(origin: BindingOrigin): string[];
export declare function isGlobInstance(sourceCode: SourceCode, expression: TSESTree.Node): boolean;
