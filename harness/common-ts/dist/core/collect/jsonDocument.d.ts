import type { ValidationResult } from '../pure/result.js';
export interface JsonDocumentOptions {
    additionalFile?: string | URL;
    optionalAdditionalFile?: string | URL;
}
export declare function loadJsonDocument(options: JsonDocumentOptions, fileCode: string, description: string, optionsCode?: string): ValidationResult<{
    file: string;
    document: unknown;
    text: string;
} | undefined>;
