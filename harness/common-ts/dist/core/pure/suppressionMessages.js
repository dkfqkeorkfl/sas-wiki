const approvalProcedure = 'First obtain approval from the user or an authorized approver, then register a matching grant for this scope and count.';
export const missingSuppressionApprovalMessage = 'Missing approval ID. Add [approval:<id>] before the human reason. The ID must be nonempty and contain no whitespace or brackets. ' +
    approvalProcedure;
export const forbiddenSuppressionMessage = 'This suppression form is forbidden or unknown. Remove or replace the suppression.';
export function suppressionGrantMessage(item, problem, count = item.count ?? 1) {
    const id = 'id' in item ? item.id : item.approvalId;
    const cause = problem === 'count'
        ? 'Current usage exceeds the approved count.'
        : 'No matching approval ID and scope.';
    return `${cause} Observed approvalId=${JSON.stringify(id)}, type=${JSON.stringify(item.type)}, file=${JSON.stringify(item.file)}, targets=${JSON.stringify(item.targets)}, lines=${String(item.lines)}, count=${String(count)}; reason must also match exactly. ${approvalProcedure}`;
}
