# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Duplicate Vote Prevention**: A signed-in user may create at most one `ballotLocks/{electionId}_{userId}` document per open election, and the lock ID must equal `electionId + '_' + request.auth.uid`. Ballot locks cannot be updated or deleted by voters.
2. **Anonymous Ballot Decoupling**: `ballots/{ballotId}` documents contain only `electionId`, `organizationId`, `receiptHash`, `isInvalid`, `selections` (bounded `<= 30`), and `castAt`. No `voterUid` or PII is stored on the ballot.
3. **RBAC Privilege Isolation**: A user creating their own `/users/{userId}` document cannot self-assign `super_admin`, `org_admin`, or `election_officer`; self-registration is strictly constrained to `role == 'voter'` unless performed by a verified `Super Admin`.
4. **PII Isolation**: Email, phone, 2FA secrets, and bcrypt password hashes live under `/users/{userId}/private/pii` and are readable/writable only by the owning user (`request.auth.uid == userId`) or a verified `Super Admin`.
5. **Immutable Audit Trail**: `/auditLogs/{logId}` entries can be created by signed-in users for their own `actorUid`, but can never be modified or deleted.
6. **Path ID & Size Enforcement**: All document IDs match `^[a-zA-Z0-9_-]{1,128}$` and every string/array field enforces strict upper bounds.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-Promotion to Super Admin**: Unprivileged user writes `{ uid: auth.uid, role: 'super_admin', ... }` to `/users/{auth.uid}`.
2. **Shadow Field Injection on Profile**: User adds `{ isVerifiedAdmin: true }` alongside allowed fields.
3. **Duplicate Ballot Lock**: User attempts to overwrite or update an existing `/ballotLocks/el1_user1`.
4. **Spoofed Ballot Lock ID**: User tries creating `/ballotLocks/el1_otherUser` with `voterUid: auth.uid`.
5. **Voting in Closed Election**: User submits ballot/lock when `elections/el1.status != 'open'`.
6. **PII Scraping**: Signed-in user reads `/users/otherUser/private/pii`.
7. **Unverified Email Admin Spoof**: Token has `email == 'opiasadeejay399@gmail.com'` but `email_verified == false`.
8. **1MB String Poisoning**: User submits a 10,000-character string in `title` or `displayName`.
9. **Audit Log Tampering**: User attempts `update` or `delete` on `/auditLogs/log1`.
10. **Forged Audit Actor**: User creates `/auditLogs/log2` with `actorUid: 'admin_uid'` != `request.auth.uid`.
11. **Unbounded Ballot Array**: User sends `selections` with > 30 elements in `/ballots/b1`.
12. **Voter Self-Approval**: Voter updates `/voters/v1` to change `approvalStatus: 'approved'`.
