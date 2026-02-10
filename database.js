// SQLite Database Module for TruthBoard
// Handles all database operations using sql.js with enhanced reliability

const fsSync = require('fs');
const path = require('path');
const Database = require('sql.js');
const crypto = require('crypto');

// Database file paths
const DB_FILE = path.join(__dirname, 'data', 'truthboard.db');
const JSON_BACKUP = path.join(__dirname, 'data', 'boards.json');
const BACKUP_DIR = path.join(__dirname, 'data', 'backups');
const LOCK_FILE = path.join(__dirname, 'data', 'db.lock');

let db = null;
let dbInitialized = false;
let saveInProgress = false;
let pendingSave = false;
const SAVE_QUEUE = [];
const MAX_QUEUE_SIZE = 100;

// Initialize database connection
async function initDatabase() {
  if (dbInitialized) return db;

  // Ensure data and backup directories exist
  const dataDir = path.join(__dirname, 'data');
  if (!fsSync.existsSync(dataDir)) {
    fsSync.mkdirSync(dataDir, { recursive: true });
  }
  if (!fsSync.existsSync(BACKUP_DIR)) {
    fsSync.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  // Load or create database file with corruption recovery
  let dbBuffer = null;
  if (fsSync.existsSync(DB_FILE)) {
    try {
      dbBuffer = fsSync.readFileSync(DB_FILE);

      // Verify database integrity
      if (!isValidDatabase(dbBuffer)) {
        console.warn('[DATABASE] Database file appears corrupted, attempting recovery...');
        const recovered = await recoverFromCorruption();
        if (recovered) {
          dbBuffer = recovered;
        } else {
          console.error('[DATABASE] Recovery failed, creating new database');
          dbBuffer = null;
        }
      }
    } catch (e) {
      console.error('[DATABASE] Failed to read database file:', e);
      // Attempt recovery
      const recovered = await recoverFromCorruption();
      dbBuffer = recovered;
    }
  }

  // sql.js returns a Promise for the SQL object
  const SQL = await Database();

  // Create database instance
  if (dbBuffer) {
    try {
      db = new SQL.Database(dbBuffer);
      // Run integrity check
      const integrityResult = db.exec("PRAGMA integrity_check");
      if (integrityResult.length > 0 && integrityResult[0].values[0][0] !== 'ok') {
        throw new Error('Database integrity check failed: ' + integrityResult[0].values[0][0]);
      }
    } catch (e) {
      console.error('[DATABASE] Failed to load database:', e);
      // Try recovery or create new
      const recovered = await recoverFromCorruption();
      if (recovered) {
        db = new SQL.Database(recovered);
      } else {
        db = new SQL.Database();
        createSchema();
      }
    }
  } else {
    db = new SQL.Database();
    createSchema();
  }

  // Run migrations for existing databases too
  runMigrations();

  dbInitialized = true;

  // Set up periodic backup (every 5 minutes)
  setInterval(() => {
    createBackup('periodic').catch(err => {
      console.error('[DATABASE] Periodic backup failed:', err);
    });
  }, 5 * 60 * 1000);

  return db;
}

// Check if database buffer is valid
function isValidDatabase(buffer) {
  if (!buffer || buffer.length < 100) return false;

  // SQLite database header starts with "SQLite format 3"
  const header = buffer.toString('utf8', 0, 15);
  return header === 'SQLite format 3';
}

// Recover database from corruption
async function recoverFromCorruption() {
  console.log('[DATABASE] Attempting database recovery...');

  // Try latest backup
  const latestBackup = getLatestBackup();
  if (latestBackup) {
    try {
      console.log('[DATABASE] Restoring from latest backup:', latestBackup);
      const backupBuffer = fsSync.readFileSync(latestBackup);
      if (isValidDatabase(backupBuffer)) {
        // Copy backup to main database
        fsSync.writeFileSync(DB_FILE, backupBuffer);
        return backupBuffer;
      }
    } catch (e) {
      console.error('[DATABASE] Failed to restore from backup:', e);
    }
  }

  // Try to recover from JSON
  if (fsSync.existsSync(JSON_BACKUP)) {
    try {
      console.log('[DATABASE] Migrating from JSON backup...');
      // Clear corrupted database file
      if (fsSync.existsSync(DB_FILE)) {
        const corruptBackup = path.join(BACKUP_DIR, `corrupt-${Date.now()}.db`);
        fsSync.renameSync(DB_FILE, corruptBackup);
      }
      return null; // Signal to recreate from JSON
    } catch (e) {
      console.error('[DATABASE] JSON recovery failed:', e);
    }
  }

  return null;
}

// Get latest backup file
function getLatestBackup() {
  if (!fsSync.existsSync(BACKUP_DIR)) return null;

  const backups = fsSync.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.db'))
    .map(f => path.join(BACKUP_DIR, f))
    .sort((a, b) => {
      const statA = fsSync.statSync(a);
      const statB = fsSync.statSync(b);
      return statB.mtimeMs - statA.mtimeMs;
    });

  return backups.length > 0 ? backups[0] : null;
}

// Create database backup
async function createBackup(type = 'manual') {
  if (!db || !dbInitialized) {
    throw new Error('Database not initialized');
  }

  try {
    // Export current database
    const data = db.export();
    const buffer = Buffer.from(data);

    // Create backup filename with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(BACKUP_DIR, `${type}-backup-${timestamp}.db`);

    // Write backup
    fsSync.writeFileSync(backupFile, buffer);

    // Keep only last 10 backups of each type to prevent disk bloat
    const backups = fsSync.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith(`${type}-backup-`) && f.endsWith('.db'))
      .map(f => ({
        name: f,
        path: path.join(BACKUP_DIR, f),
        mtime: fsSync.statSync(path.join(BACKUP_DIR, f)).mtimeMs
      }))
      .sort((a, b) => b.mtime - a.mtime);

    // Remove old backups beyond the limit
    if (backups.length > 10) {
      for (const old of backups.slice(10)) {
        fsSync.unlinkSync(old.path);
      }
    }

    console.log(`[DATABASE] Created ${type} backup: ${backupFile}`);
    return backupFile;
  } catch (e) {
    console.error('[DATABASE] Backup failed:', e);
    throw e;
  }
}

// Restore database from backup
async function restoreFromBackup(backupFile) {
  if (!fsSync.existsSync(backupFile)) {
    throw new Error('Backup file not found: ' + backupFile);
  }

  try {
    // Close existing database
    if (db) {
      try {
        db.close();
      } catch (e) {
        // Ignore close errors
      }
    }

    // Read backup
    const backupBuffer = fsSync.readFileSync(backupFile);

    if (!isValidDatabase(backupBuffer)) {
      throw new Error('Backup file is corrupted');
    }

    // Create backup of current state before restoring
    if (fsSync.existsSync(DB_FILE)) {
      const currentBackup = path.join(BACKUP_DIR, `pre-restore-${Date.now()}.db`);
      fsSync.copyFileSync(DB_FILE, currentBackup);
    }

    // Restore
    const SQL = await Database();
    db = new SQL.Database(backupBuffer);

    // Verify integrity
    const integrityResult = db.exec("PRAGMA integrity_check");
    if (integrityResult.length > 0 && integrityResult[0].values[0][0] !== 'ok') {
      throw new Error('Restored database failed integrity check');
    }

    // Write to main file
    fsSync.writeFileSync(DB_FILE, backupBuffer);

    console.log(`[DATABASE] Restored from backup: ${backupFile}`);
    return true;
  } catch (e) {
    console.error('[DATABASE] Restore failed:', e);
    throw e;
  }
}

// List available backups
function listBackups() {
  if (!fsSync.existsSync(BACKUP_DIR)) return [];

  return fsSync.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.db'))
    .map(f => {
      const fullPath = path.join(BACKUP_DIR, f);
      const stat = fsSync.statSync(fullPath);
      return {
        name: f,
        path: fullPath,
        size: stat.size,
        created: stat.mtime
      };
    })
    .sort((a, b) => b.created - a.created);
}

// Create database schema
function createSchema() {
  // Enable foreign keys
  db.exec('PRAGMA foreign_keys = ON');

  // Boards table
  db.exec(`
    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      active INTEGER DEFAULT 0
    )
  `);

  // Columns table (for board columns)
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_columns (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      column_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE,
      UNIQUE(board_id, column_id)
    )
  `);

  // Projects table
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
    )
  `);

  // Create index for faster queries
  db.exec('CREATE INDEX IF NOT EXISTS idx_projects_board_id ON projects(board_id)');

  // Tasks table
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL,
      session_running INTEGER DEFAULT 0,
      ai_agent TEXT,
      attachments TEXT,
      priority TEXT,
      test_cases TEXT,
      subtasks TEXT,
      "order" INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )
  `);

  // Create indexes for faster queries
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_board_id ON tasks(board_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_order ON tasks("order")');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_status_order ON tasks(status, "order")');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status)');

  // Session info table
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_info (
      task_id TEXT PRIMARY KEY,
      session_name TEXT NOT NULL,
      session_started_at TEXT,
      session_pid TEXT,
      session_mode TEXT DEFAULT 'tmux',
      last_activity TEXT,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    )
  `);

  // Active board tracking table (single row)
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  // Migration: Add order column to tasks table if not exists
  try {
    // Check if order column exists
    const columns = runQuery("PRAGMA table_info(tasks)");
    const hasOrderColumn = columns.some(col => col.name === 'order');
    if (!hasOrderColumn) {
      console.log('[DATABASE] Adding order column to tasks table...');
      db.exec('ALTER TABLE tasks ADD COLUMN "order" INTEGER DEFAULT 0');
      console.log('[DATABASE] Migration complete: order column added');
    }
  } catch (e) {
    console.error('[DATABASE] Migration failed:', e);
  }
}

// Run migrations on existing database
function runMigrations() {
  console.log('[DATABASE] Running migrations...');

  // Migration: Add order column to tasks table if not exists
  try {
    const columns = runQuery("PRAGMA table_info(tasks)");
    const hasOrderColumn = columns.some(col => col.name === 'order');
    if (!hasOrderColumn) {
      console.log('[DATABASE] Adding order column to tasks table...');
      db.exec('ALTER TABLE tasks ADD COLUMN "order" INTEGER DEFAULT 0');
      console.log('[DATABASE] Migration complete: order column added');
    } else {
      console.log('[DATABASE] Order column already exists, skipping migration');
    }

    // Create performance indexes if they don't exist
    try {
      const indexes = runQuery("PRAGMA index_list(tasks)");
      const indexNames = new Set(indexes.map(i => i.name));

      const requiredIndexes = [
        'idx_tasks_order',
        'idx_tasks_status_order',
        'idx_tasks_project_status'
      ];

      for (const indexName of requiredIndexes) {
        if (!indexNames.has(indexName)) {
          console.log('[DATABASE] Creating index:', indexName);
          if (indexName === 'idx_tasks_order') {
            db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_order ON tasks("order")');
          } else if (indexName === 'idx_tasks_status_order') {
            db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_status_order ON tasks(status, "order")');
          } else if (indexName === 'idx_tasks_project_status') {
            db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status)');
          }
        }
      }
    } catch (e) {
      console.error('[DATABASE] Index creation failed:', e);
    }
  } catch (e) {
    console.error('[DATABASE] Migration failed:', e);
  }
}

// Save database to file with queued writes and error recovery
async function saveDatabase() {
  if (!db) {
    throw new Error('Database not initialized');
  }

  // If a save is already in progress, queue this one
  if (saveInProgress) {
    if (SAVE_QUEUE.length < MAX_QUEUE_SIZE) {
      return new Promise((resolve, reject) => {
        SAVE_QUEUE.push({ resolve, reject });
      });
    } else {
      console.warn('[DATABASE] Save queue full, dropping request');
      return Promise.reject(new Error('Save queue full'));
    }
  }

  saveInProgress = true;

  try {
    // Export database
    const data = db.export();
    const buffer = Buffer.from(data);

    // Create atomic write: write to temp file first, then rename
    const tempFile = DB_FILE + '.tmp';
    fsSync.writeFileSync(tempFile, buffer);

    // Verify temp file was written correctly
    const verifyBuffer = fsSync.readFileSync(tempFile);
    if (verifyBuffer.length !== buffer.length) {
      throw new Error('Database write verification failed');
    }

    // Atomic rename (replaces existing file if it exists)
    fsSync.renameSync(tempFile, DB_FILE);

    // On save success, process next queued save
    const next = SAVE_QUEUE.shift();
    if (next) {
      saveInProgress = false;
      return saveDatabase().then(next.resolve).catch(next.reject);
    } else {
      saveInProgress = false;
      return true;
    }
  } catch (e) {
    console.error('[DATABASE] Save failed:', e);

    // Try to create emergency backup
    try {
      const data = db.export();
      const buffer = Buffer.from(data);
      const emergencyFile = path.join(BACKUP_DIR, `emergency-${Date.now()}.db`);
      fsSync.writeFileSync(emergencyFile, buffer);
      console.log('[DATABASE] Created emergency backup:', emergencyFile);
    } catch (backupErr) {
      console.error('[DATABASE] Emergency backup also failed:', backupErr);
    }

    // Process next in queue even if this failed
    const next = SAVE_QUEUE.shift();
    if (next) {
      saveInProgress = false;
      return saveDatabase().then(next.resolve).catch(next.reject);
    } else {
      saveInProgress = false;
    }

    throw e;
  }
}

// Flush save queue (call before shutdown)
async function flushSaveQueue() {
  while (SAVE_QUEUE.length > 0) {
    await saveDatabase();
  }
}

// Helper function to run SQL and get results
function runQuery(sql, params = []) {
  let stmt = null;
  try {
    stmt = db.prepare(sql);
    if (params.length > 0) {
      stmt.bind(params);
    }
    const results = [];
    while (stmt.step()) {
      const row = stmt.getAsObject();
      results.push(row);
    }
    return results;
  } catch (e) {
    console.error('[DATABASE] Query error:', sql, e);
    return [];
  } finally {
    // Always free the statement, even if error occurred
    if (stmt) {
      try {
        stmt.free();
      } catch (e) {
        // Ignore free errors
      }
    }
  }
}

// Helper function to run SQL without results (INSERT, UPDATE, DELETE)
function runExec(sql, params = []) {
  let stmt = null;
  try {
    if (params.length > 0) {
      stmt = db.prepare(sql);
      stmt.bind(params);
      stmt.step();
      return true;
    } else {
      db.exec(sql);
      return true;
    }
  } catch (e) {
    console.error('[DATABASE] Exec error:', sql, e);
    return false;
  } finally {
    // Always free the statement, even if error occurred
    if (stmt) {
      try {
        stmt.free();
      } catch (e) {
        // Ignore free errors
      }
    }
  }
}

// ============================================
// Board Operations
// ============================================

function getAllBoards() {
  return runQuery('SELECT * FROM boards ORDER BY created_at DESC');
}

function getBoardById(id) {
  const results = runQuery('SELECT * FROM boards WHERE id = ?', [id]);
  if (results.length > 0) {
    const board = results[0];
    board.active = board.active === 1;
    return board;
  }
  return null;
}

function createBoard(board) {
  runExec(`
    INSERT INTO boards (id, name, description, created_at, active)
    VALUES (?, ?, ?, ?, 0)
  `, [board.id, board.name, board.description || '', board.createdAt]);

  // Create default columns
  const columns = board.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ];

  columns.forEach((col, index) => {
    runExec(`
      INSERT INTO board_columns (id, board_id, column_id, name, color, position)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [`${board.id}-${col.id}`, board.id, col.id, col.name, col.color, index]);
  });

  saveDatabase();
  return board;
}

function updateBoard(id, updates) {
  const setParts = [];
  const params = [];

  if (updates.name !== undefined) {
    setParts.push('name = ?');
    params.push(updates.name);
  }
  if (updates.description !== undefined) {
    setParts.push('description = ?');
    params.push(updates.description || '');
  }
  if (updates.active !== undefined) {
    setParts.push('active = ?');
    params.push(updates.active ? 1 : 0);
  }

  if (setParts.length > 0) {
    params.push(id);
    runExec(`UPDATE boards SET ${setParts.join(', ')} WHERE id = ?`, params);
    saveDatabase();
  }

  return getBoardById(id);
}

function deleteBoard(id) {
  runExec('DELETE FROM boards WHERE id = ?', [id]);
  saveDatabase();
}

function setActiveBoard(boardId) {
  // Clear all active flags
  runExec('UPDATE boards SET active = 0');
  // Set new active board
  if (boardId) {
    runExec('UPDATE boards SET active = 1 WHERE id = ?', [boardId]);
  }
  // Also save to app_settings
  runExec("DELETE FROM app_settings WHERE key = 'activeBoard'");
  if (boardId) {
    runExec("INSERT INTO app_settings (key, value) VALUES ('activeBoard', ?)", [boardId]);
  }
  saveDatabase();
}

function getActiveBoard() {
  const results = runQuery("SELECT value FROM app_settings WHERE key = 'activeBoard'");
  if (results.length > 0) {
    return results[0].value;
  }
  return null;
}

// ============================================
// Column Operations
// ============================================

function getBoardColumns(boardId) {
  const results = runQuery(
    'SELECT column_id, name, color, position FROM board_columns WHERE board_id = ? ORDER BY position',
    [boardId]
  );
  return results.map(row => ({
    id: row.column_id,
    name: row.name,
    color: row.color
  }));
}

function updateBoardColumns(boardId, columns) {
  // Delete existing columns
  runExec('DELETE FROM board_columns WHERE board_id = ?', [boardId]);
  // Insert new columns
  columns.forEach((col, index) => {
    runExec(`
      INSERT INTO board_columns (id, board_id, column_id, name, color, position)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [`${boardId}-${col.id}`, boardId, col.id, col.name, col.color, index]);
  });
  saveDatabase();
}

// ============================================
// Project Operations
// ============================================

function getBoardProjects(boardId) {
  return runQuery('SELECT * FROM projects WHERE board_id = ? ORDER BY created_at', [boardId]);
}

function createProject(project) {
  runExec(`
    INSERT INTO projects (id, board_id, name, path, created_at)
    VALUES (?, ?, ?, ?, ?)
  `, [project.id, project.board_id, project.name, project.path, project.createdAt]);
  saveDatabase();
  return project;
}

function updateProject(id, updates) {
  const setParts = [];
  const params = [];

  if (updates.name !== undefined) {
    setParts.push('name = ?');
    params.push(updates.name);
  }
  if (updates.path !== undefined) {
    setParts.push('path = ?');
    params.push(updates.path);
  }

  if (setParts.length > 0) {
    params.push(id);
    runExec(`UPDATE projects SET ${setParts.join(', ')} WHERE id = ?`, params);
    saveDatabase();
  }

  const results = runQuery('SELECT * FROM projects WHERE id = ?', [id]);
  return results.length > 0 ? results[0] : null;
}

function deleteProject(id) {
  runExec('DELETE FROM projects WHERE id = ?', [id]);
  saveDatabase();
}

// ============================================
// Task Operations
// ============================================

function getProjectTasks(projectId) {
  const results = runQuery('SELECT * FROM tasks WHERE project_id = ? ORDER BY "order" ASC, created_at ASC', [projectId]);
  return results.map(task => parseTaskRow(task));
}

function getBoardTasks(boardId) {
  const results = runQuery('SELECT * FROM tasks WHERE board_id = ? ORDER BY "order" ASC, created_at ASC', [boardId]);
  return results.map(task => parseTaskRow(task));
}

function parseTaskRow(task) {
  return {
    ...task,
    session_running: task.session_running === 1,
    ai_agent: task.ai_agent ? JSON.parse(task.ai_agent) : null,
    attachments: task.attachments ? JSON.parse(task.attachments) : [],
    test_cases: task.test_cases ? JSON.parse(task.test_cases) : [],
    subtasks: task.subtasks ? JSON.parse(task.subtasks) : []
  };
}

function stringifyTaskData(task) {
  return {
    ai_agent: JSON.stringify(task.ai_agent || { autoStart: true, executor: 'CLAUDE_CODE', shellOnly: false }),
    attachments: JSON.stringify(task.attachments || []),
    test_cases: JSON.stringify(task.test_cases || []),
    subtasks: JSON.stringify(task.subtasks || [])
  };
}

function createTask(task) {
  const data = stringifyTaskData(task);

  runExec(`
    INSERT INTO tasks (id, board_id, project_id, title, description, status, session_running, ai_agent, attachments, priority, test_cases, subtasks, "order", created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    task.id,
    task.boardId,
    task.projectId,
    task.title,
    task.description || '',
    task.status,
    task.sessionRunning ? 1 : 0,
    data.ai_agent,
    data.attachments,
    task.priority || '',
    data.test_cases,
    data.subtasks,
    task.order || 0,
    task.createdAt
  ]);

  // Create session info
  if (task.sessionInfo) {
    runExec(`
      INSERT INTO session_info (task_id, session_name, session_started_at, session_pid, session_mode, last_activity)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [
      task.id,
      task.sessionInfo.sessionName,
      task.sessionInfo.sessionStartedAt || null,
      task.sessionInfo.sessionPid || null,
      task.sessionInfo.sessionMode || 'tmux',
      task.sessionInfo.lastActivity || null
    ]);
  }

  saveDatabase();
  return task;
}

function updateTask(id, updates) {
  const setParts = [];
  const params = [];

  if (updates.title !== undefined) {
    setParts.push('title = ?');
    params.push(updates.title);
  }
  if (updates.description !== undefined) {
    setParts.push('description = ?');
    params.push(updates.description || '');
  }
  if (updates.status !== undefined) {
    setParts.push('status = ?');
    params.push(updates.status);
  }
  if (updates.sessionRunning !== undefined) {
    setParts.push('session_running = ?');
    params.push(updates.sessionRunning ? 1 : 0);
  }
  if (updates.priority !== undefined) {
    setParts.push('priority = ?');
    params.push(updates.priority || '');
  }
  if (updates.aiAgent !== undefined) {
    setParts.push('ai_agent = ?');
    params.push(JSON.stringify(updates.aiAgent));
  }
  if (updates.attachments !== undefined) {
    setParts.push('attachments = ?');
    params.push(JSON.stringify(updates.attachments));
  }
  if (updates.testCases !== undefined) {
    setParts.push('test_cases = ?');
    params.push(JSON.stringify(updates.testCases));
  }
  if (updates.subtasks !== undefined) {
    setParts.push('subtasks = ?');
    params.push(JSON.stringify(updates.subtasks));
  }
  if (updates.order !== undefined) {
    setParts.push('"order" = ?');
    params.push(updates.order);
  }

  if (setParts.length > 0) {
    params.push(id);
    runExec(`UPDATE tasks SET ${setParts.join(', ')} WHERE id = ?`, params);
    saveDatabase();
  }

  return getTaskById(id);
}

function deleteTask(id) {
  runExec('DELETE FROM tasks WHERE id = ?', [id]);
  saveDatabase();
}

// Update task order - takes an array of {id, order} objects
function updateTasksOrder(taskOrders) {
  console.log('[DATABASE] Updating task order for', taskOrders.length, 'tasks');

  // Use a transaction for atomicity
  db.exec('BEGIN TRANSACTION');

  try {
    for (const item of taskOrders) {
      runExec('UPDATE tasks SET "order" = ? WHERE id = ?', [item.order, item.id]);
    }
    db.exec('COMMIT');
    saveDatabase();
    console.log('[DATABASE] Task order updated successfully');
  } catch (e) {
    db.exec('ROLLBACK');
    console.error('[DATABASE] Failed to update task order:', e);
    throw e;
  }
}

function getTaskById(id) {
  const results = runQuery('SELECT * FROM tasks WHERE id = ?', [id]);
  if (results.length > 0) {
    const task = parseTaskRow(results[0]);

    // Load session info
    const sessionResults = runQuery('SELECT * FROM session_info WHERE task_id = ?', [id]);
    if (sessionResults.length > 0) {
      const s = sessionResults[0];
      task.sessionInfo = {
        sessionName: s.session_name,
        sessionStartedAt: s.session_started_at,
        sessionPid: s.session_pid,
        sessionMode: s.session_mode,
        lastActivity: s.last_activity
      };
    }

    return task;
  }
  return null;
}

function updateTaskSessionInfo(taskId, sessionInfo) {
  runExec('DELETE FROM session_info WHERE task_id = ?', [taskId]);
  runExec(`
    INSERT INTO session_info (task_id, session_name, session_started_at, session_pid, session_mode, last_activity)
    VALUES (?, ?, ?, ?, ?, ?)
  `, [
    taskId,
    sessionInfo.sessionName,
    sessionInfo.sessionStartedAt || null,
    sessionInfo.sessionPid || null,
    sessionInfo.sessionMode || 'tmux',
    sessionInfo.lastActivity || null
  ]);
  saveDatabase();
}

// ============================================
// Batch Operations (Performance Optimization)
// ============================================

// Batch create multiple columns in a single transaction
function batchCreateColumns(columns) {
  db.exec('BEGIN TRANSACTION');
  try {
    columns.forEach((col, index) => {
      runExec(`
        INSERT INTO board_columns (id, board_id, column_id, name, color, position)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [col.id, col.board_id, col.column_id, col.name, col.color, col.position || index]);
    });
    db.exec('COMMIT');
    saveDatabase();
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Batch create multiple projects in a single transaction
function batchCreateProjects(projects) {
  db.exec('BEGIN TRANSACTION');
  try {
    projects.forEach(proj => {
      runExec(`
        INSERT INTO projects (id, board_id, name, path, created_at)
        VALUES (?, ?, ?, ?, ?)
      `, [proj.id, proj.board_id, proj.name, proj.path, proj.createdAt]);
    });
    db.exec('COMMIT');
    saveDatabase();
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Batch create multiple tasks in a single transaction
function batchCreateTasks(tasks) {
  db.exec('BEGIN TRANSACTION');
  try {
    tasks.forEach(task => {
      const taskStmt = `
        INSERT INTO tasks (id, board_id, project_id, title, description, status,
                          session_running, ai_agent, attachments, priority,
                          test_cases, subtasks, "order", created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      runExec(taskStmt, [
        task.id,
        task.boardId,
        task.projectId,
        task.title,
        task.description || '',
        task.status,
        task.sessionRunning ? 1 : 0,
        task.aiAgent ? JSON.stringify(task.aiAgent) : null,
        task.attachments ? JSON.stringify(task.attachments) : null,
        task.priority || '',
        task.testCases ? JSON.stringify(task.testCases) : null,
        task.subtasks ? JSON.stringify(task.subtasks) : null,
        task.order || 0,
        task.createdAt
      ]);
    });
    db.exec('COMMIT');
    saveDatabase();
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Batch update multiple tasks using a single prepared statement
function batchUpdateTasks(updates) {
  // updates is array of {id, updates: {field: value, ...}}
  // For SQLite, we need to execute individual UPDATEs but can batch in transaction
  db.exec('BEGIN TRANSACTION');
  try {
    updates.forEach(({ id, updates }) => {
      const parts = [];
      const params = [];
      for (const [key, value] of Object.entries(updates)) {
        parts.push(`${key} = ?`);
        params.push(value);
      }
      if (parts.length > 0) {
        params.push(id);
        runExec(`UPDATE tasks SET ${parts.join(', ')} WHERE id = ?`, params);
      }
    });
    db.exec('COMMIT');
    saveDatabase();
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Get multiple tasks by IDs in a single query
function getTasksByIds(taskIds) {
  if (taskIds.length === 0) return [];
  const placeholders = taskIds.map(() => '?').join(',');
  return runQuery(`SELECT * FROM tasks WHERE id IN (${placeholders})`, taskIds);
}

// Get all tasks for a board in a single query (more efficient than per-project queries)
function getBoardTasks(boardId) {
  return runQuery(`
    SELECT t.*, p.name as project_name, p.path as project_path
    FROM tasks t
    JOIN projects p ON t.project_id = p.id
    WHERE t.board_id = ?
    ORDER BY t."order" ASC, t.created_at ASC
  `, [boardId]);
}

// ============================================
// Data Loading (Compatibility Layer)
// ============================================

// Load boards with all projects and tasks (same format as JSON)
function loadBoards() {
  const boards = getAllBoards();

  for (const board of boards) {
    // Load columns
    board.columns = getBoardColumns(board.id);

    // Load projects
    board.projects = getBoardProjects(board.id);

    // Load tasks for each project
    for (const project of board.projects) {
      project.tasks = getProjectTasks(project.id);

      // Add project name and path to each task (for compatibility)
      for (const task of project.tasks) {
        task.projectName = project.name;
        task.projectPath = project.path;

        // Ensure sessionInfo exists
        if (!task.sessionInfo) {
          task.sessionInfo = {
            sessionName: `truthB-${task.id}`,
            sessionStartedAt: null,
            sessionPid: null,
            sessionMode: 'tmux',
            lastActivity: null
          };
        }

        // Ensure aiAgent exists
        if (!task.aiAgent) {
          task.aiAgent = {
            autoStart: true,
            executor: 'CLAUDE_CODE',
            shellOnly: false
          };
        }

        // Ensure testCases exists
        if (!task.test_cases) {
          task.test_cases = [];
        }

        // Ensure subtasks exists
        if (!task.subtasks) {
          task.subtasks = [];
        }
      }
    }
  }

  return boards;
}

// Save boards from JSON format (used during migration)
function saveBoardsFromJSON(boards) {
  for (const board of boards) {
    // Check if board exists
    const existing = getBoardById(board.id);
    if (!existing) {
      createBoard(board);
    }

    // Update columns
    if (board.columns) {
      updateBoardColumns(board.id, board.columns);
    }

    // Save projects
    if (board.projects) {
      for (const project of board.projects) {
        // Check if project exists
        const projResults = runQuery('SELECT id FROM projects WHERE id = ?', [project.id]);
        if (projResults.length === 0) {
          createProject({
            id: project.id,
            board_id: board.id,
            name: project.name,
            path: project.path,
            createdAt: project.createdAt
          });
        }

        // Save tasks
        if (project.tasks) {
          for (const task of project.tasks) {
            // Check if task exists
            const taskResults = runQuery('SELECT id FROM tasks WHERE id = ?', [task.id]);
            if (taskResults.length === 0) {
              createTask({
                ...task,
                boardId: board.id,
                projectId: project.id
              });
            } else {
              // Update existing task
              updateTask(task.id, task);
              if (task.sessionInfo) {
                updateTaskSessionInfo(task.id, task.sessionInfo);
              }
            }
          }
        }
      }
    }
  }
}

// ============================================
// Migration
// ============================================

async function migrateFromJSON() {
  if (!fsSync.existsSync(JSON_BACKUP)) {
    console.log('[MIGRATION] No JSON backup found, skipping migration');
    return false;
  }

  // Ensure database is initialized first
  if (!dbInitialized) {
    await initDatabase();
  }

  // Check if migration already done - check if database has any boards
  const existingBoards = runQuery('SELECT COUNT(*) as count FROM boards');
  if (existingBoards.length > 0 && existingBoards[0].count > 0) {
    console.log('[MIGRATION] Database already has data, skipping migration');
    return false;
  }

  console.log('[MIGRATION] Starting migration from JSON to SQLite...');

  try {
    const jsonData = fsSync.readFileSync(JSON_BACKUP, 'utf-8');
    const data = JSON.parse(jsonData);

    let boards, activeBoard = null;
    if (Array.isArray(data)) {
      boards = data;
      activeBoard = null;
    } else {
      boards = data.boards || [];
      activeBoard = data.activeBoard || null;
    }

    // Check if there's actually data to migrate
    if (!boards || boards.length === 0) {
      console.log('[MIGRATION] No boards found in JSON, skipping migration');
      return false;
    }

    // Migrate boards
    saveBoardsFromJSON(boards);

    // Set active board
    if (activeBoard) {
      setActiveBoard(activeBoard);
    }

    console.log('[MIGRATION] Migration completed successfully');
    return true;
  } catch (e) {
    console.error('[MIGRATION] Migration failed:', e);
    return false;
  }
}

// ============================================
// Module Exports
// ============================================

module.exports = {
  initDatabase,
  saveDatabase,
  flushSaveQueue,
  getAllBoards,
  getBoardById,
  createBoard,
  updateBoard,
  deleteBoard,
  setActiveBoard,
  getActiveBoard,
  getBoardColumns,
  updateBoardColumns,
  getBoardProjects,
  createProject,
  updateProject,
  deleteProject,
  getProjectTasks,
  getBoardTasks,
  createTask,
  updateTask,
  deleteTask,
  updateTasksOrder,
  getTaskById,
  updateTaskSessionInfo,
  loadBoards,
  saveBoardsFromJSON,
  migrateFromJSON,
  createBackup,
  restoreFromBackup,
  listBackups,
  isValidDatabase
};
