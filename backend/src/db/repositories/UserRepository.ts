import { pool } from "../../db/postgres";

export interface User {
  id: string;
  email: string;
  password_hash: string;
  full_name: string | null;
  role: "agent" | "customer" | "admin";
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface CreateUserData {
  email: string;
  passwordHash: string;
  fullName?: string;
  role: "agent" | "customer" | "admin";
}

export class UserRepository {
  async create(data: CreateUserData): Promise<User> {
    const { email, passwordHash, fullName, role } = data;
    const result = await pool.query<User>(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, password_hash, full_name, role, is_active, created_at, updated_at`,
      [email, passwordHash, fullName ?? null, role]
    );
    return result.rows[0];
  }

  async findByEmail(email: string): Promise<User | null> {
    const result = await pool.query<User>(
      `SELECT id, email, password_hash, full_name, role, is_active, created_at, updated_at
       FROM users
       WHERE email = $1`,
      [email]
    );
    return result.rows[0] ?? null;
  }

  async findById(id: string): Promise<User | null> {
    const result = await pool.query<User>(
      `SELECT id, email, password_hash, full_name, role, is_active, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] ?? null;
  }

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await pool.query(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [passwordHash, id]
    );
  }
}

export const userRepository = new UserRepository();
