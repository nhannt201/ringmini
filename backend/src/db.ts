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
        question TEXT,
        context TEXT,
        content TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
      ) ENGINE=InnoDB;
    `);

    // ensure keywords column exists for older installations
    // try to remove keywords column if present (we're deprecating it)
    try {
      await conn.query('ALTER TABLE contents DROP COLUMN keywords')
    } catch (e) {
      // ignore if column does not exist or cannot be dropped
    }

    // chat settings table (use result_limit instead of top_k for clearer naming)
    await conn.query(`
      CREATE TABLE IF NOT EXISTS chat_settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        template TEXT,
        result_limit INT DEFAULT 5,
        score_threshold DOUBLE DEFAULT 0.05,
        semantic_threshold DOUBLE DEFAULT 0.35,
        semantic_content_threshold DOUBLE DEFAULT 0.35,
        semantic_promp_threshold DOUBLE DEFAULT 0.35,
        semantic_batch_size INT DEFAULT 64,
        semantic_require_content_match TINYINT(1) DEFAULT 0,
        model VARCHAR(120) DEFAULT 'gemma3:270m-it-qat',
        model_secondary VARCHAR(120) DEFAULT NULL,
        model_switch_threshold INT DEFAULT 5,
        max_question_length INT DEFAULT 500,
        no_results_message TEXT DEFAULT 'Xin lỗi, tôi không thể tìm thấy thông tin liên quan đến yêu cầu của bạn vào lúc này. Vui lòng thử lại sau.',
        promp_fallback_enabled TINYINT(1) DEFAULT 0,
        promp_fallback_message TEXT DEFAULT NULL,
        promp_model VARCHAR(120) DEFAULT NULL,
        promp_template TEXT DEFAULT NULL,
        public_primary_collection VARCHAR(180) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // ensure there is at least one settings row
    const [rows] = await conn.query('SELECT COUNT(*) as c FROM chat_settings') as any;
    if ((rows as any[])[0].c === 0) {
      const defaultTemplate = `Bạn là một trợ lý thông minh. Dựa trên câu hỏi của người dùng và kết quả tìm kiếm, hãy tóm tắt thông tin quan trọng nhất liên quan đến câu hỏi. Câu hỏi: [USER_QUESTION] Kết quả tìm kiếm: [QDRANT_RESULTS]. Hãy trả về tóm tắt ngắn gọn, súc tích, chỉ bao gồm những thông tin liên quan trực tiếp đến câu hỏi, loại bỏ thông tin thừa, và trình bày dưới dạng đoạn văn rõ ràng.`;
      const defaultNoResults = 'Xin lỗi, tôi không thể tìm thấy thông tin liên quan đến yêu cầu của bạn vào lúc này. Vui lòng thử lại sau.';
      await conn.query('INSERT INTO chat_settings (template, result_limit, score_threshold, semantic_threshold, semantic_content_threshold, semantic_promp_threshold, semantic_batch_size, semantic_require_content_match, model, model_secondary, model_switch_threshold, max_question_length, no_results_message, promp_fallback_enabled, promp_fallback_message, promp_model, promp_template, public_primary_collection) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [defaultTemplate, 5, 0.05, 0.35, 0.35, 0.35, 64, 0, 'gemma3:270m-it-qat', null, 5, 500, defaultNoResults, 0, null, null, null, null]);
    }

    // ensure existing installations get the new column with default if missing
    // ensure new columns exist for older installations
    // legacy fallback_* columns removed; do not re-add them
      // add promp / fallback columns
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS promp_fallback_enabled TINYINT(1) DEFAULT 0'); } catch (e) { try { await conn.query('ALTER TABLE chat_settings ADD COLUMN promp_fallback_enabled TINYINT(1) DEFAULT 0'); } catch (err) {} }
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS promp_fallback_message TEXT DEFAULT NULL'); } catch (e) { try { await conn.query('ALTER TABLE chat_settings ADD COLUMN promp_fallback_message TEXT'); } catch (err) {} }
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS promp_model VARCHAR(120) DEFAULT NULL'); } catch (e) { try { await conn.query('ALTER TABLE chat_settings ADD COLUMN promp_model VARCHAR(120) DEFAULT NULL'); } catch (err) {} }
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS promp_template TEXT DEFAULT NULL'); } catch (e) { try { await conn.query('ALTER TABLE chat_settings ADD COLUMN promp_template TEXT'); } catch (err) {} }

    // ensure model_secondary column exists (migration helper)
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS model_secondary VARCHAR(120) DEFAULT NULL');
    } catch (e) {
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN model_secondary VARCHAR(120) DEFAULT NULL'); } catch (err) { /* ignore */ }
    }
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS model_switch_threshold INT DEFAULT 5');
    } catch (e) {
      try {
        await conn.query('ALTER TABLE chat_settings ADD COLUMN model_switch_threshold INT DEFAULT 5');
      } catch (err) {
        // ignore if cannot alter (older mysql) — default will be handled when reading settings
      try {
        await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS no_results_message TEXT DEFAULT NULL');
      } catch (e) {
        try {
          await conn.query('ALTER TABLE chat_settings ADD COLUMN no_results_message TEXT');
        } catch (err) {
          // ignore
        }
      }
      // ensure result_limit column exists (migration from top_k)
      try {
        await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS result_limit INT DEFAULT 5');
      } catch (e) {
        try { await conn.query('ALTER TABLE chat_settings ADD COLUMN result_limit INT DEFAULT 5'); } catch (err) {}
      }
      // migrate values from legacy top_k if present (best-effort)
      try {
        await conn.query('UPDATE chat_settings SET result_limit = top_k WHERE (result_limit IS NULL OR result_limit = 0)');
      } catch (e) {
        // best-effort migration; ignore failures
      }
      }
    }
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS public_primary_collection VARCHAR(180) DEFAULT NULL');
    } catch (e) {
      try {
        await conn.query('ALTER TABLE chat_settings ADD COLUMN public_primary_collection VARCHAR(180) DEFAULT NULL');
      } catch (err) {}
    }
    // ensure semantic tuning columns exist
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS semantic_threshold DOUBLE DEFAULT 0.35');
    } catch (e) {
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN semantic_threshold DOUBLE DEFAULT 0.35'); } catch (err) {}
    }
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS semantic_content_threshold DOUBLE DEFAULT 0.35');
    } catch (e) {
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN semantic_content_threshold DOUBLE DEFAULT 0.35'); } catch (err) {}
    }
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS semantic_promp_threshold DOUBLE DEFAULT 0.35');
    } catch (e) {
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN semantic_promp_threshold DOUBLE DEFAULT 0.35'); } catch (err) {}
    }
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS semantic_batch_size INT DEFAULT 64');
    } catch (e) {
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN semantic_batch_size INT DEFAULT 64'); } catch (err) {}
    }
    try {
      await conn.query('ALTER TABLE chat_settings ADD COLUMN IF NOT EXISTS semantic_require_content_match TINYINT(1) DEFAULT 0');
    } catch (e) {
      try { await conn.query('ALTER TABLE chat_settings ADD COLUMN semantic_require_content_match TINYINT(1) DEFAULT 0'); } catch (err) {}
    }
    // add question and context columns to contents if they don't exist
    try {
      await conn.query('ALTER TABLE contents ADD COLUMN IF NOT EXISTS question TEXT');
    } catch (e) {
      try { await conn.query('ALTER TABLE contents ADD COLUMN question TEXT'); } catch (err) { /* ignore */ }
    }
    try {
      await conn.query('ALTER TABLE contents ADD COLUMN IF NOT EXISTS context TEXT');
    } catch (e) {
      try { await conn.query('ALTER TABLE contents ADD COLUMN context TEXT'); } catch (err) { /* ignore */ }
    }
    // chat history table for storing unique public queries
    await conn.query(`
      CREATE TABLE IF NOT EXISTS chat_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        query TEXT NOT NULL,
        query_hash VARCHAR(64) NOT NULL,
        source VARCHAR(60) DEFAULT 'public',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_query_hash (query_hash)
      ) ENGINE=InnoDB;
    `);

    // sample questions for public prompts
    await conn.query(`
      CREATE TABLE IF NOT EXISTS sample_questions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        question TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

  } finally {
    conn.release();
  }
}

export default pool;
