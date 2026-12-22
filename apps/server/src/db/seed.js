import bcrypt from 'bcryptjs';
import { env, CONVENTIONS } from '../config/env.js';
import { withTransaction, closePool, isDbConfigured } from '../lib/db.js';
import { logger } from '../lib/logger.js';

const TEAM_A = 'India';
const TEAM_B = 'Australia';

const INDIA_PLAYERS = [
  { id: 'ind_01', name: 'Rohit Sharma', teamId: TEAM_A },
  { id: 'ind_02', name: 'Shubman Gill', teamId: TEAM_A },
  { id: 'ind_03', name: 'Virat Kohli', teamId: TEAM_A },
  { id: 'ind_04', name: 'Suryakumar Yadav', teamId: TEAM_A },
  { id: 'ind_05', name: 'KL Rahul', teamId: TEAM_A },
  { id: 'ind_06', name: 'Hardik Pandya', teamId: TEAM_A },
  { id: 'ind_07', name: 'Ravindra Jadeja', teamId: TEAM_A },
  { id: 'ind_08', name: 'Kuldeep Yadav', teamId: TEAM_A },
  { id: 'ind_09', name: 'Jasprit Bumrah', teamId: TEAM_A },
  { id: 'ind_10', name: 'Mohammed Siraj', teamId: TEAM_A },
  { id: 'ind_11', name: 'Arshdeep Singh', teamId: TEAM_A },
];

const AUSTRALIA_PLAYERS = [
  { id: 'aus_01', name: 'Travis Head', teamId: TEAM_B },
  { id: 'aus_02', name: 'David Warner', teamId: TEAM_B },
  { id: 'aus_03', name: 'Mitchell Marsh', teamId: TEAM_B },
  { id: 'aus_04', name: 'Steve Smith', teamId: TEAM_B },
  { id: 'aus_05', name: 'Glenn Maxwell', teamId: TEAM_B },
  { id: 'aus_06', name: 'Marcus Stoinis', teamId: TEAM_B },
  { id: 'aus_07', name: 'Josh Inglis', teamId: TEAM_B },
  { id: 'aus_08', name: 'Pat Cummins', teamId: TEAM_B },
  { id: 'aus_09', name: 'Mitchell Starc', teamId: TEAM_B },
  { id: 'aus_10', name: 'Adam Zampa', teamId: TEAM_B },
  { id: 'aus_11', name: 'Josh Hazlewood', teamId: TEAM_B },
];

async function seed() {
  if (!isDbConfigured()) {
    logger.error('DATABASE_URL is not set. Update apps/server/.env before seeding.');
    process.exit(1);
  }

  const matchId = CONVENTIONS.DEMO_MATCH_ID;
  const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@krikbuzz.local';
  const adminName = process.env.SEED_ADMIN_NAME || 'Krikbuzz Admin';
  const adminPassword =
    process.env.SEED_ADMIN_PASSWORD || (env.NODE_ENV !== 'production' ? 'admin12345' : '');

  try {
    await withTransaction(async (client) => {
      // 1. Seed players
      for (const player of [...INDIA_PLAYERS, ...AUSTRALIA_PLAYERS]) {
        await client.query(
          `INSERT INTO players (id, name, team_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, team_id = EXCLUDED.team_id`,
          [player.id, player.name, player.teamId]
        );
      }

      // 2. Seed always-live demo match (never reset last_seq if match already exists)
      await client.query(
        `INSERT INTO matches (id, status, team_a, team_b, current_innings, last_seq)
         VALUES ($1, 'live', $2, $3, 1, 0)
         ON CONFLICT (id) DO NOTHING`,
        [matchId, TEAM_A, TEAM_B]
      );

      // 3. Seed innings 1 & 2
      await client.query(
        `INSERT INTO innings (id, match_id, innings_number, batting_team, bowling_team, status)
         VALUES
           ($1, $3, 1, $4, $5, 'live'),
           ($2, $3, 2, $5, $4, 'upcoming')
         ON CONFLICT (match_id, innings_number) DO NOTHING`,
        [`${matchId}_inn_1`, `${matchId}_inn_2`, matchId, TEAM_A, TEAM_B]
      );

      // 4. Seed initial scoreboard projection (do not overwrite an in-progress match)
      await client.query(
        `INSERT INTO match_state (
           match_id, innings_number, runs, wickets, legal_balls,
           current_over, total_overs, striker_id, non_striker_id, bowler_id
         )
         VALUES ($1, 1, 0, 0, 0, 1, 20, 'ind_01', 'ind_02', 'aus_09')
         ON CONFLICT (match_id) DO NOTHING`,
        [matchId]
      );

      // 5. Seed trusted admin user (only if password is available)
      if (adminPassword) {
        const passwordHash = await bcrypt.hash(adminPassword, 10);
        const existingAdmin = await client.query(
          'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
          [adminEmail]
        );
        if (existingAdmin.rowCount === 0) {
          await client.query(
            `INSERT INTO users (id, name, email, password_hash, role)
             VALUES ($1, $2, $3, $4, 'admin')`,
            ['user_admin_seed', adminName, adminEmail.toLowerCase(), passwordHash]
          );
          logger.info({ email: adminEmail }, 'Seeded admin user');
        } else {
          logger.debug({ email: adminEmail }, 'Admin user already exists');
        }
      } else {
        logger.warn('Skipping admin seed in production because SEED_ADMIN_PASSWORD is not set');
      }
    });

    logger.info({ matchId }, 'Database seed completed cleanly');
  } finally {
    await closePool();
  }
}

seed().catch((err) => {
  logger.error({ err }, 'Database seed failed');
  process.exit(1);
});
