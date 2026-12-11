/**
 * Conservative, read-only merge review preparation.
 * This intentionally does not pair members or write merge_records: the client's
 * final matching criteria and meaning of a merge still require approval.
 */
function buildMergePreview({ members = [], stages = [], assignments = [], mergeRecords = [] }) {
  const stageById = new Map(stages.map(stage => [stage.id, stage]));
  const activeAssignmentMemberIds = new Set();
  for (const assignment of assignments) {
    if (['awaiting_payment', 'proof_submitted'].includes(assignment.status)) {
      activeAssignmentMemberIds.add(assignment.payer_id);
      activeAssignmentMemberIds.add(assignment.recipient_id);
    }
  }

  const historyByMember = new Map();
  for (const merge of mergeRecords) {
    if (!['completed', 'pending'].includes(merge.status)) continue;
    historyByMember.set(merge.member_a, (historyByMember.get(merge.member_a) || 0) + 1);
    historyByMember.set(merge.member_b, (historyByMember.get(merge.member_b) || 0) + 1);
  }

  const rows = members.map(member => {
    const stage = member.stage_id ? stageById.get(member.stage_id) : null;
    const blockers = [];
    if (member.status !== 'active') blockers.push('account_not_active');
    if (!stage || !stage.active) blockers.push('no_active_stage');
    if (activeAssignmentMemberIds.has(member.id)) blockers.push('active_payment_assignment');
    return {
      memberId: member.id,
      name: member.full_name,
      stageId: stage?.id || null,
      stageName: stage?.name || null,
      stagePosition: stage?.position ?? null,
      reviewable: blockers.length === 0,
      blockers,
      priorMergeCount: historyByMember.get(member.id) || 0
    };
  });

  const groups = new Map();
  for (const row of rows.filter(item => item.reviewable)) {
    const key = row.stageId;
    if (!groups.has(key)) groups.set(key, { stageId: row.stageId, stageName: row.stageName, stagePosition: row.stagePosition, members: [] });
    groups.get(key).members.push(row);
  }
  const stageGroups = [...groups.values()].sort((a, b) => a.stagePosition - b.stagePosition);
  return {
    generatedAt: new Date().toISOString(),
    mode: 'read_only_preview',
    executionEnabled: false,
    notice: 'These are review candidates only, not approved matches. Final merge matching rules, repeat-merge policy, and member details shared must be approved before merge execution is enabled.',
    summary: {
      membersReviewed: rows.length,
      reviewableMembers: rows.filter(row => row.reviewable).length,
      blockedMembers: rows.filter(row => !row.reviewable).length,
      stageGroups: stageGroups.length,
      groupsWithPotentialPair: stageGroups.filter(group => group.members.length >= 2).length
    },
    stageGroups,
    blockedMembers: rows.filter(row => !row.reviewable)
  };
}
module.exports = { buildMergePreview };
