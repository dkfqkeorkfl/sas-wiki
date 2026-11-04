export interface Diagnostic {
    code: string;
    path: string;
    message: string;
}
export type ValidationResult<T> = {
    ok: true;
    value: T;
} | {
    ok: false;
    diagnostics: Diagnostic[];
};
export declare function emptyResult(): {
    ok: true;
    value: null;
};
