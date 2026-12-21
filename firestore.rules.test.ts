/**
 * Firestore Security Rules Test Specification (Dirty Dozen Adversarial Suite)
 * Verifies all 12 adversarial payloads from security_spec.md are denied by firestore.rules.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Ghost field privilege escalation on user profile',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'create',
    path: '/users/u1',
    payload: {
      uid: 'u1',
      displayName: 'User One',
      email: 'u1@example.com',
      photoURL: '',
      provider: 'google',
      requestCount: 0,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity spoofing creating another user profile',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'create',
    path: '/users/u2',
    payload: { uid: 'u2', displayName: 'Spoof', email: 'u2@example.com', photoURL: '', provider: 'google', requestCount: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified bootstrapped admin email spoofing',
    actor: { uid: 'attacker', email: 'daoecosystem@gmail.com', email_verified: false },
    operation: 'list',
    path: '/users',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-user PII read',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'get',
    path: '/users/u2',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Blanket request list scrape by non-admin',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'list',
    path: '/requests',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client timestamp tampering on request log create',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'create',
    path: '/requests/req1',
    payload: { id: 'req1', userId: 'u1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned request without parent user profile',
    actor: { uid: 'ghost_user', email: 'ghost@example.com', email_verified: true },
    operation: 'create',
    path: '/requests/req_orphan',
    payload: { id: 'req_orphan', userId: 'ghost_user' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Non-admin audit log mutation',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'update',
    path: '/requests/req1',
    payload: { prompt: 'tampered' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning with illegal characters',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'create',
    path: '/requests/bad$id!!',
    payload: { id: 'bad$id!!', userId: 'u1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized prompt string beyond 4000 maxLength',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'create',
    path: '/requests/req_big',
    payload: { id: 'req_big', userId: 'u1', prompt: 'x'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Request count jump inflation on user update',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'update',
    path: '/users/u1',
    payload: { requestCount: 99999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Non-admin self-grant in /admins collection',
    actor: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    operation: 'create',
    path: '/admins/u1',
    payload: { uid: 'u1', email: 'u1@example.com' },
    expected: 'PERMISSION_DENIED',
  },
];
