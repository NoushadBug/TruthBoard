const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const pty = require('node-pty');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);

const PORT = 3000;
const HOST = '0.0.0.0';

app.use(express.static(path.join(__dirname, 'public')));

const terminalSessions = new Map();
const sessionsClients = new Set();

// Single WebSocket server for ALL connections (terminals and sessions)
const wss = new WebSocket.Server({ noServer: true });

// Handle WebSocket upgrades for both paths
server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const pathname = url.pathname;

  // Handle both /terminal-grid and /tmux-sessions
  if (pathname === '/terminal-grid' || pathname === '/tmux-sessions') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

console.log('Server running at http://' + HOST + ':' + PORT);

// Function to kill a tmux session
function killTmuxSession(index) {
  const sessionId = `grid-terminal-${index}`;
  try {
    const { spawn } = require('child_process');
    spawn('tmux', ['kill-session', '-t', sessionId], {
      stdio: 'ignore'
    });
  } catch (err) {
    // Ignore errors if session doesn't exist
  }
}

// Function to start a Claude session (tmux + pty)
function startClaudeSession(index, projectPath) {
  const sessionId = `grid-terminal-${index}`;

  // Kill any existing session first
  killTmuxSession(index);

  // Create initial command (cd to project if specified)
  let initialCommand = 'bash';
  if (projectPath) {
    initialCommand = `cd "${projectPath}" && exec bash`;
  }

  // Create a new tmux session with the initial command
  try {
    const { spawn } = require('child_process');
    spawn('tmux', ['new-session', '-d', '-s', sessionId, initialCommand], {
      stdio: 'ignore'
    });
  } catch (err) {
    console.error(`Error creating tmux session for terminal #${index}:`, err);
  }

  // Spawn pty to attach to the tmux session
  const ptyProcess = pty.spawn('tmux', ['attach-session', '-t', sessionId], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: process.env.HOME,
    env: process.env
  });

  console.log(`Started terminal #${index}${projectPath ? ` with project: ${projectPath}` : ''}`);
  return ptyProcess;
}

// API: Get all projects
app.get('/api/projects', (req, res) => {
  try {
    const boardsPath = path.join(__dirname, 'data', 'boards.json');
    const boardsData = JSON.parse(fs.readFileSync(boardsPath, 'utf8'));

    // Collect all unique projects from all boards
    const projectsMap = new Map();
    boardsData.boards.forEach(board => {
      if (board.projects) {
        board.projects.forEach(project => {
          if (!projectsMap.has(project.id)) {
            projectsMap.set(project.id, {
              id: project.id,
              name: project.name,
              path: project.path
            });
          }
        });
      }
    });

    const projects = Array.from(projectsMap.values());
    res.json({ success: true, projects });
  } catch (err) {
    console.error('Error loading projects:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Stop all terminals
app.get('/api/stop-all', (req, res) => {
  terminalSessions.forEach((session, index) => {
    try {
      killTmuxSession(index);
      if (session.ptyProcess) {
        session.ptyProcess.write('\x03'); // Ctrl+C
        session.ptyProcess.destroy();
      }
      if (session.ws) {
        session.ws.close();
      }
    } catch (err) {
      console.error(`Error stopping terminal #${index}:`, err);
    }
  });
  terminalSessions.clear();
  res.json({ success: true, message: 'All terminals stopped' });
});

// Function to broadcast session updates to all clients
function broadcastSessionUpdate() {
  const sessions = [];
  for (let i = 0; i < 16; i++) {
    const sessionId = `grid-terminal-${i}`;
    const session = terminalSessions.get(i);
    sessions.push({
      name: sessionId,
      index: i,
      status: session ? 'connected' : 'disconnected',
      projectPath: session?.projectPath || null
    });
  }

  // Send to all sessions clients
  sessionsClients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'sessions', data: sessions }));
    }
  });
}

// WebSocket connection handler (shared for both paths)
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `ws://${req.headers.host}`);
  const pathname = url.pathname;

  // Handle /tmux-sessions connections
  if (pathname === '/tmux-sessions') {
    sessionsClients.add(ws);
    console.log('Sessions client connected, total:', sessionsClients.size);
    // Send initial state
    broadcastSessionUpdate();

    ws.on('close', () => {
      sessionsClients.delete(ws);
      console.log('Sessions client disconnected, total:', sessionsClients.size);
    });

    ws.on('error', (err) => {
      console.error('Sessions WebSocket error:', err);
    });

    return; // Don't process as terminal connection
  }

  // Handle /terminal-grid connections (terminals)
  // This is a terminal connection
  const index = parseInt(url.searchParams.get('index'));
  const projectPath = url.searchParams.get('projectPath') || null;

  if (isNaN(index) || index < 0 || index > 15) {
    ws.close(4000, 'Invalid terminal index');
    return;
  }

  console.log(`Terminal #${index} connected${projectPath ? ` with project: ${projectPath}` : ''}`);

  // Use a mutable object to hold current pty reference
  const sessionState = {
    ptyProcess: null,
    projectPath: projectPath
  };

  // Function to set up data handler for current pty
  const setupDataHandler = (pty) => {
    pty.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    });
  };

  // Function to restart terminal
  const restartTerminal = () => {
    const oldPty = sessionState.ptyProcess;
    if (oldPty) {
      killTmuxSession(index);
      try {
        oldPty.write('\x03');
      } catch (e) {}
      oldPty.destroy();
    }

    const newPty = startClaudeSession(index, sessionState.projectPath);
    sessionState.ptyProcess = newPty;
    terminalSessions.set(index, { ws, ptyProcess: newPty, projectPath: sessionState.projectPath });
    setupDataHandler(newPty);
    broadcastSessionUpdate();
  };

  // Start initial session
  sessionState.ptyProcess = startClaudeSession(index, projectPath);
  terminalSessions.set(index, { ws, ptyProcess: sessionState.ptyProcess, projectPath });
  setupDataHandler(sessionState.ptyProcess);
  broadcastSessionUpdate();

  // Handle WebSocket messages (user input)
  ws.on('message', (message) => {
    try {
      const currentPty = sessionState.ptyProcess;
      if (!currentPty) return;

      // Check if it's a resize command or action
      if (typeof message === 'string') {
        try {
          const parsed = JSON.parse(message);
          if (parsed.type === 'resize') {
            currentPty.resize(parsed.cols, parsed.rows);
            return;
          } else if (parsed.type === 'intercept') {
            // Send Ctrl+C to interrupt
            currentPty.write('\x03');
            return;
          } else if (parsed.type === 'stop') {
            // Stop terminal
            killTmuxSession(index);
            currentPty.write('\x03');
            currentPty.destroy();
            sessionState.ptyProcess = null;
            broadcastSessionUpdate();
            return;
          } else if (parsed.type === 'restart') {
            // Restart terminal
            restartTerminal();
            return;
          }
        } catch (e) {}
      }
      currentPty.write(message.toString());
    } catch (err) {
      console.error(`Error writing to pty for terminal #${index}:`, err);
    }
  });

  ws.on('close', () => {
    console.log(`Terminal #${index} disconnected`);
    // Kill the tmux session on disconnect
    killTmuxSession(index);
    if (sessionState.ptyProcess) {
      sessionState.ptyProcess.destroy();
    }
    terminalSessions.delete(index);
    broadcastSessionUpdate();
  });

  ws.on('error', (err) => {
    console.error(`WebSocket error for terminal #${index}:`, err);
  });
});

process.on('SIGINT', () => {
  console.log('\nShutting down terminal sessions...');

  for (let i = 0; i < 16; i++) {
    killTmuxSession(i);
  }

  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.close();
    }
  });

  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

// Start server
server.listen(PORT, HOST, () => {
  console.log(`
╔═══════════════════════════════════════╗
║                                                           ║
║   TERMINAL GRID - CLAUDE FLEET                       ║
║                                                           ║
║   Grid sizes: 2x2, 3x3, or 4x4                           ║
║                                                           ║
║   Server running at: http://${HOST}:${PORT}                ║
║                                                           ║
╚═══════════════════════════════════╝
  `);
});
