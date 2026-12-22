import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { query } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

function extractBearerToken(req) {
  const header = req.get('authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token;
}

/**
 * Validates the Bearer JWT and hydrates req.user from PostgreSQL so revoked/deleted
 * users or updated roles take effect immediately.
 */
export async function requireAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    let payload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET);
    } catch (err) {
      const isExpired = err?.name === 'TokenExpiredError';
      throw new AppError(
        401,
        isExpired ? 'Access token expired' : 'Invalid access token',
        isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN'
      );
    }

    const { rows } = await query(
      'SELECT id, name, email, role FROM users WHERE id = $1',
      [payload.sub]
    );

    if (rows.length === 0) {
      throw new AppError(401, 'User account not found', 'UNAUTHORIZED');
    }

    req.user = rows[0];
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Server-side RBAC guard. Never rely on hiding UI controls.
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'Insufficient permissions', 'FORBIDDEN'));
    }
    return next();
  };
}
