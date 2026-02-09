// Request Validation Middleware

// Validate task ID format
function isValidTaskId(id) {
  return /^[a-zA-Z0-9\-_]{8,50}$/.test(id);
}

// Validate board ID format
function isValidBoardId(id) {
  return /^[a-zA-Z0-9\-_]{8,50}$/.test(id);
}

// Validate project ID format
function isValidProjectId(id) {
  return /^[a-zA-Z0-9\-_]{8,50}$/.test(id);
}

// Validate task status
function isValidTaskStatus(status) {
  const validStatuses = ['todo', 'inprogress', 'test', 'done', 'cancelled', 'archived'];
  return validStatuses.includes(status);
}

// Validate AI executor
function isValidAIExecutor(executor) {
  const validExecutors = [
    'CLAUDE_CODE', 'AMP', 'GEMINI', 'CODEX',
    'OPENCODE', 'CURSOR_AGENT', 'QWEN_CODE', 'COPILOT', 'DROID'
  ];
  return validExecutors.includes(executor);
}

// Validate priority
function isValidPriority(priority) {
  if (!priority) return true; // Priority is optional
  const validPriorities = ['low', 'medium', 'high', 'urgent'];
  return validPriorities.includes(priority);
}

// Validate task object
function validateTask(req, res, next) {
  const { title, description, aiAgent, priority, attachments, testCases, subtasks } = req.body;

  // Title is required
  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    return res.status(400).json({ error: 'Title is required' });
  }

  if (title.length > 500) {
    return res.status(400).json({ error: 'Title too long (max 500 characters)' });
  }

  // Validate description
  if (description !== undefined && typeof description !== 'string') {
    return res.status(400).json({ error: 'Description must be a string' });
  }

  if (description && description.length > 100000) {
    return res.status(400).json({ error: 'Description too long (max 100KB)' });
  }

  // Validate AI agent config
  if (aiAgent) {
    if (typeof aiAgent !== 'object') {
      return res.status(400).json({ error: 'AI agent config must be an object' });
    }

    if (aiAgent.executor && !isValidAIExecutor(aiAgent.executor)) {
      return res.status(400).json({ error: 'Invalid AI executor' });
    }

    if (aiAgent.autoStart !== undefined && typeof aiAgent.autoStart !== 'boolean') {
      return res.status(400).json({ error: 'autoStart must be a boolean' });
    }

    if (aiAgent.shellOnly !== undefined && typeof aiAgent.shellOnly !== 'boolean') {
      return res.status(400).json({ error: 'shellOnly must be a boolean' });
    }
  }

  // Validate priority
  if (priority && !isValidPriority(priority)) {
    return res.status(400).json({ error: 'Invalid priority value' });
  }

  // Validate attachments array
  if (attachments !== undefined) {
    if (!Array.isArray(attachments)) {
      return res.status(400).json({ error: 'Attachments must be an array' });
    }

    if (attachments.length > 50) {
      return res.status(400).json({ error: 'Too many attachments (max 50)' });
    }

    for (const att of attachments) {
      if (!att.type || !att.path) {
        return res.status(400).json({ error: 'Attachment must have type and path' });
      }

      if (att.path.length > 1000) {
        return res.status(400).json({ error: 'Attachment path too long' });
      }
    }
  }

  // Validate test cases array
  if (testCases !== undefined) {
    if (!Array.isArray(testCases)) {
      return res.status(400).json({ error: 'Test cases must be an array' });
    }

    if (testCases.length > 100) {
      return res.status(400).json({ error: 'Too many test cases (max 100)' });
    }

    for (const tc of testCases) {
      if (tc.name && tc.name.length > 200) {
        return res.status(400).json({ error: 'Test case name too long' });
      }

      if (tc.command && tc.command.length > 1000) {
        return res.status(400).json({ error: 'Test case command too long' });
      }

      if (tc.steps && tc.steps.length > 50) {
        return res.status(400).json({ error: 'Too many steps in test case (max 50)' });
      }
    }
  }

  // Validate subtasks array
  if (subtasks !== undefined) {
    if (!Array.isArray(subtasks)) {
      return res.status(400).json({ error: 'Subtasks must be an array' });
    }

    if (subtasks.length > 20) {
      return res.status(400).json({ error: 'Too many subtasks (max 20)' });
    }

    for (const st of subtasks) {
      if (st.title && st.title.length > 200) {
        return res.status(400).json({ error: 'Subtask title too long' });
      }

      if (st.description && st.description.length > 5000) {
        return res.status(400).json({ error: 'Subtask description too long' });
      }
    }
  }

  next();
}

// Validate board object
function validateBoard(req, res, next) {
  const { name, description } = req.body;

  // Name is required
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({ error: 'Board name is required' });
  }

  if (name.length > 100) {
    return res.status(400).json({ error: 'Board name too long (max 100 characters)' });
  }

  // Validate description
  if (description !== undefined && typeof description !== 'string') {
    return res.status(400).json({ error: 'Description must be a string' });
  }

  if (description && description.length > 5000) {
    return res.status(400).json({ error: 'Description too long (max 5000 characters)' });
  }

  next();
}

// Validate project object
function validateProject(req, res, next) {
  const { name, path } = req.body;

  // Name is required
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({ error: 'Project name is required' });
  }

  if (name.length > 100) {
    return res.status(400).json({ error: 'Project name too long (max 100 characters)' });
  }

  // Path is required
  if (!path || typeof path !== 'string' || path.trim().length === 0) {
    return res.status(400).json({ error: 'Project path is required' });
  }

  if (path.length > 500) {
    return res.status(400).json({ error: 'Project path too long (max 500 characters)' });
  }

  next();
}

// Validate ID parameters
function validateIdParam(paramName, validator) {
  return (req, res, next) => {
    const id = req.params[paramName] || req.body[paramName];

    if (!id) {
      return res.status(400).json({ error: `${paramName} is required` });
    }

    if (!validator(id)) {
      return res.status(400).json({ error: `Invalid ${paramName} format` });
    }

    next();
  };
}

// Export all validators
module.exports = {
  isValidTaskId,
  isValidBoardId,
  isValidProjectId,
  isValidTaskStatus,
  isValidAIExecutor,
  isValidPriority,
  validateTask,
  validateBoard,
  validateProject,
  validateIdParam
};
