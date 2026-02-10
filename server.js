const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const bodyParser = require('body-parser');
const compression = require('compression');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const { exec, spawn, execSync } = require('child_process');
const pty = require('node-pty');
const crypto = require('crypto');
const util = require('util');

// Import SQLite database module
const db = require('./database');

// Import security middleware
const security = require('./middleware/security');
const validation = require('./middleware/validation');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const BOARDS_FILE = path.join(DATA_DIR, 'boards.json');
const DB_FILE = path.join(DATA_DIR, 'truthboard.db');
const LOGS_DIR = path.join(DATA_DIR, 'logs');
const ATTACHMENTS_DIR = path.join(DATA_DIR, 'attachments');

// Ensure data directory exists
if (!fsSync.existsSync(DATA_DIR)) {
  fsSync.mkdirSync(DATA_DIR, { recursive: true });
}
// Ensure logs directory exists
if (!fsSync.existsSync(LOGS_DIR)) {
  fsSync.mkdirSync(LOGS_DIR, { recursive: true });
}
// Ensure attachments directory exists
if (!fsSync.existsSync(ATTACHMENTS_DIR)) {
  fsSync.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
}

// ============================================
// Database Initialization (must be before other code that uses it)
// ============================================

async function initServerDatabase() {
  console.log('[DATABASE] Initializing SQLite database...');
  await db.initDatabase();
  const migrated = await db.migrateFromJSON();
  if (migrated) {
    console.log('[DATABASE] Migration from JSON completed successfully');
  } else {
    console.log('[DATABASE] Database ready');
  }
}

// ============================================
// Optimization: Cache & Compiled Patterns
// ============================================

// Simple in-memory cache for boards (invalidated on write)
let boardsCache = null;
let boardsCacheTime = 0;
const CACHE_TTL = 5000; // 5 second cache (session status cached separately)

// Session status cache - batch check all sessions at once
let sessionStatusCache = new Map();
let sessionStatusCacheTime = 0;
const SESSION_STATUS_TTL = 3000; // 3 second cache for session status

// Batch check all tmux sessions at once (much more efficient than individual checks)
function getRunningSessionsBatch() {
  const now = Date.now();
  if (now - sessionStatusCacheTime < SESSION_STATUS_TTL && sessionStatusCache.size > 0) {
    return sessionStatusCache;
  }

  try {
    // Get all tmux sessions in one command
    const output = execSync('tmux list-sessions -F "#{session_name}" 2>/dev/null', {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore']
    });

    const runningSessions = new Set();
    if (output) {
      output.split('\n').forEach(sessionName => {
        if (sessionName && sessionName.startsWith('truthB-')) {
          // Extract task ID from session name (truthB-task-123 -> task-123)
          const taskId = sessionName.replace('truthB-', '');
          runningSessions.add(taskId);
        }
      });
    }

    // Build cache map
    sessionStatusCache = runningSessions;
    sessionStatusCacheTime = now;
    return sessionStatusCache;
  } catch (e) {
    // No sessions running or tmux not available
    sessionStatusCache = new Set();
    sessionStatusCacheTime = now;
    return sessionStatusCache;
  }
}

// Get session status using best practice: tmux as source of truth, DB for metadata
// This ensures consistency even if database becomes out of sync
function getSessionStatus(taskId) {
  // Check tmux (source of truth for process state)
  const runningSessions = getRunningSessionsBatch();
  const tmuxRunning = runningSessions.has(taskId);

  // Sync database to match tmux state
  // This prevents inconsistencies from:
  // - Server restarts
  // - Manual tmux session manipulation
  // - System reboots
  try {
    db.syncSessionStatus(taskId, tmuxRunning);
  } catch (e) {
    // Log but don't fail - tmux state is authoritative
    console.error('[SESSION] Failed to sync session status to DB:', e);
  }

  return {
    running: tmuxRunning,
    // tmux is the source of truth for process state
    source: 'tmux'
  };
}

// Simple wrapper for backward compatibility
function isSessionRunning(taskId) {
  return getSessionStatus(taskId).running;
}

// Invalidate session status cache when sessions start/stop
function invalidateSessionCache() {
  sessionStatusCache.clear();
  sessionStatusCacheTime = 0;
}

// Compiled regex patterns (reused instead of recompiling)
const REGEX_PATTERNS = {
  IMG_TAG: /<img[^>]+src=["']([^"']+)["'][^>]*>/gi,
  BASE64_IMAGE: /^data:image\/([a-zA-Z]+);base64,(.+)$/,
  HTML_TAGS_TO_REMOVE: /<[^>]+>/g,
  HTML_BOLD: /<(?:strong|b)[^>]*>/gi,
  HTML_BOLD_CLOSE: /<\/(?:strong|b)>/gi,
  HTML_ITALIC: /<(?:em|i)[^>]*>/gi,
  HTML_ITALIC_CLOSE: /<\/(?:em|i)>/gi,
  HTML_CODE: /<code[^>]*>/gi,
  HTML_CODE_CLOSE: /<\/code>/gi,
  HTML_PRE: /<pre[^>]*>/gi,
  HTML_PRE_CLOSE: /<\/pre>/gi,
  HTML_P: /<p[^>]*>/gi,
  HTML_P_CLOSE: /<\/p>/gi,
  HTML_BR: /<br\s*\/?>/gi,
  HTML_LIST: /<(?:ul|ol)[^>]*>/gi,
  HTML_LIST_CLOSE: /<\/(?:ul|ol)>/gi,
  HTML_LI: /<li[^>]*>/gi,
  HTML_LI_CLOSE: /<\/li>/gi,
  HTML_H1: /<h1[^>]*>/gi,
  HTML_H1_CLOSE: /<\/h1>/gi,
  HTML_H2: /<h2[^>]*>/gi,
  HTML_H2_CLOSE: /<\/h2>/gi,
  HTML_H3: /<h3[^>]*>/gi,
  HTML_H3_CLOSE: /<\/h3>/gi,
  HTML_BLOCKQUOTE: /<blockquote[^>]*>/gi,
  HTML_BLOCKQUOTE_CLOSE: /<\/blockquote>/gi,
  HTML_ANCHOR: /<a[^>]+href=["']([^"']+)["'][^>]*>([^<]+)<\/a>/gi,
  HTML_ENTITY: /&(?:nbsp|amp|lt|gt|quot);/g,
  TASK_ATTACHMENT_PREFIX: new RegExp(`img-.*-`)
};

// Utility: Check if cache is valid
function isCacheValid() {
  return boardsCache !== null && (Date.now() - boardsCacheTime) < CACHE_TTL;
}

// Utility: Invalidate cache
function invalidateCache() {
  boardsCache = null;
  boardsCacheTime = 0;
}

// Utility: Safe path validation (prevent directory traversal)
function isValidPath(targetPath, basePath = null) {
  const resolved = path.resolve(targetPath);
  // Prevent directory traversal attacks
  if (resolved.includes('..')) return false;
  // If base path provided, ensure target is within it
  if (basePath) {
    const baseResolved = path.resolve(basePath);
    return resolved.startsWith(baseResolved);
  }
  return true;
}

// Middleware
app.use(cors());

// Content Security Policy for security
app.use(security.contentSecurityPolicy);

// Compression middleware for response size reduction (production optimization)
app.use(compression({
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  },
  level: 6,
  threshold: 1024 // Only compress responses larger than 1KB
}));

// Body parsing with size limit
app.use(bodyParser.json({ limit: '10mb' }));

// Sanitize request body to prevent XSS (except for HTML fields)
app.use(security.sanitizeBody);

app.use(express.static('public', {
  maxAge: '1h', // Cache static files for 1 hour
  etag: true,
  lastModified: true
}));

// Request ID tracking for debugging
app.use((req, res, next) => {
  req.id = crypto.randomBytes(16).toString('hex');
  res.setHeader('X-Request-ID', req.id);
  next();
});

// Error handling middleware (must be after routes, but defined here for reference)
app.use((err, req, res, next) => {
  console.error(`[ERROR] Request ID: ${req.id}`, err);

  // Handle specific error types
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON in request body' });
  }

  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }

  // Default error response
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    requestId: req.id
  });
});

// ============================================
// Data Management
// ============================================

const DEFAULT_AI_CONFIG = {
  autoStart: true,
  executor: 'CLAUDE_CODE',
  shellOnly: false
};

function loadBoards() {
  // Return cached data if valid
  if (isCacheValid()) {
    return boardsCache;
  }

  try {
    // Load from SQLite database
    const boards = db.loadBoards();

    // Add session status to each task
    boards.forEach(board => {
      board.projects.forEach(project => {
        project.tasks.forEach(task => {
          // Check if session is actually running
          const actuallyRunning = isSessionRunning(task.id);
          task.sessionRunning = actuallyRunning;

          // Initialize sessionInfo if missing
          if (!task.sessionInfo) {
            task.sessionInfo = {
              sessionName: `truthB-${task.id}`,
              sessionStartedAt: null,
              sessionPid: null,
              sessionMode: 'tmux',
              lastActivity: null
            };
          } else {
            // If sessionInfo exists but session isn't running, clear stale data
            if (!actuallyRunning) {
              task.sessionInfo.sessionStartedAt = null;
              task.sessionInfo.sessionPid = null;
              task.sessionInfo.lastActivity = null;
            }
          }

          // Ensure aiAgent exists
          if (!task.aiAgent) {
            task.aiAgent = { ...DEFAULT_AI_CONFIG };
          }

          // Ensure testCases exists
          if (!task.testCases) {
            task.testCases = [];
          }

          // Ensure subtasks exists
          if (!task.subtasks) {
            task.subtasks = [];
          }
        });
      });

      // Ensure columns exist on all boards
      if (!board.columns || board.columns.length === 0) {
        board.columns = [
          { id: 'todo', name: 'To Do', color: 'antiquewhite' },
          { id: 'inprogress', name: 'In Progress', color: 'aqua' },
          { id: 'done', name: 'Done', color: 'darkseagreen' }
        ];
      }
    });

    // Update cache
    boardsCache = boards;
    boardsCacheTime = Date.now();

    return boards;
  } catch (e) {
    console.error('[DATABASE] Error loading boards:', e);
    return [];
  }
}

// Get current activeBoard from database
function getActiveBoard() {
  try {
    return db.getActiveBoard();
  } catch (e) {
    console.error('[DATABASE] Error getting active board:', e);
    return null;
  }
}

// Save boards to database (ensures all data is persisted)
function saveBoards(boards) {
  try {
    const activeBoard = getActiveBoard();

    // Save each board to the database
    for (const board of boards) {
      const existingBoard = db.getBoardById(board.id);

      if (!existingBoard) {
        // Create new board
        db.createBoard({
          id: board.id,
          name: board.name,
          description: board.description || '',
          createdAt: board.created_at || board.createdAt
        });
      } else {
        // Update existing board (only if changed)
        if (existingBoard.name !== board.name ||
            existingBoard.description !== (board.description || '')) {
          db.updateBoard(board.id, {
            name: board.name,
            description: board.description || ''
          });
        }
      }

      // Update columns
      if (board.columns) {
        db.updateBoardColumns(board.id, board.columns);
      }

      // Save projects
      if (board.projects) {
        for (const project of board.projects) {
          const existingProject = db.getBoardProjects(board.id)
            .find(p => p.id === project.id);

          if (!existingProject) {
            // Create new project
            db.createProject({
              id: project.id,
              board_id: board.id,
              name: project.name,
              path: project.path,
              createdAt: project.created_at || project.createdAt
            });
          } else {
            // Update existing project if changed
            if (existingProject.name !== project.name ||
                existingProject.path !== project.path) {
              db.updateProject(project.id, {
                name: project.name,
                path: project.path
              });
            }
          }

          // Save tasks
          if (project.tasks) {
            for (const task of project.tasks) {
              const existingTask = db.getProjectTasks(project.id)
                .find(t => t.id === task.id);

              if (!existingTask) {
                // Create new task
                db.createTask({
                  id: task.id,
                  boardId: board.id,
                  projectId: project.id,
                  title: task.title,
                  description: task.description || '',
                  status: task.status,
                  sessionRunning: task.session_running || task.sessionRunning,
                  aiAgent: task.ai_agent || task.aiAgent,
                  attachments: task.attachments || [],
                  priority: task.priority || '',
                  testCases: task.test_cases || task.testCases,
                  subtasks: task.subtasks || task.subtasks,
                  createdAt: task.created_at || task.createdAt
                });

                // Save session info if exists
                if (task.sessionInfo) {
                  db.updateTaskSessionInfo(task.id, task.sessionInfo);
                }
              } else {
                // Update existing task if changed
                const updateData = {};
                if (existingTask.title !== task.title) updateData.title = task.title;
                if (existingTask.description !== (task.description || '')) updateData.description = task.description || '';
                if (existingTask.status !== task.status) updateData.status = task.status;
                if ((existingTask.session_running || false) !== (task.session_running || task.sessionRunning || false)) {
                  updateData.sessionRunning = task.session_running || task.sessionRunning || false;
                }
                if (existingTask.priority !== (task.priority || '')) updateData.priority = task.priority || '';
                if (JSON.stringify(existingTask.ai_agent || {}) !== JSON.stringify(task.ai_agent || {})) {
                  updateData.aiAgent = task.ai_agent || task.aiAgent;
                }
                if (JSON.stringify(existingTask.attachments || []) !== JSON.stringify(task.attachments || [])) {
                  updateData.attachments = task.attachments || task.attachments;
                }
                if (JSON.stringify(existingTask.test_cases || []) !== JSON.stringify(task.testCases || [])) {
                  updateData.testCases = task.testCases || task.testCases;
                }
                if (JSON.stringify(existingTask.subtasks || []) !== JSON.stringify(task.subtasks || [])) {
                  updateData.subtasks = task.subtasks || task.subtasks;
                }

                if (Object.keys(updateData).length > 0) {
                  db.updateTask(task.id, updateData);
                }

                // Update session info if exists
                if (task.sessionInfo) {
                  db.updateTaskSessionInfo(task.id, task.sessionInfo);
                }
              }
            }

            // Delete tasks that exist in database but not in memory
            const dbTasks = db.getProjectTasks(project.id);
            for (const dbTask of dbTasks) {
              const taskStillExists = project.tasks && project.tasks.some(t => t.id === dbTask.id);
              if (!taskStillExists) {
                console.log('[SAVE BOARDS] Deleting task from database:', dbTask.id);
                db.deleteTask(dbTask.id);
              }
            }
          }
        }
      }
    }

    // Set active board
    if (activeBoard) {
      db.setActiveBoard(activeBoard);
    }

    // Invalidate cache after save
    invalidateCache();

  } catch (e) {
    console.error('[DATABASE] Error saving boards:', e);
  }
}

// ============================================
// Terminal Streaming via WebSocket - Simplified
// ============================================

// Store active pty processes for each task
const activePtyProcesses = new Map();

// Get project path for a task
function getProjectPathForTask(taskId) {
  const boards = loadBoards();
  for (const board of boards) {
    for (const project of board.projects || []) {
      const task = project.tasks?.find(t => t.id === taskId);
      if (task) {
        return task.projectPath || project.path || process.env.HOME;
      }
    }
  }
  return process.env.HOME;
}

// Capture existing tmux session content to display on connect
function captureTmuxContent(sessionName) {
  return new Promise((resolve) => {
    exec(`tmux capture-pane -t ${sessionName} -p -S -10000`, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      if (error) {
        // If capture fails, return empty content
        resolve('');
        return;
      }
      resolve(stdout || '');
    });
  });
}

// Create a pty that attaches to the tmux session
function createTmuxPty(taskId, initialCols = 80, initialRows = 24) {
  const sessionName = `truthB-${taskId}`;
  const projectPath = getProjectPathForTask(taskId);

  // Create a pty that runs tmux attach to the existing session
  // This allows interactive terminal access to the running AI session
  const ptyProcess = pty.spawn('tmux', ['attach-session', '-t', sessionName], {
    name: 'xterm-256color',
    cols: initialCols,
    rows: initialRows,
    cwd: projectPath,
    env: process.env
  });

  return ptyProcess;
}

wss.on('connection', (ws, req) => {
  // Authenticate WebSocket connection
  if (!security.authenticateWebSocket(ws, req)) {
    return;
  }

  const taskId = ws.taskId;
  console.log(`Terminal client connected for task: ${taskId}`);

  const sessionName = `truthB-${taskId}`;

  // Check if the tmux session is running
  const sessionRunning = isSessionRunning(taskId);

  if (!sessionRunning) {
    // Send message that session is not running
    ws.send(JSON.stringify({
      type: 'error',
      data: 'Session is not running. Start the session first to view the terminal.'
    }));
    ws.close(4003, 'Session not running');
    return;
  }

  // Parse URL for initial dimensions
  const url = new URL(req.url, `http://${req.headers.host}`);
  const initialCols = parseInt(url.searchParams.get('cols') || '80', 10);
  const initialRows = parseInt(url.searchParams.get('rows') || '24', 10);

  // Create a pty that attaches to the tmux session
  let ptyProcess = null;
  try {
    ptyProcess = createTmuxPty(taskId, initialCols, initialRows);
    activePtyProcesses.set(taskId, ptyProcess);
  } catch (e) {
    ws.send(JSON.stringify({
      type: 'error',
      data: `Failed to attach to session: ${e.message}`
    }));
    ws.close();
    return;
  }

  // Capture and send existing tmux content first
  captureTmuxContent(sessionName).then((content) => {
    if (content && ws.readyState === WebSocket.OPEN) {
      // Send the captured content as initial output
      ws.send(JSON.stringify({ type: 'output', data: content }));
    }

    // Send a redraw command to refresh the display
    if (ws.readyState === WebSocket.OPEN && ptyProcess) {
      // Send form feed (Ctrl+L) to force redraw
      ptyProcess.write('\x0c');
    }
  });

  // Send pty output to WebSocket client
  ptyProcess.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'output', data: data }));
    }
  });

  // Send initial session status to client
  ws.send(JSON.stringify({
    type: 'session_status',
    running: true,
    taskId: taskId
  }));

  ptyProcess.onExit(({ exitCode, signal }) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'exit',
        data: `Detached from session (exit code: ${exitCode}${signal ? `, signal: ${signal}` : ''})`
      }));
    }
    activePtyProcesses.delete(taskId);
  });

  // Handle incoming messages from client
  ws.on('message', (message) => {
    try {
      const msg = JSON.parse(message);

      if (msg.type === 'input') {
        // Send input directly to pty
        if (ptyProcess) {
          ptyProcess.write(msg.input);
        }
      } else if (msg.type === 'resize') {
        // Handle terminal resize
        if (ptyProcess && msg.cols && msg.rows) {
          ptyProcess.resize(msg.cols, msg.rows);
        }
      }
    } catch (e) {
      console.error('Error handling WebSocket message:', e);
    }
  });

  ws.on('close', () => {
    // Kill the pty process (this detaches from tmux, doesn't kill the tmux session)
    if (ptyProcess) {
      try {
        ptyProcess.kill();
      } catch (e) {
        // Ignore errors
      }
      activePtyProcesses.delete(taskId);
    }
    console.log(`Terminal client disconnected for task: ${taskId}`);
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    // Clean up pty on error
    if (ptyProcess) {
      try {
        ptyProcess.kill();
      } catch (e) {
        // Ignore errors
      }
      activePtyProcesses.delete(taskId);
    }
  });
});

// ============================================
// API Routes - Boards
// ============================================

app.get('/api/boards', (req, res) => {
  const boards = loadBoards();
  res.json(boards);
});

// Get active board
app.get('/api/boards/active', (req, res) => {
  const activeBoard = getActiveBoard();
  res.json({ activeBoard });
});

// Set active board
app.post('/api/boards/active', (req, res) => {
  const { boardId } = req.body;

  if (!boardId) {
    return res.status(400).json({ error: 'Board ID is required' });
  }

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  // Save boards to database and set active board
  db.setActiveBoard(boardId);
  saveBoards(boards);

  res.json({ success: true, activeBoard: boardId });
});

app.post('/api/boards', (req, res) => {
  const { name, description } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Board name is required' });
  }

  const boards = loadBoards();
  const newBoard = {
    id: `board-${Date.now()}`,
    name,
    description: description || '',
    columns: [
      { id: 'todo', name: 'To Do', color: 'antiquewhite' },
      { id: 'inprogress', name: 'In Progress', color: 'aqua' },
      { id: 'done', name: 'Done', color: 'darkseagreen' }
    ],
    projects: [],
    createdAt: new Date().toISOString()
  };

  boards.push(newBoard);
  saveBoards(boards);

  res.json(newBoard);
});

app.put('/api/boards/:id', (req, res) => {
  const { id } = req.params;
  const { name, description, columns, projects } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === id);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  if (name) board.name = name;
  if (description !== undefined) board.description = description;
  if (columns) board.columns = columns;
  if (projects) board.projects = projects;

  saveBoards(boards);
  res.json(board);
});

app.delete('/api/boards/:id', (req, res) => {
  const { id } = req.params;
  let boards = loadBoards();

  // Kill all sessions for this board
  const board = boards.find(b => b.id === id);
  if (board) {
    board.projects.forEach(project => {
      project.tasks.forEach(task => {
        stopSession(task.id);
      });
    });
  }

  boards = boards.filter(b => b.id !== id);

  // Check if deleted board was the active board
  let activeBoard = getActiveBoard();
  if (activeBoard === id) {
    // Clear active board or set to first available board
    activeBoard = boards.length > 0 ? boards[0].id : null;
    db.setActiveBoard(activeBoard);
  }

  // Delete the board from database (this cascades to projects/tasks)
  db.deleteBoard(id);

  saveBoards(boards);

  res.json({ success: true });
});

// ============================================
// API Routes - Projects
// ============================================

app.post('/api/boards/:boardId/projects', (req, res) => {
  const { boardId } = req.params;
  const { name, path: projectPath } = req.body;

  if (!name || !projectPath) {
    return res.status(400).json({ error: 'Name and path are required' });
  }

  // Validate path exists
  if (!fsSync.existsSync(projectPath)) {
    return res.status(400).json({ error: 'Path does not exist' });
  }

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const newProject = {
    id: `proj-${Date.now()}`,
    name,
    path: projectPath,
    tasks: [],
    createdAt: new Date().toISOString()
  };

  board.projects.push(newProject);
  saveBoards(boards);

  res.json(newProject);
});

app.put('/api/boards/:boardId/projects/:projectId', (req, res) => {
  const { boardId, projectId } = req.params;
  const { name, path: projectPath } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  if (name) project.name = name;
  if (projectPath) {
    if (!fsSync.existsSync(projectPath)) {
      return res.status(400).json({ error: 'Path does not exist' });
    }
    project.path = projectPath;
  }

  saveBoards(boards);
  res.json(project);
});

app.delete('/api/boards/:boardId/projects/:projectId', (req, res) => {
  const { boardId, projectId } = req.params;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (project) {
    // Kill all sessions for this project
    project.tasks.forEach(task => {
      stopSession(task.id);
    });
  }

  board.projects = board.projects.filter(p => p.id !== projectId);
  saveBoards(boards);

  res.json({ success: true });
});

// ============================================
// API Routes - Tasks
// ============================================

app.post('/api/boards/:boardId/projects/:projectId/tasks', validation.validateTask, (req, res) => {
  const { boardId, projectId } = req.params;
  const { title, description, attachments, aiAgent, priority, testCases, subtasks } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  // Validate AI agent config
  const validatedAIAgent = aiAgent || { autoStart: true, executor: 'CLAUDE_CODE', shellOnly: false };
  if (!validation.isValidAIExecutor(validatedAIAgent.executor)) {
    return res.status(400).json({ error: 'Invalid AI executor' });
  }

  // Validate priority
  if (priority && !validation.isValidPriority(priority)) {
    return res.status(400).json({ error: 'Invalid priority value' });
  }

  const newTask = {
    id: `task-${crypto.randomBytes(16).toString('hex')}`,
    title,
    description: description || '',
    status: board.columns && board.columns.length > 0 ? board.columns[0].id : 'todo',
    projectId,
    projectName: project.name,
    projectPath: project.path,
    sessionRunning: false,
    aiAgent: validatedAIAgent,
    attachments: attachments || [],
    priority: priority || null,
    testCases: testCases || [],
    subtasks: subtasks || [],
    sessionInfo: {
      sessionName: `truthB-${crypto.randomBytes(16).toString('hex')}`,
      sessionStartedAt: null,
      sessionPid: null,
      sessionMode: 'tmux',
      lastActivity: null
    },
    createdAt: new Date().toISOString()
  };

  project.tasks.push(newTask);
  saveBoards(boards);

  res.json(newTask);
});

app.put('/api/boards/:boardId/projects/:projectId/tasks/:taskId', (req, res) => {
  const { boardId, projectId, taskId } = req.params;
  const { title, description, status, attachments } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const task = project.tasks.find(t => t.id === taskId);
  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  if (title) task.title = title;
  if (description !== undefined) task.description = description;
  if (status) task.status = status;
  if (req.body.aiAgent !== undefined) task.aiAgent = req.body.aiAgent;
  if (attachments !== undefined) task.attachments = attachments;
  if (req.body.priority !== undefined) task.priority = req.body.priority;
  if (req.body.testCases !== undefined) task.testCases = req.body.testCases;
  if (req.body.subtasks !== undefined) task.subtasks = req.body.subtasks;

  saveBoards(boards);
  res.json(task);
});

app.delete('/api/boards/:boardId/projects/:projectId/tasks/:taskId', (req, res) => {
  const { boardId, projectId, taskId } = req.params;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  // Get the task before deleting to clean up attachments
  const task = project.tasks.find(t => t.id === taskId);

  // Stop session if running
  stopSession(taskId);

  // Clean up attachments for this task
  if (task) {
    cleanupTaskAttachments(taskId.replace('task-', ''), task.description || '');
  }

  // Delete all attachment files for this task
  try {
    const allFiles = fsSync.readdirSync(ATTACHMENTS_DIR);
    allFiles.forEach(file => {
      if (file.includes(`img-${taskId.replace('task-', '')}-`) || file.startsWith(`img-${taskId.replace('task-', '')}-`)) {
        try {
          fsSync.unlinkSync(path.join(ATTACHMENTS_DIR, file));
        } catch (e) {
          console.error('[ATTACHMENT] Error deleting attachment:', e);
        }
      }
    });
  } catch (e) {
    console.error('[ATTACHMENT] Error reading attachments directory:', e);
  }

  project.tasks = project.tasks.filter(t => t.id !== taskId);
  saveBoards(boards);

  res.json({ success: true });
});

// Update task test cases
app.put('/api/boards/:boardId/projects/:projectId/tasks/:taskId/testcases', (req, res) => {
  const { boardId, projectId, taskId } = req.params;
  const { testCases } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const task = project.tasks.find(t => t.id === taskId);
  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  task.testCases = testCases || [];
  saveBoards(boards);

  res.json({ success: true, testCases: task.testCases });
});

// Run tests for a task
app.post('/api/tests/run', async (req, res) => {
  const { taskId, testCases } = req.body;

  if (!taskId) {
    return res.status(400).json({ error: 'Task ID is required' });
  }

  if (!testCases || !Array.isArray(testCases) || testCases.length === 0) {
    return res.status(400).json({ error: 'Test cases are required' });
  }

  const boards = loadBoards();
  let task = null;
  let project = null;

  // Find task across all boards
  for (const board of boards) {
    for (const proj of board.projects || []) {
      const foundTask = proj.tasks.find(t => t.id === taskId);
      if (foundTask) {
        task = foundTask;
        project = proj;
        break;
      }
    }
    if (task) break;
  }

  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  // Check if tmux session is running
  const sessionName = `truthB-${taskId}`;
  const isRunning = await isSessionRunning(sessionName);

  if (!isRunning) {
    return res.status(400).json({ error: 'Session is not running. Start the session first.' });
  }

  // Execute tests
  const results = [];

  for (const testCase of testCases) {
    const result = { ...testCase };
    result.lastResult = null;
    result.status = 'pending';

    // Only run automated tests with commands
    if (testCase.command && testCase.type === 'automated') {
      try {
        const projectPath = project.path || task.projectPath || '.';
        // Escape the project path for shell
        const escapedPath = projectPath.replace(/'/g, "'\\''");
        const escapedCommand = testCase.command.replace(/'/g, "'\\''");
        const fullCommand = `cd '${escapedPath}' && ${escapedCommand}`;

        // Execute command in tmux session
        const output = await executeInTmux(sessionName, fullCommand);

        // Check if test passed (look for common success indicators)
        const passed = output.includes('passing') ||
                      output.includes('PASS') ||
                      !output.includes('fail') &&
                      !output.includes('FAIL') &&
                      !output.includes('Error') &&
                      !output.includes('error');

        result.lastResult = {
          passed,
          output: output.substring(0, 1000), // Limit output size
          timestamp: new Date().toISOString()
        };
        result.status = passed ? 'passed' : 'failed';
      } catch (error) {
        result.lastResult = {
          passed: false,
          output: error.message,
          timestamp: new Date().toISOString()
        };
        result.status = 'failed';
      }
    } else if (testCase.type === 'manual') {
      // Manual tests need to be executed manually
      result.status = 'pending';
      result.lastResult = {
        output: 'This is a manual test case. Please execute the steps manually.',
        timestamp: new Date().toISOString()
      };
    }

    results.push(result);
  }

  // Update task with test results
  task.testCases = results;
  saveBoards(boards);

  res.json({ results });
});

// Helper function to execute commands in tmux session
async function executeInTmux(sessionName, command) {
  return new Promise((resolve, reject) => {
    exec(`tmux send-keys -t ${sessionName} '${command.replace(/'/g, "'\\''")}' C-m`, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }

      // Wait a bit for command to execute and capture output
      setTimeout(() => {
        exec(`tmux capture-pane -t ${sessionName} -p -S -1000`, (err, output) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(output);
        });
      }, 2000); // Wait 2 seconds for command execution
    });
  });
}

// Move task to different status and/or position
app.post('/api/boards/:boardId/tasks/:taskId/move', (req, res) => {
  const { boardId, taskId } = req.params;
  const { status, projectId, columnOrder } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  // Find task across all projects
  let task = null;
  let sourceProject = null;

  for (const proj of board.projects) {
    const found = proj.tasks.find(t => t.id === taskId);
    if (found) {
      task = found;
      sourceProject = proj;
      break;
    }
  }

  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  const oldStatus = task.status;
  task.status = status;

  // If columnOrder is provided, rebuild task order
  // This handles both same-column reordering and cross-column moves
  if (columnOrder && ((Array.isArray(columnOrder) && columnOrder.length > 0) || (typeof columnOrder === 'object'))) {
    // Reload the original board to get the current state
    const originalBoards = loadBoards();
    const originalBoard = originalBoards.find(b => b.id === boardId);

    if (!originalBoard) {
      console.error('[MOVE] Could not find original board');
      return res.status(500).json({ error: 'Failed to load board state' });
    }

    // Handle the new format with both to and from columns
    let targetTasks = [];
    let sourceTasks = [];
    let targetStatus = status;
    let sourceStatus = null;

    if (typeof columnOrder === 'object' && columnOrder.to) {
      // New format: { to: [...], from: [...], toStatus, fromStatus }
      targetTasks = columnOrder.to || [];
      sourceTasks = columnOrder.from || [];
      targetStatus = columnOrder.toStatus || status;
      sourceStatus = columnOrder.fromStatus;
    } else {
      // Old format: simple array of task IDs
      targetTasks = columnOrder;
    }

    // Create a complete task map from the original board
    const allTasksMap = new Map();
    originalBoard.projects.forEach(proj => {
      proj.tasks.forEach(t => {
        allTasksMap.set(t.id, { task: { ...t }, projectId: proj.id });
      });
    });

    // Clear all project task arrays
    board.projects.forEach(proj => {
      proj.tasks = [];
    });

    // Rebuild tasks in the correct order
    const processedTaskIds = new Set();

    // Add tasks to the target column (with updated status)
    targetTasks.forEach(tid => {
      const taskInfo = allTasksMap.get(tid);
      if (taskInfo) {
        const proj = board.projects.find(p => p.id === taskInfo.projectId);
        if (proj) {
          // Update status to the target status
          taskInfo.task.status = targetStatus;
          proj.tasks.push(taskInfo.task);
          processedTaskIds.add(tid);
        }
      }
    });

    // Add tasks to the source column (without the moved task, if provided)
    if (sourceTasks.length > 0 && sourceStatus) {
      sourceTasks.forEach(tid => {
        const taskInfo = allTasksMap.get(tid);
        if (taskInfo && !processedTaskIds.has(tid)) {
          const proj = board.projects.find(p => p.id === taskInfo.projectId);
          if (proj) {
            // Keep the original status for source column
            taskInfo.task.status = sourceStatus;
            proj.tasks.push(taskInfo.task);
            processedTaskIds.add(tid);
          }
        }
      });
    }

    // Then, add all remaining tasks (from other columns)
    allTasksMap.forEach((taskInfo, tid) => {
      if (!processedTaskIds.has(tid)) {
        const proj = board.projects.find(p => p.id === taskInfo.projectId);
        if (proj) {
          proj.tasks.push(taskInfo.task);
        }
      }
    });

    // Save task order to database - use the column order to assign order values
    const taskOrderUpdates = [];
    let globalOrder = 0;

    // Assign order based on the column order (targetTasks, then sourceTasks if provided, then all others)
    targetTasks.forEach(tid => {
      taskOrderUpdates.push({ id: tid, order: globalOrder++ });
    });

    if (sourceTasks.length > 0) {
      sourceTasks.forEach(tid => {
        taskOrderUpdates.push({ id: tid, order: globalOrder++ });
      });
    }

    // Add all other tasks not in targetTasks or sourceTasks
    allTasksMap.forEach((taskInfo, tid) => {
      if (!processedTaskIds.has(tid)) {
        taskOrderUpdates.push({ id: tid, order: globalOrder++ });
      }
    });

    if (taskOrderUpdates.length > 0) {
      db.updateTasksOrder(taskOrderUpdates);
    }
  }

  // Handle project change if specified
  if (projectId && projectId !== task.projectId) {
    // Remove from current project
    sourceProject.tasks = sourceProject.tasks.filter(t => t.id !== taskId);

    // Add to new project
    const targetProject = board.projects.find(p => p.id === projectId);
    if (targetProject) {
      task.projectId = projectId;
      task.projectName = targetProject.name;
      task.projectPath = targetProject.path;
      targetProject.tasks.push(task);
    }
  }

  saveBoards(boards);
  res.json(task);
});

// ============================================
// Session Management
// ============================================

function startSession(taskId, projectPath, aiAgentConfig = {}, taskTitle = '', taskDescription = '', sessionMode = 'tmux', taskAttachments = [], taskSubtasks = []) {
  const sessionName = `truthB-${taskId}`;

  // Validate path
  if (!fsSync.existsSync(projectPath)) {
    throw new Error(`Path does not exist: ${projectPath}`);
  }

  // Kill existing session if any
  stopSession(taskId);

  try {
    // Create log file for this session
    const logFile = path.join(LOGS_DIR, `${taskId}.log`);

    let sessionPid = null;

    if (sessionMode === 'tmux') {
      // Create new tmux session with logging
      execSync(
        `tmux new-session -d -s "${sessionName}" -c "${projectPath}"`,
        { stdio: 'ignore' }
      );

      // Start logging the tmux session output to file
      execSync(
        `tmux pipe-pane -o -t "${sessionName}" "cat >> '${logFile}'"`,
        { stdio: 'ignore' }
      );

      // Get the tmux server PID for monitoring
      try {
        const tmuxServerPid = execSync('pgrep -f "tmux.*server"', { encoding: 'utf-8' }).trim();
        sessionPid = tmuxServerPid.split('\n')[0];
      } catch (e) {
        // Couldn't get PID, continue anyway
      }
    }

    // Check AI config - if shellOnly is true, don't start any AI
    // If autoStart is true and not shellOnly, start the configured AI
    if (!aiAgentConfig.shellOnly && aiAgentConfig.autoStart) {
      const executor = aiAgentConfig.executor || 'CLAUDE_CODE';

      // Build the formatted prompt first (needed for OPENCODE and others)
      let prompt = 'Complete the Task in this project:\n';
      prompt += `Title: ${taskTitle || '(No title)'}\n`;

      // Process description - convert HTML to markdown-like format
      let processedDescription = taskDescription || '';

      // Convert HTML img tags to markdown image syntax (using compiled regex)
      processedDescription = processedDescription.replace(REGEX_PATTERNS.IMG_TAG, (match, src) => {
        // Check if it's a base64 image
        if (src.startsWith('data:image/')) {
          return '[Image: Base64 encoded - not directly viewable in terminal]';
        }
        // Check if it's our attachment URL
        if (src.includes('/api/attachments/file/')) {
          return `![Image](${src})`;
        }
        return `[Image: ${src}]`;
      });

      // Convert other HTML tags to plain text equivalents (using compiled regex)
      processedDescription = processedDescription
        .replace(REGEX_PATTERNS.HTML_BOLD, '**').replace(REGEX_PATTERNS.HTML_BOLD_CLOSE, '**')
        .replace(REGEX_PATTERNS.HTML_ITALIC, '*').replace(REGEX_PATTERNS.HTML_ITALIC_CLOSE, '*')
        .replace(REGEX_PATTERNS.HTML_CODE, '`').replace(REGEX_PATTERNS.HTML_CODE_CLOSE, '`')
        .replace(REGEX_PATTERNS.HTML_PRE, '```\n').replace(REGEX_PATTERNS.HTML_PRE_CLOSE, '\n```')
        .replace(REGEX_PATTERNS.HTML_P, '\n').replace(REGEX_PATTERNS.HTML_P_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_BR, '\n')
        .replace(REGEX_PATTERNS.HTML_LIST, '\n').replace(REGEX_PATTERNS.HTML_LIST_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_LI, '• ').replace(REGEX_PATTERNS.HTML_LI_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_H1, '\n# ').replace(REGEX_PATTERNS.HTML_H1_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_H2, '\n## ').replace(REGEX_PATTERNS.HTML_H2_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_H3, '\n### ').replace(REGEX_PATTERNS.HTML_H3_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_BLOCKQUOTE, '> ').replace(REGEX_PATTERNS.HTML_BLOCKQUOTE_CLOSE, '\n')
        .replace(REGEX_PATTERNS.HTML_ANCHOR, '[$2]($1)')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
        .replace(REGEX_PATTERNS.HTML_TAGS_TO_REMOVE, '') // Remove any remaining HTML tags
        .trim();

      if (processedDescription) {
        prompt += `Description:\n${processedDescription}\n`;
      }

      // Add attachments list separately for clarity
      if (taskAttachments && taskAttachments.length > 0) {
        prompt += '\nAttached Files:\n';
        taskAttachments.forEach(att => {
          prompt += `  - ${att.type}: ${att.path}\n`;
        });
      }

      // Add subtasks if present - these will be handled by sub-agents
      if (taskSubtasks && taskSubtasks.length > 0) {
        prompt += '\nSubtasks (for sub-agent delegation):\n';
        taskSubtasks.forEach((subtask, index) => {
          const completed = subtask.completed ? '[x]' : '[ ]';
          prompt += `  ${completed} ${index + 1}. ${subtask.title}`;
          if (subtask.description) {
            prompt += `: ${subtask.description}`;
          }
          prompt += '\n';
        });
        prompt += '\nNote: This task has subtasks that should be delegated to sub-agents. Each subtask represents a specific unit of work that can be handled independently.\n';
      }

      prompt += '\nMake sure you are tracking the system/project with git so that the changes are reversible on demand';

      // Special handling for OPENCODE executor - send "opencode" first, wait, then send prompt
      if (executor === 'OPENCODE') {
        // Send "opencode" command first
        execSync(
          `tmux send-keys -t "${sessionName}" "opencode" Enter`,
          { stdio: 'ignore' }
        );
        
        // Wait 1 second after sending opencode and enter
        setTimeout(() => {
          try {
            // Escape the prompt for shell
            const safePrompt = prompt
              .replace(/\\/g, '\\\\')
              .replace(/"/g, '\\"')
              .replace(/\$/g, '\\$')
              .replace(/`/g, '\\`')
              .replace(/'/g, "\\'");

            // Send the prompt details and hit enter
            execSync(`tmux send-keys -t "${sessionName}" "${safePrompt}" Enter`, { stdio: 'ignore' });
            console.log(`[TASK PROMPT] Sent OPENCODE prompt details for task ${taskId}`);
          } catch (e) {
            console.error('Failed to send OPENCODE prompt details:', e.message);
          }
        }, 1000); // Wait 1 second before sending prompt
        
        console.log(`[TASK PROMPT] Sent OPENCODE command for task ${taskId}`);
      } else {
        // Standard handling for other executors
        let cmd = 'claude'; // default

        // Map executor to command
        const executorCommands = {
          'CLAUDE_CODE': 'claude --dangerously-skip-permissions',
          'AMP': 'amp',
          'GEMINI': 'gemini',
          'CODEX': 'codex',
          'CURSOR_AGENT': 'cursor-agent',
          'QWEN_CODE': 'qwencode',
          'COPILOT': 'copilot',
          'DROID': 'droid'
        };

        cmd = executorCommands[executor] || aiAgentConfig.customCommand || 'claude --dangerously-skip-permissions';

        // Start the AI agent
        execSync(
          `tmux send-keys -t "${sessionName}" "${cmd}" Enter`,
          { stdio: 'ignore' }
        );

        // Wait a moment for the agent to start
        setTimeout(() => {
          // Send formatted task prompt to the terminal
          try {
            // Escape the prompt for shell
            const safePrompt = prompt
              .replace(/\\/g, '\\\\')
              .replace(/"/g, '\\"')
              .replace(/\$/g, '\\$')
              .replace(/`/g, '\\`')
              .replace(/'/g, "\\'");

            // First, clear the line (Ctrl-U) to avoid any partial input
            execSync(`tmux send-keys -t "${sessionName}" C-u`, { stdio: 'ignore' });

            // Send the formatted prompt
            execSync(`tmux send-keys -t "${sessionName}" "${safePrompt}"`, { stdio: 'ignore' });

            // Send Enter to submit
            execSync(`tmux send-keys -t "${sessionName}" Enter`, { stdio: 'ignore' });

            console.log(`[TASK PROMPT] Sent formatted prompt for task ${taskId} with ${taskAttachments.length} attachments`);
          } catch (e) {
            // Ignore errors sending the prompt
            console.error('Failed to send task prompt:', e.message);
          }
        }, 2000); // Wait 2 seconds for agent to start
      }
    }

    // Store session info for persistence
    const sessionInfo = {
      sessionName,
      sessionStartedAt: new Date().toISOString(),
      sessionPid,
      sessionMode,
      lastActivity: new Date().toISOString()
    };

    // Invalidate session status cache after starting session
    invalidateSessionCache();

    return { success: true, sessionName, sessionInfo };
  } catch (e) {
    throw new Error(`Failed to start session: ${e.message}`);
  }
}

function stopSession(taskId) {
  const sessionName = `truthB-${taskId}`;
  let killedTmux = false;

  try {
    execSync(`tmux kill-session -t "${sessionName}" 2>/dev/null`, { stdio: 'ignore' });
    killedTmux = true;
  } catch (e) {
    // Session might not exist
  }

  // Also kill any pty process for this task
  if (activePtyProcesses.has(taskId)) {
    try {
      activePtyProcesses.get(taskId).kill();
    } catch (e) {
      // Ignore errors
    }
    activePtyProcesses.delete(taskId);
  }

  // Clean up session tracking maps
  runtimeSessionStates.delete(taskId);
  sessionStartTimes.delete(taskId);
  consecutiveWaitingCount.delete(taskId);
  consecutiveNotWaitingCount.delete(taskId);

  // Invalidate session status cache after stopping session
  invalidateSessionCache();

  // Clear session info from task
  const boards = loadBoards();
  boards.forEach(board => {
    board.projects.forEach(project => {
      const task = project.tasks.find(t => t.id === taskId);
      if (task && task.sessionInfo) {
        task.sessionInfo.sessionStartedAt = null;
        task.sessionInfo.sessionPid = null;
        task.sessionInfo.lastActivity = null;
      }
    });
  });
  saveBoards(boards);

  return { success: true, killedTmux };
}

app.post('/api/sessions/start', (req, res) => {
  const { taskId, projectPath, aiAgent, taskTitle, taskDescription, sessionMode = 'tmux', taskAttachments = [], taskSubtasks = [] } = req.body;

  if (!taskId || !projectPath) {
    return res.status(400).json({ error: 'taskId and projectPath are required' });
  }

  try {
    // Extract attachments from description if not explicitly provided
    let attachments = taskAttachments;
    if (!attachments || attachments.length === 0) {
      attachments = extractImagePathsFromHtml(taskDescription || '');
    }

    console.log('[SESSION] Starting with attachments:', attachments);

    const result = startSession(taskId, projectPath, aiAgent, taskTitle, taskDescription, sessionMode, attachments, taskSubtasks);

    // Track session start time for grace period monitoring
    sessionStartTimes.set(taskId, Date.now());

    // Update task status in data
    const boards = loadBoards();
    boards.forEach(board => {
      board.projects.forEach(project => {
        const task = project.tasks.find(t => t.id === taskId);
        if (task) {
          task.sessionRunning = true;
          // Initialize sessionInfo if missing
          if (!task.sessionInfo) {
            task.sessionInfo = {};
          }
          // Update with session info from startSession
          Object.assign(task.sessionInfo, result.sessionInfo);
        }
      });
    });
    saveBoards(boards);

    // Sync with database - tmux is the source of truth
    try {
      db.syncSessionStatus(taskId, true);
    } catch (e) {
      console.error('[SESSION] Failed to sync session start to DB:', e);
    }

    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/sessions/stop', (req, res) => {
  const { taskId } = req.body;

  if (!taskId) {
    return res.status(400).json({ error: 'taskId is required' });
  }

  const result = stopSession(taskId);

  // Update task status in data (already done in stopSession, but loadBoards refreshes it)
  const boards = loadBoards();
  boards.forEach(board => {
    board.projects.forEach(project => {
      const task = project.tasks.find(t => t.id === taskId);
      if (task) {
        task.sessionRunning = false;
      }
    });
  });
  saveBoards(boards);

  // Sync with database - tmux is the source of truth
  try {
    db.syncSessionStatus(taskId, false);
  } catch (e) {
    console.error('[SESSION] Failed to sync session stop to DB:', e);
  }

  res.json(result);
});

// ============================================
// Session Monitoring (Waiting for Input Detection)
// ============================================

// Store runtime state of sessions (waiting for input, etc)
const runtimeSessionStates = new Map();
// Track session start times for grace period
const sessionStartTimes = new Map();
// Track consecutive waiting states for hysteresis
const consecutiveWaitingCount = new Map();
// Track consecutive non-waiting states for hysteresis
const consecutiveNotWaitingCount = new Map();

// Configuration for waiting detection
const WAITING_THRESHOLD_MS = 2000; // Time without output before considering "waiting" (reduced from 3000)
const GRACE_PERIOD_MS = 3000; // Grace period after session starts before monitoring (reduced from 10000)
const HYSTERESIS_COUNT = 1; // Consecutive polls before changing state (reduced from 3)

function monitorSessions() {
  try {
    const boards = loadBoards();
    const activeTasks = [];

    // Gather all currently running tasks from the DB view
    boards.forEach(board => {
      board.projects.forEach(project => {
        project.tasks.forEach(task => {
          if (task.sessionRunning) {
            activeTasks.push(task.id);

            // Track session start time (use sessionInfo.sessionStartedAt if available)
            if (!sessionStartTimes.has(taskId) && task.sessionInfo?.sessionStartedAt) {
              sessionStartTimes.set(taskId, new Date(task.sessionInfo.sessionStartedAt).getTime());
            }
          }
        });
      });
    });

    // Check each active task
    activeTasks.forEach(taskId => {
      // Double check with tmux
      if (!isSessionRunning(taskId)) {
        return;
      }

      const logFile = path.join(LOGS_DIR, `${taskId}.log`);
      if (fsSync.existsSync(logFile)) {
        try {
          const stats = fsSync.statSync(logFile);
          const lastActivity = stats.mtimeMs;
          const timeSinceActivity = Date.now() - lastActivity;

          // Get session start time for grace period
          const sessionStartTime = sessionStartTimes.get(taskId) || 0;
          const sessionAge = Date.now() - sessionStartTime;

          // Check grace period - don't mark as waiting during grace period
          const inGracePeriod = sessionAge < GRACE_PERIOD_MS;

          // Determine if currently waiting based on activity threshold
          const currentlyWaiting = timeSinceActivity > WAITING_THRESHOLD_MS;

          // Get existing state
          const existingState = runtimeSessionStates.get(taskId);
          let wasWaiting = existingState?.isWaiting || false;

          // Hysteresis: Only change state after HYSTERESIS_COUNT consecutive polls agree
          let finalWaitingState;

          if (inGracePeriod) {
            // During grace period, never mark as waiting
            finalWaitingState = false;
            // Reset counters during grace period
            consecutiveWaitingCount.set(taskId, 0);
            consecutiveNotWaitingCount.set(taskId, 0);
          } else if (currentlyWaiting) {
            // Currently seeing waiting behavior
            const count = (consecutiveWaitingCount.get(taskId) || 0) + 1;
            consecutiveWaitingCount.set(taskId, count);
            consecutiveNotWaitingCount.set(taskId, 0); // Reset not-waiting counter

            // Only switch to waiting after HYSTERESIS_COUNT consecutive detections
            finalWaitingState = count >= HYSTERESIS_COUNT;
          } else {
            // Currently seeing activity
            const count = (consecutiveNotWaitingCount.get(taskId) || 0) + 1;
            consecutiveNotWaitingCount.set(taskId, count);
            consecutiveWaitingCount.set(taskId, 0); // Reset waiting counter

            // Immediately clear waiting when activity resumes
            finalWaitingState = false;
          }

          // Debug logging for state changes
          if (wasWaiting !== finalWaitingState) {
            console.log(`[MONITOR] Task ${taskId}: waiting state ${wasWaiting} -> ${finalWaitingState} (inGracePeriod: ${inGracePeriod}, timeSinceActivity: ${timeSinceActivity}ms, consecutiveWaiting: ${consecutiveWaitingCount.get(taskId) || 0})`);
          }

          // Periodic debug logging for waiting sessions (every 10 seconds)
          if (finalWaitingState && consecutiveWaitingCount.get(taskId) === 1) {
            console.log(`[MONITOR] Task ${taskId} is now waiting for input (session age: ${sessionAge}ms, last activity: ${timeSinceActivity}ms ago)`);
          }

          // Update runtime state
          runtimeSessionStates.set(taskId, {
            taskId,
            lastActivity,
            isWaiting: finalWaitingState
          });
        } catch (e) {
          // file access error
        }
      }
    });

    // Cleanup states for tasks that are no longer running
    for (const [taskId] of runtimeSessionStates) {
      if (!activeTasks.includes(taskId)) {
        runtimeSessionStates.delete(taskId);
        sessionStartTimes.delete(taskId);
        consecutiveWaitingCount.delete(taskId);
        consecutiveNotWaitingCount.delete(taskId);
      }
    }
  } catch (e) {
    console.error('Error in monitorSessions:', e);
  }
}

// Run monitor every 1 second (save interval reference for cleanup)
const MONITOR_INTERVAL = setInterval(monitorSessions, 1000);

// ============================================
// Terminal & Editor Integration
// ============================================

app.get('/api/sessions/status-all', (req, res) => {
  const result = {};

  // Include all running sessions, even those not yet in runtimeSessionStates
  const boards = loadBoards();
  boards.forEach(board => {
    board.projects.forEach(project => {
      project.tasks.forEach(task => {
        if (task.sessionRunning) {
          const existingState = runtimeSessionStates.get(task.id);
          result[task.id] = existingState || {
            taskId: task.id,
            lastActivity: Date.now(),
            isWaiting: false
          };
        }
      });
    });
  });

  res.json(result);
});

// ============================================
// Terminal & Editor Integration
// ============================================

app.post('/api/terminal/attach', (req, res) => {
  const { taskId, projectPath } = req.body;

  if (!taskId) {
    return res.status(400).json({ error: 'taskId is required' });
  }

  const sessionName = `truthB-${taskId}`;
  const attachCommand = `tmux attach-session -t "${sessionName}"`;

  try {
    // Try to open a new terminal window with the session
    // This works on macOS with iTerm/Terminal, and Linux with various terminals

    // Detect the terminal emulator and OS
    const platform = process.platform;
    const term = process.env.TERM || '';

    let command = null;
    let args = [];

    if (platform === 'darwin') {
      // macOS
      if (process.env.ITERM_SESSION) {
        // iTerm2
        command = 'osascript';
        args = ['-e', 'tell application "iTerm"', '-e', 'create window with default profile', '-e', 'tell current session', '-e', `write text "${attachCommand}"`, '-e', 'end tell', '-e', 'end tell'];
      } else {
        // Terminal.app or default
        command = 'osascript';
        args = ['-e', 'tell application "Terminal"', '-e', 'do script "' + attachCommand + '"', '-e', 'activate', '-e', 'end tell'];
      }
    } else if (platform === 'linux') {
      // Linux - try common terminals with proper arguments
      const terminals = [
        { cmd: 'gnome-terminal', args: ['--', 'sh', '-c', attachCommand + '; exec sh'] },
        { cmd: 'konsole', args: ['--', 'sh', '-c', attachCommand] },
        { cmd: 'xfce4-terminal', args: ['-e', 'sh', '-c', attachCommand] },
        { cmd: 'xterm', args: ['-e', 'sh', '-c', attachCommand] },
        { cmd: 'tilix', args: ['-e', 'sh', '-c', attachCommand] },
        { cmd: 'kitty', args: ['sh', '-c', attachCommand] },
        { cmd: 'alacritty', args: ['-e', 'sh', '-c', attachCommand] },
        { cmd: 'terminator', args: ['-e', 'sh', '-c', attachCommand] },
        { cmd: 'mate-terminal', args: ['-x', 'sh', '-c', attachCommand] },
        { cmd: 'lxterminal', args: ['-e', 'sh', '-c', attachCommand] }
      ];

      for (const term of terminals) {
        try {
          execSync(`which ${term.cmd}`, { stdio: 'ignore' });
          command = term.cmd;
          args = term.args;
          break;
        } catch (e) {
          // Terminal not found, try next
        }
      }
    }

    if (command) {
      // Try to spawn the terminal
      spawn(command, args, {
        detached: true,
        stdio: 'ignore'
      }).unref();

      res.json({ success: true });
    } else {
      // Fallback: return the command for user to run manually
      res.json({
        success: false,
        command: attachCommand,
        error: 'No terminal emulator found. Supported: gnome-terminal, konsole, xfce4-terminal, xterm, tilix, kitty, alacritty, terminator, mate-terminal, lxterminal. Install one or run: ' + attachCommand
      });
    }
  } catch (e) {
    // On any error, return the command
    res.json({
      success: false,
      command: attachCommand,
      error: e.message
    });
  }
});

// Start a new tmux session for a project (for terminal view mode)
app.post('/api/terminal/start-session', async (req, res) => {
  const { sessionId, projectPath } = req.body;

  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }

  if (!projectPath) {
    return res.status(400).json({ error: 'projectPath is required' });
  }

  // Validate path exists
  if (!fsSync.existsSync(projectPath)) {
    return res.status(400).json({ error: 'Path does not exist' });
  }

  const sessionName = `truthB-${sessionId}`;

  try {
    // Check if session already exists
    try {
      execSync(`tmux has-session -t "${sessionName}" 2>/dev/null`, { stdio: 'ignore' });
      // Session exists, just return success
      return res.json({ sessionId, sessionName, alreadyRunning: true });
    } catch (e) {
      // Session doesn't exist, create it
    }

    // Start tmux session with specified path
    await new Promise((resolve, reject) => {
      exec(`tmux new-session -d -s "${sessionName}" -c "${projectPath}"`, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    // Invalidate session status cache
    invalidateSessionCache();

    res.json({ sessionId, sessionName, alreadyRunning: false });
  } catch (error) {
    console.error('Failed to start tmux session:', error);
    res.status(500).json({ error: 'Failed to start session' });
  }
});

app.post('/api/vscode/open', (req, res) => {
  const { projectPath } = req.body;

  if (!projectPath) {
    return res.status(400).json({ error: 'projectPath is required' });
  }

  if (!fsSync.existsSync(projectPath)) {
    return res.status(400).json({ error: 'Path does not exist' });
  }

  try {
    // Try to open in VS Code
    spawn('code', [projectPath], {
      detached: true,
      stdio: 'ignore'
    }).unref();

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: `Failed to open VS Code: ${e.message}` });
  }
});

app.get('/api/sessions/:taskId/status', (req, res) => {
  const { taskId } = req.params;
  const boards = loadBoards();

  // Find task and get its session info
  let sessionInfo = null;
  for (const board of boards) {
    for (const project of board.projects || []) {
      const task = project.tasks?.find(t => t.id === taskId);
      if (task) {
        sessionInfo = task.sessionInfo || null;
        break;
      }
    }
    if (sessionInfo) break;
  }

  res.json({
    running: isSessionRunning(taskId),
    sessionInfo
  });
});

app.get('/api/sessions/:taskId/logs', (req, res) => {
  const { taskId } = req.params;
  const logFile = path.join(LOGS_DIR, `${taskId}.log`);

  try {
    if (fsSync.existsSync(logFile)) {
      const logs = fsSync.readFileSync(logFile, 'utf-8');
      res.json({ logs });
    } else {
      res.json({ logs: '' });
    }
  } catch (err) {
    console.error('Error reading logs:', err);
    res.status(500).json({ error: 'Failed to read logs' });
  }
});

// Get task info (project path, etc.)
app.get('/api/tasks/:taskId/info', (req, res) => {
  const { taskId } = req.params;
  const boards = loadBoards();

  for (const board of boards) {
    for (const project of board.projects || []) {
      const task = project.tasks?.find(t => t.id === taskId);
      if (task) {
        return res.json({
          taskId: task.id,
          title: task.title,
          description: task.description,
          projectPath: task.projectPath || project.path,
          projectName: project.name,
          projectId: project.id
        });
      }
    }
  }

  res.status(404).json({ error: 'Task not found' });
});

app.post('/api/sessions/:taskId/send', (req, res) => {
  const { taskId } = req.params;
  const { command } = req.body;

  if (!command) {
    return res.status(400).json({ error: 'command is required' });
  }

  const sessionName = `truthB-${taskId}`;

  try {
    // Check if session is running
    if (!isSessionRunning(taskId)) {
      return res.status(400).json({ error: 'Session is not running' });
    }

    // Escape the command for shell
    const escapedCommand = command
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\$/g, '\\$')
      .replace(/`/g, '\\`')
      .replace(/'/g, "\\'");

    // Send command to tmux session and press Enter
    execSync(
      `tmux send-keys -t "${sessionName}" "${escapedCommand}" C-m`,
      { stdio: 'ignore' }
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Failed to send command:', err);
    res.status(500).json({ error: 'Failed to send command' });
  }
});

app.post('/api/sessions/:taskId/interrupt', (req, res) => {
  const { taskId } = req.params;

  const sessionName = `truthB-${taskId}`;

  try {
    // Check if session is running
    if (!isSessionRunning(taskId)) {
      return res.status(400).json({ error: 'Session is not running' });
    }

    // Send Ctrl+C to interrupt the current process
    execSync(
      `tmux send-keys -t "${sessionName}" C-c`,
      { stdio: 'ignore' }
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Failed to send interrupt:', err);
    res.status(500).json({ error: 'Failed to send interrupt' });
  }
});

// Handle paste operations (text and images)
app.post('/api/sessions/:taskId/paste', (req, res) => {
  const { taskId } = req.params;
  const { text, type } = req.body;

  const sessionName = `truthB-${taskId}`;

  try {
    // Check if session is running
    if (!isSessionRunning(taskId)) {
      return res.status(400).json({ error: 'Session is not running' });
    }

    if (type === 'text' && text) {
      // Escape the text for shell
      const escapedText = text
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\$/g, '\\$')
        .replace(/`/g, '\\`')
        .replace(/'/g, "\\'");

      // Send the text to tmux (bracketed paste mode for better compatibility)
      execSync(
        `tmux send-keys -t "${sessionName}" "${escapedText}"`,
        { stdio: 'ignore' }
      );

      res.json({ success: true });
    } else {
      res.status(400).json({ error: 'Invalid paste type or empty content' });
    }
  } catch (err) {
    console.error('Failed to paste:', err);
    res.status(500).json({ error: 'Failed to paste' });
  }
});

// ============================================
// Live Server Management
// ============================================

// Track running live servers: { taskId: { port, pid, projectPath, url, startedAt } }
const liveServers = new Map();
const LIVE_SERVER_START_PORT = 5500;
let nextLiveServerPort = LIVE_SERVER_START_PORT;

function findAvailablePort() {
  let port = nextLiveServerPort;
  while (port < 65535) {
    try {
      execSync(`lsof -i :${port} 2>/dev/null || netstat -tuln | grep ":${port}"`, { stdio: 'ignore', timeout: 1000 });
      // If command succeeded (port in use), try next
      port++;
    } catch (e) {
      // Port is available
      console.log(`[LIVE SERVER] Found available port: ${port}`);
      nextLiveServerPort = port + 1; // Next time start from this port + 1
      return port;
    }
  }
  throw new Error('No available ports found');
}

function startLiveServer(taskId, projectPath, startFile = null) {
  // Stop existing server if any
  if (liveServers.has(taskId)) {
    console.log('[LIVE SERVER] Stopping existing server for task ' + taskId);
    stopLiveServer(taskId);
  }

  const port = findAvailablePort();
  const serverUrl = 'http://localhost:' + port;

  console.log('[LIVE SERVER] ============================================');
  console.log('[LIVE SERVER] Starting live server');
  console.log('[LIVE SERVER] taskId: ' + taskId);
  console.log('[LIVE SERVER] projectPath: ' + projectPath);
  console.log('[LIVE SERVER] port: ' + port);
  console.log('[LIVE SERVER] serverUrl: ' + serverUrl);
  console.log('[LIVE SERVER] startFile: ' + (startFile || '(none)'));

  try {
    // Use Python's built-in HTTP server
    var pythonCommand = 'cd "' + projectPath + '" && python3 -m http.server ' + port + ' --bind 0.0.0.0';

    console.log('[LIVE SERVER] Command: ' + pythonCommand);

    const serverProcess = spawn('bash', ['-c', pythonCommand], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true
    });

    // Don't wait for the process, let it run in background
    serverProcess.unref();

    console.log('[LIVE SERVER] Process spawned with PID: ' + serverProcess.pid);

    // If there's a start file, add it to the URL
    var finalUrl = serverUrl;
    if (startFile) {
      // Convert absolute path to relative path from project root
      var relativePath = startFile.replace(projectPath, '').replace(/^\//, '');
      if (relativePath) {
        finalUrl = serverUrl + '/' + relativePath;
        console.log('[LIVE SERVER] Using start file, finalUrl: ' + finalUrl);
      }
    }

    // Store server info
    liveServers.set(taskId, {
      port: port,
      pid: serverProcess.pid,
      projectPath: projectPath,
      url: serverUrl,
      openUrl: finalUrl,
      startFile: startFile,
      startedAt: new Date().toISOString()
    });

    console.log('[LIVE SERVER] Server info stored for task ' + taskId);

    // Save to task data
    saveLiveServerInfo(taskId, {
      port: port,
      url: serverUrl,
      openUrl: finalUrl,
      startFile: startFile,
      startedAt: new Date().toISOString()
    });

    var result = {
      success: true,
      url: serverUrl,
      openUrl: finalUrl,
      port: port
    };
    console.log('[LIVE SERVER] Successfully started, returning: ' + JSON.stringify(result));
    console.log('[LIVE SERVER] ============================================');

    return result;
  } catch (e) {
    console.error('[LIVE SERVER] Failed to start:', e);
    console.error('[LIVE SERVER] ============================================');
    throw new Error('Failed to start live server: ' + e.message);
  }
}

function stopLiveServer(taskId) {
  const serverInfo = liveServers.get(taskId);
  if (!serverInfo) {
    console.log(`[LIVE SERVER] No server running for task ${taskId}`);
    return false;
  }

  try {
    console.log(`[LIVE SERVER] Stopping for task ${taskId}, PID: ${serverInfo.pid}`);

    // Kill the process and any children (pkill for python processes)
    try {
      execSync(`pkill -9 -f "python3 -m http.server ${serverInfo.port}" 2>/dev/null || true`, { stdio: 'ignore' });
    } catch (e) {
      // Ignore if pkill fails
    }

    // Also try direct kill
    try {
      execSync(`kill -9 ${serverInfo.pid} 2>/dev/null || true`, { stdio: 'ignore' });
    } catch (e) {
      // Ignore if kill fails
    }

    // Remove from tracking
    liveServers.delete(taskId);

    // Clear from task data
    clearLiveServerInfo(taskId);

    console.log(`[LIVE SERVER] Stopped for task ${taskId}`);
    return true;
  } catch (e) {
    console.error(`[LIVE SERVER] Failed to stop:`, e);
    return false;
  }
}

function getLiveServerInfo(taskId) {
  const serverInfo = liveServers.get(taskId);
  if (!serverInfo) {
    return { running: false };
  }

  // Check if process is still alive
  try {
    process.kill(serverInfo.pid, 0); // Signal 0 checks if process exists
    return {
      running: true,
      url: serverInfo.url,
      port: serverInfo.port,
      startedAt: serverInfo.startedAt
    };
  } catch (e) {
    // Process is dead, clean up
    liveServers.delete(taskId);
    return { running: false };
  }
}

function saveLiveServerInfo(taskId, info) {
  try {
    const boards = loadBoards();
    for (const board of boards) {
      for (const project of board.projects) {
        const task = project.tasks.find(t => t.id === taskId);
        if (task) {
          task.liveServer = {
            ...info,
            taskId
          };
          // Also update session info
          if (!task.sessionInfo) {
            task.sessionInfo = {
              sessionName: `truthB-${taskId}`,
              sessionStartedAt: null,
              sessionPid: null,
              sessionMode: 'tmux',
              lastActivity: null
            };
          }
          saveBoards(boards);
          return;
        }
      }
    }
  } catch (e) {
    console.error('[LIVE SERVER] Failed to save info:', e);
  }
}

function clearLiveServerInfo(taskId) {
  try {
    const boards = loadBoards();
    for (const board of boards) {
      for (const project of board.projects) {
        const task = project.tasks.find(t => t.id === taskId);
        if (task && task.liveServer) {
          delete task.liveServer;
          saveBoards(boards);
          return;
        }
      }
    }
  } catch (e) {
    console.error('[LIVE SERVER] Failed to clear info:', e);
  }
}

function restoreLiveServers() {
  try {
    const boards = loadBoards();
    for (const board of boards) {
      for (const project of board.projects) {
        for (const task of project.tasks || []) {
          if (task.liveServer) {
            const serverInfo = getLiveServerInfo(task.id);
            if (!serverInfo.running) {
              // Server not running, clear stale info
              console.log(`[LIVE SERVER] Clearing stale server info for task ${task.id}`);
              delete task.liveServer;
            }
          }
        }
      }
    }
    saveBoards(boards);
  } catch (e) {
    console.error('[LIVE SERVER] Failed to restore servers:', e);
  }
}

// API Endpoints

app.post('/api/live-server/start', (req, res) => {
  const { taskId, projectPath, startFile } = req.body;

  console.log('[LIVE SERVER API] ============================================');
  console.log('[LIVE SERVER API] Start request received');
  console.log('[LIVE SERVER API] taskId:', taskId);
  console.log('[LIVE SERVER API] projectPath:', projectPath);
  console.log('[LIVE SERVER API] startFile:', startFile);

  if (!taskId || !projectPath) {
    console.log('[LIVE SERVER API] ERROR: Missing required parameters');
    return res.status(400).json({ error: 'taskId and projectPath are required' });
  }

  try {
    console.log('[LIVE SERVER API] Calling startLiveServer...');
    const result = startLiveServer(taskId, projectPath, startFile);
    console.log('[LIVE SERVER API] Start result:', result);
    console.log('[LIVE SERVER API] Returning success response');
    console.log('[LIVE SERVER API] ============================================');
    res.json(result);
  } catch (e) {
    console.log('[LIVE SERVER API] ERROR:', e.message);
    console.log('[LIVE SERVER API] ============================================');
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/live-server/stop', (req, res) => {
  const { taskId } = req.body;

  if (!taskId) {
    return res.status(400).json({ error: 'taskId is required' });
  }

  const stopped = stopLiveServer(taskId);
  res.json({ success: stopped });
});

app.get('/api/live-server/:taskId/status', (req, res) => {
  const { taskId } = req.params;

  const serverInfo = getLiveServerInfo(taskId);
  res.json(serverInfo);
});

// Stop all live servers on shutdown
process.on('SIGINT', () => {
  console.log('[LIVE SERVER] Stopping all live servers...');
  for (const [taskId, serverInfo] of liveServers.entries()) {
    try {
      execSync(`kill -9 ${serverInfo.pid} 2>/dev/null || true`, { stdio: 'ignore' });
    } catch (e) {
      // Ignore
    }
  }
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('[LIVE SERVER] Stopping all live servers...');
  for (const [taskId, serverInfo] of liveServers.entries()) {
    try {
      execSync(`kill -9 ${serverInfo.pid} 2>/dev/null || true`, { stdio: 'ignore' });
    } catch (e) {
      // Ignore
    }
  }
  process.exit(0);
});

// ============================================
// Folder Picker - Native dialog for selecting directories
// ============================================

app.get('/api/folder/pick', (req, res) => {
  // Try different folder picker dialogs based on desktop environment
  const commands = [
    // zenity (GNOME, XFCE, MATE)
    'zenity --file-selection --directory --title="Select Project Folder"',
    // kdialog (KDE)
    'kdialog --getexistingdirectory --title="Select Project Folder"',
    // yad (lightweight alternative)
    'yad --file-selection --directory --title="Select Project Folder"'
  ];

  let selectedPath = null;
  let lastError = null;

  for (const cmd of commands) {
    try {
      const result = execSync(cmd, {
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 30000 // 30 second timeout
      }).trim();

      // Remove any trailing newlines and handle result
      if (result && result.length > 0) {
        selectedPath = result;
        break;
      }
    } catch (e) {
      lastError = e;
      // Try next command
    }
  }

  if (selectedPath) {
    res.json({ success: true, path: selectedPath });
  } else {
    // If no dialog worked, return error with suggestion
    res.status(500).json({
      success: false,
      error: 'Folder picker dialog not available. Please install zenity: sudo apt install zenity',
      details: lastError?.message
    });
  }
});

// File Picker - Native dialog for selecting files
app.get('/api/file/pick', (req, res) => {
  // Try different file picker dialogs based on desktop environment
  const commands = [
    // zenity (GNOME, XFCE, MATE)
    'zenity --file-selection --title="Select File"',
    // kdialog (KDE)
    'kdialog --getopenfilename --title="Select File"',
    // yad (lightweight alternative)
    'yad --file-selection --title="Select File"'
  ];

  let selectedPath = null;
  let lastError = null;

  for (const cmd of commands) {
    try {
      const result = execSync(cmd, {
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 30000 // 30 second timeout
      }).trim();

      // Remove any trailing newlines and handle result
      if (result && result.length > 0) {
        selectedPath = result;
        break;
      }
    } catch (e) {
      lastError = e;
      // Try next command
    }
  }

  if (selectedPath) {
    res.json({ success: true, path: selectedPath });
  } else {
    // If no dialog worked, return error with suggestion
    res.status(500).json({
      success: false,
      error: 'File picker dialog not available. Please install zenity: sudo apt install zenity',
      details: lastError?.message
    });
  }
});

// Get system info (home directory, etc.)
app.get('/api/system/info', (req, res) => {
  res.json({
    home: process.env.HOME || '/home',
    user: process.env.USER || 'user',
    hostname: require('os').hostname()
  });
});

// ============================================
// Database Management Endpoints
// ============================================

// List all database backups
app.get('/api/database/backups', (req, res) => {
  try {
    const backups = db.listBackups();
    res.json({ backups });
  } catch (e) {
    console.error('[DATABASE] Failed to list backups:', e);
    res.status(500).json({ error: 'Failed to list backups' });
  }
});

// Create a manual database backup
app.post('/api/database/backup', async (req, res) => {
  try {
    const backupFile = await db.createBackup('manual');
    res.json({ success: true, backupFile });
  } catch (e) {
    console.error('[DATABASE] Backup failed:', e);
    res.status(500).json({ error: e.message });
  }
});

// Restore database from backup
app.post('/api/database/restore', async (req, res) => {
  const { backupFile } = req.body;

  if (!backupFile) {
    return res.status(400).json({ error: 'Backup file path is required' });
  }

  try {
    await db.restoreFromBackup(backupFile);

    // Reload boards after restore
    loadBoards();

    res.json({ success: true, message: 'Database restored successfully' });
  } catch (e) {
    console.error('[DATABASE] Restore failed:', e);
    res.status(500).json({ error: e.message });
  }
});

// Validate folder path exists and get absolute path
app.get('/api/folder/validate', (req, res) => {
  const { path: targetPath } = req.query;

  if (!targetPath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  try {
    // Resolve to absolute path
    const absolutePath = path.resolve(targetPath);
    const exists = fsSync.existsSync(absolutePath);

    if (exists) {
      const stats = fsSync.statSync(absolutePath);
      const isDirectory = stats.isDirectory();
      res.json({
        valid: true,
        exists: true,
        isDirectory,
        absolutePath,
        originalPath: targetPath
      });
    } else {
      res.json({
        valid: false,
        exists: false,
        absolutePath,
        originalPath: targetPath
      });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Get list of subdirectories in a given path
app.get('/api/folder/list', (req, res) => {
  const { path: targetPath } = req.query;

  if (!targetPath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  if (!fsSync.existsSync(targetPath)) {
    return res.status(404).json({ error: 'Path does not exist' });
  }

  try {
    const entries = fsSync.readdirSync(targetPath, { withFileTypes: true });
    const directories = entries
      .filter(entry => entry.isDirectory())
      .map(entry => ({
        name: entry.name,
        full_path: path.join(targetPath, entry.name)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // Also include parent info for navigation
    const parentPath = path.dirname(targetPath);
    const isRoot = targetPath === path.parse(targetPath).root;

    res.json({
      currentPath: targetPath,
      parentPath: isRoot ? null : parentPath,
      directories,
      isRoot
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================
// File Operations for Monaco Editor
// ============================================

app.get('/api/files/read', security.validateFilePath, (req, res) => {
  const filePath = req.validatedPath || req.query.path;

  console.log('[READ] Request path:', filePath);
  console.log('[READ] Path exists:', fsSync.existsSync(filePath));

  if (!filePath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  if (!fsSync.existsSync(filePath)) {
    console.log('[READ] File not found:', filePath);
    return res.status(404).json({ error: 'File not found' });
  }

  try {
    const stats = fsSync.statSync(filePath);
    if (stats.isDirectory()) {
      return res.status(400).json({ error: 'Path is a directory, not a file' });
    }

    const content = fsSync.readFileSync(filePath, 'utf-8');
    res.json({ content });
  } catch (e) {
    console.error('[READ] Error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/files/write', security.validateFilePath, (req, res) => {
  const filePath = req.validatedPath || req.body.path;
  const { content } = req.body;

  if (!filePath || content === undefined) {
    return res.status(400).json({ error: 'Path and content are required' });
  }

  // Validate content size to prevent memory issues
  const maxContentSize = 10 * 1024 * 1024; // 10MB limit
  if (content && content.length > maxContentSize) {
    return res.status(413).json({ error: 'File content too large (max 10MB)' });
  }

  try {
    fsSync.writeFileSync(filePath, content, 'utf-8');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/files/list', security.validateFilePath, (req, res) => {
  const { path: dirPath, recursive = 'true' } = req.query;

  if (!dirPath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  if (!fsSync.existsSync(dirPath)) {
    return res.status(404).json({ error: 'Path does not exist' });
  }

  try {
    const stats = fsSync.statSync(dirPath);
    if (!stats.isDirectory()) {
      return res.status(400).json({ error: 'Path is not a directory' });
    }

    const files = [];
    const shouldRecurse = recursive === 'true';

    function scanDirectory(currentPath, relativePath = '') {
      const entries = fsSync.readdirSync(currentPath, { withFileTypes: true });

      for (const entry of entries) {
        // Skip only node_modules for performance (hidden files now shown)
        if (entry.name === 'node_modules') {
          continue;
        }

        const fullPath = path.join(currentPath, entry.name);
        const entryStats = fsSync.statSync(fullPath);

        files.push({
          name: entry.name,
          path: fullPath,
          type: entry.isDirectory() ? 'directory' : 'file',
          size: entryStats.size
        });

        // Recursively scan subdirectories if enabled
        if (shouldRecurse && entry.isDirectory()) {
          scanDirectory(fullPath, path.join(relativePath, entry.name));
        }
      }
    }

    scanDirectory(dirPath);

    files.sort((a, b) => {
      // Directories first, then files
      if (a.type === 'directory' && b.type !== 'directory') return -1;
      if (a.type !== 'directory' && b.type === 'directory') return 1;
      return a.name.localeCompare(b.name);
    });

    res.json({ files });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Create new file
app.post('/api/files/create', (req, res) => {
  const { path: filePath, type = 'file', content = '' } = req.body;

  console.log('[CREATE] Request body:', req.body);
  console.log('[CREATE] File path:', filePath);
  console.log('[CREATE] Type:', type);

  if (!filePath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  try {
    if (type === 'directory') {
      fsSync.mkdirSync(filePath, { recursive: true });
    } else {
      // Create parent directories if they don't exist
      const dir = path.dirname(filePath);
      if (!fsSync.existsSync(dir)) {
        fsSync.mkdirSync(dir, { recursive: true });
      }
      // Create file with content
      fsSync.writeFileSync(filePath, content || '', 'utf-8');
    }
    console.log('[CREATE] Success, file created:', filePath);
    console.log('[CREATE] File exists after create:', fsSync.existsSync(filePath));
    res.json({ success: true, path: filePath });
  } catch (e) {
    console.error('[CREATE] Error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Delete file or directory
app.delete('/api/files/delete', (req, res) => {
  const { path: filePath } = req.body;

  console.log('[DELETE] Request body:', req.body);
  console.log('[DELETE] File path:', filePath);

  if (!filePath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  try {
    if (!fsSync.existsSync(filePath)) {
      console.log('[DELETE] File does not exist:', filePath);
      return res.status(404).json({ error: 'File not found' });
    }

    const stats = fsSync.statSync(filePath);
    if (stats.isDirectory()) {
      fsSync.rmSync(filePath, { recursive: true, force: true });
    } else {
      fsSync.unlinkSync(filePath);
    }
    console.log('[DELETE] Successfully deleted:', filePath);
    res.json({ success: true });
  } catch (e) {
    console.error('[DELETE] Error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Rename file or directory
app.post('/api/files/rename', (req, res) => {
  const { oldPath, newPath } = req.body;

  if (!oldPath || !newPath) {
    return res.status(400).json({ error: 'Old path and new path are required' });
  }

  try {
    if (!fsSync.existsSync(oldPath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    fsSync.renameSync(oldPath, newPath);
    res.json({ success: true, path: newPath });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================
// Attachment Management for Task Descriptions
// ============================================

// Upload base64 image and return the file path
app.post('/api/attachments/upload', (req, res) => {
  const { image, taskId } = req.body;

  if (!image) {
    return res.status(400).json({ error: 'Image data is required' });
  }

  try {
    // Extract the base64 data (remove data:image/xxx;base64, prefix)
    const matches = image.match(/^data:image\/([a-zA-Z]+);base64,(.+)$/);
    if (!matches) {
      return res.status(400).json({ error: 'Invalid image data format' });
    }

    const imageType = matches[1];
    const base64Data = matches[2];

    // Generate unique filename
    const uniqueSuffix = Date.now() + '-' + crypto.randomBytes(6).toString('hex');
    const filename = `img-${taskId || 'temp'}-${uniqueSuffix}.${imageType}`;
    const filePath = path.join(ATTACHMENTS_DIR, filename);

    // Save the image
    fsSync.writeFileSync(filePath, base64Data, 'base64');

    // Return the relative path that can be used to serve the file
    const relativePath = `/api/attachments/file/${filename}`;
    const absolutePath = filePath;

    console.log('[ATTACHMENT] Uploaded image:', filename);
    res.json({
      success: true,
      filename,
      relativePath,
      absolutePath
    });
  } catch (e) {
    console.error('[ATTACHMENT] Upload error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Serve attachment files
app.get('/api/attachments/file/:filename', (req, res) => {
  const { filename } = req.params;
  const filePath = path.join(ATTACHMENTS_DIR, filename);

  if (!fsSync.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }

  res.sendFile(filePath);
});

// Delete attachment file
app.delete('/api/attachments/file/:filename', (req, res) => {
  const { filename } = req.params;
  const filePath = path.join(ATTACHMENTS_DIR, filename);

  try {
    if (fsSync.existsSync(filePath)) {
      fsSync.unlinkSync(filePath);
      console.log('[ATTACHMENT] Deleted file:', filename);
    }
    res.json({ success: true });
  } catch (e) {
    console.error('[ATTACHMENT] Delete error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Extract image paths from HTML description (using compiled regex)
function extractImagePathsFromHtml(html) {
  const imagePaths = [];
  if (!html) return imagePaths;

  // Reset regex state before use
  REGEX_PATTERNS.IMG_TAG.lastIndex = 0;
  let match;

  while ((match = REGEX_PATTERNS.IMG_TAG.exec(html)) !== null) {
    const src = match[1];

    // Check if it's our attachment URL
    if (src.includes('/api/attachments/file/')) {
      const filename = src.split('/').pop();
      const absolutePath = path.join(ATTACHMENTS_DIR, filename);
      imagePaths.push({
        type: 'image',
        path: absolutePath,
        filename: filename
      });
    } else if (src.startsWith('data:image/')) {
      // For base64 images, we should upload them first
      // This will be handled by the frontend before starting session
      console.log('[ATTACHMENT] Found base64 image that needs to be uploaded');
    }
  }

  return imagePaths;
}

// Clean up attachments for a specific task
function cleanupTaskAttachments(taskId, description) {
  // Get all image paths from the description
  const currentAttachments = extractImagePathsFromHtml(description || '');

  // Get all files in attachments directory
  let allFiles = [];
  try {
    allFiles = fsSync.readdirSync(ATTACHMENTS_DIR);
  } catch (e) {
    return;
  }

  // Delete files that belong to this task but are not in current description
  allFiles.forEach(file => {
    if (file.includes(`img-${taskId}-`) || file.startsWith(`img-${taskId}-`)) {
      const isStillUsed = currentAttachments.some(att => att.filename === file);
      if (!isStillUsed) {
        try {
          fsSync.unlinkSync(path.join(ATTACHMENTS_DIR, file));
          console.log('[ATTACHMENT] Cleaned up orphaned file:', file);
        } catch (e) {
          console.error('[ATTACHMENT] Error deleting file:', e);
        }
      }
    }
  });
}

// ============================================
// Get single board with all details
// ============================================

app.get('/api/boards/:id', (req, res) => {
  const { id } = req.params;
  const boards = loadBoards();
  const board = boards.find(b => b.id === id);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  res.json(board);
});

// ============================================
// Graceful Shutdown Handling
// ============================================

const shutdownTimeout = 10000; // 10 seconds to complete graceful shutdown
let isShuttingDown = false;

// Store timeout reference for cleanup
let forceShutdownTimeout = null;

function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\n${signal} received. Starting graceful shutdown...`);

  // Clear monitor interval
  if (MONITOR_INTERVAL) {
    clearInterval(MONITOR_INTERVAL);
  }

  // Stop accepting new connections
  server.close(() => {
    console.log('HTTP server closed');

    // Close WebSocket server
    wss.close(() => {
      console.log('WebSocket server closed');

      // Kill all active pty processes
      for (const [taskId, ptyProcess] of activePtyProcesses) {
        try {
          ptyProcess.kill();
          console.log(`Killed pty process for task: ${taskId}`);
        } catch (e) {
          // Ignore errors
        }
      }

      console.log('Graceful shutdown completed');
      process.exit(0);
    });
  });

  // Force shutdown after timeout
  forceShutdownTimeout = setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, shutdownTimeout);
}

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  gracefulShutdown('uncaughtException');
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  // Don't shutdown on unhandled rejection, just log it
});

// Start server
async function startServer() {
  // Initialize database first
  await initServerDatabase();

  // Then restore live servers (which depends on database)
  restoreLiveServers();

  // Start listening
  server.listen(PORT, HOST, () => {
    console.log(`\n🚀 TruthBoard v2 server running on http://${HOST}:${PORT}`);
    console.log(`📁 Data: ${DB_FILE} (SQLite)`);
    console.log(`🖥️  Terminal WebSocket: ws://${HOST}:${PORT}/terminal?taskId=<task-id>`);
    console.log(`⚡ Production optimizations enabled\n`);
  });
}

startServer();
