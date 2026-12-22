import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth, signAccessToken } from './middleware.js';

export const authRouter = express.Router();

// Note: `.strip()` (Zod default) intentionally drops any client-supplied `role` field.
const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(100),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

function formatUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
  };
}

// POST /api/auth/signup — public registration ALWAYS receives role = 'fan'
authRouter.post('/signup', async (req, res, next) => {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'Invalid signup payload', 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors);
    }

    const email = parsed.data.email.toLowerCase();
    const { name, password } = parsed.data;
    const passwordHash = await bcrypt.hash(password, 10);
    const id = `user_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

    let user;
    try {
      const { rows } = await query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'fan')
         RETURNING id, name, email, role`,
        [id, name, email, passwordHash]
      );
      user = formatUser(rows[0]);
    } catch (err) {
      if (err?.code === '23505') {
        throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
      }
      throw err;
    }

    const token = signAccessToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/login
authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'Invalid login payload', 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors);
    }

    const email = parsed.data.email.toLowerCase();
    const { password } = parsed.data;

    const { rows } = await query(
      `SELECT id, name, email, password_hash, role
       FROM users
       WHERE LOWER(email) = LOWER($1)`,
      [email]
    );

    if (rows.length === 0) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const row = rows[0];
    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = formatUser(row);
    const token = signAccessToken(user);
    return res.json({ token, user });
  } catch (err) {
    return next(err);
  }
});

// GET /api/auth/me
authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: formatUser(req.user) });
});
