import { type ValidationResult } from './result.js';
export interface RepositoryEnumerationFact {
    file: string;
    module: 'fs' | 'fs/promises' | 'glob' | 'fast-glob' | 'tinyglobby';
    method: string;
}
export declare function checkRepositoryEnumeration(fact: RepositoryEnumerationFact): ValidationResult<null>;
