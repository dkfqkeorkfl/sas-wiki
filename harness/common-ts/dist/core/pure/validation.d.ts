import { type AnySchema, type ErrorObject, type ValidateFunction } from 'ajv';
import type { Diagnostic } from './result.js';
export declare function createValidator<T>(schema: AnySchema, isStrictTuples?: boolean): ValidateFunction<T>;
export declare function compareText(left: string, right: string): number;
export declare function sortDiagnostics(diagnostics: Diagnostic[]): Diagnostic[];
export declare function schemaDiagnostics(errors: ErrorObject[] | null | undefined, prefix: string): Diagnostic[];
