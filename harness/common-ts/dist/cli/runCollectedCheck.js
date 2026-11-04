export async function runCollectedCheck(checkId, collect, check) {
    try {
        const collected = await collect();
        if (!collected.ok)
            return { checkId, status: 'error', diagnostics: collected.diagnostics };
        const checked = check(collected.value);
        return {
            checkId,
            status: checked.ok ? 'pass' : 'violation',
            diagnostics: checked.ok ? [] : checked.diagnostics,
        };
    }
    catch {
        return {
            checkId,
            status: 'error',
            diagnostics: [
                { code: `${checkId}/internal`, path: '', message: 'The check could not complete.' },
            ],
        };
    }
}
