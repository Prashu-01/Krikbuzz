/**
 * Auth module boundary (Step 1)
 * Endpoints: POST /api/auth/signup, POST /api/auth/login, GET /api/auth/me
 * Security: Argon2id/bcrypt hashing, JWT Bearer auth, public signup always assigns 'fan'.
 */
export const moduleName = 'auth';
