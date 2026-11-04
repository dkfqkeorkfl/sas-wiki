/**
Values after a spread or dynamic expression remain unknown; no command is executed.
*/
export type SourceScanGitArgument = string | undefined;
export interface SourceScanGitEffect {
    readsText: boolean;
    collectsFiles: boolean;
    unresolved: boolean;
}
export declare function classifySourceScanGit(arguments_: readonly SourceScanGitArgument[] | undefined): SourceScanGitEffect;
/**
A deliberately bounded shell tokenizer: quoting and escapes, without expansion or operators.
*/
export declare function sourceScanShellWords(text: string): string[] | undefined;
