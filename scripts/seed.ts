/**
 * Seed script — inserts demo users for development/testing.
 * Run: ts-node scripts/seed.ts
 * Full implementation in Task 2.
 */
import { Pool } from "pg";
import * as bcrypt from "bcrypt";
import * as dotenv from "dotenv";

dotenv.config();

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ??
    `postgresql://${process.env.POSTGRES_USER ?? "vsuser"}:${process.env.POSTGRES_PASSWORD ?? "vspassword"}@localhost:5432/${process.env.POSTGRES_DB ?? "videosupport"}`,
});

const BCRYPT_ROUNDS = 12;

const DEMO_USERS = [
  {
    email: "agent@test.com",
    password: "Agent123!",
    full_name: "Demo Agent",
    role: "agent",
  },
  {
    email: "admin@test.com",
    password: "Admin123!",
    full_name: "Platform Admin",
    role: "admin",
  },
  {
    email: "customer@test.com",
    password: "Customer123!",
    full_name: "Test Customer",
    role: "customer",
  },
];

async function seed() {
  const client = await pool.connect();
  try {
    console.log("Seeding demo users...");
    for (const user of DEMO_USERS) {
      const hash = await bcrypt.hash(user.password, BCRYPT_ROUNDS);
      await client.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING`,
        [user.email, hash, user.full_name, user.role]
      );
      console.log(`  ✓ ${user.role}: ${user.email}`);
    }
    console.log("Seed complete.");
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
