import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let dbInstance: DatabaseSync | null = null;
let currentDbPath = '';

export function initDatabase(customPath?: string): DatabaseSync {
  const targetPath =
    customPath ??
    process.env.SOCIALGRID_DB_PATH ??
    path.resolve(process.cwd(), 'data', 'socialgrid.db');

  if (dbInstance && currentDbPath === targetPath) {
    return dbInstance;
  }

  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors when re-initializing in tests
    }
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'live',
      mode TEXT NOT NULL DEFAULT 'sandbox',
      access_token TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      last_checked_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pages (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL UNIQUE,
      account_id TEXT NOT NULL,
      name TEXT NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0,
      followers INTEGER NOT NULL DEFAULT 0,
      new_followers INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      post_interactions INTEGER NOT NULL DEFAULT 0,
      page_created_at TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      group_scan_progress TEXT NOT NULL DEFAULT '-',
      group_scan_result TEXT NOT NULL DEFAULT '-',
      last_scanned_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS page_groups (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      page_db_id TEXT NOT NULL,
      name TEXT NOT NULL,
      member_count INTEGER NOT NULL DEFAULT 0,
      privacy TEXT NOT NULL DEFAULT 'Công khai',
      requires_approval INTEGER NOT NULL DEFAULT 0,
      selected_for_post INTEGER NOT NULL DEFAULT 1,
      scanned_at TEXT NOT NULL,
      UNIQUE(group_id, page_db_id),
      FOREIGN KEY (page_db_id) REFERENCES pages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS post_templates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      media_url TEXT NOT NULL DEFAULT '',
      link_url TEXT NOT NULL DEFAULT '',
      category_tag TEXT NOT NULL DEFAULT 'Chung',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      total INTEGER NOT NULL DEFAULT 0,
      processed INTEGER NOT NULL DEFAULT 0,
      succeeded INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS post_logs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      page_db_id TEXT NOT NULL,
      fb_page_id TEXT NOT NULL,
      page_name TEXT NOT NULL,
      group_id TEXT NOT NULL,
      group_name TEXT NOT NULL,
      content_preview TEXT NOT NULL,
      content_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      external_post_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduled_posts (
      id TEXT PRIMARY KEY,
      page_db_id TEXT NOT NULL,
      template_id TEXT,
      content TEXT NOT NULL,
      content_hash TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      link_url TEXT NOT NULL DEFAULT '',
      scheduled_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      external_post_id TEXT,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      published_at TEXT,
      FOREIGN KEY (page_db_id) REFERENCES pages(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS page_metric_snapshots (
      id TEXT PRIMARY KEY,
      page_db_id TEXT NOT NULL,
      snapshot_date TEXT NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0,
      followers INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      post_interactions INTEGER NOT NULL DEFAULT 0,
      UNIQUE(page_db_id, snapshot_date),
      FOREIGN KEY (page_db_id) REFERENCES pages(id) ON DELETE CASCADE
    );
  `);

  // Safe schema migrations for existing SQLite databases
  const postLogCols = db.prepare('PRAGMA table_info(post_logs)').all() as Array<{ name: string }>;
  if (!postLogCols.some((col) => col.name === 'content_hash')) {
    db.exec("ALTER TABLE post_logs ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';");
  }
  const pageCols = db.prepare('PRAGMA table_info(pages)').all() as Array<{ name: string }>;
  if (!pageCols.some((col) => col.name === 'page_access_token')) {
    db.exec("ALTER TABLE pages ADD COLUMN page_access_token TEXT NOT NULL DEFAULT '';");
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_post_logs_page_date ON post_logs(page_db_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_post_logs_hash_group ON post_logs(content_hash, group_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_scheduled_posts_status_time ON scheduled_posts(status, scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_scheduled_posts_page_time ON scheduled_posts(page_db_id, scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_snapshots_page_date ON page_metric_snapshots(page_db_id, snapshot_date);
  `);

  dbInstance = db;
  currentDbPath = targetPath;
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = '';
  }
}
