import { readFileSync } from 'node:fs';
function failure(code, file, message) {
    return { ok: false, diagnostics: [{ code, path: file, message }] };
}
export function loadJsonDocument(options, fileCode, description, optionsCode = fileCode) {
    if (options.additionalFile !== undefined && options.optionalAdditionalFile !== undefined)
        return failure(optionsCode, '/additionalFile', 'Choose either a required or an optional additional file.');
    const file = options.additionalFile ?? options.optionalAdditionalFile;
    if (file === undefined)
        return { ok: true, value: undefined };
    const location = String(file);
    try {
        const text = readFileSync(file, 'utf8');
        const document = JSON.parse(text);
        return { ok: true, value: { file: location, document, text } };
    }
    catch (error) {
        if (options.optionalAdditionalFile !== undefined &&
            error instanceof Error &&
            'code' in error &&
            error.code === 'ENOENT')
            return { ok: true, value: undefined };
        return failure(fileCode, location, error instanceof SyntaxError
            ? `Use valid JSON in the ${description} file.`
            : `Cannot read the ${description} file. Check that the path exists and is readable.`);
    }
}
