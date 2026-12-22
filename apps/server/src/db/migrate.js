import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool, isDbConfigured } from '../lib/db.js';
import { logger } from '../lib/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

async function runMigrations() {
  if (!isDbConfigured()) {
    logger.error('DATABASE_URL is not set. Update apps/server/.env before running migrations.');
    process.exit(1);
  }

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = (await fs.readdir(MIGRATIONS_DIR))
      .filter((file) => file.endsWith('.sql'))
      .sort();

    if (files.length === 0) {
      logger.info('No SQL migration files found yet (schema migrations start in Step 1).');
      return;
    }

    const { rows: appliedRows } = await client.query('SELECT id FROM schema_migrations');
    const applied = new Set(appliedRows.map((row) => row.id));

    for (const file of files) {
      if (applied.has(file)) {
        logger.debug({ migration: file }, 'Migration already applied');
        continue;
      }

      const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      logger.info({ migration: file }, 'Applying migration');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
        await client.query('COMMIT');
        logger.info({ migration: file }, 'Migration applied');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    logger.info('Database migrations complete');
  } finally {
    client.release();
    await closePool();
  }
}

runMigrations().catch((err) => {
  logger.error({ err }, 'Migration runner failed');
  process.exit(1);
});
