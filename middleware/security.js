// Security Middleware for TruthBoard
const path = require('path');

// Validate and sanitize file paths to prevent path traversal attacks
function validateFilePath(req, res, next) {
  const filePath = req.query.path || req.body.path || (req.body && req.body.file);

  if (!filePath) {
    return next();
  }

  // Resolve the absolute path
  const resolvedPath = path.resolve(filePath);

  // Get the project path from the task (if available)
  let allowedBase = null;
  if (req.body && req.body.projectPath) {
    allowedBase = path.resolve(req.body.projectPath);
  }

  // If we have a project path, ensure the file is within it
  if (allowedBase && !resolvedPath.startsWith(allowedBase)) {
    return res.status(403).json({ error: 'Access denied: Path traversal detected' });
  }

  // Check for suspicious patterns
  const suspiciousPatterns = [
    /\.\./,  // Parent directory references
    /%2e%2e/i,  // URL-encoded parent directory
    /%5c/i,  // URL-encoded backslash
    /%00/i,  // Null byte injection
    /\~/,    // Home directory (could be abused)
  ];

  for (const pattern of suspiciousPatterns) {
    if (pattern.test(filePath)) {
      return res.status(403).json({ error: 'Access denied: Invalid path characters' });
    }
  }

  req.validatedPath = resolvedPath;
  next();
}

// Rate limiter configuration for different endpoints
function createRateLimiter(windowMs = 60000, max = 100, message = 'Too many requests') {
  const rateLimit = require('express-rate-limit');

  return rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    // Skip rate limiting for localhost (development)
    skip: (req) => {
      return req.ip === '127.0.0.1' ||
             req.ip === '::1' ||
             req.ip === '::ffff:127.0.0.1' ||
             req.hostname === 'localhost' ||
             req.hostname === '127.0.0.1';
    },
    // Use a more sophisticated key generator that includes IP and user agent
    keyGenerator: (req) => {
      return req.ip + ':' + (req.headers['user-agent'] || 'unknown');
    }
  });
}

// Different rate limits for different endpoint types
const rateLimiters = {
  // Strict rate limiting for session operations
  sessions: createRateLimiter(60000, 20, 'Too many session operations'),

  // Moderate rate limiting for file operations
  files: createRateLimiter(60000, 50, 'Too many file operations'),

  // Lenient rate limiting for read operations
  reads: createRateLimiter(60000, 200, 'Too many read requests'),

  // Very strict rate limiting for authentication (if added later)
  auth: createRateLimiter(900000, 5, 'Too many authentication attempts'), // 15 minutes
};

// Content Security Policy middleware
function contentSecurityPolicy(req, res, next) {
  const origin = req.headers.origin || `http://${req.headers.host}`;

  res.setHeader('Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' " +
      "https://cdn.jsdelivr.net " +
      "https://unpkg.com " +
      "https://cdn.quilljs.com " +
      "https://fonts.googleapis.com " +
      "https://fonts.gstatic.com " +
      "https://esm.sh; " +
    "style-src 'self' 'unsafe-inline' " +
      "https://cdn.jsdelivr.net " +
      "https://unpkg.com " +
      "https://cdn.quilljs.com " +
      "https://fonts.googleapis.com; " +
    "font-src 'self' " +
      "https://fonts.gstatic.com " +
      "https://unpkg.com " +
      "https://cdn.jsdelivr.net; " +
    "img-src 'self' data: blob: https: http://0.0.0.0:3000 http://localhost:3000 " + origin + "; " +
    "connect-src 'self' ws: wss: https://esm.sh https://cdn.jsdelivr.net; " +
    "worker-src 'self' blob:; " +
    "frame-src 'none'; " +
    "object-src 'none';"
  );
  next();
}

// XSS Prevention middleware - sanitize HTML input
function sanitizeHTML(str) {
  if (typeof str !== 'string') return str;

  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

// Middleware to sanitize request body
function sanitizeBody(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    for (const key in req.body) {
      // Skip sanitization for paths, URLs, and HTML content
      const skipKeys = ['html', 'description', 'path', 'projectPath', 'filePath', 'oldPath', 'newPath', 'startFile', 'url', 'openUrl', 'folder', 'command'];

      if (typeof req.body[key] === 'string') {
        // Check if this key should be skipped
        const shouldSkip = skipKeys.some(skipKey => key.toLowerCase().includes(skipKey.toLowerCase()));

        if (!shouldSkip) {
          // Only sanitize non-path, non-HTML text fields
          req.body[key] = sanitizeHTML(req.body[key]);
        }
      }
    }
  }
  next();
}

// WebSocket authentication middleware
function authenticateWebSocket(ws, req, next) {
  const taskId = new URLSearchParams(req.url.split('?')[1]).get('taskId');

  if (!taskId) {
    ws.close(4001, 'Missing task identifier');
    return false;
  }

  // Validate taskId format (UUID-like)
  const taskIdPattern = /^[a-zA-Z0-9\-_]+$/;
  if (!taskIdPattern.test(taskId)) {
    ws.close(4002, 'Invalid task identifier');
    return false;
  }

  ws.taskId = taskId;
  return true;
}

module.exports = {
  validateFilePath,
  rateLimiters,
  contentSecurityPolicy,
  sanitizeBody,
  sanitizeHTML,
  authenticateWebSocket
};
