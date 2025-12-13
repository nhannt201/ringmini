import mysql from 'mysql2/promise';
import { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME } from './config';

const pool = mysql.createPool({
  host: DB_HOST.split(':')[0],
  port: Number(DB_HOST.split(':')[1]) || 3306,
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  connectionLimit: 10,
});

export async function testConnection() {
  const conn = await pool.getConnection();
  try {
    await conn.query('SELECT 1');
  } finally {
    conn.release();
  }
}

export async function ensureTables() {
  const conn = await pool.getConnection();
  try {
    // collections
    await conn.query(`
      CREATE TABLE IF NOT EXISTS collections (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(180) NOT NULL UNIQUE,
        type VARCHAR(60) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // categories
    await conn.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        collection_id INT NOT NULL,
        name VARCHAR(120) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_cat (collection_id, name),
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
      ) ENGINE=InnoDB;
    `);

    // contents
    await conn.query(`
      CREATE TABLE IF NOT EXISTS contents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        collection_id INT NOT NULL,
        category_id INT,
        title VARCHAR(180) NOT NULL,
        content TEXT,
        keywords TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
      ) ENGINE=InnoDB;
    `);

    // ensure keywords column exists for older installations
    try {
      await conn.query('ALTER TABLE contents ADD COLUMN keywords TEXT')
    } catch (e) {
      // ignore (column may already exist)
    }

  } finally {
    conn.release();
  }
}

export default pool;
