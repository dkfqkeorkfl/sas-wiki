export declare const copyMarkerName = "source";
export declare const copyLockName = "lock";
export declare const copyManifestName = "manifest.json";
export declare const copyProgressName = "in-progress.json";
export interface CopyLocation {
    sourceRoot: string;
    destination: string;
    copyRoot: string;
    isNew: boolean;
}
export declare function inspectCopyDestination(sourceRoot: string, destination: string): Promise<CopyLocation>;
