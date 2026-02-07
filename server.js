const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');
const { exec, spawn, execSync } = require('child_process');
const pty = require('node-pty');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const BOARDS_FILE = path.join(DATA_DIR, 'boards.json');
const LOGS_DIR = path.join(DATA_DIR, 'logs');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
// Ensure logs directory exists
if (!fs.existsSync(LOGS_DIR)) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
}

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static('public'));

// ============================================
// Data Management
// ============================================

const DEFAULT_AI_CONFIG = {
  autoStart: true,
  executor: 'CLAUDE_CODE',
  shellOnly: false
};

function loadBoards() {
  try {
    const content = fs.readFileSync(BOARDS_FILE, 'utf-8');
    const boards = JSON.parse(content);
    // Add session status to each task and migrate aiAgent if missing
    boards.forEach(board => {
      board.projects.forEach(project => {
        project.tasks.forEach(task => {
          // Check if session is actually running
          const actuallyRunning = isSessionRunning(task.id);
          task.sessionRunning = actuallyRunning;

          // Initialize sessionInfo if missing
          if (!task.sessionInfo) {
            task.sessionInfo = {
              sessionName: `truthboard-${task.id}`,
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

          // Migrate: add aiAgent if missing
          if (!task.aiAgent) {
            task.aiAgent = { ...DEFAULT_AI_CONFIG };
          }
        });
      });

      // Migrate columns from old string format to new object format
      if (board.columns && board.columns.length > 0 && typeof board.columns[0] === 'string') {
        const defaultColors = {
          'todo': 'antiquewhite',
          'inprogress': 'aqua',
          'review': 'lightyellow',
          'done': 'darkseagreen'
        };
        board.columns = board.columns.map(colId => ({
          id: colId,
          name: colId.charAt(0).toUpperCase() + colId.slice(1).replace(/([A-Z])/g, ' $1'),
          color: defaultColors[colId] || 'lightgray'
        }));
      }

      // Ensure columns exist on all boards
      if (!board.columns || board.columns.length === 0) {
        board.columns = [
          { id: 'todo', name: 'To Do', color: 'antiquewhite' },
          { id: 'inprogress', name: 'In Progress', color: 'aqua' },
          { id: 'done', name: 'Done', color: 'darkseagreen' }
        ];
      }
    });
    return boards;
  } catch (e) {
    return [];
  }
}

function saveBoards(boards) {
  fs.writeFileSync(BOARDS_FILE, JSON.stringify(boards, null, 2));
}

function isSessionRunning(taskId) {
  const sessionName = `truthboard-${taskId}`;
  try {
    execSync(`tmux has-session -t "${sessionName}" 2>/dev/null`, { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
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

// Create a pty that attaches to the tmux session
function createTmuxPty(taskId) {
  const sessionName = `truthboard-${taskId}`;
  const projectPath = getProjectPathForTask(taskId);

  // Create a pty that runs tmux attach to the existing session
  // This allows interactive terminal access to the running AI session
  const ptyProcess = pty.spawn('tmux', ['attach-session', '-t', sessionName], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: projectPath,
    env: process.env
  });

  return ptyProcess;
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const taskId = url.searchParams.get('taskId');

  if (!taskId) {
    ws.close();
    return;
  }

  console.log(`Terminal client connected for task: ${taskId}`);

  const sessionName = `truthboard-${taskId}`;

  // Check if the tmux session is running
  const sessionRunning = isSessionRunning(taskId);

  if (!sessionRunning) {
    // Send message that session is not running
    ws.send(JSON.stringify({
      type: 'error',
      data: 'Session is not running. Start the session first to view the terminal.'
    }));
    ws.close();
    return;
  }

  // Create a pty that attaches to the tmux session
  let ptyProcess = null;
  try {
    ptyProcess = createTmuxPty(taskId);
    activePtyProcesses.set(taskId, ptyProcess);
  } catch (e) {
    ws.send(JSON.stringify({
      type: 'error',
      data: `Failed to attach to session: ${e.message}`
    }));
    ws.close();
    return;
  }

  // Send pty output to WebSocket client
  ptyProcess.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'output', data: data }));
    }
  });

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
  const { name, description, columns } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === id);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  if (name) board.name = name;
  if (description !== undefined) board.description = description;
  if (columns) board.columns = columns;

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
  if (!fs.existsSync(projectPath)) {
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
    if (!fs.existsSync(projectPath)) {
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

app.post('/api/boards/:boardId/projects/:projectId/tasks', (req, res) => {
  const { boardId, projectId } = req.params;
  const { title, description } = req.body;

  if (!title) {
    return res.status(400).json({ error: 'Title is required' });
  }

  const boards = loadBoards();
  const board = boards.find(b => b.id === boardId);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  const project = board.projects.find(p => p.id === projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const newTask = {
    id: `task-${Date.now()}`,
    title,
    description: description || '',
    status: board.columns && board.columns.length > 0 ? board.columns[0].id : 'todo',
    projectId,
    projectName: project.name,
    projectPath: project.path,
    sessionRunning: false,
    aiAgent: req.body.aiAgent || { autoStart: true, executor: 'CLAUDE_CODE', shellOnly: false },
    sessionInfo: {
      sessionName: `truthboard-task-${Date.now()}`,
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
  const { title, description, status } = req.body;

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

  // Stop session if running
  stopSession(taskId);

  project.tasks = project.tasks.filter(t => t.id !== taskId);
  saveBoards(boards);

  res.json({ success: true });
});

// Move task to different status
app.post('/api/boards/:boardId/tasks/:taskId/move', (req, res) => {
  const { boardId, taskId } = req.params;
  const { status, projectId } = req.body;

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

  // Update status
  task.status = status;

  // If moving to different project, handle that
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

function startSession(taskId, projectPath, aiAgentConfig = {}, taskTitle = '', taskDescription = '', sessionMode = 'tmux') {
  const sessionName = `truthboard-${taskId}`;

  // Validate path
  if (!fs.existsSync(projectPath)) {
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
      let cmd = 'claude'; // default

      // Map executor to command
      const executorCommands = {
        'CLAUDE_CODE': 'claude',
        'AMP': 'amp',
        'GEMINI': 'gemini',
        'CODEX': 'codex',
        'OPENCODE': 'opencode',
        'CURSOR_AGENT': 'cursor-agent',
        'QWEN_CODE': 'qwencode',
        'COPILOT': 'copilot',
        'DROID': 'droid'
      };

      cmd = executorCommands[executor] || aiAgentConfig.customCommand || 'claude';

      // Start the AI agent
      execSync(
        `tmux send-keys -t "${sessionName}" "${cmd}" Enter`,
        { stdio: 'ignore' }
      );

      // Wait a moment for the agent to start
      setTimeout(() => {
        // Send task title and description to the terminal
        if (taskTitle || taskDescription) {
          try {
            // First, clear the line (Ctrl-U) to avoid any partial input
            execSync(`tmux send-keys -t "${sessionName}" C-u`, { stdio: 'ignore' });

            // Send the task title
            if (taskTitle) {
              const safeTitle = taskTitle
                .replace(/\\/g, '\\\\')
                .replace(/"/g, '\\"')
                .replace(/\$/g, '\\$')
                .replace(/`/g, '\\`');
              execSync(`tmux send-keys -t "${sessionName}" "${safeTitle}"`, { stdio: 'ignore' });
            }

            // Send Enter after title
            execSync(`tmux send-keys -t "${sessionName}" Enter`, { stdio: 'ignore' });

            // Wait a bit for Claude to process
            setTimeout(() => {
              // Send the description if present
              if (taskDescription) {
                const safeDesc = taskDescription
                  .replace(/\\/g, '\\\\')
                  .replace(/"/g, '\\"')
                  .replace(/\$/g, '\\$')
                  .replace(/`/g, '\\`')
                  .replace(/'/g, "\\'");
                execSync(`tmux send-keys -t "${sessionName}" "${safeDesc}"`, { stdio: 'ignore' });
              }

              // Send final Enter to submit
              execSync(`tmux send-keys -t "${sessionName}" Enter`, { stdio: 'ignore' });
            }, 500);
          } catch (e) {
            // Ignore errors sending the prompt
            console.error('Failed to send task prompt:', e.message);
          }
        }
      }, 2000); // Wait 2 seconds for agent to start
    }

    // Store session info for persistence
    const sessionInfo = {
      sessionName,
      sessionStartedAt: new Date().toISOString(),
      sessionPid,
      sessionMode,
      lastActivity: new Date().toISOString()
    };

    return { success: true, sessionName, sessionInfo };
  } catch (e) {
    throw new Error(`Failed to start session: ${e.message}`);
  }
}

function stopSession(taskId) {
  const sessionName = `truthboard-${taskId}`;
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
  const { taskId, projectPath, aiAgent, taskTitle, taskDescription, sessionMode = 'tmux' } = req.body;

  if (!taskId || !projectPath) {
    return res.status(400).json({ error: 'taskId and projectPath are required' });
  }

  try {
    const result = startSession(taskId, projectPath, aiAgent, taskTitle, taskDescription, sessionMode);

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

  const sessionName = `truthboard-${taskId}`;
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

app.post('/api/vscode/open', (req, res) => {
  const { projectPath } = req.body;

  if (!projectPath) {
    return res.status(400).json({ error: 'projectPath is required' });
  }

  if (!fs.existsSync(projectPath)) {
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
    if (fs.existsSync(logFile)) {
      const logs = fs.readFileSync(logFile, 'utf-8');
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

  const sessionName = `truthboard-${taskId}`;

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

  const sessionName = `truthboard-${taskId}`;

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

  const sessionName = `truthboard-${taskId}`;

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

// Get system info (home directory, etc.)
app.get('/api/system/info', (req, res) => {
  res.json({
    home: process.env.HOME || '/home',
    user: process.env.USER || 'user',
    hostname: require('os').hostname()
  });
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
    const exists = fs.existsSync(absolutePath);

    if (exists) {
      const stats = fs.statSync(absolutePath);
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

  if (!fs.existsSync(targetPath)) {
    return res.status(404).json({ error: 'Path does not exist' });
  }

  try {
    const entries = fs.readdirSync(targetPath, { withFileTypes: true });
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

app.get('/api/files/read', (req, res) => {
  const { path: filePath } = req.query;

  if (!filePath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }

  try {
    const stats = fs.statSync(filePath);
    if (stats.isDirectory()) {
      return res.status(400).json({ error: 'Path is a directory, not a file' });
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    res.json({ content });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/files/write', (req, res) => {
  const { path: filePath, content } = req.body;

  if (!filePath || content === undefined) {
    return res.status(400).json({ error: 'Path and content are required' });
  }

  try {
    fs.writeFileSync(filePath, content, 'utf-8');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/files/list', (req, res) => {
  const { path: dirPath, recursive = 'true' } = req.query;

  if (!dirPath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  if (!fs.existsSync(dirPath)) {
    return res.status(404).json({ error: 'Path does not exist' });
  }

  try {
    const stats = fs.statSync(dirPath);
    if (!stats.isDirectory()) {
      return res.status(400).json({ error: 'Path is not a directory' });
    }

    const files = [];
    const shouldRecurse = recursive === 'true';

    function scanDirectory(currentPath, relativePath = '') {
      const entries = fs.readdirSync(currentPath, { withFileTypes: true });

      for (const entry of entries) {
        // Skip hidden files and node_modules
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '.git') {
          continue;
        }

        const fullPath = path.join(currentPath, entry.name);
        const entryStats = fs.statSync(fullPath);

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

  if (!filePath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  try {
    if (type === 'directory') {
      fs.mkdirSync(filePath, { recursive: true });
    } else {
      // Create parent directories if they don't exist
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      // Create file with content
      fs.writeFileSync(filePath, content || '', 'utf-8');
    }
    res.json({ success: true, path: filePath });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Delete file or directory
app.delete('/api/files/delete', (req, res) => {
  const { path: filePath } = req.body;

  if (!filePath) {
    return res.status(400).json({ error: 'Path is required' });
  }

  try {
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    const stats = fs.statSync(filePath);
    if (stats.isDirectory()) {
      fs.rmSync(filePath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(filePath);
    }
    res.json({ success: true });
  } catch (e) {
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
    if (!fs.existsSync(oldPath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    fs.renameSync(oldPath, newPath);
    res.json({ success: true, path: newPath });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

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

// Start server
server.listen(PORT, HOST, () => {
  console.log(`\n🚀 TruthBoard v2 server running on http://${HOST}:${PORT}`);
  console.log(`📁 Data: ${BOARDS_FILE}`);
  console.log(`🖥️  Terminal WebSocket: ws://${HOST}:${PORT}/terminal?taskId=<task-id>\n`);
});
