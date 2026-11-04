import { type TSESTree } from '@typescript-eslint/types';
import type { SourceCode } from 'eslint';
import type { RepositoryEnumerationFact } from '../core/pure/repositoryEnumeration.js';
export interface RepositoryEnumerationSite {
    fact: RepositoryEnumerationFact;
    node: TSESTree.Node;
}
export declare function collectRepositoryEnumerationSites(sourceCode: SourceCode, file: string): RepositoryEnumerationSite[];
