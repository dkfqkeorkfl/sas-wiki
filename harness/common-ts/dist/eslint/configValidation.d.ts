import type { ValidationResult } from '../core/pure/result.js';
import type { CommentConfigOptions, FeatureScope, NamingConfigOptions, PathConfigOptions, SuppressionConfigOptions, VitestConfigOptions } from './config.js';
declare const scopes: {
    repositoryScan: {};
    vitest: {
        globals: {
            type: string;
        };
        restrictedMethods: {
            type: string;
            propertyNames: {
                minLength: number;
                pattern: string;
            };
            additionalProperties: {
                type: string[];
            };
        };
        vitestPlugin: {
            type: string;
        };
    };
    comments: {
        patterns: {
            $ref: string;
        };
        titlePatterns: {
            $ref: string;
        };
        code: {
            type: string;
        };
        testFiles: {
            $ref: string;
        };
        vitestPlugin: {
            type: string;
        };
    };
    naming: {
        productFiles: {
            $ref: string;
        };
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
        naming: {
            type: string;
            additionalProperties: boolean;
            properties: {
                filenameCase: {
                    $ref: string;
                };
                directoryNames: {
                    $ref: string;
                };
                filenameRoles: {
                    $ref: string;
                };
                checkExportMatch: {
                    type: string;
                };
            };
        };
        unicornPlugin: {
            type: string;
        };
    };
    paths: {
        productFiles: {
            $ref: string;
        };
        testFiles: {
            $ref: string;
        };
        testSupportFiles: {
            $ref: string;
        };
        imports: {
            $ref: string;
        };
        repoRoot: {
            type: string;
        };
        aliasSource: {
            type: string;
            additionalProperties: boolean;
            required: string[];
            properties: {
                kind: {
                    enum: string[];
                };
                file: {
                    type: string;
                    minLength: number;
                };
                aliases: {
                    type: string;
                };
                declarationFiles: {
                    type: string;
                    minItems: number;
                    uniqueItems: boolean;
                    items: {
                        type: string;
                        minLength: number;
                    };
                };
            };
        };
    };
};
type FactoryOptions = FeatureScope & Partial<NamingConfigOptions & PathConfigOptions & CommentConfigOptions & VitestConfigOptions>;
export declare function validateSuppressionFactoryOptions(input: unknown): ValidationResult<SuppressionConfigOptions & {
    ignores: string[];
    testFiles: string[];
}>;
export declare function hasFactoryOptions(input: unknown, kind: keyof typeof scopes): input is FactoryOptions;
interface NormalizedScope extends FeatureScope {
    ignores: string[];
    productFiles?: string[];
    testFiles?: string[];
    testSupportFiles?: string[];
    filenameCaseAllowFiles: string[];
}
export declare function validateFactoryOptions(input: unknown, kind: keyof typeof scopes): ValidationResult<NormalizedScope>;
export {};
