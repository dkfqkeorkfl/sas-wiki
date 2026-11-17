export type CopyPathRelation = 'same' | 'inside-source' | 'contains-source' | 'separate';
/**
 * Both paths must be absolute Linux real paths, with symlinks and .. resolved by the caller.
 * This function compares path segments only.
 */
export declare function relateCopyPaths(input: {
    source: string;
    destination: string;
}): CopyPathRelation;
export declare function copyPathContext(text: string, end: number): string;
export declare function inspectCopyPathBoundary(text: string, start: number, end: number): {
    matches: boolean;
    after: number;
};
export declare function mapCopyPaths(text: string, roots: {
    copyRoot: string;
    sourceRoot: string;
}): string;
