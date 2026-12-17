# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Approval Gate Isolation**: Unauthenticated or `pending` / `rejected` users cannot read or list `/findings`, `/closures`, or `/mis_datasets`.
2. **Self-Role Escalation Prevention**: New non-super-admin registrations in `/users/{userId}` must strictly default to `role: "user"` and `status: "pending"`. Users cannot promote their own `role` or `status`.
3. **PII Isolation**: Only the profile owner (`uid == request.auth.uid`) or an approved `admin`/`super_admin` can `get` `/users/{userId}`. Only admins can `list` `/users`.
4. **Admin-Only Findings Creation & Deletion**: Standard approved users cannot create or delete `/findings` or `/mis_datasets`.
5. **Atomic Closure Workflow**: A `/closures/{closureId}` document cannot exist without a valid parent `/findings/{findingId}`, and its creation must atomically transition the finding status to `Pending Verification` or `Closed` in the same batch (`getAfter`).
6. **Terminal State Locking**: Once a finding reaches `status == "Closed"`, standard users cannot reopen or modify it; only an approved Admin can override or reopen it.
7. **Temporal & Identity Integrity**: `createdAt` and `updatedAt` must equal `request.time`, `createdAt` and creator UIDs are immutable after creation, and all IDs must match `^[a-zA-Z0-9_\-]+$` within strict length bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read on `/findings/{findingId}` -> `PERMISSION_DENIED`
2. Pending user attempting to list `/findings` -> `PERMISSION_DENIED`
3. Newly signed-in standard user registering `/users/{uid}` with `role: "admin"` and `status: "approved"` -> `PERMISSION_DENIED`
4. Standard user updating own `/users/{uid}` with `status: "approved"` -> `PERMISSION_DENIED`
5. Standard user reading another user's `/users/{otherUid}` PII document -> `PERMISSION_DENIED`
6. Standard user creating a new `/findings/{findingId}` -> `PERMISSION_DENIED`
7. Standard user updating a finding's `severity` or `title` -> `PERMISSION_DENIED`
8. Standard user updating a finding that is already `status: "Closed"` -> `PERMISSION_DENIED`
9. Shadow field injection (`isAdmin: true` or `extraField: "hack"`) on `/findings/{findingId}` update -> `PERMISSION_DENIED`
10. Unverified email token (`email_verified: false`) attempting any write -> `PERMISSION_DENIED`
11. Orphaned closure creation referencing a non-existent `findingId` -> `PERMISSION_DENIED`
12. Resource poisoning: creating a document with a 500-character ID or 20KB title -> `PERMISSION_DENIED`
