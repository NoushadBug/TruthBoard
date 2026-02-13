const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const pty = require('node-pty');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 3000;
const HOST = '0.0.0.0';

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Store active terminal sessions
const terminalSessions = new Map();

// Function to start a Claude Code session with dangerously-skip-permission
function startClaudeSession(index) {
  const sessionId = `grid-terminal-${index}`;

  // Create a tmux session for this terminal
  const ptyProcess = pty.spawn('tmux', [
    'new-session',
    '-d',
    '-s', sessionId,
    '-n', 'claude'
  ], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: process.env.HOME || process.cwd(),
    env: process.env
  });

  // Auto-run Claude Code with dangerously-skip-permission
  setTimeout(() => {
    const command = 'claude --dangerously-skip-permission\n';
    ptyProcess.write(command);
  }, 500);

  return ptyProcess;
}

// Function to kill a tmux session
function killTmuxSession(index) {
  const sessionId = `grid-terminal-${index}`;
  try {
    // Kill the tmux session
    const { spawn } = require('child_process');
    spawn('tmux', ['kill-session', '-t', sessionId], {
      stdio: 'ignore'
    });
  } catch (err) {
    // Ignore errors if session doesn't exist
  }
}

// API endpoint to stop all terminals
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

// WebSocket connection handler
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `ws://${req.headers.host}`);
  const index = parseInt(url.searchParams.get('index'));

  if (isNaN(index) || index < 0 || index > 15) {
    ws.close(4000, 'Invalid terminal index');
    return;
  }

  console.log(`Terminal #${index} connected`);

  // Start a new Claude Code session
  const ptyProcess = startClaudeSession(index);
  terminalSessions.set(index, { ws, ptyProcess });

  // Send pty output to WebSocket
  ptyProcess.onData((data) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  });

  // Handle WebSocket messages (user input)
  ws.on('message', (message) => {
    try {
      // Check if it's a resize command
      if (typeof message === 'string') {
        try {
          const parsed = JSON.parse(message);
          if (parsed.type === 'resize') {
            ptyProcess.resize(parsed.cols, parsed.rows);
            return;
          }
        } catch {
          // Not JSON, treat as regular input
        }
      }
      ptyProcess.write(message.toString());
    } catch (err) {
      console.error(`Error writing to pty for terminal #${index}:`, err);
    }
  });

  // Handle WebSocket close
  ws.on('close', () => {
    console.log(`Terminal #${index} disconnected`);
    // Kill the tmux session on disconnect
    killTmuxSession(index);
    if (ptyProcess) {
      ptyProcess.destroy();
    }
    terminalSessions.delete(index);
  });

  // Handle WebSocket error
  ws.on('error', (err) => {
    console.error(`WebSocket error for terminal #${index}:`, err);
  });
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down terminal sessions...');

  // Kill all tmux sessions
  for (let i = 0; i < 16; i++) {
    killTmuxSession(i);
  }

  terminalSessions.forEach((session, index) => {
    try {
      session.ptyProcess.write('\x03'); // Ctrl+C
      session.ptyProcess.destroy();
    } catch (err) {
      console.error(`Error stopping terminal #${index}:`, err);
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
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   TERMINAL GRID - CLAUDE CODE FLEET                       ║
║                                                           ║
║   Grid sizes: 2x2, 3x3, or 4x4                           ║
║   Each terminal runs: claude --dangerously-skip-permission  ║
║                                                           ║
║   Server running at: http://${HOST}:${PORT}                ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
  `);
});
