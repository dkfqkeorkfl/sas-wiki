import { type TestFilenameOptions } from './naming.js';
import { type ValidationResult } from './result.js';
export interface TargetOverride {
    test: string;
    targets: readonly string[];
    reason: string;
}
export interface TestTargetOptions {
    tests: TestFilenameOptions;
    sourceExtensions: readonly string[];
    exclude: readonly string[];
    excludeKinds: readonly string[];
    e2ePatterns: readonly string[];
    mirrorRoots?: readonly {
        testRoot: string;
        sourceRoot: string;
    }[];
    targetOverrides?: readonly TargetOverride[];
}
export interface TestTargetFacts {
    testPaths: readonly string[];
    sourcePaths: readonly string[];
    options: TestTargetOptions;
}
export declare const testTargetOptionsSchema: {
    type: string;
    additionalProperties: boolean;
    required: string[];
    properties: {
        tests: {
            type: string;
            additionalProperties: boolean;
            required: string[];
            properties: {
                roots: {
                    type: string;
                    minItems: number;
                    items: {
                        $ref: string;
                    };
                };
                placement: {
                    enum: string[];
                    type: string;
                };
                kinds: {
                    $ref: string;
                };
                forbiddenPatterns: {
                    type: string;
                    items: {
                        type: string;
                    };
                };
                roleSuffixes: {
                    $ref: string;
                };
            };
        };
        sourceExtensions: {
            minItems: number;
            uniqueItems: boolean;
            type: string;
            items: {
                type: string;
                minLength: number;
            };
        };
        exclude: {
            type: string;
            items: {
                type: string;
                minLength: number;
            };
        };
        excludeKinds: {
            type: string;
            items: {
                type: string;
                minLength: number;
            };
        };
        e2ePatterns: {
            type: string;
            items: {
                type: string;
                minLength: number;
            };
        };
        mirrorRoots: {
            type: string;
            items: {
                type: string;
                additionalProperties: boolean;
                required: string[];
                properties: {
                    testRoot: {
                        type: string;
                    };
                    sourceRoot: {
                        type: string;
                    };
                };
            };
        };
        targetOverrides: {
            type: string;
            items: {
                type: string;
                additionalProperties: boolean;
                required: string[];
                properties: {
                    test: {
                        type: string;
                    };
                    targets: {
                        minItems: number;
                        uniqueItems: boolean;
                        type: string;
                        items: {
                            type: string;
                            minLength: number;
                        };
                    };
                    reason: {
                        type: string;
                    };
                };
            };
        };
    };
};
export declare function isTargetSource(file: string, options: TestTargetOptions): boolean;
export declare function validateTestTargetFacts(input: unknown): ValidationResult<TestTargetFacts>;
export declare function checkTestTargets(input: unknown): ValidationResult<null>;
