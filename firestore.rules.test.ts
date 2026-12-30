// Verification suite for the Dirty Dozen security invariants defined in security_spec.md
export const DIRTY_DOZEN_CASES = [
  { name: 'Self-promotion to super_admin', path: '/users/u1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection (isVerifiedAdmin)', path: '/users/u1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Duplicate ballot lock overwrite', path: '/ballotLocks/el1_u1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Spoofed ballot lock ID', path: '/ballotLocks/el1_other', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Voting in closed election', path: '/ballots/b1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'PII scraping on another user', path: '/users/u2/private/pii', operation: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email admin spoof', path: '/organizations/o1', operation: 'delete', expected: 'PERMISSION_DENIED' },
  { name: '1MB string poisoning', path: '/organizations/o1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Audit log tampering', path: '/auditLogs/log1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Forged audit actorUid', path: '/auditLogs/log2', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Unbounded ballot selections array', path: '/ballots/b2', operation: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Voter self-approval', path: '/voters/v1', operation: 'update', expected: 'PERMISSION_DENIED' },
] as const;
