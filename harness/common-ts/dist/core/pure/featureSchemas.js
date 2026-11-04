import commentSchema from '#common-ts/schemas/comment-restrictions.schema' with { type: 'json' };
export const featureDefinitions = {
    documentation: {
        type: 'object',
        additionalProperties: false,
        required: ['headingRoots', 'patternIds'],
        properties: {
            documents: {
                $ref: '#/definitions/pathPatterns',
            },
            configComments: {
                $ref: '#/definitions/pathPatterns',
            },
            exclude: {
                $ref: '#/definitions/pathPatterns',
            },
            headingRoots: {
                type: 'array',
                minItems: 1,
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
            },
            patternIds: {
                type: 'array',
                minItems: 1,
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
            },
            historicalMarkers: {
                type: 'array',
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
            },
            historicalPrefixLength: {
                type: 'integer',
                minimum: 0,
                maximum: 9_007_199_254_740_991,
            },
        },
    },
    referencePatterns: {
        type: 'array',
        minItems: 1,
        items: {
            $ref: '#/definitions/referencePattern',
        },
    },
    referencePattern: commentSchema.properties.patterns.items,
    imports: {
        type: 'object',
        additionalProperties: false,
        properties: {
            boundaries: {
                $ref: '#/definitions/importBoundaries',
            },
            near: {
                $ref: '#/definitions/nearImports',
            },
            noTestUtils: {
                type: 'boolean',
            },
            aliases: {
                $ref: '#/definitions/importAliases',
            },
        },
    },
    importBoundaries: {
        type: 'object',
        additionalProperties: false,
        properties: {
            zones: {
                type: 'array',
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
                minItems: 1,
            },
            aliasHint: {
                type: 'string',
                minLength: 1,
            },
        },
        required: ['zones', 'aliasHint'],
    },
    nearImports: {
        type: 'object',
        additionalProperties: false,
        properties: {
            zones: {
                type: 'array',
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
                minItems: 1,
            },
            exclude: {
                $ref: '#/definitions/pathPatterns',
            },
            runtime: {
                $ref: '#/definitions/importRuntime',
            },
        },
        required: ['zones', 'runtime'],
    },
    importRuntime: {
        type: 'object',
        additionalProperties: false,
        properties: {
            kind: {
                type: 'string',
                enum: ['rawNodeTS', 'nodeEmitted', 'bundler', 'unknown'],
            },
            conditions: {
                type: 'array',
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
            },
            preserveSymlinks: {
                type: 'boolean',
            },
        },
        required: ['kind', 'conditions'],
    },
    importAliases: {
        type: 'object',
        additionalProperties: false,
        properties: {
            source: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    kind: {
                        type: 'string',
                        enum: ['tsconfig', 'packageImports'],
                    },
                    file: {
                        type: 'string',
                        minLength: 1,
                    },
                },
                required: ['kind', 'file'],
            },
            tools: {
                type: 'array',
                items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        kind: {
                            type: 'string',
                            enum: ['node', 'typescript', 'vite', 'vitest', 'stryker'],
                        },
                        file: {
                            type: 'string',
                            minLength: 1,
                        },
                    },
                    required: ['kind', 'file'],
                },
            },
        },
        required: ['source'],
    },
    pathPatterns: {
        type: 'array',
        items: {
            type: 'string',
        },
    },
    tokens: {
        type: 'array',
        uniqueItems: true,
        items: {
            type: 'string',
            pattern: '^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$',
        },
    },
    filenameCase: {
        type: 'object',
        additionalProperties: false,
        required: ['cases'],
        properties: {
            cases: {
                type: 'array',
                minItems: 1,
                uniqueItems: true,
                items: {
                    enum: ['camelCase', 'camelCaseWithAcronyms', 'kebabCase', 'pascalCase', 'snakeCase'],
                    type: 'string',
                },
            },
            allowFiles: {
                $ref: '#/definitions/pathPatterns',
            },
        },
    },
    directoryNames: {
        type: 'object',
        additionalProperties: false,
        required: ['roots'],
        properties: {
            roots: {
                type: 'array',
                minItems: 1,
                items: {
                    type: 'string',
                },
            },
            allowTestUtils: {
                $ref: '#/definitions/pathPatterns',
            },
            forbiddenNames: {
                type: 'array',
                uniqueItems: true,
                items: {
                    type: 'string',
                    minLength: 1,
                },
            },
        },
    },
    filenameRoles: {
        type: 'object',
        additionalProperties: false,
        required: ['roleSuffixes'],
        properties: {
            roleSuffixes: {
                $ref: '#/definitions/tokens',
            },
            allowFiles: {
                $ref: '#/definitions/pathPatterns',
            },
        },
    },
    testRoot: {
        type: 'object',
        additionalProperties: false,
        required: ['pattern', 'extensions', 'targetCase', 'selfTail', 'sourceScanTail'],
        properties: {
            pattern: {
                type: 'string',
            },
            extensions: {
                type: 'array',
                minItems: 1,
                uniqueItems: true,
                items: {
                    type: 'string',
                    enum: ['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx'],
                },
            },
            targetCase: {
                type: 'string',
                enum: ['identifier', 'kebabCase', 'mixed'],
            },
            selfTail: {
                type: 'boolean',
            },
            sourceScanTail: {
                type: 'boolean',
            },
        },
    },
};
export const testFilenameOptionsSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['roots', 'placement', 'kinds', 'roleSuffixes'],
    properties: {
        roots: {
            type: 'array',
            minItems: 1,
            items: {
                $ref: '#/definitions/testRoot',
            },
        },
        placement: {
            enum: ['testsDir', 'mirror'],
            type: 'string',
        },
        kinds: {
            $ref: '#/definitions/tokens',
        },
        forbiddenPatterns: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        roleSuffixes: {
            $ref: '#/definitions/tokens',
        },
    },
};
export const namingOptionsSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
        filenameCase: {
            $ref: '#/definitions/filenameCase',
        },
        directoryNames: {
            $ref: '#/definitions/directoryNames',
        },
        filenameRoles: {
            $ref: '#/definitions/filenameRoles',
        },
        checkExportMatch: {
            type: 'boolean',
        },
    },
};
