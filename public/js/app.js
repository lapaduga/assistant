(function () {
  'use strict';

  var API_BASE = '';
  var WS_URL = 'ws://' + location.host + '/ws';

  var ws = null;
  var currentSessionId = null;
  var isProcessing = false;

  function playNotificationSound() {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      var now = ctx.currentTime;

      var osc1 = ctx.createOscillator();
      var gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523, now);
      gain1.gain.setValueAtTime(0.15, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.3);

      var osc2 = ctx.createOscillator();
      var gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(659, now + 0.15);
      gain2.gain.setValueAtTime(0, now);
      gain2.gain.setValueAtTime(0.15, now + 0.15);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.15);
      osc2.stop(now + 0.5);
    } catch (e) {
      // Audio not available
    }
  }

  var elements = {
    goalForm: document.getElementById('goal-form'),
    goalInput: document.getElementById('goal-input'),
    btnSubmit: document.getElementById('btn-submit'),
    btnText: document.getElementById('btn-text'),
    btnSpinner: document.getElementById('btn-spinner'),
    chatMessages: document.getElementById('chat-messages'),
    agentPipeline: document.getElementById('agent-pipeline'),
    filesList: document.getElementById('files-list'),
    sessionsList: document.getElementById('sessions-list'),
    diffContainer: document.getElementById('diff-container'),
    diffOutput: document.getElementById('diff-output'),
    btnApply: document.getElementById('btn-apply'),
    btnReject: document.getElementById('btn-reject'),
    btnEditManual: document.getElementById('btn-edit-manual'),
    connectionStatus: document.getElementById('connection-status'),
    toolStatus: document.getElementById('tool-status'),
    toolName: document.getElementById('tool-name'),
    toolArgs: document.getElementById('tool-args'),
    activityList: document.getElementById('activity-list'),
  };

  var statusLabels = {
    IDLE: '',
    PLANNING: 'Planning...',
    EXECUTING: 'Executing...',
    VALIDATING: 'Validating...',
    REVIEWING: 'Reviewing...',
    CORRECTION: 'Applying corrections...',
    APPROVED: 'Approved',
    APPLYING: 'Applying changes...',
    DONE: 'Done',
    ERROR: 'Error',
  };

  var stateAgentMap = {
    EXECUTING: 1,
  };

  function connectWebSocket() {
    ws = new WebSocket(WS_URL);

    ws.onopen = function () {
      elements.connectionStatus.className = 'status-dot connected';
    };

    ws.onclose = function () {
      elements.connectionStatus.className = 'status-dot disconnected';
      setTimeout(connectWebSocket, 3000);
    };

    ws.onmessage = function (event) {
      try {
        var msg = JSON.parse(event.data);
        handleWSMessage(msg);
      } catch (e) {
        console.error('WS parse error:', e);
      }
    };

    ws.onerror = function () {
      elements.connectionStatus.className = 'status-dot disconnected';
    };
  }

  function handleWSMessage(msg) {
    switch (msg.type) {
      case 'state_change':
        updateAgentStatus(msg.data ? msg.data.state : msg.state);
        break;
      case 'tool_call_start':
        onToolCallStart(msg.data || msg);
        break;
      case 'tool_call_complete':
        onToolCallComplete(msg.data || msg);
        break;
      case 'step_complete':
        addSystemMessage('Step completed: ' + ((msg.data && msg.data.stepId) || 'unknown'));
        break;
      case 'result':
        if (msg.data && msg.data.results) {
          updateFilesList(msg.data.results);
        }
        break;
      case 'correction':
        addSystemMessage('Applying corrections...');
        break;
      case 'error':
        addErrorMessage(msg.data?.error || 'Unknown error');
        setLoading(false);
        break;
    }
  }

  function onToolCallStart(data) {
    var tool = data.tool || 'unknown';
    var args = data.args || {};
    var path = args.path || args.filePath || args.query || '';

    if (!path) {
      var argStr = JSON.stringify(args);
      path = argStr.length > 120 ? argStr.slice(0, 120) + '...' : argStr;
    }

    elements.toolStatus.classList.remove('hidden');
    elements.toolName.textContent = tool;
    elements.toolArgs.textContent = path;

    addActivityItem(tool, path, 'running');

    var label = statusLabels['EXECUTING'] || 'Executing...';
    if (isProcessing) {
      updateWaitingMessage(label + ' ' + tool + '(' + path + ')');
    }
  }

  function onToolCallComplete(data) {
    var tool = data.tool || 'unknown';
    var isError = data.isError || false;

    var items = elements.activityList.querySelectorAll('.activity-item.running');
    if (items.length > 0) {
      var last = items[items.length - 1];
      last.classList.remove('running');
      last.classList.add(isError ? 'error' : 'success');
    }

    elements.toolName.textContent = '';
    elements.toolArgs.textContent = '';
    elements.toolStatus.classList.add('hidden');
  }

  function addActivityItem(tool, detail, state) {
    var li = document.createElement('li');
    li.className = 'activity-item ' + (state || '');

    var badge = document.createElement('span');
    badge.className = 'tool-badge';
    badge.textContent = tool;

    var text = document.createElement('span');
    text.className = 'activity-text';
    text.textContent = detail || '';
    text.title = detail || '';

    li.appendChild(badge);
    li.appendChild(text);
    elements.activityList.appendChild(li);

    var items = elements.activityList.children;
    if (items.length > 50) {
      elements.activityList.removeChild(items[0]);
    }

    elements.activityList.scrollTop = elements.activityList.scrollHeight;
  }

  function clearActivityLog() {
    elements.activityList.innerHTML = '';
  }

  function updateAgentStatus(state) {
    var steps = elements.agentPipeline.querySelectorAll('.agent-step');
    var activeIndex = stateAgentMap[state];

    steps.forEach(function (step, index) {
      step.className = 'agent-step';
      if (state === 'DONE') {
        step.classList.add('completed');
      } else if (state === 'ERROR') {
        if (index === activeIndex) {
          step.classList.add('error');
        } else if (index < (activeIndex !== undefined ? activeIndex : 0)) {
          step.classList.add('completed');
        }
      } else if (activeIndex !== undefined) {
        if (index < activeIndex) {
          step.classList.add('completed');
        } else if (index === activeIndex) {
          step.classList.add('active');
        }
      }
    });

    if (state === 'DONE') {
      setLoading(false);
      removeWaitingMessage();
      addSystemMessage('Goal completed successfully.');
      playNotificationSound();
    } else if (state === 'APPROVED') {
      addSystemMessage('Changes approved by reviewer.');
    } else {
      var label = statusLabels[state] || state;
      if (label && isProcessing) {
        updateWaitingMessage(label);
      }
    }
  }

  function addMessage(text, type) {
    var div = document.createElement('div');
    div.className = 'message ' + type;
    div.textContent = text;
    elements.chatMessages.appendChild(div);
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
    return div;
  }

  function addSystemMessage(text) {
    addMessage(text, 'system');
  }

  function addErrorMessage(text) {
    addMessage(text, 'error');
  }

  function addAssistantMessage(text) {
    addMessage(text, 'assistant');
  }

  function addWaitingMessage(label) {
    removeWaitingMessage();
    var div = document.createElement('div');
    div.className = 'message waiting';
    div.id = 'waiting-msg';
    var spinner = document.createElement('span');
    spinner.className = 'waiting-spinner';
    var text = document.createElement('span');
    text.className = 'waiting-text';
    text.textContent = label;
    div.appendChild(spinner);
    div.appendChild(text);
    elements.chatMessages.appendChild(div);
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
  }

  function updateWaitingMessage(label) {
    var el = document.getElementById('waiting-msg');
    if (el) {
      var textEl = el.querySelector('.waiting-text');
      if (textEl) textEl.textContent = label;
    }
  }

  function removeWaitingMessage() {
    var el = document.getElementById('waiting-msg');
    if (el) el.remove();
  }

  function updateFilesList(results) {
    elements.filesList.innerHTML = '';
    var files = new Set();
    results.forEach(function (r) {
      if (r.result) {
        var match =
          r.result.match(/(?:File written|File edited|File read) successfully: (.+)/i) ||
          r.result.match(/([A-Z]:\\[\w\\.\-\/]+)/);
        if (match) files.add(match[1] || match[0]);
      }
    });
    files.forEach(function (f) {
      var li = document.createElement('li');
      li.textContent = f;
      li.title = f;
      elements.filesList.appendChild(li);
    });
  }

  function setLoading(loading) {
    isProcessing = loading;
    elements.btnSubmit.disabled = loading;
    elements.goalInput.disabled = loading;
    if (loading) {
      elements.btnText.style.display = 'none';
      elements.btnSpinner.style.display = '';
    } else {
      elements.btnText.style.display = '';
      elements.btnSpinner.style.display = 'none';
      removeWaitingMessage();
      elements.toolStatus.classList.add('hidden');
    }
  }

  function showDiff(diffContent) {
    elements.diffContainer.classList.remove('hidden');
    elements.diffOutput.innerHTML = '';
    if (typeof Diff2Html !== 'undefined') {
      elements.diffOutput.innerHTML = Diff2Html.html(diffContent, {
        drawFileList: true,
        matching: 'lines',
        outputFormat: 'side-by-side',
      });
    } else {
      var pre = document.createElement('pre');
      pre.textContent = diffContent;
      elements.diffOutput.appendChild(pre);
    }
  }

  function hideDiff() {
    elements.diffContainer.classList.add('hidden');
    elements.diffOutput.innerHTML = '';
  }

  function clearChat() {
    elements.chatMessages.innerHTML = '';
  }

  async function submitGoal(goal) {
    setLoading(true);
    addMessage(goal, 'user');
    hideDiff();
    clearActivityLog();
    addWaitingMessage('Thinking...');

    try {
      var response = await fetch(API_BASE + '/api/goal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goal }),
      });

      var data = await response.json();

      removeWaitingMessage();

      if (data.ok && data.session) {
        currentSessionId = data.session.id;

        if (data.session.results && data.session.results.length > 0) {
          var resultTexts = data.session.results.map(function (r) {
            return '[' + r.name + '] ' + (r.result || '').substring(0, 500);
          });
          addAssistantMessage(resultTexts.join('\n\n'));
          updateFilesList(data.session.results);
        } else {
          addAssistantMessage('Session completed. No file changes were made.');
        }

        loadSessions();
      } else {
        addErrorMessage(data.error || 'Failed to process goal');
      }
    } catch (err) {
      removeWaitingMessage();
      addErrorMessage('Request failed: ' + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadSessionHistory(sessionId) {
    try {
      var response = await fetch(API_BASE + '/api/sessions/' + sessionId);
      var data = await response.json();
      if (data.ok && data.session) {
        clearChat();
        clearActivityLog();
        var session = data.session;
        addMessage(session.goal, 'user');
        if (session.results && session.results.length > 0) {
          var texts = session.results.map(function (r) {
            return '[' + r.name + '] ' + (r.result || '').substring(0, 800);
          });
          addAssistantMessage(texts.join('\n\n'));
          updateFilesList(session.results);
        } else {
          addAssistantMessage('Session state: ' + session.state + '. No file changes recorded.');
        }
        if (session.plan && session.plan.reasoning) {
          addSystemMessage('Plan: ' + session.plan.reasoning);
        }
      }
    } catch (e) {
      addErrorMessage('Failed to load session: ' + e.message);
    }
  }

  async function deleteSession(sessionId) {
    try {
      await fetch(API_BASE + '/api/sessions/' + sessionId, { method: 'DELETE' });
      loadSessions();
    } catch (e) {
      console.error('Failed to delete session:', e);
    }
  }

  async function deleteAllSessions() {
    if (!confirm('Delete all session history?')) return;
    try {
      await fetch(API_BASE + '/api/sessions', { method: 'DELETE' });
      clearChat();
      loadSessions();
    } catch (e) {
      console.error('Failed to delete sessions:', e);
    }
  }

  async function loadSessions() {
    try {
      var response = await fetch(API_BASE + '/api/sessions');
      var data = await response.json();
      if (data.ok && data.sessions) {
        elements.sessionsList.innerHTML = '';
        data.sessions.slice(0, 30).forEach(function (session) {
          var li = document.createElement('li');
          li.className = 'session-item';

          var textSpan = document.createElement('span');
          textSpan.className = 'session-text';
          textSpan.textContent = session.goal.substring(0, 50) + (session.goal.length > 50 ? '...' : '');
          textSpan.title = session.goal + '\nState: ' + session.state;
          textSpan.addEventListener('click', function () {
            if (!isProcessing) loadSessionHistory(session.id);
          });

          var delBtn = document.createElement('button');
          delBtn.className = 'session-delete';
          delBtn.textContent = '\u00d7';
          delBtn.title = 'Delete session';
          delBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            deleteSession(session.id);
          });

          li.appendChild(textSpan);
          li.appendChild(delBtn);
          elements.sessionsList.appendChild(li);
        });

        if (data.sessions.length > 0) {
          var clearLi = document.createElement('li');
          clearLi.className = 'session-clear';
          var clearBtn = document.createElement('button');
          clearBtn.className = 'btn btn-secondary btn-sm';
          clearBtn.textContent = 'Clear all';
          clearBtn.addEventListener('click', deleteAllSessions);
          clearLi.appendChild(clearBtn);
          elements.sessionsList.appendChild(clearLi);
        }
      }
    } catch (e) {
      console.error('Failed to load sessions:', e);
    }
  }

  elements.goalForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var goal = elements.goalInput.value.trim();
    if (goal && !isProcessing) {
      elements.goalInput.value = '';
      submitGoal(goal);
    }
  });

  elements.goalInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      elements.goalForm.dispatchEvent(new Event('submit'));
    }
  });

  elements.btnApply.addEventListener('click', function () {
    addSystemMessage('Changes applied.');
    hideDiff();
  });

  elements.btnReject.addEventListener('click', function () {
    addSystemMessage('Changes rejected.');
    hideDiff();
  });

  elements.btnEditManual.addEventListener('click', function () {
    addSystemMessage('Opening manual edit mode...');
    hideDiff();
  });

  connectWebSocket();
  loadSessions();
})();
