import type { ValidationResult } from '../pure/result.js';
import type { SuppressionInvocation } from '../pure/suppressionInvocations.js';
export declare function copyWrapperArguments(words: string[]): string[] | undefined;
export declare function collectCopyWrapperInvocations(file: string, words: string[], collectWords: (words: string[], isPreparation: boolean) => ValidationResult<SuppressionInvocation[]>, hasAnalyzerLiteral: boolean): ValidationResult<SuppressionInvocation[]>;
