export declare const featureDefinitions: {
    documentation: {
        type: string;
        additionalProperties: boolean;
        required: string[];
        properties: {
            documents: {
                $ref: string;
            };
            configComments: {
                $ref: string;
            };
            exclude: {
                $ref: string;
            };
            headingRoots: {
                type: string;
                minItems: number;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
            };
            patternIds: {
                type: string;
                minItems: number;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
            };
            historicalMarkers: {
                type: string;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
            };
            historicalPrefixLength: {
                type: string;
                minimum: number;
                maximum: number;
            };
        };
    };
    referencePatterns: {
        type: string;
        minItems: number;
        items: {
            $ref: string;
        };
    };
    referencePattern: {
        type: string;
        additionalProperties: boolean;
        required: string[];
        properties: {
            id: {
                type: string;
                minLength: number;
            };
            regex: {
                type: string;
                minLength: number;
            };
            message: {
                type: string;
                minLength: number;
            };
        };
    };
    imports: {
        type: string;
        additionalProperties: boolean;
        properties: {
            boundaries: {
                $ref: string;
            };
            near: {
                $ref: string;
            };
            noTestUtils: {
                type: string;
            };
            aliases: {
                $ref: string;
            };
        };
    };
    importBoundaries: {
        type: string;
        additionalProperties: boolean;
        properties: {
            zones: {
                type: string;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
                minItems: number;
            };
            aliasHint: {
                type: string;
                minLength: number;
            };
        };
        required: string[];
    };
    nearImports: {
        type: string;
        additionalProperties: boolean;
        properties: {
            zones: {
                type: string;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
                minItems: number;
            };
            exclude: {
                $ref: string;
            };
            runtime: {
                $ref: string;
            };
        };
        required: string[];
    };
    importRuntime: {
        type: string;
        additionalProperties: boolean;
        properties: {
            kind: {
                type: string;
                enum: string[];
            };
            conditions: {
                type: string;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
            };
            preserveSymlinks: {
                type: string;
            };
        };
        required: string[];
    };
    importAliases: {
        type: string;
        additionalProperties: boolean;
        properties: {
            source: {
                type: string;
                additionalProperties: boolean;
                properties: {
                    kind: {
                        type: string;
                        enum: string[];
                    };
                    file: {
                        type: string;
                        minLength: number;
                    };
                };
                required: string[];
            };
            tools: {
                type: string;
                items: {
                    type: string;
                    additionalProperties: boolean;
                    properties: {
                        kind: {
                            type: string;
                            enum: string[];
                        };
                        file: {
                            type: string;
                            minLength: number;
                        };
                    };
                    required: string[];
                };
            };
        };
        required: string[];
    };
    pathPatterns: {
        type: string;
        items: {
            type: string;
        };
    };
    tokens: {
        type: string;
        uniqueItems: boolean;
        items: {
            type: string;
            pattern: string;
        };
    };
    filenameCase: {
        type: string;
        additionalProperties: boolean;
        required: string[];
        properties: {
            cases: {
                type: string;
                minItems: number;
                uniqueItems: boolean;
                items: {
                    enum: string[];
                    type: string;
                };
            };
            allowFiles: {
                $ref: string;
            };
        };
    };
    directoryNames: {
        type: string;
        additionalProperties: boolean;
        required: string[];
        properties: {
            roots: {
                type: string;
                minItems: number;
                items: {
                    type: string;
                };
            };
            allowTestUtils: {
                $ref: string;
            };
            forbiddenNames: {
                type: string;
                uniqueItems: boolean;
                items: {
                    type: string;
                    minLength: number;
                };
            };
        };
    };
    filenameRoles: {
        type: string;
        additionalProperties: boolean;
        required: string[];
        properties: {
            roleSuffixes: {
                $ref: string;
            };
            allowFiles: {
                $ref: string;
            };
        };
    };
    testRoot: {
        type: string;
        additionalProperties: boolean;
        required: string[];
        properties: {
            pattern: {
                type: string;
            };
            extensions: {
                type: string;
                minItems: number;
                uniqueItems: boolean;
                items: {
                    type: string;
                    enum: string[];
                };
            };
            targetCase: {
                type: string;
                enum: string[];
            };
            selfTail: {
                type: string;
            };
            sourceScanTail: {
                type: string;
            };
        };
    };
};
export declare const testFilenameOptionsSchema: {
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
export declare const namingOptionsSchema: {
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
