export declare const copyArgumentOptions: {
    readonly dest: {
        readonly type: "string";
    };
    readonly mode: {
        readonly type: "string";
    };
    readonly also: {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'exclude-submodule': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly prepare: {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'prepare-when': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly collect: {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'map-paths': {
        readonly type: "boolean";
    };
    readonly 'max-size': {
        readonly type: "string";
    };
    readonly format: {
        readonly type: "string";
    };
    readonly output: {
        readonly type: "string";
    };
    readonly 'base-path': {
        readonly type: "string";
    };
};
export declare function readCopyArguments(arguments_: string[]): {
    readonly action: "sync" | "run";
    readonly values: {
        dest?: string | undefined;
        mode?: string | undefined;
        also?: string[] | undefined;
        'exclude-submodule'?: string[] | undefined;
        prepare?: string[] | undefined;
        'prepare-when'?: string[] | undefined;
        collect?: string[] | undefined;
        'map-paths'?: boolean | undefined;
        'max-size'?: string | undefined;
        format?: string | undefined;
        output?: string | undefined;
        'base-path'?: string | undefined;
    };
    readonly tokens: ({
        kind: "positional";
        index: number;
        value: string;
    } | {
        kind: "option-terminator";
        index: number;
    } | {
        kind: "option";
        index: number;
        name: "format";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "mode";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "dest";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "also";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "exclude-submodule";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "prepare";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "prepare-when";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "collect";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "map-paths";
        rawName: string;
        value: undefined;
        inlineValue: undefined;
    } | {
        kind: "option";
        index: number;
        name: "max-size";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "output";
        rawName: string;
        value: string;
        inlineValue: boolean;
    } | {
        kind: "option";
        index: number;
        name: "base-path";
        rawName: string;
        value: string;
        inlineValue: boolean;
    })[];
};
