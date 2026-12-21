# WQSW Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict PII Isolation**: `/users/{userId}` documents contain `email`, `displayName`, and `photoURL`. Only `isOwner(userId)` or `isAdmin()` may read a user document; only `isAdmin()` may list `/users`.
2. **No Self-Assigned Roles**: `/users/{userId}` has no `role` or `isAdmin` field. Admin privileges come solely from `/admins/{uid}` or the bootstrapped verified admin email `daoecosystem@gmail.com`.
3. **Master Gate Relational Integrity**:
   - A thread at `/users/{userId}/threads/{threadId}` can only be created/updated if `/users/{userId}` exists and `userId == request.auth.uid`.
   - A message at `/users/{userId}/threads/{threadId}/messages/{messageId}` can only be created if the parent thread exists and its `userId == request.auth.uid`.
   - A request audit log at `/requests/{requestId}` can only be created if `incoming().userId == request.auth.uid` and `/users/{request.auth.uid}` exists.
4. **Immutable Audit Logs & Temporal Integrity**:
   - All `createdAt` fields must equal `request.time` on create and remain unchanged on update.
   - Non-admin users cannot update or delete `/requests/{requestId}` once written.
   - `requestCount` on `/users/{userId}` must start at `0` on create and can only increase by at most `+1` per user update.
5. **Query Enforcer**: Every `allow list` rule evaluates `resource.data.userId == request.auth.uid || isAdmin()` (never blanket `isSignedIn()`).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Ghost Field Escalation**: `create /users/u1` with `{ ..., isAdmin: true }`.
2. **Identity Spoofing on User Create**: User `u1` attempts `create /users/u2` with `uid: "u2"`.
3. **Unverified Admin Email Spoof**: User with `email: "daoecosystem@gmail.com"` and `email_verified: false` attempts `list /users`.
4. **Cross-User PII Read**: Authenticated user `u1` attempts `get /users/u2`.
5. **Blanket Request List Scrape**: Non-admin user `u1` attempts `list /requests` without `where('userId', '==', 'u1')`.
6. **Client Timestamp Tampering**: `create /requests/req1` with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
7. **Orphaned Request Injection**: User `u1` without a `/users/u1` document attempts `create /requests/req1`.
8. **Audit Log Tampering**: Non-admin user `u1` attempts `update /requests/req1` to rewrite `prompt` or `status`.
9. **Path ID Poisoning**: `create /requests/bad$id!!` with invalid characters or >128 bytes.
10. **Oversized Prompt DoW Attack**: `create /requests/req2` with `prompt` of length 5000 (> 4000 maxLength).
11. **Request Count Inflation**: User `u1` attempts `update /users/u1` setting `requestCount: 99999` (+99999 jump).
12. **Self-Grant Admin Document**: Non-admin user `u1` attempts `create /admins/u1` with `{ uid: "u1", email: "u1@example.com", grantedAt: request.time }`.
