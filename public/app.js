// TruthBoard - Web-Only Version with Traditional Event Listeners
// State management with Petite-Vue for reactive rendering only

// Debug mode - set to false to reduce console output
const DEBUG = false;

// Memory leak tracking - keep track of all timers and listeners for cleanup
const memoryTracker = {
  timers: new Set(),
  intervals: new Set(),
  eventListeners: [], // { element, event, handler, options }
  resizeHandlers: new Set(),

  addTimer(timerId) {
    if (timerId) this.timers.add(timerId);
    return timerId;
  },

  addInterval(intervalId) {
    if (intervalId) this.intervals.add(intervalId);
    return intervalId;
  },

  addEventListener(element, event, handler, options = null) {
    if (element && event && handler) {
      element.addEventListener(event, handler, options);
      this.eventListeners.push({ element, event, handler, options });
    }
  },

  addResizeHandler(handler) {
    if (handler) this.resizeHandlers.add(handler);
  },

  cleanup() {
    // Clear all timers
    this.timers.forEach(id => clearTimeout(id));
    this.timers.clear();

    // Clear all intervals
    this.intervals.forEach(id => clearInterval(id));
    this.intervals.clear();

    // Remove all event listeners
    this.eventListeners.forEach(({ element, event, handler, options }) => {
      try {
        element.removeEventListener(event, handler, options);
      } catch (e) {
        // Element might be gone
      }
    });
    this.eventListeners = [];

    // Clear resize handlers set
    this.resizeHandlers.clear();
  }
};

// Utility functions for performance optimization
const utils = {
  // Debounce function to limit how often a function is called
  debounce: function (func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  },

  // Throttle function to limit execution rate
  throttle: function (func, limit) {
    let inThrottle;
    return function(...args) {
      if (!inThrottle) {
        func.apply(this, args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  },

  // Request animation frame throttle for smooth animations
  rafThrottle: function (func) {
    let rafId = null;
    return function(...args) {
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          func.apply(this, args);
          rafId = null;
        });
      }
    };
  }
};

// DOM element cache for frequently accessed elements (performance optimization)
const domCache = {
  _cache: {},
  _fragments: {}, // Cache for DocumentFragments
  _maxCacheSize: 100, // Limit cache size to prevent memory bloat

  get: function (id) {
    if (!this._cache[id]) {
      const el = document.getElementById(id);
      // Only cache if element exists and cache isn't full
      if (el) {
        // Prune cache if it's getting too large
        if (Object.keys(this._cache).length >= this._maxCacheSize) {
          this.prune();
        }
        this._cache[id] = el;
      }
    }
    return this._cache[id];
  },

  // Batch DOM queries to prevent layout thrashing
  batchGet: function (...ids) {
    const results = {};
    // First pass: collect all elements
    ids.forEach(id => {
      if (!this._cache[id]) {
        this._cache[id] = document.getElementById(id);
      }
      results[id] = this._cache[id];
    });
    return results;
  },

  clear: function () {
    this._cache = {};
    this._fragments = {};
  },

  // Clean up stale cache entries (elements no longer in DOM)
  prune: function () {
    let pruned = 0;
    for (const id in this._cache) {
      const el = this._cache[id];
      if (el && !document.body.contains(el)) {
        delete this._cache[id];
        pruned++;
      }
    }
    return pruned;
  }
};

// Layout manager to prevent layout thrashing
const layoutManager = {
  reads: [],
  writes: [],
  scheduled: false,

  read(fn) {
    this.reads.push(fn);
    if (!this.scheduled) {
      this.scheduled = true;
      requestAnimationFrame(() => this.flush());
    }
    return this;
  },

  write(fn) {
    this.writes.push(fn);
    if (!this.scheduled) {
      this.scheduled = true;
      requestAnimationFrame(() => this.flush());
    }
    return this;
  },

  flush() {
    this.scheduled = false;
    // Execute all reads first
    const reads = this.reads.slice();
    this.reads = [];
    reads.forEach(fn => fn());

    // Then execute all writes
    const writes = this.writes.slice();
    this.writes = [];
    writes.forEach(fn => fn());
  }
};

// Template cache for commonly used HTML strings
const templateCache = {
  _cache: new Map(),

  get(key, fn) {
    if (!this._cache.has(key)) {
      this._cache.set(key, fn());
    }
    return this._cache.get(key);
  },

  clear() {
    this._cache.clear();
  }
};

// DOM builder for efficient element creation
const domBuilder = {
  // Create element with attributes and children
  createElement(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);

    // Set attributes
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'className') {
        el.className = value;
      } else if (key === 'style' && typeof value === 'object') {
        Object.assign(el.style, value);
      } else if (key.startsWith('data-')) {
        el.setAttribute(key, value);
      } else if (key in el) {
        el[key] = value;
      } else {
        el.setAttribute(key, value);
      }
    });

    // Add children
    children.forEach(child => {
      if (typeof child === 'string') {
        el.appendChild(document.createTextNode(child));
      } else if (child instanceof Node) {
        el.appendChild(child);
      }
    });

    return el;
  },

  // Build from HTML string using DocumentFragment for better performance
  fromHTML(html) {
    const template = document.createElement('template');
    template.innerHTML = html.trim();
    return template.content;
  },

  // Batch append multiple children
  appendChildren(parent, children) {
    const fragment = document.createDocumentFragment();
    children.forEach(child => {
      if (typeof child === 'string') {
        fragment.appendChild(document.createTextNode(child));
      } else if (child instanceof Node) {
        fragment.appendChild(child);
      }
    });
    parent.appendChild(fragment);
  }
};

// Image optimization utilities
const imageOptimizer = {
  // Add lazy loading to all images in a container
  makeImagesLazy(container = document) {
    const images = container.querySelectorAll('img:not([loading])');
    images.forEach(img => {
      img.setAttribute('loading', 'lazy');
    });
  },

  // Add decoding="async" to images for non-blocking rendering
  asyncImages(container = document) {
    const images = container.querySelectorAll('img:not([decoding])');
    images.forEach(img => {
      img.setAttribute('decoding', 'async');
    });
  },

  // Process HTML to add lazy loading to all img tags
  processHtmlImages(html) {
    if (!html || !html.includes('<img')) return html;
    // Add loading="lazy" and decoding="async" to all img tags
    return html.replace(/<img([^>]*)>/gi, (match, attrs) => {
      // Skip if already has loading attribute
      if (attrs.includes('loading=')) return match;
      // Add loading and decoding attributes
      return `<img${attrs} loading="lazy" decoding="async">`;
    });
  }
};

// Debounce utility for performance optimization
function debounce(func, wait, immediate = false) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      timeout = null;
      if (!immediate) func.apply(this, args);
    };
    const callNow = immediate && !timeout;
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
    if (callNow) func.apply(this, args);
  };
}

// Throttle utility for high-frequency events
function throttle(func, limit) {
  let inThrottle;
  return function(...args) {
    if (!inThrottle) {
      func.apply(this, args);
      inThrottle = true;
      setTimeout(() => inThrottle = false, limit);
    }
  };
}

function debugLog(...args) {
  if (DEBUG) console.log(...args);
}

function debugError(...args) {
  if (DEBUG) console.error(...args);
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// AI Agent configuration presets
const AI_EXECUTORS = [
  { value: 'CLAUDE_CODE', label: 'Claude Code' },
  { value: 'AMP', label: 'AMP' },
  { value: 'GEMINI', label: 'Gemini' },
  { value: 'CODEX', label: 'Codex' },
  { value: 'OPENCODE', label: 'OpenCode' },
  { value: 'CURSOR_AGENT', label: 'Cursor Agent' },
  { value: 'QWEN_CODE', label: 'QWen Code' },
  { value: 'COPILOT', label: 'Copilot' },
  { value: 'DROID', label: 'Droid' }
];

const defaultAIConfig = {
  autoStart: true,
  executor: 'CLAUDE_CODE',
  shellOnly: false
};

// Global state
const state = {
  boards: [],
  currentBoard: null,
  systemInfo: { home: '/home', user: 'user', hostname: 'localhost' },
  mobileMenuOpen: false,
  monaco: {
    loaded: false,
    loading: false,
    currentFile: null,
    editor: null,
    projectPath: '',
    currentPath: '',
    taskId: null,
    liveServerRunning: false,
    liveServerUrl: null,
    liveServerInterval: null,
    files: [],
    fileTree: {},
    expandedFolders: new Set(),
    fileSearch: ''
  },
  taskDetail: {
    taskId: null,
    task: null,
    activeTab: 'details',
    updateInterval: null
  },
  xterm: {
    loaded: false,
    loading: false,
    terminal: null,
    ws: null,
    taskId: null,
    isConnected: false,
    inactivityTimer: null,
    isWaitingForInput: false
  },
  quill: {
    editor: null
  },
  search: {
    query: '',
    status: 'all',
    project: 'all'
  },
  bulk: {
    enabled: false,
    selectedTaskIds: new Set()
  },
  viewMode: 'card', // 'card' or 'terminal'
  terminalView: {
    terminals: new Map(), // Map<sessionId, { terminal, ws, containerId }>
    projectSessions: new Map(), // Map<projectId, Set<sessionId>>
    metrics: {
      totalCreated: 0,
      totalDisposed: 0,
      currentRamUsage: 0,
      peakRamUsage: 0,
      wsConnections: 0,
      lastUpdate: Date.now()
    }
  },
  performance: {
    terminalMetrics: new Map(), // Per-terminal metrics
    globalMetrics: {
      fps: 0,
      renderTime: 0,
      networkLatency: 0
    }
  },
  taskAttachments: [], // Temporary storage for attachments when editing task
  taskTestCases: [], // Temporary storage for test cases when editing task
  taskSubtasks: [] // Temporary storage for subtasks when editing task
};

// Format file size
function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

// Centralized error handler with user-friendly messages
function handleError(error, context = '') {
  console.error(`[ERROR${context ? ' - ' + context : ''}]`, error);

  let message = 'An unexpected error occurred';
  let type = 'danger';

  if (error.message) {
    const msg = error.message.toLowerCase();

    if (msg.includes('network') || msg.includes('fetch')) {
      message = 'Network error - please check your connection';
    } else if (msg.includes('timeout')) {
      message = 'Request timed out - please try again';
    } else if (msg.includes('404') || msg.includes('not found')) {
      message = 'Resource not found - it may have been deleted or moved';
      type = 'warning';
    } else if (msg.includes('403') || msg.includes('401') || msg.includes('permission') || msg.includes('unauthorized')) {
      message = 'Permission denied - you may not have access to this resource';
    } else if (msg.includes('500') || msg.includes('server error')) {
      message = 'Server error - our team has been notified';
    } else if (msg.includes('validation') || msg.includes('invalid')) {
      message = 'Please check your input and try again';
      type = 'warning';
    } else {
      message = error.message;
    }
  }

  // Add context if available and useful
  if (context && !message.includes(context.toLowerCase())) {
    message = `${context}: ${message}`;
  }

  showToast(message, type);

  return { message, type };
}

// Toast notification with enhanced error handling and user feedback
function showToast(message, type = 'info', options = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const { duration = 4000, action = null, persistent = false } = options;

  const toast = document.createElement('div');
  toast.className = `toast-item is-${type} notification`;

  // Enhanced message formatting for errors
  let displayMessage = message;
  if (type === 'danger' || type === 'error') {
    // Extract meaningful error message from common error patterns
    if (message.includes('fetch')) {
      displayMessage = 'Network error - please check your connection';
    } else if (message.includes('timeout')) {
      displayMessage = 'Request timed out - please try again';
    } else if (message.includes('404')) {
      displayMessage = 'Resource not found - it may have been deleted';
    } else if (message.includes('403') || message.includes('401')) {
      displayMessage = 'Permission denied - you may need to re-login';
    } else if (message.includes('500')) {
      displayMessage = 'Server error - please try again later';
    }
  }

  let html = `<span class="toast-message">${displayMessage}</span>`;

  // Add action button if provided
  if (action) {
    html += `<button class="button is-small is-${type === 'info' ? 'light' : type} ml-2" onclick="event.stopPropagation(); window.toastAction && window.toastAction()">${action.label}</button>`;
  }

  toast.innerHTML = html;

  // Store action callback globally for the button
  if (action && action.callback) {
    window.toastAction = action.callback;
  }

  container.appendChild(toast);

  // Auto-dismiss after duration (unless persistent)
  if (!persistent) {
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => {
        toast.remove();
        if (window.toastAction) delete window.toastAction;
      }, 300);
    }, duration);
  }

  return toast; // Return toast element for manual dismissal if needed
}

// Modal helpers
function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.add('is-active');

    // Special handling for Monaco modal - ensure editor layout after modal is visible
    if (id === 'modal-monaco' && state.monaco.editor) {
      debugLog('[MODAL] Monaco modal opened, triggering layout');
      // Multiple attempts with increasing delays to ensure layout happens
      setTimeout(() => {
        const container = document.getElementById('monaco-container');
        if (container && container.offsetWidth > 0 && container.offsetHeight > 0) {
          try {
            state.monaco.editor.layout();
            debugLog('[MODAL] Monaco layout successful (first attempt)');
          } catch (e) {
            debugError('[MODAL] Monaco layout failed:', e);
            setTimeout(() => {
              try {
                state.monaco.editor.layout();
                debugLog('[MODAL] Monaco layout successful (second attempt)');
              } catch (e2) {
                debugError('[MODAL] Monaco layout failed twice:', e2);
              }
            }, 200);
          }
        } else {
          debugLog('[MODAL] Container not ready, waiting...');
          setTimeout(() => {
            if (state.monaco.editor) {
              try {
                state.monaco.editor.layout();
                debugLog('[MODAL] Monaco layout successful (delayed attempt)');
              } catch (e) {
                debugError('[MODAL] Monaco layout failed (delayed):', e);
              }
            }
          }, 200);
        }
      }, 50);
    }
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('is-active');

  // Clean up columns modal sortable when closing columns modal
  if (id === 'modal-columns') {
    const columnsList = document.getElementById('columnsList');
    if (columnsList && columnsList._sortable) {
      try {
        columnsList._sortable.destroy();
        columnsList._sortable = null;
        debugLog('[CLEANUP] Columns modal sortable destroyed');
      } catch (e) {
        debugError('[CLEANUP] Error destroying columns sortable:', e);
      }
    }
  }

  // Clean up live server polling when closing Monaco modal
  if (id === 'modal-monaco' || id === 'monaco') {
    stopLiveServerPolling();
  }

  // Clean up task detail interval when closing task detail modal
  if (id === 'modal-task-detail') {
    if (state.taskDetail.updateInterval) {
      clearInterval(state.taskDetail.updateInterval);
      state.taskDetail.updateInterval = null;
    }
    state.taskDetail.taskId = null;
    state.taskDetail.task = null;
    state.taskDetail.activeTab = 'details';

    // Close WebSocket connection
    if (state.xterm.ws) {
      state.xterm.ws.close();
      state.xterm.ws = null;
    }
    state.xterm.isConnected = false;
    state.xterm.taskId = null;

    // Clear inactivity timer
    clearTerminalInactivityTimer();

    // Dispose xterm terminal to free memory
    if (state.xterm.terminal) {
      state.xterm.terminal.dispose();
      state.xterm.terminal = null;
    }

    // Remove resize listener to free memory
    if (state.xterm.resizeHandler) {
      window.removeEventListener('resize', state.xterm.resizeHandler);
      state.xterm.resizeHandler = null;
    }
    if (state.xterm.fitAddon) {
      state.xterm.fitAddon = null;
    }

    // Clear the terminal container HTML
    const container = document.getElementById('terminal-container');
    if (container) {
      container.innerHTML = '';
    }
  }

  // Clean up Monaco when closing Monaco modal to free memory
  if (id === 'modal-monaco') {
    if (state.monaco.editor) {
      try {
        state.monaco.editor.dispose();
      } catch (e) {
        console.error('[MONACO] Error disposing editor:', e);
      }
      state.monaco.editor = null;
    }
    // Clear Monaco container HTML to ensure clean state for next open
    const container = document.getElementById('monaco-container');
    if (container) {
      container.innerHTML = '';
      // Reset any retry counters
      delete container._initRetries;
      delete container._monacoRetries;
    }
    // Clear Monaco state (keep library loaded, just reset session data)
    state.monaco.currentFile = null;
    state.monaco.files = [];
    state.monaco.fileTree = {};
    state.monaco.expandedFolders.clear();
    // NOTE: Keep state.monaco.loaded = true and loader script in DOM
    // Monaco library should remain loaded for reuse - only editor instance is disposed
    // Removing loader script or resetting loaded causes _amdLoaderGlobal conflicts
  }
}

// Close all open modals
function closeAllModals() {
  document.querySelectorAll('.modal.is-active').forEach(modal => {
    modal.classList.remove('is-active');
  });
}

// Board operations
async function loadBoards() {
  try {
    state.boards = await API.getBoards();
    renderBoardSelector();

    // Try to load active board from storage
    if (!state.currentBoard && state.boards.length > 0) {
      try {
        const { activeBoard } = await API.getActiveBoard();
        // Verify the active board still exists
        const boardExists = state.boards.find(b => b.id === activeBoard);
        if (boardExists) {
          await selectBoard(activeBoard);
        } else {
          // Fallback to first board if active board doesn't exist
          await selectBoard(state.boards[0].id);
        }
      } catch (err) {
        debugError('Failed to load active board:', err);
        // Fallback to first board
        await selectBoard(state.boards[0].id);
      }
    }
  } catch (err) {
    debugError('Failed to load boards:', err);
  }
}

function renderBoardSelector() {
  const sel = document.getElementById('boardSelector');
  if (!sel) return;
  sel.innerHTML = '<option value="">Select a board...</option>' +
    state.boards.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  if (state.currentBoard) sel.value = state.currentBoard.id;
}

async function selectBoard(boardId) {
  if (!boardId) {
    state.currentBoard = null;
    renderBoardView();
    return;
  }
  try {
    // Clean up previous board resources
    if (state.currentBoard) {
      // Clear sortable instances from previous board
      const columns = state.currentBoard?.columns || [];
      columns.forEach(col => {
        const el = document.getElementById(col.id);
        if (el && el._sortable) {
          el._sortable.destroy();
          el._sortable = null;
        }
      });
    }

    const all = await API.getBoards();
    // Update state.boards with fresh data
    state.boards = all;
    // Memory optimization: Clear previous board data to free memory
    if (state.currentBoard && state.currentBoard.id !== boardId) {
      state.currentBoard.projects?.forEach(proj => {
        proj.tasks = []; // Clear task arrays to free memory
      });
    }
    // Clean up stale DOM cache entries
    domCache.prune();
    state.currentBoard = all.find(b => b.id === boardId);

    // Track board history for Win+Alt+B shortcut (keep only last 2 unique boards)
    if (boardHistory.length === 0 || boardHistory[boardHistory.length - 1] !== boardId) {
      boardHistory.push(boardId);
      if (boardHistory.length > 2) {
        boardHistory.shift(); // Keep only last 2
      }
    }

    // Clear notified waiting tasks when switching boards to ensure fresh notifications
    notifiedWaitingTasks.clear();
    waitingTaskJitterState.clear();

    renderBoardSelector();
    renderBoardView();
    // Save active board to storage
    API.setActiveBoard(boardId).catch(err => debugError('Failed to save active board:', err));
    // Poll immediately to check for waiting sessions on the new board
    setTimeout(() => pollSessionStatuses(), 100);
    // Wait for DOM to update before initializing drag drop
    requestAnimationFrame(() => initDragDrop());
  } catch (err) {
    debugError('Failed to select board:', err);
  }
}

async function createBoard() {
  const input = document.getElementById('newBoardName');
  const name = input?.value?.trim();
  if (!name) {
    showToast('Please enter a board name', 'warning');
    return;
  }
  try {
    const board = await API.createBoard(name, '');
    state.boards.push(board);
    if (input) input.value = '';
    closeModal('modal-board');
    await selectBoard(board.id);
    showToast('Board created!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// Edit board - open modal
window.openEditBoardModal = function () {
  if (!state.currentBoard) {
    showToast('No board selected', 'warning');
    return;
  }

  document.getElementById('editBoardId').value = state.currentBoard.id;
  document.getElementById('editBoardName').value = state.currentBoard.name;

  // Populate board selector for transfer
  const transferSelect = document.getElementById('transferBoardSelect');
  transferSelect.innerHTML = '<option value="">SELECT BOARD...</option>' +
    state.boards
      .filter(b => b.id !== state.currentBoard.id)
      .map(b => `<option value="${b.id}">${b.name}</option>`)
      .join('');

  // Render tasks for individual transfer
  renderBoardTasksList();

  openModal('modal-edit-board');
};

// Render tasks list for transfer
function renderBoardTasksList() {
  const container = document.getElementById('boardTasksList');
  if (!container || !state.currentBoard) return;

  const allTasks = [];
  state.currentBoard.projects?.forEach(proj => {
    proj.tasks.forEach(task => {
      allTasks.push({ ...task, projectName: proj.name, projectId: proj.id });
    });
  });

  if (allTasks.length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">NO TASKS IN THIS BOARD</p>';
    return;
  }

  container.innerHTML = allTasks.map(task => `
    <div class="mb-2" style="display: flex; align-items: center; gap: 0.5rem;">
      <span style="flex: 1; font-size: 0.875rem;">${task.title} <span class="text-muted">(${task.projectName})</span></span>
      <select class="select is-small" style="width: auto;" onchange="transferTask('${task.id}', '${task.projectId}', this.value)">
        <option value="">KEEP</option>
        ${state.boards.filter(b => b.id !== state.currentBoard.id).map(b =>
    `<option value="${b.id}">${b.name}</option>`
  ).join('')}
      </select>
    </div>
  `).join('');
}

// Transfer single task to another board
window.transferTask = async function (taskId, fromProjectId, toBoardId) {
  if (!toBoardId) return;

  if (!confirm('Transfer this task to another board?')) {
    // Reset select
    event.target.value = '';
    return;
  }

  try {
    // First, we need to find or create a project in the target board
    const targetBoard = await API.getBoard(toBoardId);
    const fromProject = state.currentBoard.projects.find(p => p.id === fromProjectId);
    const task = fromProject.tasks.find(t => t.id === taskId);

    // Find or create project with same path in target board
    let targetProject = targetBoard.projects.find(p => p.path === fromProject.path);
    if (!targetProject) {
      targetProject = await API.createProject(toBoardId, fromProject.name, fromProject.path);
    }

    // Transfer the task
    await API.createTask(toBoardId, targetProject.id, task.title, task.description || '', task.status);
    await API.deleteTask(state.currentBoard.id, fromProjectId, taskId);

    showToast('Task transferred!', 'success');
    await selectBoard(state.currentBoard.id);
    renderBoardTasksList();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Save board edits
window.saveBoardEdit = async function () {
  const boardId = document.getElementById('editBoardId').value;
  const newName = document.getElementById('editBoardName').value.trim();
  const transferToBoardId = document.getElementById('transferBoardSelect').value;

  if (!newName) {
    showToast('Board name is required', 'warning');
    return;
  }

  try {
    // Update board name
    await API.updateBoard(boardId, newName);

    // Transfer all tasks if a board is selected
    if (transferToBoardId) {
      if (!confirm(`Transfer all tasks from "${newName}" to the selected board? This will move ALL tasks.`)) {
        return;
      }

      const allProjects = [...(state.currentBoard.projects || [])];
      for (const project of allProjects) {
        const allTasks = [...(project.tasks || [])];
        for (const task of allTasks) {
          await transferTask(task.id, project.id, transferToBoardId);
        }
      }
      showToast('Board updated and tasks transferred!', 'success');
    } else {
      showToast('Board updated!', 'success');
    }

    closeModal('modal-edit-board');
    await loadBoards();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Delete current board
window.deleteCurrentBoard = async function () {
  const boardId = document.getElementById('editBoardId').value;
  const boardName = document.getElementById('editBoardName').value.trim();

  if (!boardId) {
    showToast('No board selected', 'warning');
    return;
  }

  // Confirm deletion with warning
  const confirmed = confirm(
    `⚠️ WARNING: This will PERMANENTLY DELETE "${boardName}" and ALL its tasks!\n\n` +
    `This action CANNOT be undone.\n\n` +
    `Are you absolutely sure you want to delete this board?`
  );

  if (!confirmed) return;

  // Second confirmation for safety
  const doubleConfirmed = confirm(
    `This is your last chance to cancel.\n\n` +
    `Type "OK" to confirm deletion of "${boardName}"`
  );

  if (!doubleConfirmed) return;

  try {
    await API.deleteBoard(boardId);
    showToast('Board deleted successfully!', 'success');

    // Close modal and reload boards
    closeModal('modal-edit-board');
    await loadBoards();

    // Select first available board if any exist
    if (state.boards.length > 0) {
      await selectBoard(state.boards[0].id);
    } else {
      state.currentBoard = null;
      renderBoardView();
    }
  } catch (err) {
    showToast('Failed to delete board: ' + err.toString(), 'danger');
  }
};

// Render the board view
function renderBoardView() {
  const container = document.getElementById('boardView');
  if (!container) return;

  // Clear existing content to free memory
  container.innerHTML = '';

  if (!state.currentBoard) {
    container.innerHTML = '<div class="section"><div class="content has-text-centered"><p class="text-muted">Select or create a board to get started</p></div></div>';
    return;
  }

  // Handle Terminal View mode
  if (state.viewMode === 'terminal') {
    container.innerHTML = renderTerminalView();
    // Clean up any existing terminal resources first
    cleanupTerminalView();
    // Initialize all terminals after DOM is ready
    requestAnimationFrame(async () => {
      await initializeTerminalView();
      // Update performance display after initialization
      updatePerformanceDisplay();
    });
    return;
  }

  // Existing Card View mode logic continues below...

  // Calculate stats for each column
  const columnStats = {};
  let totalTasks = 0;
  let sessionsCount = 0;

  // Initialize column stats
  (state.currentBoard.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ]).forEach(col => {
    columnStats[col.id] = 0;
  });

  // Count tasks per column
  state.currentBoard.projects?.forEach(proj => {
    proj.tasks.forEach(task => {
      totalTasks++;
      if (columnStats.hasOwnProperty(task.status)) {
        columnStats[task.status]++;
      }
      if (task.sessionRunning) sessionsCount++;
    });
  });

  const columns = state.currentBoard.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ];

  // Generate column stats HTML
  const columnStatsHtml = columns.map(col => `
    <div class="tags has-addons ml-2">
      <span class="tag is-dark">${col.name}</span>
      <span class="tag is-info">${columnStats[col.id] || 0}</span>
    </div>
  `).join('');

  container.innerHTML = `
    <!-- Toolbar -->
    <div class="level mb-4">
      <div class="level-left">
        <div class="level-item">
          <div class="tags has-addons">
            <span class="tag is-dark">Tasks</span>
            <span class="tag is-info">${totalTasks}</span>
          </div>
          ${columnStatsHtml}
          ${sessionsCount > 0 ? `<div class="tags has-addons ml-2"><span class="tag is-dark">Sessions</span><span class="tag is-accent">${sessionsCount}</span></div>` : ''}
        </div>
      </div>
      <div class="level-right">
        <button id="toggleBulkMode" class="button is-small ${state.bulk.enabled ? 'is-info' : ''}" title="Toggle Bulk Selection">
          <span class="icon"><i class="bx ${state.bulk.enabled ? 'bx-check-square' : 'bx-checkbox'}"></i></span>
        </button>
        <button id="openTaskModal" class="button is-small is-accent" onclick="openAddTaskModal()">
          <span class="button-icon-text">
            <i class="bx bx-plus"></i>
            <span>ADD TASK</span>
          </span>
        </button>
      </div>
    </div>

    <!-- Bulk Actions Bar -->
    ${state.bulk.enabled && state.bulk.selectedTaskIds.size > 0 ? `
    <div class="level mb-3" style="background: var(--neo-yellow); padding: 0.75rem; border-radius: 6px; border: var(--border-width) solid var(--border-black);">
      <div class="level-left">
        <span class="tag is-dark">${state.bulk.selectedTaskIds.size} selected</span>
      </div>
      <div class="level-right">
        <div class="buttons">
          <button class="button is-small" onclick="bulkMoveToStatus()">Move to Column</button>
          <button class="button is-small" onclick="bulkArchive()">Archive</button>
          <button class="button is-small is-danger" onclick="bulkDelete()">Delete</button>
        </div>
      </div>
    </div>
    ` : ''}

    <div class="columns">
      ${columns.map((col, index) => renderColumn(col.id, col.name, col.color, columns.length, index)).join('')}
    </div>
  `;

  // Attach event listeners to buttons
  attachTaskButtonListeners();

  // Attach bulk mode toggle event listener
  const bulkToggle = document.getElementById('toggleBulkMode');
  if (bulkToggle) {
    bulkToggle.addEventListener('click', toggleBulkMode);
  }
}

function renderColumn(status, title, color, totalColumns, index) {
  const tasks = getTasksByStatus(status);
  const count = tasks.length;

  // Calculate column width based on total columns
  // Bulma has 12 column grid, so we divide 12 by total columns
  // For 5 columns, use custom is-2.5 class (20.83% width)
  const columnWidth = totalColumns === 5 ? '2.5' : Math.floor(12 / totalColumns);

  // VIRTUAL SCROLLING: Only render visible tasks if there are many
  // This reduces DOM nodes significantly for large boards
  const VISIBLE_THRESHOLD = 50; // Show all if less than 50 tasks
  const RENDERED_TASKS = tasks.length > VISIBLE_THRESHOLD
    ? tasks.slice(0, VISIBLE_THRESHOLD)  // Only render first 50
    : tasks;  // Render all if small board

  const hasMore = tasks.length > VISIBLE_THRESHOLD;
  const remainingCount = tasks.length - VISIBLE_THRESHOLD;

  const columnHtml = `
    <div class="column is-${columnWidth}">
      <div class="card">
        <div class="column-header" style="background: ${color};">
          <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
            <span>${title}</span>
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span class="count">${count}</span>
            </div>
          </div>
        </div>
        <div class="card-content p-2" id="${status}"
             data-column-status="${status}"
             data-total-tasks="${tasks.length}"
             style="min-height: 200px; max-height: calc(100vh - 280px); overflow-y: auto;"
             onscroll="handleColumnScroll(event)">
          ${RENDERED_TASKS.map(task => renderTaskCard(task)).join('')}
          ${hasMore ? `
            <div class="virtual-scroll-load-more" style="text-align: center; padding: 1rem;">
              <button class="button is-small is-light" onclick="loadMoreTasks('${status}')">
                Load ${Math.min(50, remainingCount)} more tasks (${remainingCount} remaining)
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    </div>
  `;

  debugLog(`[DEBUG] Column ${index} (${title}): class="column is-${columnWidth}", HTML length: ${columnHtml.length}`);
  return columnHtml;
}

// Load more tasks for virtual scrolling
window.loadMoreTasks = function(status) {
  const columnEl = document.querySelector(`[data-column-status="${status}"]`);
  if (!columnEl) return;

  const totalTasks = parseInt(columnEl.dataset.totalTasks || 0);
  const currentlyRendered = columnEl.querySelectorAll('.task-card').length;

  const tasks = getTasksByStatus(status);
  const tasksToRender = tasks.slice(currentlyRendered, currentlyRendered + 50);

  // Find the load more button
  const loadMoreBtn = columnEl.querySelector('.virtual-scroll-load-more');

  // Insert new tasks before the load more button
  tasksToRender.forEach(task => {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = renderTaskCard(task);
    const newTaskCard = tempDiv.firstElementChild;
    columnEl.insertBefore(newTaskCard, loadMoreBtn);
  });

  // Update or remove the load more button
  const remainingCount = totalTasks - columnEl.querySelectorAll('.task-card').length;
  if (remainingCount <= 0) {
    loadMoreBtn?.remove();
  } else if (loadMoreBtn) {
    loadMoreBtn.querySelector('button').textContent =
      `Load ${Math.min(50, remainingCount)} more tasks (${remainingCount} remaining)`;
  }

  // Re-initialize drag and drop for the column
  initSortableForColumn(status);
};

// Handle scroll events for auto-loading (optional - could be implemented later)
window.handleColumnScroll = function(event) {
  const column = event.currentTarget;
  const scrollTop = column.scrollTop;
  const scrollHeight = column.scrollHeight;
  const clientHeight = column.clientHeight;

  // If scrolled near bottom, could auto-load more (disabled for now)
  if (scrollTop + clientHeight >= scrollHeight - 50) {
    // Auto-load could be implemented here
    // For now, let users click the button explicitly
  }
};

// Helper function to strip HTML tags and truncate text safely (memory-efficient)
function stripHtmlAndTruncate(html, maxLength) {
  if (!html) return '';

  // Use DOMParser - no need to append to DOM, more memory-efficient
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const text = doc.body.textContent || doc.body.innerText || '';

  // Truncate if needed
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength) + '...';
}

// ============================================
// TERMINAL VIEW MODE
// ============================================

// Toggle between Card View and Terminal View
window.toggleViewMode = function() {
  state.viewMode = state.viewMode === 'card' ? 'terminal' : 'card';
  const btn = document.getElementById('viewToggle');
  if (state.viewMode === 'card') {
    btn.innerHTML = '<span class="icon"><i class="bx bx-terminal"></i></span><span>Terminal View</span>';
    btn.title = 'Switch to Terminal View';
  } else {
    btn.innerHTML = '<span class="icon"><i class="bx bx-grid-alt"></i></span><span>Card View</span>';
    btn.title = 'Switch to Card View';
  }

  // Save view mode preference to localStorage
  try {
    localStorage.setItem('truthboard-viewmode', state.viewMode);
    debugLog(`Saved view mode: ${state.viewMode}`);
  } catch (err) {
    debugError('Failed to save view mode preference:', err);
  }

  renderBoardView();
};

// Render Terminal View - displays terminal panels for each project
function renderTerminalView() {
  const board = state.currentBoard;
  if (!board) return '<p>No board selected</p>';

  // Get unique projects from all tasks
  const projectMap = new Map();
  board.projects?.forEach(project => {
    if (project.tasks && project.tasks.length > 0 && !projectMap.has(project.id)) {
      projectMap.set(project.id, {
        id: project.id,
        name: project.name,
        path: project.path,
        tasks: project.tasks
      });
    }
  });

  const projects = Array.from(projectMap.values());

  if (projects.length === 0) {
    return `
      <div class="terminal-view">
        <div class="content has-text-centered" style="padding: 4rem 0;">
          <span class="icon" style="font-size: 3rem;">
            <i class="bx bx-terminal"></i>
          </span>
          <p class="text-muted mt-4">NO PROJECTS WITH TASKS YET.</p>
        </div>
      </div>
    `;
  }

  return `
    <div class="terminal-view">
      <div class="terminal-grid">
        ${projects.map(project => renderTerminalPanel(project)).join('')}
      </div>
    </div>
  `;
}

// Render a single terminal panel for a project
function renderTerminalPanel(project) {
  // Find first task with running session for this project
  const runningTask = project.tasks.find(t => t.sessionRunning);
  const sessionId = runningTask?.id || `proj-${project.id}`;

  return `
    <div class="terminal-panel" data-project-id="${project.id}" data-project-path="${project.path}">
      <div class="terminal-header">
        <span class="project-name" style="background: var(--neo-blue); color: white;">${escapeHtml(project.name)}</span>
        <div class="terminal-actions">
          <button class="button is-small is-neobrutalism" onclick="addNewTerminalSession('${project.id}', '${escapeHtml(project.path)}')">
            <span class="icon"><i class="bx bx-plus"></i></span>
            <span>New Session</span>
          </button>
          <button class="button is-small is-success is-neobrutalism" onclick="startPrimaryTerminalSession('${project.id}', '${escapeHtml(project.path)}', '${sessionId}')">
            <span class="icon"><i class="bx bx-play"></i></span>
            <span>Start</span>
          </button>
          <button class="button is-small is-neobrutalism" onclick="openProjectMonaco('${project.id}', '${escapeHtml(project.path)}')">
            <span class="icon"><i class="bx bx-code"></i></span>
            <span>Monaco</span>
          </button>
        </div>
      </div>
      <div class="terminal-body" id="terminal-body-${project.id}">
        <!-- Primary terminal (task session) -->
        <div class="terminal-instance" data-session-id="${sessionId}">
          <div class="terminal-container-placeholder" id="terminal-${sessionId}" data-session-id="${sessionId}" data-project-id="${project.id}">
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #888; padding: 2rem;">
              <i class="bx bx-terminal" style="font-size: 3rem; margin-bottom: 1rem; opacity: 0.5;"></i>
              <p>Click "Start" to activate terminal</p>
              <p style="font-size: 0.8rem; margin-top: 0.5rem;">Or switch to this view to auto-activate</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderTaskCard(task) {
  const statusColor = task.status === 'done' ? 'text-success' : task.status === 'inprogress' ? 'text-warning' : 'text-info';
  const isSelected = state.bulk.selectedTaskIds.has(task.id);
  const isBulkMode = state.bulk.enabled;

  // Generate a consistent color from project name
  const getProjectColor = (name) => {
    const colors = ['#e74c3c', '#3498db', '#2ecc71', '#9b59b6', '#f39c12', '#1abc9c', '#e67e22', '#34495e'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };
  const projectColor = getProjectColor(task.projectName || '');

  return `
    <div class="task-card ${isSelected ? 'selected' : ''}" data-task-id="${task.id}">
      <div class="card-content" onclick="handleTaskCardClick(event, '${task.id}')">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
          ${isBulkMode ? `
          <div class="bulk-checkbox" onclick="event.stopPropagation(); toggleTaskSelection('${task.id}')">
            <span class="icon ${isSelected ? 'has-text-info' : ''}">
              <i class="bx ${isSelected ? 'bx-checkbox-checked' : 'bx-checkbox'}"></i>
            </span>
          </div>
          ` : ''}
          <p class="title is-6 ${statusColor} mb-1" style="margin-bottom: 0.25rem; flex: 1;">${task.title}</p>
          ${task.priority ? `
            <span class="priority-tag" style="display: inline-block; padding: 0.125rem 0.5rem; border-radius: 4px; font-size: 0.7rem; font-weight: 700; text-transform: uppercase; background: #f5f5f5; color: #666;">${task.priority}</span>
          ` : ''}
        </div>
        ${task.description ? `<p class="text-secondary is-size-7 mb-2" style="margin-bottom: 0.5rem; margin-top: 0.5rem;">${stripHtmlAndTruncate(task.description, 100)}</p>` : ''}
        <p class="subtitle is-7" style="margin-bottom: 0.25rem; display: inline-block; padding: 0.125rem 0.5rem; border-radius: 4px; background: ${projectColor}; color: white;">${task.projectName}</p>
        ${task.sessionRunning ? '<span class="status-tag running clickable-status" onclick="event.stopPropagation(); openTaskTerminalLogs(\'' + task.id + '\')"><i class="bx bx-loader-alt bx-spin" style="margin-right: 4px;"></i>Session Running</span>' : ''}
      </div>
      <footer class="card-footer">
        <div class="task-actions-container">
          <div class="task-actions-main">
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'start')" title="Start">
              <i class="bx bx-play"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'stop')" title="Stop">
              <i class="bx bx-stop"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'terminal')" title="Terminal">
              <i class="bx bx-terminal"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'edit')" title="Edit Code">
              <i class="bx bx-edit"></i>
            </button>
          </div>
          <div class="task-actions-secondary-wrapper">
            <button class="task-action-chevron" title="More actions">
              <i class="bx bx-chevron-right"></i>
            </button>
            <div class="task-actions-secondary">
              <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'vscode')" title="VS Code">
                <i class="bx bx-code-alt"></i>
              </button>
              <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'editTask')" title="Edit Task">
                <i class="bx bx-pencil"></i>
              </button>
              <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'duplicate')" title="Duplicate">
                <i class="bx bx-copy"></i>
              </button>
              <button class="task-action-btn task-action-btn-danger" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'delete')" title="Delete">
                <i class="bx bx-trash"></i>
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  `;
}

function getTasksByStatus(status) {
  const tasks = [];
  state.currentBoard?.projects?.forEach(proj => {
    proj.tasks.filter(t => {
      // Status filter
      const statusMatch = status === 'all' || t.status === status;

      // Search query filter
      const searchMatch = !state.search.query ||
        t.title.toLowerCase().includes(state.search.query) ||
        (t.description && t.description.toLowerCase().includes(state.search.query));

      // Project filter
      const projectMatch = state.search.project === 'all' || proj.id === state.search.project;

      return statusMatch && searchMatch && projectMatch;
    }).forEach(task => {
      tasks.push({ ...task, projectName: proj.name, projectPath: proj.path, projectId: proj.id });
    });
  });

  // Sort tasks by order field (if available) then by created_at
  tasks.sort((a, b) => {
    const aOrder = a.order ?? 0;
    const bOrder = b.order ?? 0;
    if (aOrder !== bOrder) {
      return aOrder - bOrder;
    }
    // If order is the same, sort by created_at
    return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
  });

  return tasks;
}

function findTask(taskId) {
  let found = null;
  state.currentBoard?.projects?.forEach(proj => {
    const t = proj.tasks.find(x => x.id === taskId);
    if (t) found = { ...t, projectPath: proj.path, projectName: proj.name, projectId: proj.id };
  });
  return found;
}

function findProjectByTask(taskId) {
  return state.currentBoard?.projects?.find(proj =>
    proj.tasks.some(t => t.id === taskId)
  );
}

// Global handler for task actions
window.handleTaskAction = async function (taskId, action) {
  try {
    switch (action) {
      case 'start': {
        const task = findTask(taskId);
        if (!task) return;
        const aiConfig = task.aiAgent || defaultAIConfig;

        // Build task attachments - include both file/folder attachments from the task
        const taskAttachments = task.attachments || [];

        // Optimistic UI update - immediately show session running
        task.sessionRunning = true;
        renderBoardView();

        // Check if task is in 'todo' status and move to 'inprogress'
        let needsStatusUpdate = false;
        if (task.status === 'todo') {
          needsStatusUpdate = true;
        }

        await API.startSession(taskId, task.projectPath, aiConfig, task.title, task.description || '', taskAttachments, task.subtasks || []);

        // Move task to inprogress if it was in todo
        if (needsStatusUpdate) {
          const proj = findProjectByTask(taskId);
          const inprogressColumn = state.currentBoard.columns.find(c => c.id === 'inprogress');
          if (inprogressColumn && proj) {
            await API.moveTask(state.currentBoard.id, taskId, inprogressColumn.id, proj.id);
            task.status = inprogressColumn.id;
            showToast('Session started and task moved to In Progress!', 'success');
          } else {
            showToast('Session started!', 'success');
          }
        } else {
          showToast('Session started!', 'success');
        }

        // Wait for server to update session status, then reload
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Auto-connect terminal if we're in the task detail modal with logs tab active
        if (state.taskDetail.taskId === taskId && state.taskDetail.activeTab === 'logs') {
          // Wait for session to initialize, then connect
          await new Promise(resolve => setTimeout(resolve, 3000));
          try {
            // Clear container first to remove "SESSION NOT RUNNING" message
            const container = document.getElementById('terminal-container');
            if (container) container.innerHTML = '';
            await loadXTermAndLogs();
            showToast('Terminal connected!', 'success');
          } catch (err) {
            debugError('Failed to auto-connect terminal:', err);
          }
        }
        break;
      }
      case 'stop':
        const stopTask = findTask(taskId);
        // Optimistic UI update - immediately hide session running
        if (stopTask) {
          stopTask.sessionRunning = false;
          renderBoardView();
        }
        await API.stopSession(taskId);
        showToast('Session stopped!', 'success');
        // Wait for server to update session status, then reload
        await new Promise(resolve => setTimeout(resolve, 500));
        break;
      case 'terminal': {
        const task = findTask(taskId);
        if (!task) return;
        await API.openTerminal(taskId, task.projectPath);
        showToast('Terminal opened!', 'success');
        break;
      }
      case 'vscode': {
        const task = findTask(taskId);
        if (!task) return;
        await API.openVSCode(task.projectPath);
        showToast('VS Code opened!', 'success');
        break;
      }
      case 'edit':
        openMonaco(taskId);
        return; // Don't refresh
      case 'editTask':
        editTask(taskId);
        return; // Don't refresh
      case 'duplicate': {
        const task = findTask(taskId);
        if (!task) return;
        const proj = findProjectByTask(taskId);
        if (!proj) return;

        // Create a copy of the task with "- Copy" suffix
        const duplicatedTask = {
          title: task.title + ' (Copy)',
          description: task.description || '',
          aiAgent: { ...task.aiAgent },
          attachments: task.attachments ? [...task.attachments] : [],
          priority: task.priority || null
        };

        await API.createTask(state.currentBoard.id, proj.id, duplicatedTask.title, duplicatedTask.description, duplicatedTask.aiAgent, duplicatedTask.attachments, null, duplicatedTask.priority);
        showToast('Task duplicated!', 'success');
        break;
      }
      case 'delete':
        if (!confirm('Delete this task?')) return;
        console.log('[DELETE] Deleting task:', taskId);
        const proj = findProjectByTask(taskId);
        console.log('[DELETE] Project:', proj);
        const result = await API.deleteTask(state.currentBoard.id, proj.id, taskId);
        console.log('[DELETE] API result:', result);
        showToast('Task deleted!', 'success');
        break;
    }
    console.log('[DELETE] About to call selectBoard to refresh...');
    // Force bypass cache when reloading after delete
    const freshBoards = await API.request('/api/boards', { bypassCache: true });
    console.log('[DELETE] Fresh boards loaded:', freshBoards.length);
    await selectBoard(state.currentBoard.id);
    console.log('[DELETE] selectBoard completed');
  } catch (err) {
    console.error('[DELETE] Error:', err);
    showToast(err.toString(), 'danger');
  }
};

// Handle task card click - opens task detail modal or terminal logs if session is running
window.handleTaskCardClick = function (event, taskId) {
  // Don't process click if we were just dragging (Sortable.js adds this class)
  const card = event.target.closest('.task-card');
  if (card && card.classList.contains('is-dragging')) {
    card.classList.remove('is-dragging');
    return;
  }

  event.stopPropagation();
  const task = findTask(taskId);
  if (task?.sessionRunning) {
    openTaskTerminalLogs(taskId);
  } else {
    openTaskDetailModal(taskId);
  }
};

window.switchTaskDetailTab = switchTaskDetailTab;
window.refreshTaskLogs = refreshTaskLogs;
window.openTaskDetailModal = openTaskDetailModal;
window.openTaskTerminalLogs = openTaskTerminalLogs;

// Open task detail modal and switch to terminal logs tab
async function openTaskTerminalLogs(taskId) {
  openTaskDetailModal(taskId);
  // Wait a bit for the modal to open, then switch to logs tab
  await new Promise(resolve => setTimeout(resolve, 100));
  switchTaskDetailTab('logs');
}

// Export board to CSV
window.exportBoardToCSV = function() {
  if (!state.currentBoard) {
    showToast('No board selected', 'warning');
    return;
  }

  // Collect all tasks from the board
  const tasks = [];
  state.currentBoard.projects?.forEach(proj => {
    proj.tasks.forEach(task => {
      tasks.push({
        title: task.title || '',
        description: task.description || '',
        status: task.status || '',
        project: proj.name || '',
        projectPath: task.projectPath || '',
        priority: task.priority || '',
        createdAt: task.createdAt || '',
        attachments: task.attachments?.length || 0
      });
    });
  });

  if (tasks.length === 0) {
    showToast('No tasks to export', 'warning');
    return;
  }

  // Create CSV content
  const headers = ['Title', 'Description', 'Status', 'Project', 'Project Path', 'Priority', 'Created At', 'Attachments'];
  const csvRows = [headers.join(',')];

  tasks.forEach(task => {
    const row = [
      `"${(task.title || '').replace(/"/g, '""')}"`,
      `"${(task.description || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`,
      `"${task.status}"`,
      `"${task.project}"`,
      `"${task.projectPath}"`,
      `"${task.priority}"`,
      `"${task.createdAt}"`,
      `"${task.attachments}"`
    ];
    csvRows.push(row.join(','));
  });

  const csvContent = csvRows.join('\n');

  // Create blob and download
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${state.currentBoard.name.replace(/[^a-z0-9]/gi, '_')}_tasks_${Date.now()}.csv`);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  showToast(`Exported ${tasks.length} tasks to CSV!`, 'success');
};

// Project operations
function renderProjectsModal() {
  const container = document.getElementById('projectsList');
  if (!container || !state.currentBoard) return;

  if (state.currentBoard.projects?.length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">No projects yet. Add one below!</p>';
    return;
  }

  container.innerHTML = state.currentBoard.projects.map(proj => `
    <div class="box mb-3" style="background: var(--bg-card); border: 1px solid var(--border-color);">
      <div class="level">
        <div class="level-left">
          <div>
            <p class="title is-5 mb-1">${proj.name}</p>
            <p class="text-muted is-size-7">${proj.path}</p>
            <p class="text-muted is-size-7">${proj.tasks?.length || 0} tasks</p>
          </div>
        </div>
        <div class="level-right">
          <button class="button is-small is-info mr-1" onclick="handleProjectAction('${proj.id}', 'edit')">Edit</button>
          <button class="button is-small is-danger" onclick="handleProjectAction('${proj.id}', 'delete')">Delete</button>
        </div>
      </div>
    </div>
  `).join('');
}

window.handleProjectAction = async function (projectId, action) {
  if (action === 'edit') {
    const p = state.currentBoard.projects.find(x => x.id === projectId);
    if (!p) return;
    document.getElementById('projectEditId').value = projectId;
    document.getElementById('projectName').value = p.name;
    document.getElementById('projectPath').value = p.path;
    closeModal('modal-projects');
    openModal('modal-project');
    // Validate the existing path
    await validateProjectPath();
  } else if (action === 'delete') {
    if (!confirm('Delete this project and all its tasks?')) return;
    try {
      await API.deleteProject(state.currentBoard.id, projectId);
      await selectBoard(state.currentBoard.id);
      renderProjectsModal();
      showToast('Project deleted!', 'success');
    } catch (err) {
      showToast(err.toString(), 'danger');
    }
  }
};

async function saveProject() {
  const editId = document.getElementById('projectEditId')?.value || '';
  const name = document.getElementById('projectName')?.value || '';
  const path = document.getElementById('projectPath')?.value || '';

  if (!name || !path) {
    showToast('Please fill in all fields', 'warning');
    return;
  }

  try {
    if (editId) {
      await API.updateProject(state.currentBoard.id, editId, name, path);
      showToast('Project updated!', 'success');
    } else {
      await API.createProject(state.currentBoard.id, name, path);
      showToast('Project added!', 'success');
    }
    closeModal('modal-project');
    await selectBoard(state.currentBoard.id);
    renderProjectsModal();
    clearProjectForm();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

function clearProjectForm() {
  document.getElementById('projectEditId').value = '';
  document.getElementById('projectName').value = '';
  document.getElementById('projectPath').value = '';
  // Reset validation message
  const helpText = document.querySelector('#modal-project .control.has-icons-right .help');
  if (helpText) {
    helpText.textContent = 'Enter the full path to your project directory or click the icon to browse';
    helpText.style.color = '';
  }
}

// Column Management
let tempColumns = [];

window.openColumnsModal = async function () {
  if (!state.currentBoard) return;

  // Copy columns to temp array
  tempColumns = JSON.parse(JSON.stringify(state.currentBoard.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ]));

  renderColumnsList();
  openModal('modal-columns');
};

function renderColumnsList() {
  const container = document.getElementById('columnsList');
  if (!container) return;

  if (tempColumns.length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">No columns. Add one below!</p>';
    return;
  }

  container.innerHTML = tempColumns.map((col, index) => `
    <div class="box mb-2 p-3 column-item" style="background: white; border: 1px solid var(--border-black); cursor: move;" data-column-index="${index}">
      <div class="level">
        <div class="level-left">
          <span class="icon mr-2" style="cursor: grab; color: #666;">
            <i class="bx bx-drag-vertical"></i>
          </span>
          <div class="field" style="flex: 2;">
            <label class="label is-small">Display Name</label>
            <input class="input is-small column-name-input" value="${col.name}" placeholder="To Do" data-index="${index}">
          </div>
          <div class="field ml-2" style="flex: 1;">
            <label class="label is-small">Background Color</label>
            <input class="input is-small column-color-input" value="${col.color}" placeholder="antiquewhite" data-index="${index}">
          </div>
        </div>
        <div class="level-right">
          <button class="button is-small is-danger" onclick="removeColumn(${index})">
            <span class="icon"><i class="bx bx-trash"></i></span>
          </button>
        </div>
      </div>
      <div class="level mt-2">
        <div class="level-left">
          <span class="tag is-small" style="background: ${col.color};">${col.name}</span>
        </div>
      </div>
    </div>
  `).join('');

  // Helper function to generate ID from name
  function generateId(name) {
    return name.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 50) || 'column';
  }

  container.querySelectorAll('.column-name-input').forEach(input => {
    input.addEventListener('input', (e) => {
      const index = parseInt(e.target.dataset.index);
      tempColumns[index].name = e.target.value;
      // Auto-generate ID from name
      tempColumns[index].id = generateId(e.target.value);
      const tag = e.target.closest('.box').querySelector('.tag');
      if (tag) tag.textContent = e.target.value;
    });
  });

  container.querySelectorAll('.column-color-input').forEach(input => {
    input.addEventListener('input', (e) => {
      const index = parseInt(e.target.dataset.index);
      tempColumns[index].color = e.target.value;
      const box = e.target.closest('.box');
      const tag = box?.querySelector('.tag');
      if (tag) tag.style.background = e.target.value;
    });
  });

  // Initialize Sortable for column reordering
  if (typeof Sortable !== 'undefined') {
    // Destroy existing sortable instance if any
    if (container._sortable) {
      container._sortable.destroy();
    }
    container._sortable = Sortable.create(container, {
      animation: 150,
      handle: '.column-item',
      ghostClass: 'sortable-ghost',
      onEnd: function (evt) {
        // Reorder tempColumns array based on new DOM order
        const newOrder = [];
        container.querySelectorAll('.column-item').forEach(item => {
          const oldIndex = parseInt(item.dataset.columnIndex);
          newOrder.push(tempColumns[oldIndex]);
        });
        tempColumns = newOrder;
        // Re-render to update indices
        renderColumnsList();
      }
    });
  }
}

window.addColumn = function () {
  const newId = 'column-' + Date.now();
  tempColumns.push({
    id: newId,
    name: 'New Column',
    color: 'lightgray'
  });
  renderColumnsList();
};

window.removeColumn = function (index) {
  if (tempColumns.length <= 1) {
    showToast('You must have at least one column', 'warning');
    return;
  }
  tempColumns.splice(index, 1);
  renderColumnsList();
};

async function saveColumns() {
  try {
    // Validate columns
    const ids = new Set();
    for (const col of tempColumns) {
      if (!col.id || !col.name) {
        showToast('All columns must have an ID and name', 'warning');
        return;
      }
      if (ids.has(col.id)) {
        showToast(`Duplicate column ID: ${col.id}`, 'warning');
        return;
      }
      ids.add(col.id);
    }

    // Update the board and get the updated board data
    const updatedBoard = await API.updateBoard(state.currentBoard.id, state.currentBoard.name, state.currentBoard.description, tempColumns);

    // Fetch fresh boards data to ensure we have the latest state
    await selectBoard(state.currentBoard.id);

    closeModal('modal-columns');
    showToast('Columns saved!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// Auto-fill project name from path
window.autoFillProjectName = function () {
  const pathInput = document.getElementById('projectPath');
  const nameInput = document.getElementById('projectName');
  if (pathInput && nameInput && pathInput.value) {
    // Split by / and filter out empty parts (handles trailing slashes)
    const pathParts = pathInput.value.trim().split('/').filter(p => p.length > 0);
    if (pathParts.length > 0) {
      nameInput.value = pathParts[pathParts.length - 1];
    }
  }
};

// Browse project path - opens a native folder picker dialog
window.browseProjectPath = async function () {
  try {
    // Use server-side folder picker (zenity/kdialog)
    const result = await API.pickFolder();

    if (result.success && result.path) {
      document.getElementById('projectPath').value = result.path;
      // Auto-fill project name immediately
      autoFillProjectName();
      // Validate path
      await validateProjectPath();
    } else {
      showToast(result.error || 'Failed to select folder', 'danger');
    }
  } catch (err) {
    // Fallback to prompt if folder picker fails
    debugError('Folder picker error:', err);
    const path = prompt('Enter the full path to your project directory:', '/mnt/projects/');
    if (path) {
      document.getElementById('projectPath').value = path;
      // Auto-fill project name immediately
      autoFillProjectName();
      // Validate path
      await validateProjectPath();
    }
  }
};

// Live folder validation
let validationDebounce = null;
async function validateProjectPath() {
  const pathInput = document.getElementById('projectPath');
  const helpText = pathInput?.parentElement?.querySelector('.help');
  const pathValue = pathInput?.value?.trim();

  if (!pathValue || !pathInput) return;

  // Clear existing help text
  if (helpText) {
    helpText.textContent = 'Enter the full path to your project directory or click the icon to browse';
    helpText.style.color = '';
  }

  // Debounce validation
  if (validationDebounce) clearTimeout(validationDebounce);
  validationDebounce = setTimeout(async () => {
    try {
      const result = await API.validateFolder(pathValue);

      if (helpText) {
        if (result.exists && result.isDirectory) {
          // Path exists and is a directory - update to absolute path
          pathInput.value = result.absolutePath;
          helpText.innerHTML = `<span style="color: var(--neo-green);"><i class="bx bx-check"></i> Valid directory: ${result.absolutePath}</span>`;
          // Always auto-fill project name from path
          const nameInput = document.getElementById('projectName');
          if (nameInput) {
            const pathParts = result.absolutePath.split('/');
            nameInput.value = pathParts[pathParts.length - 1] || pathParts[pathParts.length - 2] || '';
          }
        } else if (result.exists && !result.isDirectory) {
          helpText.innerHTML = `<span style="color: var(--neo-red);"><i class="bx bx-x"></i> Path exists but is not a directory</span>`;
        } else {
          helpText.innerHTML = `<span style="color: var(--neo-orange);"><i class="bx bx-error"></i> Directory does not exist</span>`;
        }
      }
    } catch (err) {
      if (helpText) {
        helpText.innerHTML = `<span style="color: var(--neo-red);"><i class="bx bx-x"></i> Unable to validate path</span>`;
      }
    }
  }, 300);
}

// Task operations
function renderTaskForm() {
  const input = document.getElementById('taskProjectSelect');
  const datalist = document.getElementById('project-list');
  if (!input || !datalist || !state.currentBoard) return;

  // Clear placeholder
  input.placeholder = 'SELECT OR TYPE PROJECT NAME...';

  // Populate datalist with project names (using data-value for ID)
  datalist.innerHTML = state.currentBoard.projects.map(p =>
    `<option data-value="${p.id}" value="${p.name}">${p.name}</option>`
  ).join('');
}

function editTask(taskId) {
  const task = findTask(taskId);
  const proj = findProjectByTask(taskId);
  if (!task || !proj) return;

  // Close all open modals first
  closeAllModals();

  document.getElementById('taskEditId').value = taskId;
  renderTaskForm();
  document.getElementById('taskProjectSelect').value = proj.name;
  document.getElementById('taskTitle').value = task.title;

  // Update modal title to indicate we're editing
  const modalTitle = document.getElementById('taskModalTitle');
  if (modalTitle) {
    modalTitle.textContent = `${proj.name} - EDIT TASK`;
  }

  // Set Quill editor content if editor exists
  if (state.quill.editor) {
    // If description contains HTML, use it directly; otherwise treat as plain text
    const desc = task.description || '';
    if (desc.includes('<')) {
      state.quill.editor.root.innerHTML = imageOptimizer.processHtmlImages(desc);
    } else {
      state.quill.editor.setText(desc);
    }
  }

  const aiConfig = task.aiAgent || defaultAIConfig;
  // Set radio button based on shellOnly setting
  if (aiConfig.shellOnly) {
    document.getElementById('aiShellOnly').checked = true;
  } else {
    document.getElementById('aiAutoStart').checked = true;
  }
  document.getElementById('aiExecutor').value = aiConfig.executor;

  // Load task attachments
  state.taskAttachments = task.attachments ? [...task.attachments] : [];
  renderTaskAttachments();

  // Load priority
  document.getElementById('taskPriority').value = task.priority || '';

  // Load test cases
  state.taskTestCases = task.testCases ? [...task.testCases] : [];
  renderTestCasesForm();

  // Load subtasks
  state.taskSubtasks = task.subtasks ? [...task.subtasks] : [];
  renderSubtasksForm();

  openModal('modal-task');
}

// Task Detail Modal
function openTaskDetailModal(taskId) {
  const task = findTask(taskId);
  if (!task) return;

  const proj = findProjectByTask(taskId);
  if (!proj) return;

  state.taskDetail.taskId = taskId;
  state.taskDetail.task = { ...task, projectName: proj.name, projectPath: proj.path };

  // Update modal title with project name
  document.getElementById('taskDetailTitle').textContent = `${proj.name} - ${task.title}`;

  // Populate task details
  document.getElementById('taskDetailTitleText').textContent = task.title;
  document.getElementById('taskDetailProject').textContent = proj.name;
  document.getElementById('taskDetailDescription').innerHTML = task.description || 'No description provided.';

  // Status badge
  const statusColors = {
    'todo': 'is-info',
    'inprogress': 'is-warning',
    'test': 'is-primary',
    'done': 'is-success'
  };
  const statusLabels = {
    'todo': 'To Do',
    'inprogress': 'In Progress',
    'test': 'Testing',
    'done': 'Done'
  };
  const statusBadge = document.getElementById('taskDetailStatus');
  statusBadge.innerHTML = `<span class="tag ${statusColors[task.status] || 'is-info'}">${statusLabels[task.status] || task.status}</span>`;

  document.getElementById('taskDetailPath').textContent = proj.path;

  // Display priority
  const priorityEl = document.getElementById('taskDetailPriority');
  if (task.priority) {
    const priorityColors = {
      'low': 'is-info',
      'medium': 'is-warning',
      'high': 'is-danger',
      'urgent': 'is-danger'
    };
    const priorityLabels = {
      'low': 'Low',
      'medium': 'Medium',
      'high': 'High',
      'urgent': 'Urgent'
    };
    priorityEl.innerHTML = `<span class="tag ${priorityColors[task.priority] || ''}">${priorityLabels[task.priority] || task.priority}</span>`;
  } else {
    priorityEl.innerHTML = '<span class="text-muted">No priority</span>';
  }

  // Render attachments
  renderTaskDetailAttachments(task.attachments || []);

  // Reset to details tab
  switchTaskDetailTab('details');

  // Start 1-minute polling for task updates
  startTaskDetailPolling();

  openModal('modal-task-detail');
}

function switchTaskDetailTab(tabName) {
  state.taskDetail.activeTab = tabName;

  // Update tab buttons
  document.querySelectorAll('.task-detail-tab').forEach(tab => {
    tab.classList.remove('active');
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    }
  });

  // Show/hide content
  document.getElementById('task-detail-content-details').style.display = tabName === 'details' ? 'block' : 'none';
  document.getElementById('task-detail-content-logs').style.display = tabName === 'logs' ? 'block' : 'none';
  document.getElementById('task-detail-content-testcases').style.display = tabName === 'testcases' ? 'block' : 'none';
  document.getElementById('task-detail-content-subtasks').style.display = tabName === 'subtasks' ? 'block' : 'none';

  // Load xterm and logs when switching to logs tab
  if (tabName === 'logs' && state.taskDetail.taskId) {
    loadXTermAndLogs();
  }

  // Load test cases when switching to test cases tab
  if (tabName === 'testcases' && state.taskDetail.taskId) {
    renderTestCases();
  }

  // Load subtasks when switching to subtasks tab
  if (tabName === 'subtasks' && state.taskDetail.taskId) {
    renderSubtasks();
  }
}

// Test Cases Functions
function renderTestCases() {
  const task = state.taskDetail.task;
  const testCases = task.testCases || [];

  const testCasesList = document.getElementById('testCasesList');
  const btnRunTests = document.getElementById('btnRunTests');

  // Show/hide Run Tests button based on column and test cases
  const isInTestingColumn = task.status === 'test';
  const hasTestCases = testCases.length > 0;

  if (btnRunTests) {
    btnRunTests.style.display = (isInTestingColumn && hasTestCases) ? 'inline-flex' : 'none';
  }

  if (testCases.length === 0) {
    testCasesList.innerHTML = '<p class="help is-size-7 text-muted">No test cases defined. Edit this task to add test cases.</p>';
    return;
  }

  let html = '<div class="testcases-container">';
  testCases.forEach((tc, index) => {
    const statusClass = {
      'pending': 'is-warning',
      'passed': 'is-success',
      'failed': 'is-danger',
      'skipped': 'is-info'
    }[tc.status] || 'is-light';

    html += `
      <div class="testcase-card" data-testcase-index="${index}">
        <div class="testcase-header">
          <div class="testcase-title">
            <span class="icon"><i class="bx bx-test-tube"></i></span>
            <strong>${escapeHtml(tc.name)}</strong>
          </div>
          <span class="tag ${statusClass}">${tc.status || 'pending'}</span>
        </div>
        <div class="testcase-meta">
          <span class="tag is-light is-small">${tc.type || 'manual'}</span>
        </div>
        ${tc.description ? `<p class="testcase-description">${escapeHtml(tc.description)}</p>` : ''}
        ${tc.steps && tc.steps.length > 0 ? `
          <div class="testcase-steps">
            <p class="label is-small mb-1">Steps:</p>
            <ol>
              ${tc.steps.map((step, i) => `
                <li>
                  <span class="step-action">${escapeHtml(step.action)}</span>
                  ${step.expected ? `<br><span class="step-expected">Expected: ${escapeHtml(step.expected)}</span>` : ''}
                </li>
              `).join('')}
            </ol>
          </div>
        ` : ''}
        ${tc.command ? `
          <div class="testcase-command">
            <p class="label is-small mb-1">Command:</p>
            <code class="testcase-command-code">${escapeHtml(tc.command)}</code>
          </div>
        ` : ''}
        ${tc.lastResult ? `
          <div class="testcase-last-result">
            <p class="label is-small mb-1">Last Result:</p>
            <div class="testcase-result-${tc.lastResult.passed ? 'success' : 'failure'}">
              ${tc.lastResult.passed ?
                '<span class="icon"><i class="bx bx-check-circle"></i></span> Passed' :
                '<span class="icon"><i class="bx bx-x-circle"></i></span> Failed'}
              ${tc.lastResult.output ? `<pre class="testcase-output">${escapeHtml(tc.lastResult.output)}</pre>` : ''}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  });
  html += '</div>';

  testCasesList.innerHTML = html;
}

async function runTests() {
  const task = state.taskDetail.task;
  const testCases = task.testCases || [];

  if (testCases.length === 0) {
    showToast('No test cases to run.', 'warning');
    return;
  }

  const btnRunTests = document.getElementById('btnRunTests');
  const originalText = btnRunTests.innerHTML;
  btnRunTests.disabled = true;
  btnRunTests.innerHTML = '<span class="icon"><i class="bx bx-loader-alt bx-spin"></i></span><span>Running...</span>';

  try {
    // Check if session is running
    const status = await API.getSessionStatus(state.taskDetail.taskId);
    if (!status.running) {
      showToast('Session is not running. Start the session first.', 'warning');
      btnRunTests.disabled = false;
      btnRunTests.innerHTML = originalText;
      return;
    }

    const results = await API.runTests(state.taskDetail.taskId, testCases);

    // Update task with test results
    await API.updateTaskTestCases(state.currentBoard.id, task.projectId, state.taskDetail.taskId, results);

    // Update local state
    state.taskDetail.task.testCases = results;

    // Re-render test cases
    renderTestCases();

    // Show test results summary
    const passed = results.filter(r => r.lastResult?.passed).length;
    const failed = results.filter(r => r.lastResult && !r.lastResult.passed).length;
    showToast(`Tests completed: ${passed} passed, ${failed} failed`, failed > 0 ? 'warning' : 'success');

  } catch (err) {
    debugError('Failed to run tests:', err);
    showToast('Failed to run tests: ' + err.message, 'danger');
  } finally {
    btnRunTests.disabled = false;
    btnRunTests.innerHTML = originalText;
  }
}

// Initialize Run Tests button event listener
document.addEventListener('DOMContentLoaded', () => {
  const btnRunTests = document.getElementById('btnRunTests');
  if (btnRunTests) {
    btnRunTests.addEventListener('click', runTests);
  }
});

// Subtasks Functions
function renderSubtasks() {
  const task = state.taskDetail.task;
  const subtasks = task.subtasks || [];

  const subtasksList = document.getElementById('subtasksList');
  const subtasksCount = document.getElementById('subtasksCount');

  // Update count badge
  const completedCount = subtasks.filter(st => st.completed).length;
  if (subtasksCount) {
    subtasksCount.textContent = `${completedCount}/${subtasks.length} completed`;
  }

  if (subtasks.length === 0) {
    subtasksList.innerHTML = '<p class="help is-size-7 text-muted">No subtasks defined. Edit this task to add subtasks for sub-agent delegation.</p>';
    return;
  }

  let html = '<div class="subtasks-container">';
  subtasks.forEach((st, index) => {
    const completedClass = st.completed ? 'completed' : '';
    const checkedAttr = st.completed ? 'checked' : '';

    html += `
      <div class="subtask-item ${completedClass}" data-subtask-index="${index}">
        <div class="subtask-item-header">
          <input type="checkbox" class="subtask-item-checkbox" ${checkedAttr} onchange="toggleSubtaskCompletion('${task.id}', ${index}, this.checked)">
          <div class="subtask-item-title">${escapeHtml(st.title || 'Untitled Subtask')}</div>
        </div>
        ${st.description ? `<div class="subtask-item-description">${escapeHtml(st.description)}</div>` : ''}
      </div>
    `;
  });
  html += '</div>';

  subtasksList.innerHTML = html;
}

window.toggleSubtaskCompletion = async function(taskId, subtaskIndex, isCompleted) {
  try {
    const task = findTask(taskId);
    if (!task) return;

    const proj = findProjectByTask(taskId);
    if (!proj) return;

    // Update local state
    if (task.subtasks && task.subtasks[subtaskIndex]) {
      task.subtasks[subtaskIndex].completed = isCompleted;
    }

    // Update on server
    await API.updateTask(state.currentBoard.id, proj.id, taskId, task.title, task.description, task.status, task.aiAgent, null, task.priority, null, task.subtasks);

    // Re-render subtasks
    renderSubtasks();

    showToast('Subtask updated!', 'success');
  } catch (err) {
    debugError('Failed to update subtask:', err);
    showToast('Failed to update subtask: ' + err.message, 'danger');
  }
};

async function loadTaskLogs() {
  if (!state.taskDetail.taskId) return;

  try {
    const result = await API.getTaskLogs(state.taskDetail.taskId);
    const logsContainer = document.getElementById('taskDetailLogs');

    // Only update if the old text-based logs container exists
    if (logsContainer) {
      logsContainer.textContent = result.logs || 'No logs available.';
    }
    // If using xterm.js interactive terminal, logs are streamed via WebSocket
  } catch (err) {
    debugError('Failed to load logs:', err);
    const logsContainer = document.getElementById('taskDetailLogs');
    if (logsContainer) {
      logsContainer.textContent = 'Failed to load logs.';
    }
  }
}

async function refreshTaskLogs() {
  // First check if session is running
  try {
    const status = await API.getSessionStatus(state.taskDetail.taskId);
    if (!status.running) {
      showTerminalNotRunningMessage();
      showToast('Session is not running. Start the session first.', 'warning');
      return;
    }
  } catch (err) {
    debugError('Failed to check session status:', err);
  }

  // In interactive mode, just ensure terminal is connected
  if (state.xterm.terminal && state.xterm.isConnected) {
    // Terminal is already connected and streaming
    showToast('Terminal is live and streaming!', 'success');
  } else if (state.xterm.terminal && !state.xterm.isConnected) {
    // Reconnect if disconnected
    await connectInteractiveTerminal();
    showToast('Terminal reconnected!', 'success');
  } else {
    // Load terminal fresh
    await loadXTermAndLogs();
  }
}

// Load xterm.js on-demand as ES module
async function loadXTerm() {
  if (state.xterm.loaded || state.xterm.loading) return;

  state.xterm.loading = true;

  try {
    // Load xterm.js CSS
    const cssLink = document.createElement('link');
    cssLink.rel = 'stylesheet';
    cssLink.href = 'https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css';
    document.head.appendChild(cssLink);

    // Create a module script to load xterm.js as ES module
    const moduleScript = document.createElement('script');
    moduleScript.type = 'module';

    moduleScript.textContent = `
      import { Terminal } from 'https://esm.sh/xterm@5.3.0';
      import { FitAddon } from 'https://esm.sh/xterm-addon-fit@0.8.0?deps=xterm@5.3.0';

      // Expose to global scope for our app
      window.Terminal = Terminal;
      window.FitAddon = { FitAddon };

      // Dispatch custom event when loaded
      window.dispatchEvent(new CustomEvent('xterm-loaded'));
    `;

    document.head.appendChild(moduleScript);

    // Wait for the custom event
    await new Promise((resolve, reject) => {
      const handler = () => {
        window.removeEventListener('xterm-loaded', handler);
        resolve();
      };
      window.addEventListener('xterm-loaded', handler);

      // Timeout after 10 seconds
      setTimeout(() => {
        window.removeEventListener('xterm-loaded', handler);
        reject(new Error('Timeout loading xterm.js'));
      }, 10000);
    });

    state.xterm.loaded = true;
    state.xterm.loading = false;
    initXTerm();
  } catch (err) {
    state.xterm.loading = false;
    throw new Error(`Failed to load xterm.js: ${err.message}`);
  }
}

function initXTerm() {
  const container = document.getElementById('terminal-container');
  if (!container || state.xterm.terminal) return;

  // Clear container content (e.g., from "SESSION NOT RUNNING" message)
  container.innerHTML = '';

  // Get Terminal from global scope (loaded by ES module)
  const Terminal = window.Terminal;
  const FitAddon = window.FitAddon?.FitAddon;

  if (!Terminal) {
    console.error('Terminal not loaded');
    return;
  }

  // Create terminal instance
  state.xterm.terminal = new Terminal({
    cursorBlink: true,
    fontSize: 14,
    fontFamily: 'Cascadia Code, monospace, "Courier New"',
    scrollback: 10000,
    theme: {
      background: '#1e1e1e',
      foreground: '#d4d4d4',
      cursor: '#d4d4d4',
      selection: '#264f78',
      black: '#000000',
      red: '#cd3131',
      green: '#0dbc79',
      yellow: '#e5e510',
      blue: '#2472c8',
      magenta: '#bc3fbc',
      cyan: '#11a8cd',
      white: '#e5e5e5',
      brightBlack: '#666666',
      brightRed: '#f14c4c',
      brightGreen: '#23d18b',
      brightYellow: '#f5f543',
      brightBlue: '#3b8eea',
      brightMagenta: '#d670d6',
      brightCyan: '#29b8db',
      brightWhite: '#ffffff'
    },
    rows: 24,
    cols: 80,
    allowProposedApi: true
  });

  // Attach to container
  state.xterm.terminal.open(container);

  // Load fit addon if available
  try {
    if (FitAddon) {
      const fitAddon = new FitAddon();
      state.xterm.terminal.loadAddon(fitAddon);
      fitAddon.fit();
      // Store reference for later use
      state.xterm.fitAddon = fitAddon;
      // Fit on window resize - throttled for performance
      state.xterm.resizeHandler = throttle(() => {
        if (state.xterm.fitAddon) {
          state.xterm.fitAddon.fit();
        }
      }, 150); // Throttle to at most once every 150ms
      window.addEventListener('resize', state.xterm.resizeHandler);
    }
  } catch (e) {
    debugLog('Fit addon not available');
  }

  // Terminal ready - will be cleared when connecting
}

// Clear the terminal inactivity timer
function clearTerminalInactivityTimer() {
  if (state.xterm.inactivityTimer) {
    clearTimeout(state.xterm.inactivityTimer);
    state.xterm.inactivityTimer = null;
  }
  // Clear waiting flag
  state.xterm.isWaitingForInput = false;
  // Update session status badge immediately
  updateTaskDetailSessionStatus();
}

// Reset the inactivity timer - called when new terminal output arrives
function resetTerminalInactivityTimer() {
  // Clear existing timer
  clearTerminalInactivityTimer();

  // Set new timer for 2 seconds
  state.xterm.inactivityTimer = setTimeout(() => {
    // Only update if terminal is still connected
    if (state.xterm.isConnected) {
      state.xterm.isWaitingForInput = true;
      // Update session status badge immediately
      updateTaskDetailSessionStatus();
    }
  }, 2000);
}

async function loadXTermAndLogs() {
  // First check if session is running
  try {
    const status = await API.getSessionStatus(state.taskDetail.taskId);
    if (!status.running) {
      // Show message that session is not running
      showTerminalNotRunningMessage();
      return;
    }
  } catch (err) {
    debugError('Failed to check session status:', err);
  }

  // Load xterm.js if not loaded
  if (!state.xterm.loaded) {
    try {
      await loadXTerm();
    } catch (err) {
      debugError('Failed to load xterm.js:', err);
      showToast('Failed to load terminal', 'danger');
      return;
    }
  }

  // Create terminal if not exists
  if (!state.xterm.terminal) {
    initXTerm();
  }

  // Clear terminal and connect to interactive WebSocket
  if (state.xterm.terminal) {
    state.xterm.terminal.clear();
    state.xterm.terminal.reset();
    await connectInteractiveTerminal();
  }
}

// Show message when terminal session is not running
function showTerminalNotRunningMessage() {
  const container = document.getElementById('terminal-container');
  if (!container) return;

  // Clear any existing terminal
  if (state.xterm.terminal) {
    state.xterm.terminal.dispose();
    state.xterm.terminal = null;
  }

  // Remove resize listener
  if (state.xterm.resizeHandler) {
    window.removeEventListener('resize', state.xterm.resizeHandler);
    state.xterm.resizeHandler = null;
  }
  if (state.xterm.fitAddon) {
    state.xterm.fitAddon = null;
  }

  // Show a message instead
  container.innerHTML = `
    <div style="height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #888; padding: 2rem;">
      <i class="bx bx-terminal" style="font-size: 3rem; margin-bottom: 1rem;"></i>
      <p style="font-size: 1.1rem; font-weight: 600; margin-bottom: 0.5rem;">SESSION NOT RUNNING</p>
      <p style="font-size: 0.9rem; margin-bottom: 1.5rem;">Start the session to view the terminal logs</p>
      <button class="button is-success" onclick="handleTaskAction('${state.taskDetail.taskId}', 'start')">
        <span class="icon"><i class="bx bx-play"></i></span>
        <span>Start Session</span>
      </button>
    </div>
  `;
}

// Connect to interactive terminal via WebSocket
async function connectInteractiveTerminal() {
  if (!state.xterm.terminal || !state.taskDetail.taskId) return;

  const taskId = state.taskDetail.taskId;

  // Close existing connection if any
  if (state.xterm.ws) {
    state.xterm.ws.close();
    state.xterm.ws = null;
  }

  state.xterm.taskId = taskId;
  state.xterm.isConnected = false;

  // Clear and reset terminal before connecting
  state.xterm.terminal.clear();
  state.xterm.terminal.reset();

  // Fit terminal to container BEFORE connecting to get correct dimensions
  if (state.xterm.fitAddon) {
    state.xterm.fitAddon.fit();
  }

  // Get terminal dimensions
  const dims = state.xterm.terminal;
  const cols = dims.cols || 80;
  const rows = dims.rows || 24;

  try {
    // Connect to WebSocket terminal with initial dimensions
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const wsUrl = `${protocol}//${host}/terminal?taskId=${taskId}&cols=${cols}&rows=${rows}`;

    state.xterm.ws = new WebSocket(wsUrl);

    state.xterm.ws.onopen = () => {
      debugLog('Terminal WebSocket connected');
      state.xterm.isConnected = true;

      // Send initial resize to ensure dimensions are synced
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        state.xterm.ws.send(JSON.stringify({
          type: 'resize',
          cols: cols,
          rows: rows
        }));
      }
    };

    state.xterm.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        if (msg.type === 'output') {
          // Write data to terminal
          state.xterm.terminal.write(msg.data);

          // Reset the inactivity timer - we received new output
          resetTerminalInactivityTimer();
        } else if (msg.type === 'session_status') {
          // Update session status from server
          debugLog('Session status update:', msg);
          // Update the task's sessionRunning state locally
          if (state.taskDetail.task && msg.taskId === state.taskDetail.taskId) {
            state.taskDetail.task.sessionRunning = msg.running;
            updateTaskDetailSessionStatus();
          }
        } else if (msg.type === 'exit') {
          state.xterm.terminal.write('\r\n\x1b[1;33m' + msg.data + '\x1b[0m\r\n');
          state.xterm.isConnected = false;
          clearTerminalInactivityTimer();
        } else if (msg.type === 'error') {
          state.xterm.terminal.write('\r\n\x1b[1;31mError: ' + msg.data + '\x1b[0m\r\n');
          clearTerminalInactivityTimer();
        }
      } catch (e) {
        debugError('Failed to parse WebSocket message:', e);
      }
    };

    state.xterm.ws.onclose = () => {
      debugLog('Terminal WebSocket disconnected');
      state.xterm.isConnected = false;
      state.xterm.ws = null;
      clearTerminalInactivityTimer();
    };

    state.xterm.ws.onerror = (error) => {
      debugError('WebSocket error:', error);
      state.xterm.terminal.write('\r\n\x1b[1;31mConnection error\x1b[0m\r\n');
    };

    // Handle terminal input - send to WebSocket
    state.xterm.terminal.onData((data) => {
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        state.xterm.ws.send(JSON.stringify({ type: 'input', input: data }));
        // Reset timer when user sends input - agent might start working
        resetTerminalInactivityTimer();
      }
    });

    // Handle terminal resize
    state.xterm.terminal.onResize((dims) => {
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        state.xterm.ws.send(JSON.stringify({
          type: 'resize',
          cols: dims.cols,
          rows: dims.rows
        }));
      }
    });

    // Enable paste support via terminal API
    state.xterm.terminal.paste = (text) => {
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        // Send each character individually for better compatibility
        for (const char of text) {
          state.xterm.ws.send(JSON.stringify({ type: 'input', input: char }));
        }
      }
    };

  } catch (err) {
    debugError('Failed to connect terminal:', err);
    state.xterm.terminal.write('\r\n\x1b[1;31mFailed to connect to terminal\x1b[0m\r\n');
    showToast('Failed to connect to terminal', 'danger');
  }
}

async function interruptTerminal() {
  if (!state.xterm.terminal || !state.xterm.isConnected) {
    showToast('Terminal not connected', 'warning');
    return;
  }

  // Send Ctrl+C via WebSocket
  if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
    state.xterm.ws.send(JSON.stringify({ type: 'input', input: '\x03' })); // Ctrl+C
    showToast('Interrupt sent (Ctrl+C)', 'success');
  }
}

// Paste text to terminal (sends Ctrl+Shift+V)
async function pasteToTerminal() {
  if (!state.xterm.terminal) {
    showToast('Terminal not ready', 'warning');
    return;
  }

  try {
    // Send Ctrl+Shift+V key sequence to terminal
    state.xterm.terminal.focus();
    const data = String.fromCharCode(22, 118); // Ctrl+Shift+V (Ctrl+V with Shift)
    if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
      state.xterm.ws.send(JSON.stringify({ type: 'input', input: data }));
    }

    showToast('Sent Ctrl+Shift+V to terminal (Paste Text)', 'success');
  } catch (err) {
    debugError('Failed to send paste command:', err);
    showToast('Failed to send paste command', 'danger');
  }
}

// Paste image to terminal (sends Ctrl+V)
async function pasteImageToTerminal() {
  if (!state.xterm.terminal) {
    showToast('Terminal not ready', 'warning');
    return;
  }

  try {
    // Send Ctrl+V key sequence to terminal
    state.xterm.terminal.focus();
    const data = String.fromCharCode(22, 86); // Ctrl+V (uppercase V)
    if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
      state.xterm.ws.send(JSON.stringify({ type: 'input', input: data }));
    }

    showToast('Sent Ctrl+V to terminal (Paste Image)', 'success');
  } catch (err) {
    debugError('Failed to send paste command:', err);
    showToast('Failed to send paste command', 'danger');
  }
}

// ============================================
// TERMINAL VIEW MODE - MULTI-TERMINAL FUNCTIONS
// ============================================

// IndexedDB for terminal state persistence
const TerminalDB = {
  dbName: 'TruthBoardTerminals',
  version: 1,
  db: null,

  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('terminals')) {
          const store = db.createObjectStore('terminals', { keyPath: 'sessionId' });
          store.createIndex('projectId', 'projectId', { unique: false });
          store.createIndex('lastModified', 'lastModified', { unique: false });
        }
      };
    });
  },

  async save(sessionId, data) {
    if (!this.db) await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['terminals'], 'readwrite');
      const store = transaction.objectStore('termals');
      const record = {
        sessionId,
        ...data,
        lastModified: Date.now()
      };
      const request = store.put(record);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async load(sessionId) {
    if (!this.db) await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['terminals'], 'readonly');
      const store = transaction.objectStore('terminals');
      const request = store.get(sessionId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },

  async delete(sessionId) {
    if (!this.db) await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['terminals'], 'readwrite');
      const store = transaction.objectStore('terminals');
      const request = store.delete(sessionId);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  },

  async clearOld(maxAge = 7 * 24 * 60 * 60 * 1000) { // 7 days default
    if (!this.db) await this.init();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['terminals'], 'readwrite');
      const store = transaction.objectStore('terminals');
      const index = store.index('lastModified');
      const cutoff = Date.now() - maxAge;

      const request = index.openCursor(IDBKeyRange.upperBound(cutoff));
      request.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        } else {
          resolve();
        }
      };
      request.onerror = () => reject(request.error);
    });
  }
};

// IntersectionObserver for viewport virtualization - only active visible terminals
let terminalObserver = null;

// Maximum concurrent active terminals (for connection pooling)
const MAX_ACTIVE_TERMINALS = 6;

// Terminal state - tracks which terminals are currently active
const terminalActiveState = {
  active: new Set(), // Currently active (visible and connected)
  queued: new Set(), // Waiting to be activated
  inactive: new Set() // Disconnected to save resources
};

// Cleanup all terminal view resources
async function cleanupTerminalView() {
  // Disconnect IntersectionObserver
  if (terminalObserver) {
    terminalObserver.disconnect();
    terminalObserver = null;
  }

  // Close all WebSocket connections and save state
  for (const [sessionId, termData] of state.terminalView.terminals) {
    try {
      // Save state before cleanup
      if (termData.isActive) {
        await deactivateTerminal(sessionId);
      }
      if (termData.ws) {
        termData.ws.close();
      }
      if (termData.terminal) {
        termData.terminal.dispose();
      }
    } catch (e) {
      debugError('Error cleaning up terminal:', e);
    }
  }
  state.terminalView.terminals.clear();
  state.terminalView.projectSessions.clear();

  // Clear state tracking
  terminalActiveState.active.clear();
  terminalActiveState.queued.clear();
  terminalActiveState.inactive.clear();

  // Clean up old IndexedDB entries (older than 7 days)
  try {
    await TerminalDB.clearOld(7 * 24 * 60 * 60 * 1000);
  } catch (err) {
    debugError('Failed to clean up old terminal state:', err);
  }
}

// Initialize all project terminals when entering terminal view
async function initializeTerminalView() {
  await loadXTerm();

  const board = state.currentBoard;
  const projectMap = new Map();

  // Get unique projects
  board.projects?.forEach(project => {
    if (project.tasks && project.tasks.length > 0 && !projectMap.has(project.id)) {
      projectMap.set(project.id, {
        id: project.id,
        name: project.name,
        path: project.path,
        tasks: project.tasks
      });
    }
  });

  // Setup viewport virtualization with IntersectionObserver
  setupTerminalViewportObserver();

  // Create placeholders for all terminals (don't activate yet)
  for (const [projectId, project] of projectMap) {
    createTerminalPlaceholder(project);
  }

  // Activate only visible terminals (will be triggered by observer)
  // Small delay to ensure DOM is ready
  await new Promise(resolve => setTimeout(resolve, 100));
}

// Setup IntersectionObserver for viewport virtualization
function setupTerminalViewportObserver() {
  // Disconnect existing observer if any
  if (terminalObserver) {
    terminalObserver.disconnect();
  }

  // Create observer with 100px margin for preload
  terminalObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach(entry => {
        const container = entry.target;
        const sessionId = container.dataset.sessionId;
        const projectId = container.dataset.projectId;

        if (entry.isIntersecting) {
          // Terminal is visible - activate it if we have capacity
          activateTerminal(sessionId, projectId);
        } else {
          // Terminal is not visible - deactivate to save resources
          deactivateTerminal(sessionId);
        }
      });
    },
    {
      // Trigger when element is 100px from viewport (preload)
      rootMargin: '100px',
      // Trigger when at least 10% visible
      threshold: 0.1
    }
  );

  // Observe all terminal containers (including placeholders)
  document.querySelectorAll('.terminal-container-placeholder, .terminal-container').forEach(container => {
    terminalObserver.observe(container);
  });
}

// Activate a terminal (connect WebSocket, start receiving data)
async function activateTerminal(sessionId, projectId) {
  // Already active
  if (terminalActiveState.active.has(sessionId)) return;

  // Check capacity - if at max, deactivate least recently used
  if (terminalActiveState.active.size >= MAX_ACTIVE_TERMINALS) {
    const lruSessionId = [...terminalActiveState.active][0];
    await deactivateTerminal(lruSessionId);
  }

  const termData = state.terminalView.terminals.get(sessionId);
  if (!termData || termData.isActive) return;

  // Get container and project info
  const container = document.getElementById(`terminal-${sessionId}`);
  if (!container) return;

  const projectPath = termData.projectPath;

  try {
    // Show loading state
    if (!termData.terminal) {
      container.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #888; padding: 2rem;">
          <i class="bx bx-loader-alt bx-spin" style="font-size: 2rem; margin-bottom: 1rem;"></i>
          <p>Connecting...</p>
        </div>
      `;
    }

    // Check if session is already running (for task sessions)
    // Task IDs are UUIDs, project sessions use proj-${projectId} format
    const isTaskSession = /^[a-f0-9-]{36}$/.test(sessionId);
    let sessionAlreadyRunning = false;

    if (isTaskSession) {
      // For task sessions, check if the task has a running session
      const task = findTask(sessionId);
      sessionAlreadyRunning = task?.sessionRunning || false;
    }

    // Only start session if not already running (for task sessions)
    // For project sessions (proj-${id}), we always try to start
    if (!sessionAlreadyRunning) {
      await startProjectSession(sessionId, projectPath);
    }

    // Create xterm.js instance (this will replace the loading content)
    await createTerminalInstance(`terminal-${sessionId}`, sessionId, projectPath);

    // Restore saved terminal state from IndexedDB if available
    try {
      const savedState = await TerminalDB.load(sessionId);
      if (savedState && savedState.buffer && savedState.buffer.length > 0) {
        const updatedTermData = state.terminalView.terminals.get(sessionId);
        if (updatedTermData && updatedTermData.terminal) {
          // Write saved buffer to terminal
          for (const line of savedState.buffer) {
            updatedTermData.terminal.writeln(line);
          }
          debugLog(`Restored ${savedState.buffer.length} lines for: ${sessionId}`);
        }
      }
    } catch (err) {
      debugError('Failed to restore terminal state:', err);
    }

    // Update session title to show active state
    const sessionTitle = container.closest('.terminal-instance')?.querySelector('.session-title');
    if (sessionTitle) {
      sessionTitle.innerHTML = sessionTitle.textContent.replace('Session', '● Running');
    }

    // Mark as active
    if (termData) {
      termData.isActive = true;
      termData.lastActivity = Date.now();
    }
    terminalActiveState.active.add(sessionId);
    terminalActiveState.inactive.delete(sessionId);

    debugLog(`Activated terminal: ${sessionId} (${terminalActiveState.active.size}/${MAX_ACTIVE_TERMINALS} active)`);
  } catch (err) {
    debugError('Failed to activate terminal:', err);

    // Show error in container
    if (!termData.terminal) {
      container.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #f14668; padding: 2rem;">
          <i class="bx bx-x-circle" style="font-size: 2rem; margin-bottom: 1rem;"></i>
          <p>Failed to connect</p>
        </div>
      `;
    }
  }
}

// Deactivate a terminal (disconnect WebSocket to save resources)
async function deactivateTerminal(sessionId) {
  if (!terminalActiveState.active.has(sessionId)) return;

  const termData = state.terminalView.terminals.get(sessionId);
  if (!termData) return;

  try {
    // Save terminal state to IndexedDB before disconnecting
    if (termData.terminal && termData.ws) {
      try {
        // Get terminal buffer (last 1000 lines)
        const buffer = termData.terminal.buffer.active.buffer;
        const rows = [];
        for (let i = 0; i < Math.min(buffer.length, 1000); i++) {
          rows.push(buffer.getLine(i).translateToString(true));
        }

        // Save to IndexedDB
        await TerminalDB.save(sessionId, {
          buffer: rows,
          projectId: termData.projectPath,
          cursorState: termData.terminal.buffer.active.cursorY,
          scrollback: 1000
        });

        debugLog(`Saved terminal state for: ${sessionId}`);
      } catch (err) {
        debugError('Failed to save terminal state:', err);
      }
    }

    // Close WebSocket but keep terminal instance
    if (termData.ws) {
      termData.ws.close();
      termData.ws = null;
    }

    // Disconnect ResizeObserver
    if (termData.resizeObserver) {
      termData.resizeObserver.disconnect();
      termData.resizeObserver = null;
    }

    // Dispose terminal to free memory (we'll recreate on reactivation)
    if (termData.terminal) {
      termData.terminal.dispose();
      termData.terminal = null;
    }

    // Mark as inactive
    termData.isActive = false;
    termData.lastActivity = Date.now();
    terminalActiveState.active.delete(sessionId);
    terminalActiveState.inactive.add(sessionId);

    debugLog(`Deactivated terminal: ${sessionId} (saving resources)`);
  } catch (err) {
    debugError('Failed to deactivate terminal:', err);
  }
}

// Create a placeholder for a terminal (not activated yet)
async function createTerminalPlaceholder(project) {
  const runningTask = project.tasks.find(t => t.sessionRunning);
  const sessionId = runningTask?.id || `proj-${project.id}`;

  // Initialize tracking data
  state.terminalView.terminals.set(sessionId, {
    terminal: null,
    ws: null,
    containerId: `terminal-${sessionId}`,
    projectPath: project.path,
    isActive: false,
    lastActivity: null
  });

  // Track session
  if (!state.terminalView.projectSessions.has(project.id)) {
    state.terminalView.projectSessions.set(project.id, new Set());
  }
  state.terminalView.projectSessions.get(project.id).add(sessionId);

  // Add to inactive set initially
  terminalActiveState.inactive.add(sessionId);
}

// Initialize a single project's terminal
async function initializeProjectTerminal(project) {
  // Find first task with running session, or use project ID as session
  const runningTask = project.tasks.find(t => t.sessionRunning);
  const sessionId = runningTask?.id || `proj-${project.id}`;

  const containerId = `terminal-${sessionId}`;
  const container = document.getElementById(containerId);
  if (!container) return;

  // Start session if not running
  if (!runningTask) {
    await startProjectSession(sessionId, project.path);
  }

  // Create and connect terminal
  await createTerminalInstance(containerId, sessionId, project.path);

  // Track session
  if (!state.terminalView.projectSessions.has(project.id)) {
    state.terminalView.projectSessions.set(project.id, new Set());
  }
  state.terminalView.projectSessions.get(project.id).add(sessionId);
}

// Create a terminal instance for a specific container
async function createTerminalInstance(containerId, sessionId, projectPath) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const existingTermData = state.terminalView.terminals.get(sessionId);
  if (existingTermData && existingTermData.terminal) {
    // Terminal already exists, just reconnect
    if (!existingTermData.ws) {
      await connectWebSocket(sessionId);
    }
    return;
  }

  try {
    // Get Terminal from global scope (loaded by loadXTerm function)
    const Terminal = window.Terminal;

    if (!Terminal) {
      throw new Error('Terminal not loaded. Call loadXTerm() first.');
    }

    // Clear container content (e.g., from "SESSION NOT RUNNING" message)
    container.innerHTML = '';

    // Create terminal instance with reduced scrollback for RAM optimization
    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Cascadia Code, monospace',
      scrollback: 1000, // Reduced from 10000 for RAM optimization
      allowProposedApi: true,
      theme: {
        background: '#1e1e1e',
        foreground: '#d4d4d4',
        cursor: '#ffffff'
      }
    });

    terminal.open(container);

    // Store terminal reference before WebSocket connection
    const termData = state.terminalView.terminals.get(sessionId) || {};
    termData.terminal = terminal;
    termData.containerId = containerId;
    termData.projectPath = projectPath;
    termData.isActive = true;
    termData.lastActivity = Date.now();
    termData.writeBuffer = []; // Buffer for writes before WebSocket connects
    state.terminalView.terminals.set(sessionId, termData);

    // Load FitAddon if available for automatic terminal resizing
    let fitAddon = null;
    try {
      if (window.FitAddon && window.FitAddon.FitAddon) {
        fitAddon = new window.FitAddon.FitAddon();
        terminal.loadAddon(fitAddon);
        fitAddon.fit();
        debugLog(`FitAddon loaded for session: ${sessionId}`);
      }
    } catch (e) {
      debugError('Failed to load FitAddon:', e);
    }

    // Store fitAddon reference for later use
    termData.fitAddon = fitAddon;

    // Add ResizeObserver to handle container resize (e.g., window resize)
    const resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (fitAddon) {
          // Use FitAddon for automatic fitting
          fitAddon.fit();
        } else {
          // Fallback: Recalculate terminal dimensions manually
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            const charWidth = 8.5;
            const lineHeight = 17;
            const newCols = Math.max(80, Math.floor(width / charWidth));
            const newRows = Math.max(24, Math.floor(height / lineHeight));

            // Only resize if dimensions actually changed
            if (terminal.cols !== newCols || terminal.rows !== newRows) {
              terminal.resize(newCols, newRows);
            }
          }
        }
      }
    });
    resizeObserver.observe(container);

    // Store resize observer for cleanup
    termData.resizeObserver = resizeObserver;

    // Connect WebSocket
    await connectWebSocket(sessionId);

  } catch (err) {
    debugError('Failed to create terminal instance:', err);
    const container = document.getElementById(containerId);
    if (container) {
      container.innerHTML = '<p style="color: #f14668; padding: 1rem;">Failed to load terminal</p>';
    }
  }
}

// Connect WebSocket for a terminal (separate function for reconnection)
async function connectWebSocket(sessionId) {
  const termData = state.terminalView.terminals.get(sessionId);
  if (!termData || !termData.terminal) return;

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  const wsUrl = `${protocol}//${host}/terminal?taskId=${sessionId}`;

  // Close existing WebSocket if any
  if (termData.ws) {
    termData.ws.close();
  }

  const ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    debugLog(`Terminal view connected for session: ${sessionId}`);
    termData.terminal.focus();

    // Flush any buffered writes
    if (termData.writeBuffer && termData.writeBuffer.length > 0) {
      termData.writeBuffer.forEach(data => termData.terminal.write(data));
      termData.writeBuffer = [];
    }
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'output') {
        // Batch writes using requestAnimationFrame for smoother rendering
        if (!termData.writePending) {
          termData.writePending = true;
          requestAnimationFrame(() => {
            termData.terminal.write(msg.data);
            termData.writePending = false;
          });
        } else {
          // Buffer if write is pending
          if (!termData.writeBuffer) termData.writeBuffer = [];
          termData.writeBuffer.push(msg.data);
        }
        termData.lastActivity = Date.now();
      } else if (msg.type === 'exit') {
        termData.terminal.write('\r\n\x1b[1;33m' + msg.data + '\x1b[0m\r\n');
      } else if (msg.type === 'error') {
        termData.terminal.write('\r\n\x1b[1;31mError: ' + msg.data + '\x1b[0m\r\n');
      }
    } catch (e) {
      debugError('Failed to parse WebSocket message:', e);
    }
  };

  ws.onclose = () => {
    debugLog(`Terminal view disconnected for session: ${sessionId}`);
    termData.ws = null;
  };

  ws.onerror = (error) => {
    debugError('WebSocket error:', error);
    if (termData.terminal) {
      termData.terminal.write('\r\n\x1b[1;31mConnection error\x1b[0m\r\n');
    }
  };

  // Handle terminal input with debouncing
  let inputBuffer = [];
  let inputTimeout = null;

  termData.terminal.onData((data) => {
    // For interactive input, send immediately
    // For bulk paste, buffer and send in chunks
    if (data.length > 10) {
      // Likely a paste - buffer it
      inputBuffer.push(data);
      clearTimeout(inputTimeout);
      inputTimeout = setTimeout(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'input', input: inputBuffer.join('') }));
          inputBuffer = [];
        }
      }, 16); // ~60fps
    } else {
      // Regular typing - send immediately
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', input: data }));
      }
    }
    termData.lastActivity = Date.now();
  });

  // Handle terminal resize with throttling
  let resizeTimeout = null;
  termData.terminal.onResize((dims) => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'resize',
          cols: dims.cols,
          rows: dims.rows
        }));
      }
    }, 100); // Throttle resize events
  });

  termData.ws = ws;
}

// Start a terminal session (for primary or extra sessions)
window.startPrimaryTerminalSession = async function(projectId, projectPath, sessionId) {
  try {
    // Update UI to show loading
    const container = document.getElementById(`terminal-${sessionId}`);
    if (container) {
      container.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #888; padding: 2rem;">
          <i class="bx bx-loader-alt bx-spin" style="font-size: 2rem; margin-bottom: 1rem;"></i>
          <p>Connecting...</p>
        </div>
      `;
    }

    // Check if this is a task session (UUID format) or project session (proj-*)
    const isTaskSession = /^[a-f0-9-]{36}$/.test(sessionId);
    let shouldStartSession = true;

    if (isTaskSession) {
      // For task sessions, check if the task is already running
      const task = findTask(sessionId);
      if (task?.sessionRunning) {
        shouldStartSession = false; // Don't start, just connect
        debugLog(`Task ${sessionId} is already running, just connecting terminal`);
      }
    } else {
      // For project sessions (proj-*), check if tmux session exists
      // We'll let the server-side check handle this
    }

    // Only start session if needed
    if (shouldStartSession) {
      if (isTaskSession) {
        // For task sessions, show a message that the user should start from the card
        showToast('Please start the session from the task card first', 'warning');
        const container = document.getElementById(`terminal-${sessionId}`);
        if (container) {
          container.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #f5f5f5; padding: 2rem;">
              <i class="bx bx-info-circle" style="font-size: 2rem; margin-bottom: 1rem;"></i>
              <p>Session not running</p>
              <p style="font-size: 0.8rem; margin-top: 0.5rem;">Start the task from the card view first</p>
            </div>
          `;
        }
        return;
      } else {
        // For project sessions, start the tmux session
        await startProjectSession(sessionId, projectPath);
      }
    }

    // Activate the terminal (creates xterm and connects WebSocket)
    await activateTerminal(sessionId, projectId);

    showToast('Terminal connected!', 'success');
  } catch (err) {
    debugError('Failed to start terminal session:', err);
    showToast('Failed to connect terminal: ' + err.message, 'danger');

    // Show error in container
    const container = document.getElementById(`terminal-${sessionId}`);
    if (container) {
      container.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #f14668; padding: 2rem;">
          <i class="bx bx-x-circle" style="font-size: 2rem; margin-bottom: 1rem;"></i>
          <p>Failed to connect</p>
          <button class="button is-small is-neobrutalism mt-2" onclick="startPrimaryTerminalSession('${projectId}', '${escapeHtml(projectPath)}', '${sessionId}')">
            <span class="icon"><i class="bx bx-refresh"></i></span>
            <span>Retry</span>
          </button>
        </div>
      `;
    }
  }
};

// Add a new terminal session for a project
window.addNewTerminalSession = async function(projectId, projectPath) {
  // Generate unique session ID
  const sessionId = `${projectId}-extra-${Date.now()}`;
  const sessionSuffix = Date.now().toString().slice(-4);

  // Get project body container
  const bodyEl = document.getElementById(`terminal-body-${projectId}`);
  if (!bodyEl) return;

  // Create new terminal instance element with start button
  const terminalDiv = document.createElement('div');
  terminalDiv.className = 'terminal-instance';
  terminalDiv.dataset.sessionId = sessionId;
  terminalDiv.innerHTML = `
    <div class="terminal-header-mini">
      <span class="session-title">Session ${sessionSuffix}</span>
      <div class="terminal-mini-actions">
        <button class="button is-small is-success" onclick="startPrimaryTerminalSession('${projectId}', '${escapeHtml(projectPath)}', '${sessionId}')" title="Start Session">
          <span class="icon"><i class="bx bx-play" style="font-size: 0.8rem;"></i></span>
        </button>
        <button class="delete is-small" onclick="closeTerminalSession('${projectId}', '${sessionId}')" title="Close">&times;</button>
      </div>
    </div>
    <div class="terminal-container-placeholder" id="terminal-${sessionId}" data-session-id="${sessionId}" data-project-id="${projectId}">
      <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #888; padding: 2rem;">
        <i class="bx bx-plus-circle" style="font-size: 2rem; margin-bottom: 1rem; opacity: 0.5;"></i>
        <p>New session ready</p>
        <p style="font-size: 0.8rem; margin-top: 0.5rem;">Click play to start</p>
      </div>
    </div>
  `;
  bodyEl.appendChild(terminalDiv);

  // Initialize tracking data
  state.terminalView.terminals.set(sessionId, {
    terminal: null,
    ws: null,
    containerId: `terminal-${sessionId}`,
    projectPath: projectPath,
    isActive: false,
    lastActivity: null,
    createdAt: Date.now()
  });

  // Track in project sessions
  if (!state.terminalView.projectSessions.has(projectId)) {
    state.terminalView.projectSessions.set(projectId, new Set());
  }
  state.terminalView.projectSessions.get(projectId).add(sessionId);

  // Update metrics
  state.terminalView.metrics.totalCreated++;

  // Update performance display
  updatePerformanceDisplay();

  showToast('New session added. Click play to start.', 'info');
};

// Update performance metrics display
function updatePerformanceDisplay() {
  const metrics = state.terminalView.metrics;
  const activeCount = terminalActiveState.active.size;
  const inactiveCount = terminalActiveState.inactive.size;

  // Estimate RAM usage: ~30MB per active terminal, ~5MB per inactive
  const estimatedRam = (activeCount * 30) + (inactiveCount * 5);
  metrics.currentRamUsage = estimatedRam;
  metrics.peakRamUsage = Math.max(metrics.peakRamUsage, estimatedRam);
  metrics.wsConnections = activeCount;
  metrics.lastUpdate = Date.now();

  // Update performance indicator if exists
  let perfIndicator = document.getElementById('terminal-performance-indicator');
  if (!perfIndicator) {
    perfIndicator = document.createElement('div');
    perfIndicator.id = 'terminal-performance-indicator';
    perfIndicator.style.cssText = `
      position: fixed;
      bottom: 60px;
      right: 24px;
      background: rgba(0,0,0,0.8);
      color: white;
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 11px;
      font-family: monospace;
      z-index: 1000;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.3s;
    `;
    document.body.appendChild(perfIndicator);
  }

  // Show when in terminal view
  if (state.viewMode === 'terminal') {
    perfIndicator.style.opacity = '1';
    perfIndicator.innerHTML = `
      📊 Terminal View Performance:
      Active: ${activeCount} | Inactive: ${inactiveCount}
      RAM: ~${estimatedRam}MB | Peak: ${metrics.peakRamUsage}MB
      Sessions: ${metrics.totalCreated} created
    `;
  } else {
    perfIndicator.style.opacity = '0';
  }
}

// Get performance report
window.getTerminalPerformanceReport = function() {
  const metrics = state.terminalView.metrics;
  const activeCount = terminalActiveState.active.size;
  const inactiveCount = terminalActiveState.inactive.size;

  return {
    activeTerminals: activeCount,
    inactiveTerminals: inactiveCount,
    totalCreated: metrics.totalCreated,
    totalDisposed: metrics.totalDisposed,
    estimatedRamMB: metrics.currentRamUsage,
    peakRamMB: metrics.peakRamUsage,
    webSocketConnections: metrics.wsConnections,
    timestamp: new Date(metrics.lastUpdate).toISOString()
  };
};

// Start a project session (tmux)
async function startProjectSession(sessionId, projectPath) {
  try {
    await fetch('/api/terminal/start-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, projectPath })
    });
  } catch (err) {
    debugError('Failed to start session:', err);
  }
}

// Close a terminal session
window.closeTerminalSession = async function(projectId, sessionId) {
  // Close WebSocket
  const termData = state.terminalView.terminals.get(sessionId);
  if (termData) {
    try {
      if (termData.ws) termData.ws.close();
      if (termData.terminal) termData.terminal.dispose();
    } catch (e) {
      debugError('Error closing terminal:', e);
    }
    state.terminalView.terminals.delete(sessionId);
  }

  // Remove from project sessions
  const sessions = state.terminalView.projectSessions.get(projectId);
  if (sessions) {
    sessions.delete(sessionId);
  }

  // Remove DOM element
  const terminalEl = document.querySelector(`.terminal-instance[data-session-id="${sessionId}"]`);
  if (terminalEl) {
    terminalEl.remove();
  }

  // Kill tmux session
  try {
    await fetch(`/api/sessions/${sessionId}/stop`, { method: 'POST' });
  } catch (err) {
    debugError('Failed to stop session:', err);
  }
};

// Open Monaco for a project
window.openProjectMonaco = function(projectId, projectPath) {
  state.monaco.taskId = projectId;
  state.monaco.projectPath = projectPath;
  state.monaco.projectName = ''; // Can be fetched from project data
  openModal('modal-monaco');
  loadMonacoIfNeeded();
};

function startTaskDetailPolling() {
  // Clear existing interval
  if (state.taskDetail.updateInterval) {
    clearInterval(state.taskDetail.updateInterval);
  }

  // Poll every 1 minute (60000ms) for task updates - tracked by memoryTracker
  state.taskDetail.updateInterval = memoryTracker.addInterval(setInterval(async () => {
    if (state.taskDetail.taskId && state.taskDetail.activeTab === 'details') {
      try {
        // Reload the board to get updated task status
        await selectBoard(state.currentBoard.id);

        // Update the stored task
        const updatedTask = findTask(state.taskDetail.taskId);
        if (updatedTask) {
          state.taskDetail.task = { ...state.taskDetail.task, ...updatedTask };

          // Update status badge
          const statusColors = {
            'todo': 'is-info',
            'inprogress': 'is-warning',
            'done': 'is-success'
          };
          const statusLabels = {
            'todo': 'To Do',
            'inprogress': 'In Progress',
            'done': 'Done'
          };
          const statusBadge = document.getElementById('taskDetailStatus');
          statusBadge.innerHTML = `<span class="tag ${statusColors[updatedTask.status] || 'is-info'}">${statusLabels[updatedTask.status] || updatedTask.status}</span>`;
        }
      } catch (err) {
        debugError('Polling error:', err);
      }
    }
  }, 60000)); // 1 minute

  // Initial session status update (client-side only, no server polling)
  updateTaskDetailSessionStatus();
}

// Update session status badge in task detail modal (client-side only, no API call)
function updateTaskDetailSessionStatus() {
  if (!state.taskDetail.taskId) return;

  const sessionSection = document.getElementById('taskDetailSessionSection');
  const sessionStatusEl = document.getElementById('taskDetailSessionStatus');
  if (!sessionSection || !sessionStatusEl) return;

  // Use the stored task's sessionRunning status (from board data)
  const isSessionRunning = state.taskDetail.task?.sessionRunning || false;

  if (isSessionRunning) {
    sessionSection.style.display = 'block';

    // Check if terminal is waiting for input (client-side detection)
    const isTerminalTab = state.taskDetail.activeTab === 'logs';
    const isWaiting = state.xterm.isWaitingForInput && isTerminalTab && state.xterm.isConnected;

    if (isWaiting) {
      sessionStatusEl.innerHTML = `
        <span class="tag is-warning is-light">
          <i class="bx bx-loader-circle bx-spin" style="margin-right: 0.25rem;"></i>
          Waiting for your input - check terminal
        </span>
      `;
    } else {
      sessionStatusEl.innerHTML = `
        <span class="tag is-success is-light">
          <i class="bx bx-circle" style="margin-right: 0.25rem; font-size: 0.5rem;"></i>
          Session running
        </span>
      `;
    }
  } else {
    sessionSection.style.display = 'none';
  }
}

// Helper function to upload base64 images in HTML and replace with server URLs
async function processBase64Images(html, taskId) {
  if (!html) return html;

  // Find all base64 images
  const base64ImageRegex = /<img[^>]+src=["']data:image\/([a-zA-Z]+);base64,([^"']+)["'][^>]*>/gi;
  const images = [];
  let match;

  while ((match = base64ImageRegex.exec(html)) !== null) {
    images.push({
      fullMatch: match[0],
      type: match[1],
      data: match[2]
    });
  }

  // Upload each base64 image and replace with server URL
  let processedHtml = html;
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    try {
      const base64Data = `data:image/${img.type};base64,${img.data}`;
      const data = await API.uploadAttachment(base64Data, taskId);

      if (data.success) {
        const serverUrl = window.location.origin + data.relativePath;
        // Replace the base64 src with server URL, add lazy loading and async decoding
        processedHtml = processedHtml.replace(img.fullMatch,
          `<img src="${serverUrl}" loading="lazy" decoding="async">`);
      }
    } catch (err) {
      debugError('Failed to upload base64 image:', err);
    }
  }

  return processedHtml;
}

// Test Case Form Functions
let testCaseCounter = 0;

window.addTestCase = function() {
  const template = document.getElementById('testcase-template');
  const clone = template.content.cloneNode(true);
  const testCaseItem = clone.querySelector('.testcase-edit-item');
  testCaseItem.dataset.index = testCaseCounter++;

  const testCasesList = document.getElementById('taskTestCasesList');

  // Clear the "No test cases" message if this is the first test case
  if (state.taskTestCases.length === 0) {
    testCasesList.innerHTML = '';
  }

  testCasesList.appendChild(testCaseItem);
  updateTestCaseNumbers();

  // Add empty test case to state
  state.taskTestCases.push({
    id: `tc-${Date.now()}-${testCaseCounter}`,
    name: '',
    type: 'manual',
    description: '',
    command: '',
    steps: [],
    status: 'pending'
  });
};

window.removeTestCase = function(button) {
  const testCaseItem = button.closest('.testcase-edit-item');
  const index = parseInt(testCaseItem.dataset.index);

  // Remove from state
  const stateIndex = state.taskTestCases.findIndex(tc => tc.id.includes(`-${index + 1}`));
  if (stateIndex > -1) {
    state.taskTestCases.splice(stateIndex, 1);
  }

  // Remove from DOM
  testCaseItem.remove();
  updateTestCaseNumbers();

  // Show "No test cases" message if all are removed
  const testCasesList = document.getElementById('taskTestCasesList');
  if (testCasesList.children.length === 0) {
    testCasesList.innerHTML = '<p class="help is-size-7 text-muted">No test cases</p>';
  }
};

window.addTestStep = function(button) {
  const testCaseItem = button.closest('.testcase-edit-item');
  const stepsContainer = testCaseItem.querySelector('.testcase-steps-container');

  const stepDiv = document.createElement('div');
  stepDiv.className = 'testcase-step-item';
  stepDiv.innerHTML = `
    <div class="field is-grouped">
      <div class="control is-expanded">
        <input type="text" class="input is-small testcase-step-action" placeholder="Action to perform">
      </div>
      <div class="control is-expanded">
        <input type="text" class="input is-small testcase-step-expected" placeholder="Expected result">
      </div>
      <div class="control">
        <button type="button" class="button is-small is-danger is-light" onclick="removeTestStep(this)">
          <span class="icon"><i class="bx bx-x"></i></span>
        </button>
      </div>
    </div>
  `;

  stepsContainer.appendChild(stepDiv);
};

window.removeTestStep = function(button) {
  const stepItem = button.closest('.testcase-step-item');
  stepItem.remove();
};

function updateTestCaseNumbers() {
  const testCases = document.querySelectorAll('.testcase-edit-item');
  testCases.forEach((tc, index) => {
    tc.querySelector('.testcase-number').textContent = `#${index + 1}`;
  });
}

function collectTestCasesFromForm() {
  const testCases = [];
  const testCaseItems = document.querySelectorAll('.testcase-edit-item');

  testCaseItems.forEach((item, index) => {
    const name = item.querySelector('.testcase-name')?.value || '';
    const type = item.querySelector('.testcase-type')?.value || 'manual';
    const description = item.querySelector('.testcase-description')?.value || '';
    const command = item.querySelector('.testcase-command')?.value || '';

    const steps = [];
    const stepItems = item.querySelectorAll('.testcase-step-item');
    stepItems.forEach(stepItem => {
      const action = stepItem.querySelector('.testcase-step-action')?.value || '';
      const expected = stepItem.querySelector('.testcase-step-expected')?.value || '';
      if (action || expected) {
        steps.push({ action, expected });
      }
    });

    if (name || description || command || steps.length > 0) {
      testCases.push({
        id: state.taskTestCases[index]?.id || `tc-${Date.now()}-${index}`,
        name,
        type,
        description,
        command,
        steps,
        status: 'pending'
      });
    }
  });

  return testCases;
}

function renderTestCasesForm() {
  const testCasesList = document.getElementById('taskTestCasesList');

  if (state.taskTestCases.length === 0) {
    testCasesList.innerHTML = '<p class="help is-size-7 text-muted">No test cases</p>';
    return;
  }

  testCasesList.innerHTML = '';

  state.taskTestCases.forEach((tc, index) => {
    const template = document.getElementById('testcase-template');
    const clone = template.content.cloneNode(true);
    const testCaseItem = clone.querySelector('.testcase-edit-item');
    testCaseItem.dataset.index = index;

    // Populate fields
    testCaseItem.querySelector('.testcase-name').value = tc.name || '';
    testCaseItem.querySelector('.testcase-type').value = tc.type || 'manual';
    testCaseItem.querySelector('.testcase-description').value = tc.description || '';
    testCaseItem.querySelector('.testcase-command').value = tc.command || '';

    // Populate steps
    const stepsContainer = testCaseItem.querySelector('.testcase-steps-container');
    if (tc.steps && tc.steps.length > 0) {
      tc.steps.forEach(step => {
        const stepDiv = document.createElement('div');
        stepDiv.className = 'testcase-step-item';
        stepDiv.innerHTML = `
          <div class="field is-grouped">
            <div class="control is-expanded">
              <input type="text" class="input is-small testcase-step-action" placeholder="Action to perform" value="${escapeHtml(step.action || '')}">
            </div>
            <div class="control is-expanded">
              <input type="text" class="input is-small testcase-step-expected" placeholder="Expected result" value="${escapeHtml(step.expected || '')}">
            </div>
            <div class="control">
              <button type="button" class="button is-small is-danger is-light" onclick="removeTestStep(this)">
                <span class="icon"><i class="bx bx-x"></i></span>
              </button>
            </div>
          </div>
        `;
        stepsContainer.appendChild(stepDiv);
      });
    }

    testCasesList.appendChild(testCaseItem);
  });

  updateTestCaseNumbers();
  testCaseCounter = state.taskTestCases.length;
}

// Subtask Form Functions
let subtaskCounter = 0;

window.addSubtask = function() {
  const template = document.getElementById('subtask-template');
  const clone = template.content.cloneNode(true);
  const subtaskItem = clone.querySelector('.subtask-edit-item');
  subtaskItem.dataset.index = subtaskCounter++;

  const subtasksList = document.getElementById('taskSubtasksList');

  // Clear the "No subtasks" message if this is the first subtask
  if (state.taskSubtasks.length === 0) {
    subtasksList.innerHTML = '';
  }

  subtasksList.appendChild(subtaskItem);
  updateSubtaskNumbers();

  // Add empty subtask to state
  state.taskSubtasks.push({
    id: `st-${Date.now()}-${subtaskCounter}`,
    title: '',
    description: '',
    completed: false
  });
};

window.removeSubtask = function(button) {
  const subtaskItem = button.closest('.subtask-edit-item');
  const index = parseInt(subtaskItem.dataset.index);

  // Remove from state
  const stateIndex = state.taskSubtasks.findIndex(st => st.id.includes(`-${index + 1}`));
  if (stateIndex > -1) {
    state.taskSubtasks.splice(stateIndex, 1);
  }

  // Remove from DOM
  subtaskItem.remove();
  updateSubtaskNumbers();

  // Show "No subtasks" message if all are removed
  const subtasksList = document.getElementById('taskSubtasksList');
  if (subtasksList.children.length === 0) {
    subtasksList.innerHTML = '<p class="help is-size-7 text-muted">No subtasks</p>';
  }
};

function updateSubtaskNumbers() {
  const subtasks = document.querySelectorAll('.subtask-edit-item');
  subtasks.forEach((st, index) => {
    st.querySelector('.subtask-number').textContent = `#${index + 1}`;
  });
}

function collectSubtasksFromForm() {
  const subtasks = [];
  const subtaskItems = document.querySelectorAll('.subtask-edit-item');

  subtaskItems.forEach((item, index) => {
    const title = item.querySelector('.subtask-title')?.value || '';
    const description = item.querySelector('.subtask-description')?.value || '';
    const completed = item.querySelector('.subtask-completed')?.checked || false;

    if (title || description) {
      subtasks.push({
        id: state.taskSubtasks[index]?.id || `st-${Date.now()}-${index}`,
        title,
        description,
        completed
      });
    }
  });

  return subtasks;
}

function renderSubtasksForm() {
  const subtasksList = document.getElementById('taskSubtasksList');

  if (state.taskSubtasks.length === 0) {
    subtasksList.innerHTML = '<p class="help is-size-7 text-muted">No subtasks</p>';
    return;
  }

  subtasksList.innerHTML = '';

  state.taskSubtasks.forEach((st, index) => {
    const template = document.getElementById('subtask-template');
    const clone = template.content.cloneNode(true);
    const subtaskItem = clone.querySelector('.subtask-edit-item');
    subtaskItem.dataset.index = index;

    // Populate fields
    subtaskItem.querySelector('.subtask-title').value = st.title || '';
    subtaskItem.querySelector('.subtask-description').value = st.description || '';
    subtaskItem.querySelector('.subtask-completed').checked = st.completed || false;

    subtasksList.appendChild(subtaskItem);
  });

  updateSubtaskNumbers();
  subtaskCounter = state.taskSubtasks.length;
}

async function saveTask() {
  const editId = document.getElementById('taskEditId')?.value || '';
  const projectName = document.getElementById('taskProjectSelect')?.value || '';
  const title = document.getElementById('taskTitle')?.value || '';

  // Get description from Quill editor (HTML content) or fall back to textarea
  let description = '';
  if (state.quill.editor) {
    description = state.quill.editor.root.innerHTML;
    // If empty, check if there's actual content vs just empty paragraph
    if (description === '<p><br></p>' || description === '<p></p>') {
      description = '';
    }
  } else {
    description = document.getElementById('taskDescription')?.value || '';
  }

  // Process any remaining base64 images before saving
  const cleanTaskId = editId ? editId.replace('task-', '') : 'temp-' + Date.now();
  description = await processBase64Images(description, cleanTaskId);

  // Radio buttons: only one will be checked
  const isShellOnly = document.getElementById('aiShellOnly')?.checked ?? false;
  const aiAgent = {
    autoStart: !isShellOnly,
    executor: document.getElementById('aiExecutor')?.value || 'CLAUDE_CODE',
    shellOnly: isShellOnly
  };

  // Get priority
  const prioritySelect = document.getElementById('taskPriority');
  const priority = prioritySelect?.value || null;
  debugLog('[SAVE TASK] Priority value:', priority, 'from select:', prioritySelect?.value);

  // Collect test cases from form
  const testCases = collectTestCasesFromForm();

  // Collect subtasks from form
  const subtasks = collectSubtasksFromForm();

  // Find project by name (case-insensitive)
  const project = state.currentBoard?.projects.find(p =>
    p.name.toLowerCase() === projectName.toLowerCase()
  );

  if (!project) {
    showToast('Select a valid project', 'warning');
    return;
  }
  const projectId = project.id;

  if (!title) {
    showToast('Enter a task title', 'warning');
    return;
  }

  try {
    if (editId) {
      const proj = findProjectByTask(editId);
      await API.updateTask(state.currentBoard.id, proj.id, editId, title, description, null, aiAgent, state.taskAttachments, priority, testCases, subtasks);
      showToast('Task updated!', 'success');
    } else {
      await API.createTask(state.currentBoard.id, projectId, title, description, aiAgent, state.taskAttachments, priority, testCases, subtasks);
      showToast('Task created!', 'success');
    }
    closeModal('modal-task');
    await selectBoard(state.currentBoard.id);
    clearTaskForm();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

function clearTaskForm() {
  document.getElementById('taskEditId').value = '';
  document.getElementById('taskProjectSelect').value = '';
  document.getElementById('taskTitle').value = '';
  document.getElementById('taskDescription').value = '';

  // Clear Quill editor
  if (state.quill.editor) {
    state.quill.editor.setText('');
  }

  // Reset radio button to default (auto-start)
  document.getElementById('aiAutoStart').checked = true;
  document.getElementById('aiExecutor').value = 'CLAUDE_CODE';

  // Clear task attachments
  state.taskAttachments = [];
  renderTaskAttachments();

  // Clear test cases
  state.taskTestCases = [];
  const testCasesList = document.getElementById('taskTestCasesList');
  if (testCasesList) {
    testCasesList.innerHTML = '<p class="help is-size-7 text-muted">No test cases</p>';
  }
  testCaseCounter = 0;

  // Clear subtasks
  state.taskSubtasks = [];
  const subtasksList = document.getElementById('taskSubtasksList');
  if (subtasksList) {
    subtasksList.innerHTML = '<p class="help is-size-7 text-muted">No subtasks</p>';
  }
  subtaskCounter = 0;

  // Reset priority to default (medium)
  document.getElementById('taskPriority').value = 'medium';

  // Reset modal title to default
  const modalTitle = document.getElementById('taskModalTitle');
  if (modalTitle) {
    modalTitle.textContent = 'ADD TASK';
  }
}

function openAddTaskModal() {
  if (!state.currentBoard) {
    showToast('Select a board first', 'warning');
    return;
  }
  if (!state.currentBoard.projects?.length) {
    showToast('No projects found. Please add a project first.', 'warning');
    openModal('modal-projects');
    return;
  }
  clearTaskForm();
  renderTaskForm();

  // Reset modal title to "ADD TASK"
  const modalTitle = document.getElementById('taskModalTitle');
  if (modalTitle) {
    modalTitle.textContent = 'ADD TASK';
  }

  openModal('modal-task');
}
window.openAddTaskModal = openAddTaskModal;

// ============================================
// File & Folder Attachment Functions
// ============================================

// Render attachments list in task modal
function renderTaskAttachments() {
  const container = document.getElementById('taskAttachmentsList');
  if (!container) return;

  if (state.taskAttachments.length === 0) {
    container.innerHTML = '<p class="help is-size-7 text-muted">No attachments</p>';
    return;
  }

  container.innerHTML = state.taskAttachments.map((att, index) => {
    const icon = att.type === 'folder' ? 'bx-folder' : 'bx-file';
    const label = att.type === 'folder' ? 'Folder' : 'File';
    return `
      <div class="attachment-item" style="display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem; background: #f8f8f8; border: 1px solid var(--border-black); border-radius: 4px; margin-bottom: 0.5rem;">
        <span class="icon is-small"><i class="bx ${icon}"></i></span>
        <span class="is-size-7" style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${att.path}">${att.path}</span>
        <button class="delete is-small" onclick="removeTaskAttachment(${index})" aria-label="Remove"></button>
      </div>
    `;
  }).join('');
}

// Add file attachment
window.addFileAttachment = async function() {
  try {
    const result = await API.pickFile();
    if (result.success && result.path) {
      state.taskAttachments.push({
        type: 'file',
        path: result.path
      });
      renderTaskAttachments();
      showToast('File attached!', 'success');
    }
  } catch (err) {
    showToast('Failed to pick file: ' + err.message, 'danger');
  }
};

// Add folder attachment
window.addFolderAttachment = async function() {
  try {
    const result = await API.pickFolder();
    if (result.success && result.path) {
      state.taskAttachments.push({
        type: 'folder',
        path: result.path
      });
      renderTaskAttachments();
      showToast('Folder attached!', 'success');
    }
  } catch (err) {
    showToast('Failed to pick folder: ' + err.message, 'danger');
  }
};

// Remove attachment
window.removeTaskAttachment = function(index) {
  state.taskAttachments.splice(index, 1);
  renderTaskAttachments();
};

// Render attachments in task detail modal (read-only view)
function renderTaskDetailAttachments(attachments) {
  const container = document.getElementById('taskDetailAttachments');
  if (!container) return;

  if (!attachments || attachments.length === 0) {
    container.innerHTML = '<p class="text-muted is-size-7">No attachments</p>';
    return;
  }

  container.innerHTML = attachments.map(att => {
    const icon = att.type === 'folder' ? 'bx-folder' : 'bx-file';
    const label = att.type === 'folder' ? 'Folder' : 'File';
    return `
      <div class="attachment-item-detail" style="display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem; background: #f8f8f8; border: 1px solid var(--border-black); border-radius: 4px; margin-bottom: 0.5rem;">
        <span class="icon is-small"><i class="bx ${icon}"></i></span>
        <span class="is-size-7" style="flex: 1; overflow: hidden; text-overflow: ellipsis;" title="${att.path}">${att.path}</span>
      </div>
    `;
  }).join('');
}

// Monaco Editor
async function openMonaco(taskId) {
  const task = findTask(taskId);
  if (!task) return;

  const proj = findProjectByTask(taskId);
  const projectName = proj ? proj.name : 'Unknown Project';

  debugLog('[OPEN MONACO] Task projectPath:', task.projectPath);
  state.monaco.taskId = task.id;
  state.monaco.projectPath = task.projectPath;
  state.monaco.currentPath = task.projectPath; // Track current browsing path
  debugLog('[OPEN MONACO] state.monaco.currentPath:', state.monaco.currentPath);
  debugLog('[OPEN MONACO] state.monaco.projectPath:', state.monaco.projectPath);

  // Update modal title with project name
  const monacoTitle = document.getElementById('monacoModalTitle');
  if (monacoTitle) {
    monacoTitle.textContent = `${projectName} - CODE EDITOR`;
  }

  // Open modal first
  openModal('modal-monaco');

  // Wait a bit for the modal to be fully visible and DOM to update
  await new Promise(resolve => setTimeout(resolve, 50));

  if (!state.monaco.loaded) {
    // Show loading spinner
    const loadingEl = document.getElementById('monaco-loading');
    if (loadingEl) loadingEl.style.display = 'flex';
    try {
      await loadMonaco();
    } catch (err) {
      debugError('[OPEN MONACO] Failed to load Monaco:', err);
      if (loadingEl) loadingEl.style.display = 'none';
      showToast('Failed to load code editor', 'danger');
      return;
    }
    // Hide loading spinner
    if (loadingEl) loadingEl.style.display = 'none';
  }

  // Always initialize/editor layout when opening modal
  initMonacoEditor();

  await loadMonacoFiles();
  startLiveServerPolling();
}

async function loadMonaco() {
  // If already loaded, resolve immediately
  if (state.monaco.loaded && window.monaco) {
    debugLog('[MONACO] Already loaded, skipping');
    return Promise.resolve();
  }

  // Check if loader script already exists in DOM (prevents duplicate loading)
  const existingLoader = document.querySelector('script[src*="monaco-editor"][src*="loader.js"]');
  if (existingLoader) {
    debugLog('[MONACO] Loader script already exists, waiting for load...');
    // Wait a bit for Monaco to initialize if it's already loading
    return new Promise((resolve) => {
      const checkMonaco = () => {
        if (window.monaco && window.monaco.editor) {
          debugLog('[MONACO] Monaco available from existing loader');
          state.monaco.loaded = true;
          state.monaco.loading = false;
          resolve();
        } else {
          setTimeout(checkMonaco, 50);
        }
      };
      checkMonaco();
    });
  }

  // If currently loading, wait for it to complete
  if (state.monaco.loading) {
    debugLog('[MONACO] Already loading, waiting...');
    return new Promise((resolve, reject) => {
      let checkInterval = null;
      let timeoutId = null;

      const cleanup = () => {
        if (checkInterval) {
          clearInterval(checkInterval);
          checkInterval = null;
        }
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
      };

      checkInterval = setInterval(() => {
        if (state.monaco.loaded && window.monaco) {
          cleanup();
          resolve();
        }
      }, 50);

      // Add timeout to prevent memory leak if loading never completes
      timeoutId = setTimeout(() => {
        cleanup();
        if (!state.monaco.loaded) {
          debugError('[MONACO] Loading timeout - forcing resolve');
          state.monaco.loading = false;
          resolve();
        }
      }, 30000); // 30 second timeout
    });
  }

  // Start loading
  state.monaco.loading = true;
  debugLog('[MONACO] Starting load from CDN...');

  return new Promise((resolve, reject) => {
    const loader = document.createElement('script');
    loader.id = 'monaco-loader-script'; // Add ID for easy detection
    loader.src = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs/loader.js';
    loader.onload = () => {
      debugLog('[MONACO] Loader script loaded, configuring...');
      window.require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs' } });
      window.require(['vs/editor/editor.main'], () => {
        debugLog('[MONACO] Monaco editor loaded successfully');
        state.monaco.loaded = true;
        state.monaco.loading = false;
        initMonacoEditor();
        resolve();
      });
    };
    loader.onerror = () => {
      debugError('[MONACO] Failed to load Monaco from CDN');
      state.monaco.loading = false;
      state.monaco.loaded = false;
      reject(new Error('Failed to load Monaco from CDN'));
    };
    document.head.appendChild(loader);
  });
}

function initMonacoEditor() {
  const container = document.getElementById('monaco-container');
  if (!container) {
    debugLog('[MONACO] Container not found');
    return;
  }

  debugLog('[MONACO] Container dimensions:', {
    offsetWidth: container.offsetWidth,
    offsetHeight: container.offsetHeight,
    display: getComputedStyle(container).display,
    visibility: getComputedStyle(container).visibility
  });

  // Check if container has valid dimensions
  if (container.offsetWidth === 0 || container.offsetHeight === 0) {
    debugLog('[MONACO] Container has no dimensions, waiting...');
    // Wait a bit and try again (max 10 retries)
    if (!container._initRetries) container._initRetries = 0;
    if (container._initRetries < 10) {
      container._initRetries++;
      setTimeout(() => initMonacoEditor(), 100);
      return;
    } else {
      debugError('[MONACO] Container still has no dimensions after retries, giving up');
      delete container._initRetries;
      return;
    }
  }
  delete container._initRetries;

  // Check if editor exists and container is valid
  if (state.monaco.editor) {
    debugLog('[MONACO] Editor already exists, reusing');
    // Verify the editor's container is still attached to DOM
    const editorDomNode = state.monaco.editor.getDomNode();
    const containerValid = editorDomNode && container.contains(editorDomNode);

    if (!containerValid) {
      debugLog('[MONACO] Editor DOM node not in container, recreating');
      try {
        state.monaco.editor.dispose();
      } catch (e) {
        // Ignore dispose errors
      }
      state.monaco.editor = null;
      // Fall through to create new editor
    } else {
      // Force layout update to handle container size changes
      try {
        state.monaco.editor.layout();
        debugLog('[MONACO] Layout updated successfully');
        return; // Done, no need to create new editor
      } catch (e) {
        debugError('[MONACO] Layout failed, recreating:', e);
        // If layout fails, dispose and recreate
        try {
          state.monaco.editor.dispose();
        } catch (e2) {
          // Ignore dispose errors
        }
        state.monaco.editor = null;
        // Fall through to create new editor
      }
    }
  }

  // Editor doesn't exist or was disposed - verify Monaco is loaded
  if (!window.monaco) {
    console.error('[MONACO] Monaco not loaded yet, cannot create editor');
    // Wait a bit and try again (max 10 retries)
    if (!container._monacoRetries) container._monacoRetries = 0;
    if (container._monacoRetries < 10) {
      container._monacoRetries++;
      setTimeout(() => initMonacoEditor(), 200);
      return;
    } else {
      debugError('[MONACO] Monaco still not loaded after retries, giving up');
      delete container._monacoRetries;
      return;
    }
  }
  delete container._monacoRetries;

  if (!state.monaco.editor) {
    debugLog('[MONACO] Creating new editor instance');
    // Clear container first to ensure clean state
    container.innerHTML = '';
    state.monaco.editor = window.monaco.editor.create(container, {
      value: '// Select a file to edit',
      language: 'javascript',
      theme: 'vs-dark',
      minimap: { enabled: false },
      fontSize: 14,
      lineNumbers: 'on',
      scrollBeyondLastLine: false,
      automaticLayout: true
    });
    debugLog('[MONACO] Editor created successfully');
  }
}

async function loadMonacoFiles() {
  try {
    const result = await API.listFiles(state.monaco.projectPath);
    state.monaco.files = (result.files || []).map(f => ({
      ...f,
      path: f.path || f.fullPath || `${state.monaco.projectPath}/${f.name}`,
      name: f.name,
      type: f.type || (f.name.includes('.') ? 'file' : 'directory')
    }));
    // Build the file tree
    state.monaco.fileTree = buildFileTree(state.monaco.files, state.monaco.projectPath);
    renderMonacoFiles();
  } catch (err) {
    debugError('Failed to load files:', err);
    showToast('Failed to load files', 'danger');
  }
}

function renderMonacoFiles() {
  const container = document.getElementById('monacoFilesList');
  const pathDisplay = document.getElementById('monacoCurrentPath');

  if (!container) return;

  // Update current path display
  if (pathDisplay) {
    pathDisplay.textContent = state.monaco.currentPath || state.monaco.projectPath || '/';
  }

  if (Object.keys(state.monaco.fileTree).length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">No files found</p>';
    return;
  }

  // Render the tree with project path as base
  container.innerHTML = renderFileTree(state.monaco.fileTree, 0, state.monaco.projectPath);
}

// Build file tree from flat file list
function buildFileTree(files, basePath = '') {
  const tree = {};

  files.forEach(file => {
    const relativePath = file.path.startsWith(basePath)
      ? file.path.substring(basePath.length).replace(/^\//, '')
      : file.path;

    if (!relativePath) return;

    const parts = relativePath.split('/');
    let current = tree;

    parts.forEach((part, index) => {
      if (!current[part]) {
        const isFile = index === parts.length - 1 && file.type !== 'directory';
        // Store the full absolute path in _file object
        current[part] = isFile ? { _file: { ...file, absolutePath: file.path } } : {};
      }
      if (index < parts.length - 1 || file.type === 'directory') {
        if (current[part]._file) current[part] = {};
        current = current[part];
      }
    });
  });

  return tree;
}

// Render file tree recursively
function renderFileTree(tree, depth, parentPath = '') {
  const entries = Object.entries(tree).sort(([a, valA], [b, valB]) => {
    const aIsFile = '_file' in valA;
    const bIsFile = '_file' in valB;
    if (aIsFile && !bIsFile) return 1;
    if (!aIsFile && bIsFile) return -1;
    return a.localeCompare(b);
  });

  if (entries.length === 0) return '';

  return entries.map(([name, value]) => {
    const isFile = '_file' in value;
    // Build absolute path
    const fullPath = parentPath ? `${parentPath}/${name}` : name;
    const isExpanded = state.monaco.expandedFolders.has(fullPath);
    const isSelected = state.monaco.currentFile === fullPath;

    if (isFile) {
      const file = value._file;
      // Use stored absolute path if available, otherwise use constructed path
      const absolutePath = file.absolutePath || fullPath;
      const icon = getFileIcon(file.name);
      const escapedPath = absolutePath.replace(/'/g, "\\'").replace(/\\/g, '\\\\');
      return `
        <div class="file-tree-item file ${isSelected ? 'selected' : ''}"
             style="padding-left: ${depth * 16 + 8}px">
          <span class="tree-toggle invisible"></span>
          <span class="icon"><i class="bx ${icon}"></i></span>
          <span class="truncate" style="flex: 1" onclick="openMonacoFile('${escapedPath}')">${name}</span>
          <span class="file-actions" onclick="event.stopPropagation()">
            <span class="icon is-small" style="cursor: pointer; margin-left: 4px;" onclick="renameMonacoItem('${escapedPath}', false)" title="Rename">
              <i class="bx bx-edit"></i>
            </span>
            <span class="icon is-small has-text-danger" style="cursor: pointer; margin-left: 4px;" onclick="deleteMonacoItem('${escapedPath}', false)" title="Delete">
              <i class="bx bx-trash"></i>
            </span>
          </span>
        </div>
      `;
    } else {
      // Directory
      const children = Object.keys(value).length > 0 ? renderFileTree(value, depth + 1, fullPath) : '';
      const isCurrentPath = state.monaco.currentPath === fullPath;
      const escapedPath = fullPath.replace(/'/g, "\\'").replace(/\\/g, '\\\\');
      return `
        <div>
          <div class="file-tree-item folder ${isCurrentPath ? 'selected' : ''}"
               style="padding-left: ${depth * 16 + 8}px">
            <span class="tree-toggle ${isExpanded ? 'expanded' : ''} ${children ? '' : 'invisible'}"
                  onclick="toggleFolder('${escapedPath}')">
              <i class="bx bx-chevron-right"></i>
            </span>
            <span class="icon" onclick="toggleFolder('${escapedPath}')"><i class="bx ${isExpanded ? 'bx-folder-open' : 'bx-folder'}"></i></span>
            <span class="truncate" style="flex: 1" onclick="toggleFolder('${escapedPath}')">${name}</span>
            <span class="file-actions" onclick="event.stopPropagation()">
              <span class="icon is-small" style="cursor: pointer; margin-left: 4px;" onclick="renameMonacoItem('${escapedPath}', true)" title="Rename">
                <i class="bx bx-edit"></i>
              </span>
              <span class="icon is-small has-text-danger" style="cursor: pointer; margin-left: 4px;" onclick="deleteMonacoItem('${escapedPath}', true)" title="Delete">
                <i class="bx bx-trash"></i>
              </span>
            </span>
          </div>
          <div class="file-tree-children" style="display: ${isExpanded ? 'block' : 'none'};">
            ${children}
          </div>
        </div>
      `;
    }
  }).join('');
}

// Get file icon based on extension
function getFileIcon(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  const iconMap = {
    'js': 'bx-bracket',
    'ts': 'bx-bracket',
    'jsx': 'bx-bracket',
    'tsx': 'bx-bracket',
    'html': 'bx-html5',
    'css': 'bx-css3',
    'json': 'bx-data',
    'md': 'bx-file',
    'txt': 'bx-file',
    'py': 'bx-code-alt',
    'go': 'bx-code-alt',
    'rs': 'bx-code-alt',
    'java': 'bx-code-alt',
    'cpp': 'bx-code-alt',
    'c': 'bx-code-alt',
    'h': 'bx-code-alt',
    'php': 'bx-code-alt',
    'rb': 'bx-code-alt',
    'vue': 'bx-vuejs',
    'svg': 'bx-image',
    'png': 'bx-image',
    'jpg': 'bx-image',
    'jpeg': 'bx-image',
    'gif': 'bx-image',
    'woff': 'bx-font',
    'woff2': 'bx-font',
    'ttf': 'bx-font',
    'eot': 'bx-font',
  };
  return iconMap[ext] || 'bx-file';
}

// Toggle folder expansion
window.toggleFolder = function (folderPath) {
  debugLog('[TOGGLE FOLDER] folderPath:', folderPath);
  debugLog('[TOGGLE FOLDER] Is absolute:', folderPath.startsWith('/'));

  if (state.monaco.expandedFolders.has(folderPath)) {
    state.monaco.expandedFolders.delete(folderPath);
  } else {
    state.monaco.expandedFolders.add(folderPath);
  }
  // Set as current path for creating new files/folders
  state.monaco.currentPath = folderPath;
  debugLog('[TOGGLE FOLDER] Set currentPath to:', state.monaco.currentPath);
  renderMonacoFiles();
};

// Navigate to a directory (for compatibility)
window.navigateToDirectory = async function (dirPath) {
  // Expand the folder
  state.monaco.expandedFolders.add(dirPath);
  state.monaco.currentPath = dirPath;
  renderMonacoFiles();
};

// Navigate to parent directory
window.navigateToParent = async function () {
  const current = state.monaco.currentPath || state.monaco.projectPath;
  const parent = current.split('/').slice(0, -1).join('/') || '/';
  state.monaco.currentPath = parent;
  await loadMonacoFiles();
};

// Navigate to project root
window.navigateToRoot = async function () {
  state.monaco.currentPath = state.monaco.projectPath;
  await loadMonacoFiles();
};

// Create new file
window.createNewFile = async function () {
  const currentPath = state.monaco.currentPath || state.monaco.projectPath;
  const fileName = prompt('Enter file name:', 'untitled.js');

  if (!fileName) return;

  const fullPath = currentPath.endsWith('/')
    ? `${currentPath}${fileName}`
    : `${currentPath}/${fileName}`;

  debugLog('[CREATE FILE] Path:', fullPath);
  debugLog('[CREATE FILE] Current path:', currentPath);

  try {
    const createResult = await API.createFile(fullPath, '');
    debugLog('[CREATE FILE] Result:', createResult);
    showToast('File created!', 'success');
    await loadMonacoFiles();
    // Small delay to ensure file is written
    await new Promise(resolve => setTimeout(resolve, 200));
    // Open the new file - use empty content if read fails
    try {
      await openMonacoFile(fullPath);
    } catch (readErr) {
      debugLog('[CREATE FILE] Read failed, opening with empty content:', readErr);
      // File was created but read failed - open with empty content
      openMonacoFileWithContent(fullPath, '');
    }
  } catch (err) {
    debugError('[CREATE FILE] Error:', err);
    showToast(err.toString(), 'danger');
  }
};

// Create new folder
window.createNewFolder = async function () {
  const currentPath = state.monaco.currentPath || state.monaco.projectPath;
  const folderName = prompt('Enter folder name:', 'new-folder');

  if (!folderName) return;

  const fullPath = currentPath.endsWith('/')
    ? `${currentPath}${folderName}`
    : `${currentPath}/${folderName}`;

  try {
    await API.createFolder(fullPath);
    showToast('Folder created!', 'success');
    await loadMonacoFiles();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Delete file or folder
window.deleteMonacoItem = async function (itemPath, isFolder = false) {
  const itemType = isFolder ? 'folder' : 'file';
  const itemName = itemPath.split('/').pop();

  debugLog('[DELETE] Item path:', itemPath);

  if (!confirm(`Are you sure you want to delete ${itemType} "${itemName}"?`)) {
    return;
  }

  try {
    debugLog('[DELETE] Calling API.deleteFile with:', itemPath);
    await API.deleteFile(itemPath);
    showToast(`${itemType.charAt(0).toUpperCase() + itemType.slice(1)} deleted!`, 'success');
    await loadMonacoFiles();
    // If the deleted item is currently open, clear the editor
    if (state.monaco.currentFile === itemPath && state.monaco.editor) {
      state.monaco.editor.setValue('');
      state.monaco.currentFile = null;
    }
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Rename file or folder
window.renameMonacoItem = async function (itemPath, isFolder = false) {
  const itemType = isFolder ? 'folder' : 'file';
  const oldName = itemPath.split('/').pop();
  const newName = prompt(`Enter new name for ${itemType}:`, oldName);

  if (!newName || newName === oldName) return;

  const dirPath = itemPath.substring(0, itemPath.lastIndexOf('/'));
  const newPath = dirPath.endsWith('/')
    ? `${dirPath}${newName}`
    : `${dirPath}/${newName}`;

  try {
    await API.renameFile(itemPath, newPath);
    showToast(`${itemType.charAt(0).toUpperCase() + itemType.slice(1)} renamed!`, 'success');
    await loadMonacoFiles();
    // If the renamed item is currently open, update the current file path
    if (state.monaco.currentFile === itemPath) {
      state.monaco.currentFile = newPath;
    }
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Open Monaco file with direct content (bypasses file read)
function openMonacoFileWithContent(filePath, content = '') {
  // filePath should always be absolute now
  state.monaco.currentFile = filePath;

  if (state.monaco.editor) {
    const ext = filePath.split('.').pop();
    const langMap = { js: 'javascript', ts: 'typescript', py: 'python', go: 'go', rs: 'rust', java: 'java', cpp: 'cpp', c: 'c', html: 'html', css: 'css', json: 'json', md: 'markdown' };
    state.monaco.editor.setValue(content);
    window.monaco.editor.setModelLanguage(state.monaco.editor.getModel(), langMap[ext] || 'plaintext');
  }
  renderMonacoFiles();
}

window.openMonacoFile = async function (filePath) {
  try {
    // filePath should always be absolute now
    debugLog('[OPEN FILE] Path:', filePath);
    debugLog('[OPEN FILE] Starts with /:', filePath.startsWith('/'));

    const result = await API.readFile(filePath);
    state.monaco.currentFile = filePath;

    if (state.monaco.editor) {
      const ext = filePath.split('.').pop();
      const langMap = { js: 'javascript', ts: 'typescript', py: 'python', go: 'go', rs: 'rust', java: 'java', cpp: 'cpp', c: 'c', html: 'html', css: 'css', json: 'json', md: 'markdown' };
      state.monaco.editor.setValue(result.content);
      window.monaco.editor.setModelLanguage(state.monaco.editor.getModel(), langMap[ext] || 'plaintext');
    }
    renderMonacoFiles();
  } catch (err) {
    debugError('[OPEN FILE] Error:', err);
    showToast(err.toString(), 'danger');
  }
};

async function saveMonacoFile() {
  if (!state.monaco.currentFile || !state.monaco.editor) return;
  try {
    const content = state.monaco.editor.getValue();
    await API.writeFile(state.monaco.currentFile, content);
    showToast('File saved!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// Open real terminal from Monaco editor
async function openMonacoTerminal() {
  if (!state.monaco.taskId) {
    showToast('No task selected', 'warning');
    return;
  }
  try {
    const task = findTask(state.monaco.taskId);
    if (!task) return;
    await API.openTerminal(state.monaco.taskId, task.projectPath);
    showToast('Terminal opened!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// Open terminal logs view from Monaco editor
function openMonacoLogs() {
  if (!state.monaco.taskId) {
    showToast('No task selected', 'warning');
    return;
  }
  // Close Monaco modal
  closeModal('modal-monaco');
  // Open task detail modal and switch to logs tab
  openTaskDetailModal(state.monaco.taskId);
  setTimeout(() => {
    switchTaskDetailTab('logs');
  }, 100);
}

// ============================================
// Live Server Functions
// ============================================

async function checkLiveServerStatus() {
  if (!state.monaco.taskId) return;

  try {
    const status = await API.getLiveServerStatus(state.monaco.taskId);
    state.monaco.liveServerRunning = status.running;
    state.monaco.liveServerUrl = status.url || null;
    updateLiveServerUI();
  } catch (err) {
    console.error('[LIVE SERVER] Failed to check status:', err);
  }
}

function startLiveServerPolling() {
  // Clear existing interval
  stopLiveServerPolling();

  // Check immediately
  checkLiveServerStatus();

  // Set up polling every 5 seconds - tracked by memoryTracker
  state.monaco.liveServerInterval = memoryTracker.addInterval(setInterval(checkLiveServerStatus, 5000));
}

function stopLiveServerPolling() {
  if (state.monaco.liveServerInterval) {
    clearInterval(state.monaco.liveServerInterval);
    state.monaco.liveServerInterval = null;
  }
}

function updateLiveServerUI() {
  const btn = document.getElementById('btnLiveServer');
  const btnText = document.getElementById('btnLiveServerText');
  const statusEl = document.getElementById('liveServerStatus');

  debugLog('[LIVE SERVER UI] updateLiveServerUI called');
  debugLog('[LIVE SERVER UI] liveServerRunning:', state.monaco.liveServerRunning);
  debugLog('[LIVE SERVER UI] liveServerUrl:', state.monaco.liveServerUrl);
  debugLog('[LIVE SERVER UI] openServerUrl:', state.monaco.openServerUrl);

  if (!btn || !btnText) {
    debugLog('[LIVE SERVER UI] Button elements not found');
    return;
  }

  if (state.monaco.liveServerRunning && state.monaco.liveServerUrl) {
    // Server is running - show stop button
    debugLog('[LIVE SERVER UI] Setting button to STOP state');
    btn.classList.remove('is-success');
    btn.classList.add('is-danger');
    btnText.textContent = 'STOP SERVER';
    if (statusEl) {
      const displayUrl = state.monaco.openServerUrl || state.monaco.liveServerUrl;
      statusEl.innerHTML = '<a href="' + displayUrl + '" target="_blank" style="color: #48c774;">Running at ' + displayUrl + '</a>';
      debugLog('[LIVE SERVER UI] Status updated with URL:', displayUrl);
    }
  } else {
    // Server is not running - show start button
    debugLog('[LIVE SERVER UI] Setting button to START state');
    btn.classList.remove('is-danger');
    btn.classList.add('is-success');
    btnText.textContent = 'LIVE SERVER';
    if (statusEl) {
      statusEl.textContent = '';
    }
  }
}

window.toggleLiveServer = async function () {
  debugLog('[LIVE SERVER] Toggle clicked');
  debugLog('[LIVE SERVER] taskId:', state.monaco.taskId);
  debugLog('[LIVE SERVER] projectPath:', state.monaco.projectPath);
  debugLog('[LIVE SERVER] currentFile:', state.monaco.currentFile);
  debugLog('[LIVE SERVER] liveServerRunning:', state.monaco.liveServerRunning);

  if (!state.monaco.taskId || !state.monaco.projectPath) {
    debugError('[LIVE SERVER] Missing taskId or projectPath');
    showToast('No task selected', 'warning');
    return;
  }

  const btn = document.getElementById('btnLiveServer');
  const btnText = document.getElementById('btnLiveServerText');

  // Show loading state
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = 'WORKING...';

  try {
    if (state.monaco.liveServerRunning) {
      // Stop the server
      debugLog('[LIVE SERVER] Stopping server...');
      showToast('Stopping live server...', 'info');
      const stopResult = await API.stopLiveServer(state.monaco.taskId);
      debugLog('[LIVE SERVER] Stop result:', stopResult);
      state.monaco.liveServerRunning = false;
      state.monaco.liveServerUrl = null;
      showToast('Live server stopped!', 'success');
    } else {
      // Start the server - pass current file if one is open
      debugLog('[LIVE SERVER] Starting server...');
      const startFile = state.monaco.currentFile || null;
      debugLog('[LIVE SERVER] Calling API.startLiveServer with:', {
        taskId: state.monaco.taskId,
        projectPath: state.monaco.projectPath,
        startFile: startFile
      });
      showToast('Starting live server...', 'info');

      const result = await API.startLiveServer(state.monaco.taskId, state.monaco.projectPath, startFile);
      console.log('[LIVE SERVER] Start result:', result);

      // Update state with server info
      state.monaco.liveServerRunning = true;
      state.monaco.liveServerUrl = result.url;
      state.monaco.openServerUrl = result.openUrl || result.url;

      console.log('[LIVE SERVER] Server running, updating UI');
      console.log('[LIVE SERVER] URL:', result.url);
      console.log('[LIVE SERVER] Open URL:', state.monaco.openServerUrl);

      showToast('Live server started!', 'success');

      // Auto-open in new tab with the file-specific URL if available
      const openUrl = result.openUrl || result.url;
      console.log('[LIVE SERVER] Opening new tab with URL:', openUrl);
      setTimeout(() => {
        window.open(openUrl, '_blank');
      }, 500);
    }
    updateLiveServerUI();
  } catch (err) {
    console.error('[LIVE SERVER] Error:', err);
    showToast(err.message || 'Failed to toggle live server', 'danger');
    // Reset button state on error
    updateLiveServerUI();
  } finally {
    if (btn) btn.disabled = false;
  }
};

// Drag and drop
function initDragDrop() {
  // Use the same columns logic as renderBoardView for consistency
  const columns = state.currentBoard?.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ];

  columns.forEach(col => {
    const el = document.getElementById(col.id);
    if (!el) {
      console.log('[DRAGDROP] Column element not found:', col.id);
      return;
    }

    // Remove existing sortable instance if any
    if (el._sortable) {
      el._sortable.destroy();
    }

    console.log('[DRAGDROP] Initializing sortable for column:', col.id);

    // Create new sortable instance for task cards within this column
    // This enables both:
    // 1. Reordering tasks within the same column
    // 2. Moving tasks between different columns (via group: 'board')
    el._sortable = new Sortable(el, {
      group: 'board',        // Shared group enables cross-column dragging
      animation: 150,         // Smooth animation during drag
      ghostClass: 'dragging', // CSS class for the dragged element
      delay: 0,               // No delay - start drag immediately
      delayOnTouchOnly: true, // Add delay only on touch devices to prevent scrolling interference
      removeOnSpill: false,   // Don't remove element when dropped outside
      onStart: (evt) => {
        console.log('[DRAG] Drag started for task:', evt.item.dataset.taskId);
        // Add dragging class to prevent click from firing
        evt.item.classList.add('is-dragging');
      },
      onEnd: async (evt) => {
        // Remove dragging class
        evt.item.classList.remove('is-dragging');
        const taskId = evt.item.dataset.taskId;
        const newStatus = evt.to.id;
        const oldStatus = evt.from.id;

        // Only update if the task actually moved (different column or different position)
        if (evt.from === evt.to && evt.oldIndex === evt.newIndex) {
          return; // No change - nothing to do
        }

        try {
          // Collect all task IDs from both columns to get the complete new state
          // This ensures we preserve the order of all tasks
          const allTasks = [];

          // Get tasks from the source column (before the move)
          const fromCards = evt.from.querySelectorAll('.task-card');
          fromCards.forEach(card => {
            const id = card.dataset.taskId;
            if (id && id !== taskId) { // Skip the moved task
              allTasks.push({ id, status: oldStatus });
            }
          });

          // Get tasks from the target column (after the move, including the moved task)
          const toCards = evt.to.querySelectorAll('.task-card');
          const columnTasks = [];
          toCards.forEach(card => {
            const id = card.dataset.taskId;
            if (id) {
              allTasks.push({ id, status: newStatus });
              columnTasks.push(id);
            }
          });

          // If moving to a different column, we need to send the order for both columns
          let columnOrder = columnTasks;
          if (evt.from !== evt.to) {
            // Collect from column order (without the moved task)
            const fromColumnTasks = Array.from(evt.from.querySelectorAll('.task-card'))
              .map(card => card.dataset.taskId)
              .filter(id => id);

            // Send both column orders for proper reconstruction
            columnOrder = {
              to: columnTasks,
              from: fromColumnTasks,
              toStatus: newStatus,
              fromStatus: oldStatus
            };
          }

          console.log('[DRAG] Moving task:', taskId, 'from', oldStatus, 'to', newStatus);
          console.log('[DRAG] Column order:', columnOrder);

          // Move task to new column/reorder
          await API.moveTask(state.currentBoard.id, taskId, newStatus, null, columnOrder);
          // Reload board to sync with server state (this ensures UI is consistent)
          await selectBoard(state.currentBoard.id);
        } catch (err) {
          debugError('Move task error:', err);
          showToast(err.toString(), 'danger');
          // Revert the UI on error by reloading the board
          await selectBoard(state.currentBoard.id);
        }
      }
    });
  });
}

// Initialize Sortable for a single column (used by virtual scrolling load more)
window.initSortableForColumn = function(status) {
  const el = document.getElementById(status);
  if (!el || typeof Sortable === 'undefined') return;

  // Remove existing sortable instance if any
  if (el._sortable) {
    el._sortable.destroy();
  }

  // Create new sortable instance for task cards within this column
  el._sortable = new Sortable(el, {
    group: 'board',        // Shared group enables cross-column dragging
    animation: 150,         // Smooth animation during drag
    ghostClass: 'dragging', // CSS class for the dragged element
    delay: 0,               // No delay - start drag immediately
    delayOnTouchOnly: true, // Add delay only on touch devices to prevent scrolling interference
    removeOnSpill: false,   // Don't remove element when dropped outside
    onEnd: async (evt) => {
      const taskId = evt.item.dataset.taskId;
      const newStatus = evt.to.id;
      const oldStatus = evt.from.id;

      // Only update if the task actually moved (different column or different position)
      if (evt.from === evt.to && evt.oldIndex === evt.newIndex) {
        return; // No change - nothing to do
      }

      try {
        // Collect all task IDs from both columns to get the complete new state
        const allTasks = [];

        // Get tasks from the source column (before the move)
        const fromCards = evt.from.querySelectorAll('.task-card');
        fromCards.forEach(card => {
          const id = card.dataset.taskId;
          if (id && id !== taskId) { // Skip the moved task
            allTasks.push({ id, status: oldStatus });
          }
        });

        // Get tasks from the target column (after the move, including the moved task)
        const toCards = evt.to.querySelectorAll('.task-card');
        const columnTasks = [];
        toCards.forEach(card => {
          const id = card.dataset.taskId;
          if (id) {
            allTasks.push({ id, status: newStatus });
            columnTasks.push(id);
          }
        });

        // If moving to a different column, we need to send the order for both columns
        let columnOrder = columnTasks;
        if (evt.from !== evt.to) {
          // Collect from column order (without the moved task)
          const fromColumnTasks = [];
          fromCards.forEach(card => {
            const id = card.dataset.taskId;
            if (id && id !== taskId) {
              fromColumnTasks.push(id);
            }
          });

          // Build the complete columnOrder object for both columns
          const allColumns = state.currentBoard?.columns || [
            { id: 'todo', name: 'To Do', color: 'antiquewhite' },
            { id: 'inprogress', name: 'In Progress', color: 'aqua' },
            { id: 'done', name: 'Done', color: 'darkseagreen' }
          ];

          columnOrder = {};
          allColumns.forEach(col => {
            if (col.id === newStatus) {
              columnOrder[col.id] = columnTasks;
            } else if (col.id === oldStatus) {
              columnOrder[col.id] = fromColumnTasks;
            } else {
              // For other columns, get current order
              const otherEl = document.getElementById(col.id);
              if (otherEl) {
                columnOrder[col.id] = Array.from(otherEl.querySelectorAll('.task-card')).map(c => c.dataset.taskId);
              }
            }
          });
        }

        debugLog('[DRAG] Moving task:', taskId, 'from', oldStatus, 'to', newStatus);
        debugLog('[DRAG] Column order:', columnOrder);

        // Move task to new column/reorder
        await API.moveTask(state.currentBoard.id, taskId, newStatus, null, columnOrder);
        // Reload board to sync with server state
        await selectBoard(state.currentBoard.id);
      } catch (err) {
        debugError('Move task error:', err);
        showToast(err.toString(), 'danger');
        // Revert the UI on error by reloading the board
        await selectBoard(state.currentBoard.id);
      }
    }
  });
};

// Attach all event listeners
function attachEventListeners() {
  // Board selector
  const boardSelector = document.getElementById('boardSelector');
  if (boardSelector) {
    boardSelector.addEventListener('change', (e) => selectBoard(e.target.value));
  }

  // Mobile menu toggle
  const burger = document.getElementById('navbarBurger');
  if (burger) {
    burger.addEventListener('click', () => {
      state.mobileMenuOpen = !state.mobileMenuOpen;
      burger.classList.toggle('is-active', state.mobileMenuOpen);
      const menu = document.getElementById('navbarMenu');
      if (menu) menu.classList.toggle('is-active', state.mobileMenuOpen);
    });
  }

  // Board modal buttons
  document.getElementById('btnCreateBoard')?.addEventListener('click', createBoard);
  document.getElementById('openBoardModal')?.addEventListener('click', () => {
    document.getElementById('newBoardName').value = '';
    openModal('modal-board');
  });
  document.getElementById('editBoardBtn')?.addEventListener('click', openEditBoardModal);
  document.getElementById('btnSaveBoardEdit')?.addEventListener('click', saveBoardEdit);

  // Enter key support for add board modal
  const newBoardNameInput = document.getElementById('newBoardName');
  if (newBoardNameInput) {
    newBoardNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        createBoard();
      }
    });
  }

  // Projects modal buttons
  document.getElementById('openProjectsModal')?.addEventListener('click', () => {
    renderProjectsModal();
    openModal('modal-projects');
  });

  // Project modal buttons
  document.getElementById('openProjectModal')?.addEventListener('click', () => {
    clearProjectForm();
    openModal('modal-project');
    closeModal('modal-projects');
  });
  document.getElementById('btnSaveProject')?.addEventListener('click', saveProject);

  // Columns modal buttons
  document.getElementById('btnAddColumn')?.addEventListener('click', window.addColumn);
  document.getElementById('btnSaveColumns')?.addEventListener('click', saveColumns);

  // Live folder validation
  const projectPathInput = document.getElementById('projectPath');
  if (projectPathInput) {
    projectPathInput.addEventListener('input', validateProjectPath);
    projectPathInput.addEventListener('blur', validateProjectPath);
  }

  // Task modal buttons
  document.getElementById('openTaskModal')?.addEventListener('click', openAddTaskModal);
  document.getElementById('btnSaveTask')?.addEventListener('click', saveTask);

  // Monaco modal buttons
  document.getElementById('btnSaveMonaco')?.addEventListener('click', saveMonacoFile);
  document.getElementById('btnMonacoTerminal')?.addEventListener('click', openMonacoTerminal);
  document.getElementById('btnMonacoLogs')?.addEventListener('click', openMonacoLogs);

  // Task detail modal buttons
  document.getElementById('btnRefreshTaskLogs')?.addEventListener('click', refreshTaskLogs);
  document.getElementById('btnInterruptTerminal')?.addEventListener('click', interruptTerminal);
  document.getElementById('btnPasteTerminal')?.addEventListener('click', pasteToTerminal);
  document.getElementById('btnPasteImageTerminal')?.addEventListener('click', pasteImageToTerminal);

  // Edit Code button in task detail modal
  document.getElementById('btnEditCodeFromLogs')?.addEventListener('click', () => {
    if (state.taskDetail.taskId) {
      handleTaskAction(state.taskDetail.taskId, 'edit');
    }
  });

  // Edit Task button in task detail modal
  document.getElementById('btnEditTaskFromDetail')?.addEventListener('click', () => {
    if (state.taskDetail.taskId) {
      handleTaskAction(state.taskDetail.taskId, 'editTask');
    }
  });

  // Task detail modal tabs
  document.querySelectorAll('.task-detail-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      switchTaskDetailTab(tab.dataset.tab);
    });
  });

  // Close modal buttons
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      const modalId = btn.dataset.close;
      closeModal(modalId);
    });
  });

  // Close modal on background click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('is-active');
      }
    });
  });

  // Theme toggle button
  const themeToggleBtn = document.getElementById('themeToggle');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', toggleTheme);
  }

  // View toggle button (Card View / Terminal View)
  const viewToggleBtn = document.getElementById('viewToggle');
  if (viewToggleBtn) {
    viewToggleBtn.addEventListener('click', toggleViewMode);
    // Set initial button state based on loaded view mode
    if (state.viewMode === 'card') {
      viewToggleBtn.innerHTML = '<span class="icon"><i class="bx bx-grid-alt"></i></span><span>Card View</span>';
      viewToggleBtn.title = 'Switch to Terminal View';
    } else {
      viewToggleBtn.innerHTML = '<span class="icon"><i class="bx bx-terminal"></i></span><span>Terminal View</span>';
      viewToggleBtn.title = 'Switch to Card View';
    }
  }

  // Listen for localStorage changes (for multi-tab sync)
  const storageHandler = (e) => {
    if (e.key === THEME_STORAGE_KEY && e.newValue) {
      const newTheme = e.newValue === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
      applyTheme(newTheme);
      debugLog(`Theme synced from localStorage: ${newTheme}`);
    } else if (e.key === 'truthboard-viewmode' && e.newValue) {
      // Sync view mode across tabs
      if (e.newValue === 'card' || e.newValue === 'terminal') {
        state.viewMode = e.newValue;
        // Update button state
        const viewToggleBtn = document.getElementById('viewToggle');
        if (viewToggleBtn) {
          if (state.viewMode === 'card') {
            viewToggleBtn.innerHTML = '<span class="icon"><i class="bx bx-grid-alt"></i></span><span>Card View</span>';
            viewToggleBtn.title = 'Switch to Terminal View';
          } else {
            viewToggleBtn.innerHTML = '<span class="icon"><i class="bx bx-terminal"></i></span><span>Terminal View</span>';
            viewToggleBtn.title = 'Switch to Card View';
          }
        }
        renderBoardView();
        debugLog(`View mode synced from localStorage: ${e.newValue}`);
      }
    }
  };
  memoryTracker.addEventListener(window, 'storage', storageHandler);
}

function attachTaskButtonListeners() {
  // Task buttons are handled via onclick attributes in HTML
}

// Mobile menu
function toggleMobileMenu() {
  state.mobileMenuOpen = !state.mobileMenuOpen;
  const burger = document.getElementById('navbarBurger');
  const menu = document.getElementById('navbarMenu');
  if (burger) burger.classList.toggle('is-active', state.mobileMenuOpen);
  if (menu) menu.classList.toggle('is-active', state.mobileMenuOpen);
}

// ============================================
// DARK/LIGHT THEME SYSTEM
// ============================================

const THEME_STORAGE_KEY = 'truthboard-theme';
const THEMES = {
  LIGHT: 'light',
  DARK: 'dark'
};

// Get current theme from localStorage or default to light
function getCurrentTheme() {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  return savedTheme && (savedTheme === THEMES.LIGHT || savedTheme === THEMES.DARK)
    ? savedTheme
    : THEMES.LIGHT;
}

// Apply theme to the document
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  state.currentTheme = theme;
  debugLog(`Theme applied: ${theme}`);
}

// Toggle between light and dark themes
function toggleTheme() {
  const currentTheme = getCurrentTheme();
  const newTheme = currentTheme === THEMES.LIGHT ? THEMES.DARK : THEMES.LIGHT;
  applyTheme(newTheme);
}

// Initialize theme on page load
function initTheme() {
  const theme = getCurrentTheme();
  applyTheme(theme);
}

// Export theme functions to window
window.toggleTheme = toggleTheme;
window.applyTheme = applyTheme;

// Initialization
async function init() {
  // Initialize theme first
  initTheme();

  // Load saved view mode preference
  try {
    const savedViewMode = localStorage.getItem('truthboard-viewmode');
    if (savedViewMode === 'card' || savedViewMode === 'terminal') {
      state.viewMode = savedViewMode;
      debugLog(`Restored view mode: ${savedViewMode}`);
    }
  } catch (err) {
    debugError('Failed to load view mode preference:', err);
  }

  try {
    state.systemInfo = await API.getSystemInfo();
  } catch (err) {
    debugLog('Using default system info');
  }

  // Initialize Quill Rich Text Editor
  initQuillEditor();

  // Initialize audio context (will be activated on first user interaction)
  initAudioContext();

  await loadBoards();
  attachEventListeners();
  debugLog('TruthBoard initialized successfully');
}

// Initialize Quill Rich Text Editor
function initQuillEditor() {
  const container = document.getElementById('quill-editor-container');
  if (container && typeof Quill !== 'undefined' && !state.quill.editor) {
    state.quill.editor = new Quill('#quill-editor-container', {
      theme: 'snow',
      modules: {
        toolbar: {
          container: [
            [{ 'header': [1, 2, 3, false] }],
            ['bold', 'italic', 'underline', 'strike'],
            ['blockquote', 'code-block'],
            [{ 'list': 'ordered'}, { 'list': 'bullet' }],
            [{ 'color': [] }, { 'background': [] }],
            ['link', 'image'],
            ['clean']
          ],
          handlers: {
            image: function () {
              // Create a file input for image selection
              const input = document.createElement('input');
              input.setAttribute('type', 'file');
              input.setAttribute('accept', 'image/*');
              input.click();

              input.onchange = async () => {
                const file = input.files[0];
                if (file) {
                  try {
                    // Show loading indicator
                    const range = state.quill.editor.getSelection(true);
                    state.quill.editor.insertText(range.index, 'Uploading image...');
                    const placeholderIndex = range.index;

                    // Convert file to base64
                    const reader = new FileReader();
                    reader.onload = async () => {
                      const base64 = reader.result;

                      // Get task ID for this upload
                      const taskId = document.getElementById('taskEditId')?.value || 'temp-' + Date.now();
                      const cleanTaskId = taskId.replace('task-', '');

                      try {
                        const data = await API.uploadAttachment(base64, cleanTaskId);

                        if (data.success) {
                          // Delete the placeholder text
                          state.quill.editor.deleteText(placeholderIndex, 'Uploading image...'.length);

                          // Insert the image with server URL
                          const serverUrl = window.location.origin + data.relativePath;
                          state.quill.editor.insertEmbed(placeholderIndex, 'image', serverUrl);

                          // Add a newline after the image
                          state.quill.editor.insertText(placeholderIndex + 1, '\n');

                          showToast('Image uploaded successfully!', 'success');
                        } else {
                          throw new Error(data.error || 'Upload failed');
                        }
                      } catch (err) {
                        // Delete the placeholder and show error
                        state.quill.editor.deleteText(placeholderIndex, 'Uploading image...'.length);
                        showToast('Failed to upload image: ' + err.message, 'danger');
                      }
                    };
                    reader.readAsDataURL(file);
                  } catch (err) {
                    showToast('Error processing image: ' + err.message, 'danger');
                  }
                }
              };
            }
          }
        }
      },
      placeholder: 'Add task details...'
    });

    // Sync Quill content to hidden textarea for form submission
    state.quill.editor.on('text-change', function () {
      const textarea = document.getElementById('taskDescription');
      if (textarea) {
        textarea.value = state.quill.editor.root.innerHTML;
      }
    });

    // Track Quill event handlers for cleanup
    const pasteHandler = async (e) => {
      const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
      if (!items) return;

      let hasImage = false;
      for (let item of items) {
        if (item.type.indexOf('image') !== -1) {
          hasImage = true;
          break;
        }
      }

      if (hasImage) {
        e.preventDefault();
        e.stopPropagation();

        // Get cursor position for paste
        const range = state.quill.editor.getSelection(true) || { index: 0 };

        // Find all image items and process them
        for (let item of items) {
          if (item.type.indexOf('image') === -1) continue;

          const file = item.getAsFile();
          if (!file) continue;

          // Show loading indicator
          const placeholderIndex = range.index;
          state.quill.editor.insertText(placeholderIndex, '⏳ Uploading...');
          const placeholderLength = '⏳ Uploading...'.length;

          // Upload the image
          const reader = new FileReader();
          reader.onload = async () => {
            const base64 = reader.result;
            const taskId = document.getElementById('taskEditId')?.value || 'temp-' + Date.now();
            const cleanTaskId = taskId.replace('task-', '');

            try {
              const data = await API.uploadAttachment(base64, cleanTaskId);

              if (data.success) {
                // Delete the placeholder and insert the actual image
                state.quill.editor.deleteText(placeholderIndex, placeholderLength);
                const serverUrl = window.location.origin + data.relativePath;
                state.quill.editor.insertEmbed(placeholderIndex, 'image', serverUrl);
                state.quill.editor.insertText(placeholderIndex + 1, '\n');
              } else {
                throw new Error(data.error || 'Upload failed');
              }
            } catch (err) {
              state.quill.editor.deleteText(placeholderIndex, placeholderLength);
              showToast('Failed to upload image: ' + err.message, 'danger');
            }
          };
          reader.readAsDataURL(file);
        }
      }
    };

    const dropHandler = async (e) => {
      e.preventDefault();
      e.stopPropagation();

      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;

      const range = state.quill.editor.getSelection(true) || { index: 0 };

      for (let file of files) {
        if (file.type.indexOf('image') === -1) continue;

        const placeholderIndex = range.index;
        state.quill.editor.insertText(placeholderIndex, '⏳ Uploading...');
        const placeholderLength = '⏳ Uploading...'.length;

        const reader = new FileReader();
        reader.onload = async () => {
          const base64 = reader.result;
          const taskId = document.getElementById('taskEditId')?.value || 'temp-' + Date.now();
          const cleanTaskId = taskId.replace('task-', '');

          try {
            const data = await API.uploadAttachment(base64, cleanTaskId);

            if (data.success) {
              state.quill.editor.deleteText(placeholderIndex, placeholderLength);
              const serverUrl = window.location.origin + data.relativePath;
              state.quill.editor.insertEmbed(placeholderIndex, 'image', serverUrl);
              state.quill.editor.insertText(placeholderIndex + 1, '\n');
            } else {
              throw new Error(data.error || 'Upload failed');
            }
          } catch (err) {
            state.quill.editor.deleteText(placeholderIndex, placeholderLength);
            showToast('Failed to upload image: ' + err.message, 'danger');
          }
        };
        reader.readAsDataURL(file);
      }
    };

    // Add event listeners and track them for cleanup
    state.quill.editor.root.addEventListener('paste', pasteHandler, { capture: true });
    state.quill.editor.root.addEventListener('drop', dropHandler, { capture: true });

    // Store handlers for cleanup
    state.quill.pasteHandler = pasteHandler;
    state.quill.dropHandler = dropHandler;

    debugLog('Quill editor initialized');
  }
}

// Page unload cleanup - free all resources (consolidated cleanup function)
const beforeUnloadHandler = () => {
  debugLog('Page unloading - cleaning up resources');

  // Use memory tracker to clean up all tracked resources
  memoryTracker.cleanup();

  // Additional cleanup for things not tracked by memoryTracker

  // Close WebSocket connections
  if (state.xterm.ws) {
    try {
      state.xterm.ws.close();
    } catch (e) {
      // Ignore errors during cleanup
    }
    state.xterm.ws = null;
  }

  // Dispose xterm terminal
  if (state.xterm.terminal) {
    try {
      state.xterm.terminal.dispose();
    } catch (e) {
      // Ignore disposal errors
    }
    state.xterm.terminal = null;
  }

  // Dispose Monaco editor
  if (state.monaco.editor) {
    try {
      state.monaco.editor.dispose();
    } catch (e) {
      // Ignore disposal errors
    }
    state.monaco.editor = null;
  }

  // Clean up Quill editor event listeners
  if (state.quill.editor && state.quill.editor.root) {
    if (state.quill.pasteHandler) {
      state.quill.editor.root.removeEventListener('paste', state.quill.pasteHandler, { capture: true });
    }
    if (state.quill.dropHandler) {
      state.quill.editor.root.removeEventListener('drop', state.quill.dropHandler, { capture: true });
    }
    state.quill.pasteHandler = null;
    state.quill.dropHandler = null;
  }

  // Clear all Sortable instances
  try {
    // Board column Sortable instances
    if (state.currentBoard && state.currentBoard.columns) {
      state.currentBoard.columns.forEach(col => {
        const el = document.getElementById(col.id);
        if (el && el._sortable) {
          el._sortable.destroy();
          el._sortable = null;
        }
      });
    }

    // Columns modal Sortable instance
    const columnsList = document.getElementById('columnsList');
    if (columnsList && columnsList._sortable) {
      columnsList._sortable.destroy();
      columnsList._sortable = null;
    }
  } catch (e) {
    // Ignore errors during Sortable cleanup
  }

  // Clear DOM cache
  domCache.clear();

  // Clear API cache
  if (API._cache) {
    API._cache.clear();
  }

  // Cancel any pending API requests
  if (API._pendingRequests) {
    API._pendingRequests.clear();
  }

  // Close audio context
  if (audioContext) {
    try {
      audioContext.close();
    } catch (e) {
      // Ignore errors
    }
    audioContext = null;
  }

  debugLog('Resource cleanup complete');
};

memoryTracker.addEventListener(window, 'beforeunload', beforeUnloadHandler);

// Additional cleanup for pagehide (better than beforeunload for modern browsers)
// Handles bfcache, mobile navigation, and tab discarding
memoryTracker.addEventListener(window, 'pagehide', (event) => {
  debugLog('Page hiding - cleaning up resources');
  beforeUnloadHandler();

  // For bfcache restore scenarios
  if (event.persisted) {
    debugLog('Page will be restored from bfcache - not cleaning up state');
  }
});

// Freeze event for better tab management (when browser freezes a tab)
memoryTracker.addEventListener(document, 'freeze', () => {
  debugLog('Page frozen - pausing expensive operations');

  // Clear intervals that might wake up the tab
  if (state.sessionPollInterval) {
    clearInterval(state.sessionPollInterval);
    state.sessionPollInterval = null;
  }
  if (state.monaco.liveServerInterval) {
    clearInterval(state.monaco.liveServerInterval);
    state.monaco.liveServerInterval = null;
  }
});

// Resume event when browser unfreezes a tab
memoryTracker.addEventListener(document, 'resume', () => {
  debugLog('Page resumed - restarting operations');

  // Restart intervals
  if (!state.sessionPollInterval) {
    state.sessionPollInterval = memoryTracker.addInterval(setInterval(pollSessionStatuses, 2000));
  }
  if (state.monaco.liveServerRunning && !state.monaco.liveServerInterval) {
    state.monaco.liveServerInterval = memoryTracker.addInterval(setInterval(checkLiveServerStatus, 5000));
  }
});

// Start when DOM and API are ready
function waitForDependencies() {
  if (typeof API !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } else {
    // Use memory tracker to track this timeout
    memoryTracker.addTimer(setTimeout(waitForDependencies, 10));
  }
}

// Start with a timeout to prevent infinite waiting
const initTimeout = memoryTracker.addTimer(setTimeout(() => {
  if (typeof API === 'undefined') {
    console.error('API failed to load after timeout');
    // Try to init anyway
    init();
  }
}, 10000)); // 10 second timeout

waitForDependencies();

// ============================================
// Session Status Monitoring
// ============================================

// Tracking state for jitter handling
const waitingTaskJitterState = new Map(); // taskId -> { notWaitingCount: number }
const MAX_JITTER_POLLS = 5; // Number of "not waiting" polls before removing indicator

// Audio alert for session toasts - uses Web Audio API to work across tabs
let audioContext = null;
let alertAudioBuffer = null;

// Initialize audio context and load alert sound
function initAudioContext() {
  if (audioContext) return; // Already initialized

  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();

    // Load the alert sound
    fetch('alert.mp3')
      .then(response => response.arrayBuffer())
      .then(arrayBuffer => audioContext.decodeAudioData(arrayBuffer))
      .then(audioBuffer => {
        alertAudioBuffer = audioBuffer;
        debugLog('Alert audio loaded successfully');
      })
      .catch(err => {
        debugError('Failed to load alert audio:', err);
      });
  } catch (err) {
    debugError('Failed to initialize audio context:', err);
  }
}

function playAlertSound() {
  try {
    // Initialize audio context on first interaction if needed
    if (!audioContext) {
      initAudioContext();
    }

    // Resume audio context if it's suspended (required after user interaction)
    if (audioContext && audioContext.state === 'suspended') {
      audioContext.resume();
    }

    // If audio buffer is ready, play it using Web Audio API (works in background tabs)
    if (audioContext && alertAudioBuffer) {
      const source = audioContext.createBufferSource();
      source.buffer = alertAudioBuffer;
      source.connect(audioContext.destination);
      source.start(0);
    } else {
      // Fallback to HTML5 audio if Web Audio API isn't ready yet
      const audio = document.getElementById('alert-audio');
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch(err => {
          debugLog('Failed to play alert sound:', err);
        });
      }
    }
  } catch (err) {
    debugError('Failed to play alert sound:', err);
    // Fallback to HTML5 audio
    const audio = document.getElementById('alert-audio');
    if (audio) {
      audio.currentTime = 0;
      audio.play().catch(err => {
        debugLog('Failed to play alert sound (fallback):', err);
      });
    }
  }
}

// Custom Toast with Action Button
function showActionToast(message, actionLabel, onAction, taskId = null) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  // Avoid duplicate toasts for same task
  if (taskId && container.querySelector(`[data-task-id="${taskId}"]`)) return;

  const toast = document.createElement('div');
  toast.className = 'toast-item is-info notification';
  if (taskId) toast.setAttribute('data-task-id', taskId);

  // Create a custom content for the toast with wrapped message
  toast.innerHTML = `
    <div style="display: flex; align-items: center; justify-content: space-between; width: 100%; gap: 1rem;">
      <span class="toast-message">${message}</span>
      <button class="button is-small is-light is-outlined" style="height: 24px; border: 1px solid white; color: white; flex-shrink: 0;">${actionLabel}</button>
    </div>
  `;

  const btn = toast.querySelector('button');
  if (btn) {
    btn.onclick = (e) => {
      e.stopPropagation();
      onAction();
      toast.remove();
    };
  }

  container.appendChild(toast);

  // Play alert sound for action toasts (terminal session alerts)
  playAlertSound();

  // Auto dismiss after 10s
  setTimeout(() => {
    if (toast.parentNode) {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => toast.remove(), 300);
    }
  }, 10000);
}

const notifiedWaitingTasks = new Set();

async function pollSessionStatuses() {
  if (!state.currentBoard) return;

  try {
    const res = await fetch('/api/sessions/status-all');
    if (!res.ok) return;
    const statuses = await res.json();

    // Update UI for each task
    Object.values(statuses).forEach(status => {
      const { taskId, isWaiting } = status;
      const card = document.querySelector(`.task-card[data-task-id="${taskId}"]`);

      if (card) {
        let indicator = card.querySelector('.waiting-indicator');

        if (isWaiting) {
          // Reset jitter counter when waiting
          waitingTaskJitterState.set(taskId, 0);

          if (!indicator) {
            const cardContent = card.querySelector('.card-content');
            if (cardContent) {
              const div = document.createElement('div');
              div.className = 'waiting-indicator';
              div.innerHTML = '<i class="bx bx-loader-circle bx-spin"></i><span>Waiting for input...</span>';
              cardContent.after(div);
            }
          }

          // Show toast if not already shown for this waiting session
          // Note: With improved server-side hysteresis, we can be more responsive here
          if (!notifiedWaitingTasks.has(taskId)) {
            let taskTitle = "Task";
            const titleEl = card.querySelector('.title');
            if (titleEl) taskTitle = titleEl.textContent;

            // Get project name
            let projectName = "";
            const proj = findProjectByTask(taskId);
            if (proj) projectName = proj.name || "";

            // Build message with project name first, then task title
            const message = projectName ? `${projectName} - ${taskTitle}` : taskTitle;

            showActionToast(`${message} needs input`, 'OPEN', () => {
              openTaskDetailModal(taskId);
              if (state.taskDetail) {
                setTimeout(() => switchTaskDetailTab('logs'), 100);
              }
            }, taskId);
            notifiedWaitingTasks.add(taskId);
          }
        } else {
          // Reduced jitter handling - server-side hysteresis already handles state stability
          // Only remove indicator after 2 consecutive "not waiting" polls (was 5)
          let jitterCount = (waitingTaskJitterState.get(taskId) || 0) + 1;
          waitingTaskJitterState.set(taskId, jitterCount);

          if (jitterCount >= 2) { // Reduced from MAX_JITTER_POLLS (5) to 2
            if (indicator) {
              indicator.remove();
            }
            notifiedWaitingTasks.delete(taskId);
          }
        }
      }
    });

    // Handle tasks removed from server list
    for (const waitingTaskId of notifiedWaitingTasks) {
      if (!statuses[waitingTaskId]) {
        notifiedWaitingTasks.delete(waitingTaskId);
        waitingTaskJitterState.delete(waitingTaskId);
        const card = document.querySelector(`.task-card[data-task-id="${waitingTaskId}"]`);
        if (card) {
          const indicator = card.querySelector('.waiting-indicator');
          if (indicator) indicator.remove();
        }
      }
    }

  } catch (e) { }
}

// ============================================
// Bulk Actions
// ============================================

window.toggleBulkMode = function () {
  state.bulk.enabled = !state.bulk.enabled;
  if (!state.bulk.enabled) {
    state.bulk.selectedTaskIds.clear();
  }
  renderBoardView();
};

window.toggleTaskSelection = function (taskId) {
  if (state.bulk.selectedTaskIds.has(taskId)) {
    state.bulk.selectedTaskIds.delete(taskId);
  } else {
    state.bulk.selectedTaskIds.add(taskId);
  }
  renderBoardView();
};

window.bulkMoveToStatus = async function () {
  if (state.bulk.selectedTaskIds.size === 0) {
    showToast('No tasks selected', 'warning');
    return;
  }

  // Prompt for target column
  const columns = state.currentBoard.columns || [
    { id: 'todo', name: 'To Do' },
    { id: 'inprogress', name: 'In Progress' },
    { id: 'done', name: 'Done' }
  ];

  const columnOptions = columns.map((col, i) => `${i + 1}. ${col.name}`).join('\n');
  const selection = prompt(`Select target column:\n${columnOptions}\n\nEnter number:`);

  if (!selection) return;

  const targetIndex = parseInt(selection) - 1;
  if (isNaN(targetIndex) || targetIndex < 0 || targetIndex >= columns.length) {
    showToast('Invalid selection', 'danger');
    return;
  }

  const targetColumn = columns[targetIndex];

  try {
    for (const taskId of state.bulk.selectedTaskIds) {
      const proj = findProjectByTask(taskId);
      if (proj) {
        await API.moveTask(state.currentBoard.id, taskId, targetColumn.id, proj.id);
      }
    }
    showToast(`Moved ${state.bulk.selectedTaskIds.size} task(s) to ${targetColumn.name}`, 'success');
    state.bulk.selectedTaskIds.clear();
    await selectBoard(state.currentBoard.id);
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

window.bulkArchive = async function () {
  if (state.bulk.selectedTaskIds.size === 0) {
    showToast('No tasks selected', 'warning');
    return;
  }

  if (!confirm(`Archive ${state.bulk.selectedTaskIds.size} task(s)?`)) return;

  try {
    for (const taskId of state.bulk.selectedTaskIds) {
      const proj = findProjectByTask(taskId);
      if (proj) {
        await API.updateTask(state.currentBoard.id, proj.id, taskId, null, null, 'archived', null);
      }
    }
    showToast(`Archived ${state.bulk.selectedTaskIds.size} task(s)`, 'success');
    state.bulk.selectedTaskIds.clear();
    await selectBoard(state.currentBoard.id);
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

window.bulkDelete = async function () {
  if (state.bulk.selectedTaskIds.size === 0) {
    showToast('No tasks selected', 'warning');
    return;
  }

  if (!confirm(`Delete ${state.bulk.selectedTaskIds.size} task(s)? This cannot be undone.`)) return;

  try {
    for (const taskId of state.bulk.selectedTaskIds) {
      const proj = findProjectByTask(taskId);
      if (proj) {
        await API.deleteTask(state.currentBoard.id, proj.id, taskId);
      }
    }
    showToast(`Deleted ${state.bulk.selectedTaskIds.size} task(s)`, 'success');
    state.bulk.selectedTaskIds.clear();
    await selectBoard(state.currentBoard.id);
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// ============================================
// Keyboard Shortcuts
// ============================================

// Track current task index for Ctrl+Enter cycling
let currentTaskIndex = 0;

// Track board history for Win+Alt+B (last two boards)
const boardHistory = [];

document.addEventListener('keydown', async (e) => {
  // Win+Alt+B: Switch between last two boards
  if (e.metaKey && e.altKey && e.key === 'b') {
    e.preventDefault();
    if (boardHistory.length < 2) {
      showToast('Need at least 2 boards to switch', 'warning');
      return;
    }
    const lastBoardId = boardHistory[boardHistory.length - 2];
    const board = state.boards.find(b => b.id === lastBoardId);
    if (board) {
      await selectBoard(lastBoardId);
      showToast(`Switched to: ${board.name}`, 'info');
    }
    return;
  }

  // Win+Alt+V: Toggle between card and terminal view
  if (e.metaKey && e.altKey && e.key === 'v') {
    e.preventDefault();
    toggleViewMode();
    showToast(`Switched to ${state.viewMode === 'card' ? 'Card' : 'Terminal'} View`, 'info');
    return;
  }

  // Only handle Ctrl+Enter shortcut
  if (e.ctrlKey && e.key === 'Enter') {
    // Don't trigger when typing in Quill editor or inputs
    if (document.activeElement.classList?.contains('ql-editor') ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
      return;
    }

    e.preventDefault();

    // Get all visible tasks
    const tasks = document.querySelectorAll('.task-card');
    if (tasks.length === 0) {
      showToast('No tasks available', 'warning');
      return;
    }

    // Get current task based on index
    const taskCard = tasks[currentTaskIndex];
    const taskId = taskCard?.dataset.taskId;

    if (taskId) {
      await handleTaskAction(taskId, 'start');

      // Move to next task for next Ctrl+Enter press
      currentTaskIndex = (currentTaskIndex + 1) % tasks.length;
    }
  }
});

// Store interval reference for cleanup
// Optimized: Reduced from 5000ms to 2000ms for better responsiveness
state.sessionPollInterval = memoryTracker.addInterval(setInterval(pollSessionStatuses, 2000));

// Initial poll to check for waiting sessions immediately on page load
pollSessionStatuses();

// Clean up intervals on visibility change (when tab is hidden)
const visibilityChangeHandler = () => {
  if (document.hidden) {
    // Page is hidden, pause polling to save resources
    if (state.sessionPollInterval) {
      clearInterval(state.sessionPollInterval);
      state.sessionPollInterval = null;
    }
    if (state.monaco.liveServerInterval) {
      clearInterval(state.monaco.liveServerInterval);
      state.monaco.liveServerInterval = null;
    }
  } else {
    // Page is visible again, resume polling
    if (!state.sessionPollInterval) {
      state.sessionPollInterval = memoryTracker.addInterval(setInterval(pollSessionStatuses, 2000));
    }
    if (state.monaco.liveServerRunning && !state.monaco.liveServerInterval) {
      state.monaco.liveServerInterval = memoryTracker.addInterval(setInterval(checkLiveServerStatus, 5000));
    }
    // Memory cleanup: Prune stale DOM cache entries
    const pruned = domCache.prune();
    debugLog(`Pruned ${pruned} stale DOM cache entries`);
  }
};

memoryTracker.addEventListener(document, 'visibilitychange', visibilityChangeHandler);

// ============================================
// Memory Optimization: Periodic Garbage Collection
// ============================================

// Force garbage collection hint for browsers that support it
function forceGC() {
  if (window.gc) {
    window.gc();
    debugLog('Forced garbage collection');
  }
}

// Periodic memory cleanup - runs every 5 minutes
function schedulePeriodicCleanup() {
  // Only run when tab is visible
  if (document.hidden) return;

  // Prune DOM cache
  const pruned = domCache.prune();
  debugLog(`[PERIODIC CLEANUP] Pruned ${pruned} stale DOM cache entries`);

  // Check memory usage if available
  if (performance.memory) {
    const usedMB = (performance.memory.usedJSHeapSize / 1048576).toFixed(2);
    const totalMB = (performance.memory.totalJSHeapSize / 1048576).toFixed(2);
    const limitMB = (performance.memory.jsHeapSizeLimit / 1048576).toFixed(2);
    debugLog(`[MEMORY] Used: ${usedMB}MB / Total: ${totalMB}MB / Limit: ${limitMB}MB`);

    // If memory usage is high (>80%), suggest GC
    const usagePercent = (performance.memory.usedJSHeapSize / performance.memory.jsHeapSizeLimit) * 100;
    if (usagePercent > 80) {
      forceGC();
    }
  }

  // Clean up any detached DOM elements that might still be referenced
  const detachedElements = document.querySelectorAll('.modal:not(.is-active) .modal-card');
  if (detachedElements.length > 0) {
    debugLog(`[PERIODIC CLEANUP] Found ${detachedElements.length} inactive modals`);
  }
}

// Schedule periodic cleanup every 5 minutes
const PERIODIC_CLEANUP_INTERVAL = 5 * 60 * 1000; // 5 minutes
const periodicCleanupInterval = memoryTracker.addInterval(setInterval(schedulePeriodicCleanup, PERIODIC_CLEANUP_INTERVAL));

// Initial cleanup after 30 seconds
memoryTracker.addTimer(setTimeout(schedulePeriodicCleanup, 30000));
