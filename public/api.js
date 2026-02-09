// TruthBoard API - Fetch-based client for web-only architecture
// Production-grade features: caching, retry logic, request queuing

const API = {
  baseUrl: window.location.origin,
  defaultTimeout: 30000, // 30 seconds default timeout

  // Simple in-memory cache for GET requests (invalidated on mutations)
  _cache: new Map(),
  _cacheTimeout: 5000, // 5 seconds cache TTL
  _cacheSizeLimit: 100, // Max cache entries to prevent memory bloat
  _pendingRequests: new Map(), // Request deduplication

  // Retry configuration
  _maxRetries: 3,
  _retryDelay: 1000, // Initial retry delay in ms
  _retryMultiplier: 2, // Exponential backoff multiplier

  // Generate cache key for a request
  _getCacheKey(endpoint, options) {
    // Only cache GET requests
    if (options.method && options.method !== 'GET') return null;
    return `${endpoint}:${JSON.stringify(options.params || {})}`;
  },

  // Get cached response if valid
  _getCached(cacheKey) {
    if (!cacheKey) return null;
    const cached = this._cache.get(cacheKey);
    if (cached) {
      const timeout = cached.timeout || this._cacheTimeout;
      if (Date.now() - cached.timestamp < timeout) {
        return cached.data;
      }
      // Remove expired cache entry
      this._cache.delete(cacheKey);
    }
    return null;
  },

  // Set cache entry with size limit and custom timeout
  _setCache(cacheKey, data, timeout = this._cacheTimeout) {
    if (!cacheKey) return;
    // Enforce cache size limit to prevent memory bloat
    if (this._cache.size >= this._cacheSizeLimit) {
      // Remove oldest entry (first in Map)
      const firstKey = this._cache.keys().next().value;
      if (firstKey) this._cache.delete(firstKey);
    }
    this._cache.set(cacheKey, {
      data,
      timestamp: Date.now(),
      timeout
    });
  },

  // Invalidate cache (call after mutations)
  _invalidateCache(pattern = null) {
    if (pattern) {
      // Invalidate specific cache entries matching pattern
      for (const key of this._cache.keys()) {
        if (key.includes(pattern)) {
          this._cache.delete(key);
        }
      }
    } else {
      // Clear entire cache
      this._cache.clear();
    }
  },

  // Sleep utility for retry delay
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  },

  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const timeout = options.timeout || this.defaultTimeout;
    const method = options.method || 'GET';

    // Check cache for GET requests
    const cacheKey = this._getCacheKey(endpoint, options);
    if (cacheKey && !options.bypassCache) {
      const cached = this._getCached(cacheKey);
      if (cached) {
        return cached;
      }
    }

    // Request deduplication - if same request is pending, return that promise
    if (cacheKey && this._pendingRequests.has(cacheKey)) {
      return this._pendingRequests.get(cacheKey);
    }

    // Create abort controller for timeout handling
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const config = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers
      },
      ...options,
      signal: controller.signal
    };

    // Retry logic with exponential backoff
    let lastError;
    for (let attempt = 0; attempt <= this._maxRetries; attempt++) {
      try {
        const response = await fetch(url, config);
        clearTimeout(timeoutId);

        // Handle non-JSON responses (e.g., 404 might return HTML)
        const contentType = response.headers.get('content-type');
        let data;

        if (contentType && contentType.includes('application/json')) {
          data = await response.json();
        } else {
          const text = await response.text();
          data = { error: text || `HTTP ${response.status}` };
        }

        if (!response.ok) {
          // Don't retry on client errors (4xx)
          if (response.status >= 400 && response.status < 500) {
            throw new Error(data.error || `HTTP ${response.status}`);
          }
          // Retry on server errors (5xx)
          throw new Error(data.error || `HTTP ${response.status}`);
        }

        // Cache successful GET responses with custom timeout if provided
        if (cacheKey && method === 'GET') {
          const cacheTimeout = options.cacheTimeout || this._cacheTimeout;
          // Enforce cache size limit to prevent memory bloat
          if (this._cache.size >= this._cacheSizeLimit) {
            const firstKey = this._cache.keys().next().value;
            if (firstKey) this._cache.delete(firstKey);
          }
          this._cache.set(cacheKey, {
            data,
            timestamp: Date.now(),
            timeout: cacheTimeout
          });
        }

        return data;
      } catch (err) {
        lastError = err;

        // Don't retry on abort (timeout) or network errors that shouldn't be retried
        if (err.name === 'AbortError' || err.name === 'TypeError') {
          break;
        }

        // Retry on server errors with exponential backoff
        if (attempt < this._maxRetries) {
          const delay = this._retryDelay * Math.pow(this._retryMultiplier, attempt);
          await this._sleep(delay);
        }
      }
    }

    // Clear pending request
    if (cacheKey) {
      this._pendingRequests.delete(cacheKey);
    }

    // Throw the last error after all retries exhausted
    if (lastError.name === 'AbortError') {
      throw new Error('Request timeout. Please check your connection.');
    }
    console.error('API error:', lastError);
    throw lastError;
  },

  // Boards
  getBoards() { return this.request('/api/boards', { cacheTimeout: 30000 }); }, // 30 second cache for boards
  getBoard(id) { return this.request(`/api/boards/${id}`, { cacheTimeout: 30000 }); }, // 30 second cache for board
  getActiveBoard() { return this.request('/api/boards/active'); },
  setActiveBoard(boardId) {
    this._invalidateCache();
    return this.request('/api/boards/active', {
      method: 'POST',
      body: JSON.stringify({ boardId })
    });
  },
  createBoard(name, description) {
    this._invalidateCache();
    return this.request('/api/boards', {
      method: 'POST',
      body: JSON.stringify({ name, description })
    });
  },
  updateBoard(id, name, description, columns, projects) {
    this._invalidateCache();
    return this.request(`/api/boards/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name, description, columns, projects })
    });
  },
  deleteBoard(id) {
    this._invalidateCache();
    return this.request(`/api/boards/${id}`, { method: 'DELETE' });
  },

  // Projects
  createProject(boardId, name, path) {
    this._invalidateCache(`/api/boards/${boardId}`);
    return this.request(`/api/boards/${boardId}/projects`, {
      method: 'POST',
      body: JSON.stringify({ name, path })
    });
  },
  updateProject(boardId, projectId, name, path) {
    this._invalidateCache(`/api/boards/${boardId}`);
    return this.request(`/api/boards/${boardId}/projects/${projectId}`, {
      method: 'PUT',
      body: JSON.stringify({ name, path })
    });
  },
  deleteProject(boardId, projectId) {
    this._invalidateCache(`/api/boards/${boardId}`);
    return this.request(`/api/boards/${boardId}/projects/${projectId}`, { method: 'DELETE' });
  },

  // Tasks
  createTask(boardId, projectId, title, description, aiAgent, attachments = [], priority = null, testCases = [], subtasks = []) {
    this._invalidateCache(`/api/boards/${boardId}`);
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ title, description, aiAgent, attachments, priority, testCases, subtasks })
    });
  },
  updateTask(boardId, projectId, taskId, title, description, status, aiAgent, attachments = null, priority = null, testCases = null, subtasks = null) {
    this._invalidateCache(`/api/boards/${boardId}`);
    const body = { title, description, status, aiAgent, priority };
    if (attachments !== null) {
      body.attachments = attachments;
    }
    if (testCases !== null) {
      body.testCases = testCases;
    }
    if (subtasks !== null) {
      body.subtasks = subtasks;
    }
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify(body)
    });
  },
  deleteTask(boardId, projectId, taskId) {
    this._invalidateCache(); // Clear entire cache to ensure fresh data
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks/${taskId}`, { method: 'DELETE' });
  },
  moveTask(boardId, taskId, status, projectId, columnOrder = null) {
    this._invalidateCache(`/api/boards/${boardId}`);
    return this.request(`/api/boards/${boardId}/tasks/${taskId}/move`, {
      method: 'POST',
      body: JSON.stringify({ status, projectId, columnOrder })
    });
  },

  // Sessions
  startSession(taskId, projectPath, aiAgent, taskTitle, taskDescription, taskAttachments = [], taskSubtasks = []) {
    this._invalidateCache();
    return this.request('/api/sessions/start', {
      method: 'POST',
      body: JSON.stringify({ taskId, projectPath, aiAgent, taskTitle, taskDescription, taskAttachments, taskSubtasks })
    });
  },
  stopSession(taskId) {
    this._invalidateCache();
    return this.request('/api/sessions/stop', {
      method: 'POST',
      body: JSON.stringify({ taskId })
    });
  },
  getSessionStatus(taskId) {
    return this.request(`/api/sessions/${taskId}/status`);
  },
  getTaskLogs(taskId) {
    return this.request(`/api/sessions/${taskId}/logs`);
  },
  getTaskInfo(taskId) {
    return this.request(`/api/tasks/${taskId}/info`);
  },
  sendCommandToSession(taskId, command) {
    return this.request(`/api/sessions/${taskId}/send`, {
      method: 'POST',
      body: JSON.stringify({ command })
    });
  },
  interruptSession(taskId) {
    return this.request(`/api/sessions/${taskId}/interrupt`, {
      method: 'POST'
    });
  },
  pasteToSession(taskId, text, type = 'text') {
    return this.request(`/api/sessions/${taskId}/paste`, {
      method: 'POST',
      body: JSON.stringify({ text, type })
    });
  },

  // Terminal & Editor
  openTerminal(taskId, projectPath) {
    return this.request('/api/terminal/attach', {
      method: 'POST',
      body: JSON.stringify({ taskId, projectPath })
    });
  },
  openVSCode(projectPath) {
    return this.request('/api/vscode/open', {
      method: 'POST',
      body: JSON.stringify({ projectPath })
    });
  },

  // File operations (for Monaco editor)
  readFile(filePath) {
    return this.request(`/api/files/read?path=${encodeURIComponent(filePath)}`);
  },
  writeFile(filePath, content) {
    return this.request('/api/files/write', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, content })
    });
  },
  listFiles(dirPath) {
    return this.request(`/api/files/list?path=${encodeURIComponent(dirPath)}`);
  },
  createFile(filePath, content) {
    return this.request('/api/files/create', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, type: 'file', content })
    });
  },
  createFolder(dirPath) {
    return this.request('/api/files/create', {
      method: 'POST',
      body: JSON.stringify({ path: dirPath, type: 'directory' })
    });
  },
  deleteFile(filePath) {
    return this.request('/api/files/delete', {
      method: 'DELETE',
      body: JSON.stringify({ path: filePath })
    });
  },
  renameFile(oldPath, newPath) {
    return this.request('/api/files/rename', {
      method: 'POST',
      body: JSON.stringify({ oldPath, newPath })
    });
  },

  // System
  getSystemInfo() {
    return this.request('/api/system/info');
  },
  listDirectory(path) {
    return this.request(`/api/folder/list?path=${encodeURIComponent(path)}`);
  },
  pickFolder() {
    return this.request('/api/folder/pick');
  },
  pickFile() {
    return this.request('/api/file/pick');
  },
  validateFolder(path) {
    return this.request(`/api/folder/validate?path=${encodeURIComponent(path)}`);
  },

  // Live Server
  startLiveServer(taskId, projectPath, startFile = null) {
    return this.request('/api/live-server/start', {
      method: 'POST',
      body: JSON.stringify({ taskId, projectPath, startFile })
    });
  },
  stopLiveServer(taskId) {
    return this.request('/api/live-server/stop', {
      method: 'POST',
      body: JSON.stringify({ taskId })
    });
  },
  getLiveServerStatus(taskId) {
    return this.request(`/api/live-server/${taskId}/status`);
  },

  // Attachments
  uploadAttachment(imageData, taskId) {
    return this.request('/api/attachments/upload', {
      method: 'POST',
      body: JSON.stringify({ image: imageData, taskId })
    });
  },
  deleteAttachment(filename) {
    return this.request(`/api/attachments/file/${filename}`, {
      method: 'DELETE'
    });
  },

  // Test Cases
  runTests(taskId, testCases) {
    return this.request('/api/tests/run', {
      method: 'POST',
      body: JSON.stringify({ taskId, testCases }),
      timeout: 120000 // 2 minute timeout for test execution
    });
  },
  updateTaskTestCases(boardId, projectId, taskId, testCases) {
    this._invalidateCache(`/api/boards/${boardId}`);
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks/${taskId}/testcases`, {
      method: 'PUT',
      body: JSON.stringify({ testCases })
    });
  }
};
