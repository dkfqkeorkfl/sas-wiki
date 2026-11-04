import type { ValidationResult } from './result.js';
export type SuppressionAnalyzer = 'eslint' | 'stylelint' | 'secretlint' | 'vitest' | 'stryker' | 'jscpd' | 'knip' | 'typescript';
export type SuppressionGate = 'lint' | 'typecheck' | 'test' | 'coverage' | 'mutation' | 'report';
export interface SuppressionInvocation {
    analyzer: SuppressionAnalyzer;
    file: string;
    cwd: string;
    gate: SuppressionGate;
    argv: string[];
    policy: {
        requiredArgv: string[];
        requiredTargets?: string[];
    };
    failurePropagation?: 'proven' | 'swallowed' | 'unknown';
}
export interface SuppressionInvocationInput {
    invocations: SuppressionInvocation[];
}
export declare function checkSuppressionInvocations(input: unknown): ValidationResult<{
    checked: true;
}>;
