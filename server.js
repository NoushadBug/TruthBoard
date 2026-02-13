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
    ptyProcess.write('\x03'); // Send Ctrl+C before closing
    setTimeout(() => {
      ptyProcess.destroy();
      terminalSessions.delete(index);
    }, 100);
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
║   4x4 Grid (16 terminals)                                 ║
║   Each terminal runs: claude --dangerously-skip-permission ║
║                                                           ║
║   Server running at: http://${HOST}:${PORT}                ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
  `);
});
