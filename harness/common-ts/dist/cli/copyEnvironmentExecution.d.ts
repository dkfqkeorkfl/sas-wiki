export declare function inspectCopyEnvironment(sourceRoot: string, environment: NodeJS.ProcessEnv, cwd: string): Promise<void>;
export declare function copyGitEnvironment(sourceRoot: string, environment: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv>;
export declare function createCopyEnvironment(input: {
    sourceRoot: string;
    copyRoot: string;
    environment: NodeJS.ProcessEnv;
}): Promise<NodeJS.ProcessEnv>;
