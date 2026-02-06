const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');
const { exec, spawn, execSync } = require('child_process');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const BOARDS_FILE = path.join(DATA_DIR, 'boards.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static('public'));

// ============================================
// Data Management
// ============================================

function loadBoards() {
  try {
    const content = fs.readFileSync(BOARDS_FILE, 'utf-8');
    const boards = JSON.parse(content);
    // Add session status to each task
    boards.forEach(board => {
      board.projects.forEach(project => {
        project.tasks.forEach(task => {
          task.sessionRunning = isSessionRunning(task.id);
        });
      });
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
// Terminal Streaming via WebSocket
// ============================================

// Store active terminal connections
const terminalClients = new Map();

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const taskId = url.searchParams.get('taskId');

  if (!taskId) {
    ws.close();
    return;
  }

  console.log(`Terminal client connected for task: ${taskId}`);

  const sessionName = `truthboard-${taskId}`;
  let tmuxCapture = null;

  // Function to capture tmux output
  const startCapture = () => {
    // Use tmux capture-pane to get output
    const captureInterval = setInterval(() => {
      try {
        const output = execSync(`tmux capture-pane -t "${sessionName}" -p -S -1000`, {
          encoding: 'utf-8',
          stdio: ['ignore', 'pipe', 'ignore']
        });
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'output', data: output }));
        }
      } catch (e) {
        // Session might not be running
      }
    }, 500); // Capture every 500ms

    return captureInterval;
  };

  // Check if session is running and start capture
  if (isSessionRunning(taskId)) {
    tmuxCapture = startCapture();
  }

  // Store client
  terminalClients.set(taskId, { ws, tmuxCapture, sessionName });

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      if (data.type === 'input' && isSessionRunning(taskId)) {
        // Send input to tmux session
        execSync(`tmux send-keys -t "${sessionName}" "${data.input.replace(/"/g, '\\"')}" Enter`);
      }
    } catch (e) {
      console.error('Error handling WebSocket message:', e);
    }
  });

  ws.on('close', () => {
    if (tmuxCapture) {
      clearInterval(tmuxCapture);
    }
    terminalClients.delete(taskId);
    console.log(`Terminal client disconnected for task: ${taskId}`);
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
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
    columns: ['todo', 'inprogress', 'review', 'done'],
    projects: [],
    createdAt: new Date().toISOString()
  };

  boards.push(newBoard);
  saveBoards(boards);

  res.json(newBoard);
});

app.put('/api/boards/:id', (req, res) => {
  const { id } = req.params;
  const { name, description } = req.body;

  const boards = loadBoards();
  const board = boards.find(b => b.id === id);

  if (!board) {
    return res.status(404).json({ error: 'Board not found' });
  }

  if (name) board.name = name;
  if (description !== undefined) board.description = description;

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
    status: 'todo',
    projectId,
    projectName: project.name,
    projectPath: project.path,
    sessionRunning: false,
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

function startSession(taskId, projectPath) {
  const sessionName = `truthboard-${taskId}`;

  // Validate path
  if (!fs.existsSync(projectPath)) {
    throw new Error(`Path does not exist: ${projectPath}`);
  }

  // Kill existing session if any
  stopSession(taskId);

  try {
    // Create new tmux session with logging
    execSync(
      `tmux new-session -d -s "${sessionName}" -c "${projectPath}"`,
      { stdio: 'ignore' }
    );

    // Start Claude Code
    execSync(
      `tmux send-keys -t "${sessionName}" "claude" Enter`,
      { stdio: 'ignore' }
    );

    return { success: true, sessionName };
  } catch (e) {
    throw new Error(`Failed to start session: ${e.message}`);
  }
}

function stopSession(taskId) {
  const sessionName = `truthboard-${taskId}`;
  try {
    execSync(`tmux kill-session -t "${sessionName}" 2>/dev/null`, { stdio: 'ignore' });
  } catch (e) {
    // Session might not exist
  }
  return { success: true };
}

app.post('/api/sessions/start', (req, res) => {
  const { taskId, projectPath } = req.body;

  if (!taskId || !projectPath) {
    return res.status(400).json({ error: 'taskId and projectPath are required' });
  }

  try {
    const result = startSession(taskId, projectPath);

    // Update task status in data
    const boards = loadBoards();
    boards.forEach(board => {
      board.projects.forEach(project => {
        const task = project.tasks.find(t => t.id === taskId);
        if (task) {
          task.sessionRunning = true;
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

  // Update task status in data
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
      // Linux - try common terminals
      const terminals = ['gnome-terminal', 'konsole', 'xfce4-terminal', 'xterm'];
      for (const term of terminals) {
        try {
          execSync(`which ${term}`, { stdio: 'ignore' });
          command = term;
          args = ['--', 'sh', '-c', attachCommand];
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
      res.json({ success: false, command: attachCommand });
    }
  } catch (e) {
    // On any error, return the command
    res.json({ success: false, command: attachCommand });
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
  res.json({ running: isSessionRunning(taskId) });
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
        fullPath: path.join(targetPath, entry.name)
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
