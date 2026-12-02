export interface CopyCollectTarget {
    prefix: string;
    patterns: string[];
    isFile: boolean;
}
export declare function parseCopyCollect(patterns: readonly string[]): CopyCollectTarget[];
export declare function inspectCopyCollect(input: {
    sourceRoot: string;
    targets: CopyCollectTarget[];
    environment: NodeJS.ProcessEnv;
}): Promise<void>;
export declare function collectCopyResults(input: {
    sourceRoot: string;
    copyRoot: string;
    copyIdentity: {
        dev: number;
        ino: number;
    };
    targets: CopyCollectTarget[];
    environment: NodeJS.ProcessEnv;
}): Promise<number>;
