import type * as ts from 'typescript';
import type { JsonValue } from '../pure/ledger.js';
import { AliasFiles } from './AliasFiles.js';
export declare class AliasToolConfig {
    private readonly files;
    private readonly compiler;
    private readonly modules;
    constructor(files: AliasFiles);
    private source;
    private readImport;
    private readVariables;
    private readStatement;
    private read;
    private checkInitialization;
    private moduleFor;
    private resolve;
    private officialCall;
    private projectFiles;
    private pluginReferences;
    object(expression: ts.Expression): Map<string, ts.Expression>;
    value(expression: ts.Expression): JsonValue;
    root(file: string): Map<string, ts.Expression>;
    plugins(expression: ts.Expression, basePath: string): string[];
}
