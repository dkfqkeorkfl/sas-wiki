import { type TSESTree } from '@typescript-eslint/types';
import type { SourceCode } from 'eslint';
export declare function isNodeRequireBinding(sourceCode: SourceCode, identifier: TSESTree.Identifier): boolean;
