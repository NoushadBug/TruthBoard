// SQLite Database Module for TruthBoard
// Uses better-sqlite3 for optimal performance and reliability

const fsSync = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const crypto = require('crypto');

// Database file paths
const DB_FILE = path.join(__dirname, 'data', 'truthboard.db');
const JSON_BACKUP = path.join(__dirname, 'data', 'boards.json');
const BACKUP_DIR = path.join(__dirname, 'data', 'backups');

let db = null;
let dbInitialized = false;

// Initialize database connection
function initDatabase() {
  if (dbInitialized) return db;

  // Ensure data and backup directories exist
  const dataDir = path.join(__dirname, 'data');
  if (!fsSync.existsSync(dataDir)) {
    fsSync.mkdirSync(dataDir, { recursive: true });
  }
  if (!fsSync.existsSync(BACKUP_DIR)) {
    fsSync.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  // Open database with better-sqlite3 options
  const dbOptions = {
    // Enable WAL mode for better concurrency
    // Note: WAL will be enabled after schema creation
    verbose: process.env.SQLITE_DEBUG ? console.log : null
  };

  try {
    db = new Database(DB_FILE, dbOptions);

    // Enable WAL mode for better performance (allows readers during writes)
    db.pragma('journal_mode = WAL');

    // Set synchronous mode to NORMAL for better performance while still being safe
    db.pragma('synchronous = NORMAL');

    // Increase cache size for better performance (default is usually 2000 pages)
    db.pragma('cache_size = -64000'); // 64MB cache

    // Set memory mapping for better performance on systems with enough RAM
    db.pragma('mmap_size = 30000000000'); // 30GB max mmap

    // Enable foreign keys
    db.pragma('foreign_keys = ON');

  } catch (e) {
    if (e.code === 'SQLITE_CANTOPEN' || e.message.includes('database is closed')) {
      console.warn('[DATABASE] Database file appears corrupted, creating new database...');
      // Rename corrupted file
      if (fsSync.existsSync(DB_FILE)) {
        const corruptBackup = path.join(BACKUP_DIR, `corrupt-${Date.now()}.db`);
        fsSync.renameSync(DB_FILE, corruptBackup);
      }
      // Try creating new database
      db = new Database(DB_FILE, dbOptions);
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
      db.pragma('foreign_keys = ON');
    } else {
      throw e;
    }
  }

  // Create schema if needed
  createSchema();

  // Run migrations
  runMigrations();

  dbInitialized = true;

  // Set up periodic backup (every 5 minutes)
  setInterval(() => {
    createBackup('periodic').catch(err => {
      console.error('[DATABASE] Periodic backup failed:', err);
    });
  }, 5 * 60 * 1000);

  // Set up periodic WAL checkpoint (every 10 minutes) to prevent WAL file growth
  setInterval(() => {
    try {
      db.pragma('wal_checkpoint(PASSIVE)');
      debugLog('[DATABASE] WAL checkpoint completed');
    } catch (e) {
      debugError('[DATABASE] WAL checkpoint failed:', e);
    }
  }, 10 * 60 * 1000);

  return db;
}

// Create database schema
function createSchema() {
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

  // Session info table - stores metadata only, actual state from tmux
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
}

// Run migrations on existing database
function runMigrations() {
  console.log('[DATABASE] Running migrations...');

  // Migration: Add order column to tasks table if not exists
  try {
    const columns = db.pragma('table_info(tasks)');
    const hasOrderColumn = columns.some(col => col.name === 'order');
    if (!hasOrderColumn) {
      console.log('[DATABASE] Adding order column to tasks table...');
      db.exec('ALTER TABLE tasks ADD COLUMN "order" INTEGER DEFAULT 0');
      console.log('[DATABASE] Migration complete: order column added');
    } else {
      console.log('[DATABASE] Order column already exists, skipping migration');
    }

    // Create performance indexes if they don't exist
    const indexes = db.pragma('index_list(tasks)');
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
    console.error('[DATABASE] Migration failed:', e);
  }
}

// Create database backup
async function createBackup(type = 'manual') {
  if (!db || !dbInitialized) {
    throw new Error('Database not initialized');
  }

  try {
    // Checkpoint WAL to ensure all data is in main file
    db.pragma('wal_checkpoint(TRUNCATE)');

    // Create backup filename with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(BACKUP_DIR, `${type}-backup-${timestamp}.db`);

    // Copy database file
    fsSync.copyFileSync(DB_FILE, backupFile);

    // Also copy WAL file if it exists (for complete backup)
    const walFile = DB_FILE + '-wal';
    const backupWal = backupFile + '-wal';
    if (fsSync.existsSync(walFile)) {
      fsSync.copyFileSync(walFile, backupWal);
    }

    // Copy SHM file if it exists
    const shmFile = DB_FILE + '-shm';
    const backupShm = backupFile + '-shm';
    if (fsSync.existsSync(shmFile)) {
      fsSync.copyFileSync(shmFile, backupShm);
    }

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
        // Also remove associated WAL and SHM files
        const oldWal = old.path + '-wal';
        const oldShm = old.path + '-shm';
        if (fsSync.existsSync(oldWal)) fsSync.unlinkSync(oldWal);
        if (fsSync.existsSync(oldShm)) fsSync.unlinkSync(oldShm);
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
      db.close();
      db = null;
      dbInitialized = false;
    }

    // Create backup of current state before restoring
    if (fsSync.existsSync(DB_FILE)) {
      const currentBackup = path.join(BACKUP_DIR, `pre-restore-${Date.now()}.db`);
      fsSync.copyFileSync(DB_FILE, currentBackup);
      const currentWal = DB_FILE + '-wal';
      const currentShm = DB_FILE + '-shm';
      if (fsSync.existsSync(currentWal)) {
        fsSync.copyFileSync(currentWal, currentBackup + '-wal');
      }
      if (fsSync.existsSync(currentShm)) {
        fsSync.copyFileSync(currentShm, currentBackup + '-shm');
      }
    }

    // Restore backup
    fsSync.copyFileSync(backupFile, DB_FILE);

    // Restore WAL and SHM if they exist
    const backupWal = backupFile + '-wal';
    const backupShm = backupFile + '-shm';
    const targetWal = DB_FILE + '-wal';
    const targetShm = DB_FILE + '-shm';

    if (fsSync.existsSync(backupWal)) {
      fsSync.copyFileSync(backupWal, targetWal);
    }
    if (fsSync.existsSync(backupShm)) {
      fsSync.copyFileSync(backupShm, targetShm);
    }

    console.log(`[DATABASE] Restored from backup: ${backupFile}`);

    // Reinitialize database
    return initDatabase();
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

// ============================================
// Board Operations
// ============================================

function getAllBoards() {
  const stmt = db.prepare('SELECT * FROM boards ORDER BY created_at DESC');
  return stmt.all();
}

function getBoardById(id) {
  const stmt = db.prepare('SELECT * FROM boards WHERE id = ?');
  const row = stmt.get(id);
  if (row) {
    row.active = row.active === 1;
    return row;
  }
  return null;
}

function createBoard(board) {
  const insert = db.prepare(`
    INSERT INTO boards (id, name, description, created_at, active)
    VALUES (?, ?, ?, ?, 0)
  `);
  insert.run(board.id, board.name, board.description || '', board.createdAt);

  // Create default columns
  const columns = board.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ];

  const insertCol = db.prepare(`
    INSERT INTO board_columns (id, board_id, column_id, name, color, position)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertMany = db.transaction((cols) => {
    for (const col of cols) {
      insertCol.run(`${board.id}-${col.id}`, board.id, col.id, col.name, col.color, cols.indexOf(col));
    }
  });
  insertMany(columns);

  return board;
}

function updateBoard(id, updates) {
  const parts = [];
  const params = [];

  if (updates.name !== undefined) {
    parts.push('name = ?');
    params.push(updates.name);
  }
  if (updates.description !== undefined) {
    parts.push('description = ?');
    params.push(updates.description || '');
  }
  if (updates.active !== undefined) {
    parts.push('active = ?');
    params.push(updates.active ? 1 : 0);
  }

  if (parts.length > 0) {
    params.push(id);
    const stmt = db.prepare(`UPDATE boards SET ${parts.join(', ')} WHERE id = ?`);
    stmt.run(...params);
  }

  return getBoardById(id);
}

function deleteBoard(id) {
  const stmt = db.prepare('DELETE FROM boards WHERE id = ?');
  stmt.run(id);
}

function setActiveBoard(boardId) {
  // Use transaction for atomicity
  const setActive = db.transaction(() => {
    // Clear all active flags
    db.prepare('UPDATE boards SET active = 0').run();
    // Set new active board
    if (boardId) {
      db.prepare('UPDATE boards SET active = 1 WHERE id = ?').run(boardId);
    }
    // Also save to app_settings
    db.prepare("DELETE FROM app_settings WHERE key = 'activeBoard'").run();
    if (boardId) {
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('activeBoard', ?)").run(boardId);
    }
  });

  setActive();
}

function getActiveBoard() {
  const stmt = db.prepare("SELECT value FROM app_settings WHERE key = 'activeBoard'");
  const row = stmt.get();
  return row ? row.value : null;
}

// ============================================
// Column Operations
// ============================================

function getBoardColumns(boardId) {
  const stmt = db.prepare(
    'SELECT column_id, name, color, position FROM board_columns WHERE board_id = ? ORDER BY position'
  );
  const rows = stmt.all(boardId);
  return rows.map(row => ({
    id: row.column_id,
    name: row.name,
    color: row.color
  }));
}

function updateBoardColumns(boardId, columns) {
  const updateCols = db.transaction((cols) => {
    // Delete existing columns
    db.prepare('DELETE FROM board_columns WHERE board_id = ?').run(boardId);
    // Insert new columns
    const insert = db.prepare(`
      INSERT INTO board_columns (id, board_id, column_id, name, color, position)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const col of cols) {
      insert.run(`${boardId}-${col.id}`, boardId, col.id, col.name, col.color, cols.indexOf(col));
    }
  });

  updateCols(columns);
}

// ============================================
// Project Operations
// ============================================

function getBoardProjects(boardId) {
  const stmt = db.prepare('SELECT * FROM projects WHERE board_id = ? ORDER BY created_at');
  return stmt.all(boardId);
}

function createProject(project) {
  const stmt = db.prepare(`
    INSERT INTO projects (id, board_id, name, path, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(project.id, project.board_id, project.name, project.path, project.createdAt);
  return project;
}

function updateProject(id, updates) {
  const parts = [];
  const params = [];

  if (updates.name !== undefined) {
    parts.push('name = ?');
    params.push(updates.name);
  }
  if (updates.path !== undefined) {
    parts.push('path = ?');
    params.push(updates.path);
  }

  if (parts.length > 0) {
    params.push(id);
    const stmt = db.prepare(`UPDATE projects SET ${parts.join(', ')} WHERE id = ?`);
    stmt.run(...params);
  }

  const stmt = db.prepare('SELECT * FROM projects WHERE id = ?');
  return stmt.get(id);
}

function deleteProject(id) {
  const stmt = db.prepare('DELETE FROM projects WHERE id = ?');
  stmt.run(id);
}

// ============================================
// Task Operations
// ============================================

function getProjectTasks(projectId) {
  const stmt = db.prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY "order" ASC, created_at ASC');
  const rows = stmt.all(projectId);
  return rows.map(task => parseTaskRow(task));
}

function getBoardTasks(boardId) {
  const stmt = db.prepare(`
    SELECT t.*, p.name as project_name, p.path as project_path
    FROM tasks t
    JOIN projects p ON t.project_id = p.id
    WHERE t.board_id = ?
    ORDER BY t."order" ASC, t.created_at ASC
  `);
  const rows = stmt.all(boardId);
  return rows.map(task => parseTaskRow(task));
}

function parseTaskRow(task) {
  return {
    ...task,
    session_running: task.session_running === 1,
    project_name: task.project_name,
    project_path: task.project_path,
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

  const stmt = db.prepare(`
    INSERT INTO tasks (id, board_id, project_id, title, description, status, session_running, ai_agent, attachments, priority, test_cases, subtasks, "order", created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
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
  );

  // Create session info if provided
  if (task.sessionInfo) {
    const sessionStmt = db.prepare(`
      INSERT INTO session_info (task_id, session_name, session_started_at, session_pid, session_mode, last_activity)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    sessionStmt.run(
      task.id,
      task.sessionInfo.sessionName,
      task.sessionInfo.sessionStartedAt || null,
      task.sessionInfo.sessionPid || null,
      task.sessionInfo.sessionMode || 'tmux',
      task.sessionInfo.lastActivity || null
    );
  }

  return task;
}

function updateTask(id, updates) {
  const parts = [];
  const params = [];

  if (updates.title !== undefined) {
    parts.push('title = ?');
    params.push(updates.title);
  }
  if (updates.description !== undefined) {
    parts.push('description = ?');
    params.push(updates.description || '');
  }
  if (updates.status !== undefined) {
    parts.push('status = ?');
    params.push(updates.status);
  }
  if (updates.sessionRunning !== undefined) {
    parts.push('session_running = ?');
    params.push(updates.sessionRunning ? 1 : 0);
  }
  if (updates.priority !== undefined) {
    parts.push('priority = ?');
    params.push(updates.priority || '');
  }
  if (updates.aiAgent !== undefined) {
    parts.push('ai_agent = ?');
    params.push(JSON.stringify(updates.aiAgent));
  }
  if (updates.attachments !== undefined) {
    parts.push('attachments = ?');
    params.push(JSON.stringify(updates.attachments));
  }
  if (updates.testCases !== undefined) {
    parts.push('test_cases = ?');
    params.push(JSON.stringify(updates.testCases));
  }
  if (updates.subtasks !== undefined) {
    parts.push('subtasks = ?');
    params.push(JSON.stringify(updates.subtasks));
  }
  if (updates.order !== undefined) {
    parts.push('"order" = ?');
    params.push(updates.order);
  }

  if (parts.length > 0) {
    params.push(id);
    const stmt = db.prepare(`UPDATE tasks SET ${parts.join(', ')} WHERE id = ?`);
    stmt.run(...params);
  }

  return getTaskById(id);
}

function deleteTask(id) {
  const stmt = db.prepare('DELETE FROM tasks WHERE id = ?');
  stmt.run(id);
}

// Update task order - takes an array of {id, order} objects
function updateTasksOrder(taskOrders) {
  console.log('[DATABASE] Updating task order for', taskOrders.length, 'tasks');

  const update = db.transaction((items) => {
    const stmt = db.prepare('UPDATE tasks SET "order" = ? WHERE id = ?');
    for (const item of items) {
      stmt.run(item.order, item.id);
    }
  });

  update(taskOrders);
  console.log('[DATABASE] Task order updated successfully');
}

function getTaskById(id) {
  const stmt = db.prepare('SELECT * FROM tasks WHERE id = ?');
  const task = stmt.get(id);

  if (!task) return null;

  const parsed = parseTaskRow(task);

  // Load session info
  const sessionStmt = db.prepare('SELECT * FROM session_info WHERE task_id = ?');
  const sessionRow = sessionStmt.get(id);

  if (sessionRow) {
    parsed.sessionInfo = {
      sessionName: sessionRow.session_name,
      sessionStartedAt: sessionRow.session_started_at,
      sessionPid: sessionRow.session_pid,
      sessionMode: sessionRow.session_mode,
      lastActivity: sessionRow.last_activity
    };
  } else {
    // Ensure sessionInfo exists with default values
    parsed.sessionInfo = {
      sessionName: `truthB-${task.id}`,
      sessionStartedAt: null,
      sessionPid: null,
      sessionMode: 'tmux',
      lastActivity: null
    };
  }

  return parsed;
}

function updateTaskSessionInfo(taskId, sessionInfo) {
  const deleteStmt = db.prepare('DELETE FROM session_info WHERE task_id = ?');
  deleteStmt.run(taskId);

  const insertStmt = db.prepare(`
    INSERT INTO session_info (task_id, session_name, session_started_at, session_pid, session_mode, last_activity)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertStmt.run(
    taskId,
    sessionInfo.sessionName,
    sessionInfo.sessionStartedAt || null,
    sessionInfo.sessionPid || null,
    sessionInfo.sessionMode || 'tmux',
    sessionInfo.lastActivity || null
  );
}

// ============================================
// Batch Operations (Performance Optimization)
// ============================================

// Batch create multiple columns in a single transaction
function batchCreateColumns(columns) {
  const insert = db.prepare(`
    INSERT INTO board_columns (id, board_id, column_id, name, color, position)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertMany = db.transaction((cols) => {
    for (const col of cols) {
      insert.run(col.id, col.board_id, col.column_id, col.name, col.color, col.position || cols.indexOf(col));
    }
  });

  insertMany(columns);
}

// Batch create multiple projects in a single transaction
function batchCreateProjects(projects) {
  const insert = db.prepare(`
    INSERT INTO projects (id, board_id, name, path, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertMany = db.transaction((projs) => {
    for (const proj of projs) {
      insert.run(proj.id, proj.board_id, proj.name, proj.path, proj.createdAt);
    }
  });

  insertMany(projects);
}

// Batch create multiple tasks in a single transaction
function batchCreateTasks(tasks) {
  const insert = db.prepare(`
    INSERT INTO tasks (id, board_id, project_id, title, description, status,
                      session_running, ai_agent, attachments, priority,
                      test_cases, subtasks, "order", created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMany = db.transaction((tsks) => {
    for (const task of tsks) {
      insert.run(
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
      );
    }
  });

  insertMany(tasks);
}

// Batch update multiple tasks using a single transaction
function batchUpdateTasks(updates) {
  const updateMany = db.transaction((items) => {
    for (const { id, updates: upd } of items) {
      const parts = [];
      const params = [];
      for (const [key, value] of Object.entries(upd)) {
        parts.push(`${key} = ?`);
        params.push(value);
      }
      if (parts.length > 0) {
        params.push(id);
        const stmt = db.prepare(`UPDATE tasks SET ${parts.join(', ')} WHERE id = ?`);
        stmt.run(...params);
      }
    }
  });

  updateMany(updates);
}

// Get multiple tasks by IDs in a single query
function getTasksByIds(taskIds) {
  if (taskIds.length === 0) return [];
  const placeholders = taskIds.map(() => '?').join(',');
  const stmt = db.prepare(`SELECT * FROM tasks WHERE id IN (${placeholders})`);
  return stmt.all(...taskIds);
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
        if (!task.ai_agent) {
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
  const saveAll = db.transaction((brds) => {
    for (const board of brds) {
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
          const projStmt = db.prepare('SELECT id FROM projects WHERE id = ?');
          const projRow = projStmt.get(project.id);

          if (!projRow) {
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
              const taskStmt = db.prepare('SELECT id FROM tasks WHERE id = ?');
              const taskRow = taskStmt.get(task.id);

              if (!taskRow) {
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
  });

  saveAll(boards);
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
    initDatabase();
  }

  // Check if migration already done - check if database has any boards
  const countStmt = db.prepare('SELECT COUNT(*) as count FROM boards');
  const result = countStmt.get();

  if (result.count > 0) {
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
// Session Status Operations
// ============================================

// Update session_running status based on actual tmux state
// This keeps the database in sync with reality
function syncSessionStatus(taskId, isRunning) {
  const stmt = db.prepare('UPDATE tasks SET session_running = ? WHERE id = ?');
  stmt.run(isRunning ? 1 : 0, taskId);
}

// ============================================
// Module Exports
// ============================================

module.exports = {
  initDatabase,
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
  syncSessionStatus,
  loadBoards,
  saveBoardsFromJSON,
  migrateFromJSON,
  createBackup,
  restoreFromBackup,
  listBackups
};

// Debug logging
function debugLog(...args) {
  if (process.env.DEBUG) {
    console.log('[DATABASE]', ...args);
  }
}

function debugError(...args) {
  console.error('[DATABASE]', ...args);
}
