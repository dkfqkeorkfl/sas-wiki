const approvalProcedure = 'First obtain approval from the user or an authorized approver, then register a matching grant for this scope and count.';
export const missingSuppressionApprovalMessage = 'Missing approval ID. Add [approval:<id>] after the directive. The ID must be nonempty and contain no whitespace or brackets. ' +
    approvalProcedure;
const forbiddenSuppressionMessage = 'This suppression marker has no matching opening. Remove it or add its matching opening marker.';
const rejectionMessages = {
    'unclosed-range': 'Close the suppression range with its matching end marker.',
};
export function suppressionRejection(reason) {
    return reason
        ? { reason, message: rejectionMessages[reason] }
        : { message: forbiddenSuppressionMessage };
}
export function suppressionGrantMessage(item, problem, count = item.count ?? 1) {
    const id = 'id' in item ? item.id : item.approvalId;
    const cause = problem === 'count'
        ? 'Current usage exceeds the approved count.'
        : 'No matching approval ID and scope.';
    return `${cause} Observed approvalId=${JSON.stringify(id)}, type=${JSON.stringify(item.type)}, file=${JSON.stringify(item.file)}, directive=${JSON.stringify(item.directive)}, lines=${String(item.lines)}, count=${String(count)}. ${approvalProcedure}`;
}
