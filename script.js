/* ═══════════════════════════════════════════════════════════════
   WarehouseOS — script.js
   Amazon Warehouse Personal Productivity Dashboard
   ─────────────────────────────────────────────────────────────
   Sections:
     1. App State & Constants
     2. Clock & Date
     3. Task Management
     4. Daily Summary / Progress
     5. Quick Checklist
     6. Alarm Clock
     7. Break Reminder
     8. Notes Panel
     9. localStorage Helpers
    10. Init
═══════════════════════════════════════════════════════════════ */

'use strict';

/* ══════════════════════════════════════════
   1. APP STATE & CONSTANTS
══════════════════════════════════════════ */

// Keys used to store data in localStorage
const LS_KEYS = {
  tasks:     'wos_tasks',
  notes:     'wos_notes',
  checklist: 'wos_checklist',
  alarm:     'wos_alarm',
  breakTime: 'wos_break',
};

// Predefined checklist items for the shift routine
const DEFAULT_CHECKLIST = [
  { id: 'cl_1', label: '🔧 HeadCount and Staffingboard setup',   checked: false },
  { id: 'cl_2', label: '📋 Slack--HeatMap / HC / StaffingBoard', checked: false },
  { id: 'cl_3', label: '📦 Recieve LKW / OV  share',             checked: false },
  { id: 'cl_4', label: '👥 Flow-Board',                          checked: false },
  { id: 'cl_5', label: '📡 VTO / VET flexflow /GB Dispo',        checked: false },
  { id: 'cl_6', label: '🏷️  HV Chronos Gruppe',                  checked: false },
  { id: 'cl_7', label: '📝 Pnov Bridge if needed',               checked: false },
  { id: 'cl_8', label: '📋 PLDC bridge if needed',               checked: false },
  { id: 'cl_9', label: '📝 Late Trucks bridge if needed',        checked: false },
  { id: 'cl_10', label: ' ASML bridge if needed',               checked: false },
  { id: 'cl_11', label: ' NearMiss/ Safety Obs ',               checked: false },
  { id: 'cl_12', label: ' Update PLDC sheet ',                  checked: false },
  { id: 'cl_13', label: ' Check Reverse',                       checked: false },
  { id: 'cl_14', label: ' PS area and Induct area cleaningess', checked: false },
  ];

// In-memory app state (kept in sync with localStorage)
let state = {
  tasks:     [],       // Array of task objects
  notes:     '',       // Notes string
  checklist: [],       // Array of checklist item objects
  alarm:     null,     // "HH:MM" string or null
  breakTime: null,     // "HH:MM" string or null
};

// Alarm runtime flags
let alarmFired         = false;  // true if alarm has already triggered today
let breakFired         = false;  // true if break has already triggered today
let alarmAudioCtx      = null;   // Web Audio API context for alarm sound
let alarmAudioNodes    = [];     // Active oscillator/gain nodes (so we can stop them)
let alarmRingInterval  = null;   // Repeating interval for alarm beep pattern
let autosaveTimer      = null;   // Debounce timer for notes autosave badge

/* ══════════════════════════════════════════
   2. CLOCK & DATE
══════════════════════════════════════════ */

/**
 * Updates the live clock and date in the header.
 * Called every second via setInterval.
 * Also checks alarm and break times on each tick.
 */
function tickClock() {
  const now = new Date();

  // Format time → HH:MM:SS
  const h  = String(now.getHours()).padStart(2, '0');
  const m  = String(now.getMinutes()).padStart(2, '0');
  const s  = String(now.getSeconds()).padStart(2, '0');
  document.getElementById('live-clock').textContent = `${h}:${m}:${s}`;

  // Format date → e.g. "Sunday, April 06, 2025"
  const dateStr = now.toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
  document.getElementById('live-date').textContent = dateStr;

  // Check if alarm or break should fire (only on new minute)
  const hhmm = `${h}:${m}`;
  if (s === '00') {
    checkAlarmTick(hhmm);
    checkBreakTick(hhmm);
  }
}

/* ══════════════════════════════════════════
   3. TASK MANAGEMENT
══════════════════════════════════════════ */

/**
 * Reads the task input fields and creates a new task object.
 * Validates input, adds to state, saves to localStorage, re-renders.
 */
function addTask() {
  const input    = document.getElementById('task-input');
  const priority = document.getElementById('priority-select').value;
  const text     = input.value.trim();

  if (!text) {
    flashField(input, 'Must enter a task name.');
    return;
  }

  const task = {
    id:        generateId(),
    text:      text,
    priority:  priority,   // 'high' | 'medium' | 'low'
    completed: false,
    createdAt: Date.now(),
  };

  state.tasks.push(task);
  saveState();
  renderTasks();
  updateSummary();

  // Clear input after adding
  input.value = '';
  input.focus();
}

/**
 * Marks a task as completed (toggles).
 * @param {string} id - Task ID
 */
function toggleTask(id) {
  const task = state.tasks.find(t => t.id === id);
  if (task) {
    task.completed = !task.completed;
    saveState();
    renderTasks();
    updateSummary();
  }
}

/**
 * Permanently removes a task from state.
 * @param {string} id - Task ID
 */
function deleteTask(id) {
  state.tasks = state.tasks.filter(t => t.id !== id);
  saveState();
  renderTasks();
  updateSummary();
}

/**
 * Renders all tasks into the task list DOM.
 * Sorts by: incomplete first, then by priority (high → medium → low).
 */
function renderTasks() {
  const list  = document.getElementById('task-list');
  const empty = document.getElementById('task-empty');
  list.innerHTML = '';

  // Priority order for sorting
  const priorityOrder = { high: 0, medium: 1, low: 2 };

  const sorted = [...state.tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return priorityOrder[a.priority] - priorityOrder[b.priority];
  });

  if (sorted.length === 0) {
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  sorted.forEach(task => {
    const li = document.createElement('li');
    li.className = 'task-item' + (task.completed ? ' completed' : '');
    li.dataset.id = task.id;

    // Priority label text
    const pLabel = { high: 'HIGH', medium: 'MED', low: 'LOW' }[task.priority];

    li.innerHTML = `
      <span class="priority-badge ${task.priority}">${pLabel}</span>
      <span class="task-text">${escapeHTML(task.text)}</span>
      <div class="task-actions">
        <button class="btn-icon" title="${task.completed ? 'Mark incomplete' : 'Mark complete'}"
          onclick="toggleTask('${task.id}')">
          ${task.completed ? '↩' : '✔'}
        </button>
        <button class="btn-icon" title="Delete task"
          onclick="deleteTask('${task.id}')">✕</button>
      </div>
    `;
    list.appendChild(li);
  });
}

/* ══════════════════════════════════════════
   4. DAILY SUMMARY & PROGRESS BAR
══════════════════════════════════════════ */

/**
 * Recalculates task stats and updates the summary card + progress bar.
 */
function updateSummary() {
  const total   = state.tasks.length;
  const done    = state.tasks.filter(t => t.completed).length;
  const pending = total - done;
  const pct     = total > 0 ? Math.round((done / total) * 100) : 0;

  document.getElementById('stat-total').textContent   = total;
  document.getElementById('stat-done').textContent    = done;
  document.getElementById('stat-pending').textContent = pending;
  document.getElementById('progress-fill').style.width = pct + '%';
  document.getElementById('progress-label').textContent = pct + '% complete';
}

/* ══════════════════════════════════════════
   5. QUICK CHECKLIST
══════════════════════════════════════════ */

/**
 * Renders the shift checklist from state.checklist.
 * Clicking any item toggles its checked state.
 */
function renderChecklist() {
  const ul = document.getElementById('checklist');
  ul.innerHTML = '';

  state.checklist.forEach(item => {
    const li = document.createElement('li');
    li.className = 'checklist-item' + (item.checked ? ' checked' : '');
    li.dataset.id = item.id;

    li.innerHTML = `
      <span class="checklist-box">${item.checked ? '✓' : ''}</span>
      <span class="checklist-label">${escapeHTML(item.label)}</span>
    `;

    li.addEventListener('click', () => toggleChecklistItem(item.id));
    ul.appendChild(li);
  });
}

/**
 * Toggles a checklist item's checked state.
 * @param {string} id - Checklist item ID
 */
function toggleChecklistItem(id) {
  const item = state.checklist.find(c => c.id === id);
  if (item) {
    item.checked = !item.checked;
    saveState();
    renderChecklist();
  }
}

/**
 * Resets all checklist items to unchecked.
 */
function resetChecklist() {
  state.checklist.forEach(item => (item.checked = false));
  saveState();
  renderChecklist();
}

/* ══════════════════════════════════════════
   6. ALARM CLOCK
══════════════════════════════════════════ */

/**
 * Reads the alarm time input and stores it in state/localStorage.
 */
function setAlarm() {
  const val = document.getElementById('alarm-time').value;
  if (!val) {
    alert('Please select an alarm time first.');
    return;
  }
  state.alarm = val;
  alarmFired  = false;   // reset so new alarm can fire
  saveState();
  updateAlarmDisplay();
}

/**
 * Clears the currently set alarm.
 */
function clearAlarm() {
  state.alarm = null;
  alarmFired  = false;
  saveState();
  stopAlarm();
  document.getElementById('alarm-time').value = '';
  updateAlarmDisplay();
}

/**
 * Updates the alarm status display text and style.
 */
function updateAlarmDisplay() {
  const el = document.getElementById('alarm-display-label');
  if (state.alarm) {
    el.textContent = `⏰ Alarm set for ${formatHHMM(state.alarm)}`;
    el.parentElement.className = 'alarm-status-display active';
  } else {
    el.textContent = 'No alarm set';
    el.parentElement.className = 'alarm-status-display';
  }
}

/**
 * Called every minute tick. Fires the alarm if the current time matches.
 * @param {string} hhmm - Current time as "HH:MM"
 */
function checkAlarmTick(hhmm) {
  if (state.alarm && state.alarm === hhmm && !alarmFired) {
    alarmFired = true;
    triggerAlarm();
  }
}

/**
 * Shows the alarm banner and starts the audio beep loop.
 */
function triggerAlarm() {
  document.getElementById('alarm-banner').classList.remove('hidden');
  document.getElementById('alarm-banner-text').textContent =
    `⏰ Alarm: ${formatHHMM(state.alarm)} — Time to act!`;
  startAlarmSound();
}

/**
 * Stops the alarm — hides banner, stops audio, clears interval.
 * Called by the "Stop Alarm" button and clearAlarm().
 */
function stopAlarm() {
  document.getElementById('alarm-banner').classList.add('hidden');
  stopAlarmSound();
}

/* ══════════════════════════════════════════
   6a. ALARM SOUND (Web Audio API)
   ─────────────────────────────────────────
   HOW TO CHANGE THE ALARM SOUND:
   Replace the playBeep() function body with any Web Audio API code.
   You can also swap to an <audio> tag approach by loading an MP3:
     const audio = new Audio('your-alarm.mp3');
     audio.play();
   Set alarmRingInterval to null if using looping audio (audio.loop=true).
══════════════════════════════════════════ */

/**
 * Plays a single beep pattern using Web Audio API (no external files needed).
 */
function playBeep() {
  try {
    if (!alarmAudioCtx) {
      alarmAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }

    // Play 3 short beeps
    const beepTimes = [0, 0.18, 0.36]; // seconds offset
    beepTimes.forEach(offset => {
      const osc  = alarmAudioCtx.createOscillator();
      const gain = alarmAudioCtx.createGain();

      osc.connect(gain);
      gain.connect(alarmAudioCtx.destination);

      osc.type      = 'square';
      osc.frequency.value = 880; // Hz — change for different pitch
      gain.gain.value     = 0.25; // Volume 0–1

      const start = alarmAudioCtx.currentTime + offset;
      osc.start(start);
      osc.stop(start + 0.12); // Beep duration in seconds

      alarmAudioNodes.push(osc);
    });
  } catch (e) {
    // Fallback: browser may block audio without user gesture
    console.warn('Alarm sound failed:', e);
  }
}

/**
 * Starts a repeating beep pattern every 2 seconds.
 */
function startAlarmSound() {
  playBeep();
  alarmRingInterval = setInterval(playBeep, 2000);
}

/**
 * Stops all active alarm audio and clears the repeat interval.
 */
function stopAlarmSound() {
  if (alarmRingInterval) {
    clearInterval(alarmRingInterval);
    alarmRingInterval = null;
  }
  // Stop any oscillators that are still running
  alarmAudioNodes.forEach(node => {
    try { node.stop(); } catch (_) {}
  });
  alarmAudioNodes = [];
}

/* ══════════════════════════════════════════
   7. BREAK REMINDER
══════════════════════════════════════════ */

/**
 * Reads the break time input and stores it in state.
 */
function setBreak() {
  const val = document.getElementById('break-time').value;
  if (!val) {
    alert('Please select a break reminder time first.');
    return;
  }
  state.breakTime = val;
  breakFired      = false;
  saveState();
  updateBreakDisplay();
}

/**
 * Clears the break reminder.
 */
function clearBreak() {
  state.breakTime = null;
  breakFired      = false;
  saveState();
  document.getElementById('break-time').value = '';
  dismissBreak();
  updateBreakDisplay();
}

/**
 * Hides the break banner (called by Dismiss button).
 */
function dismissBreak() {
  document.getElementById('break-banner').classList.add('hidden');
}

/**
 * Updates the break reminder status display.
 */
function updateBreakDisplay() {
  const el = document.getElementById('break-display-label');
  if (state.breakTime) {
    el.textContent = `☕ Break at ${formatHHMM(state.breakTime)}`;
    el.parentElement.className = 'alarm-status-display active-break';
  } else {
    el.textContent = 'No break reminder set';
    el.parentElement.className = 'alarm-status-display';
  }
}

/**
 * Called on each minute tick. Shows break banner if time matches.
 * @param {string} hhmm - Current "HH:MM"
 */
function checkBreakTick(hhmm) {
  if (state.breakTime && state.breakTime === hhmm && !breakFired) {
    breakFired = true;
    document.getElementById('break-banner').classList.remove('hidden');
    // Gentle single beep for break (different from alarm)
    playBreakChime();
  }
}

/**
 * Plays a softer, lower-pitched chime for break reminders.
 */
function playBreakChime() {
  try {
    if (!alarmAudioCtx) {
      alarmAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const osc  = alarmAudioCtx.createOscillator();
    const gain = alarmAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(alarmAudioCtx.destination);
    osc.type = 'sine';
    osc.frequency.value = 528; // Softer Hz
    gain.gain.setValueAtTime(0.2, alarmAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, alarmAudioCtx.currentTime + 1.2);
    osc.start();
    osc.stop(alarmAudioCtx.currentTime + 1.2);
  } catch (e) {
    console.warn('Break chime failed:', e);
  }
}

/* ══════════════════════════════════════════
   8. NOTES PANEL
══════════════════════════════════════════ */

/**
 * Initializes the notes textarea with saved content and event listeners.
 */
function initNotes() {
  const textarea = document.getElementById('notes-area');
  textarea.value = state.notes;
  updateCharCount();

  // Save notes on every keystroke (debounced for badge flash)
  textarea.addEventListener('input', () => {
    state.notes = textarea.value;
    saveState();
    updateCharCount();
    flashAutosaveBadge();
  });
}

/**
 * Updates the character counter display below the textarea.
 */
function updateCharCount() {
  const textarea = document.getElementById('notes-area');
  const count    = textarea.value.length;
  document.getElementById('char-count').textContent = `${count} / 3000`;
}

/**
 * Briefly shows the "Auto-saved" badge, then hides it after 2s.
 */
function flashAutosaveBadge() {
  const badge = document.getElementById('autosave-badge');
  badge.classList.add('show');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => badge.classList.remove('show'), 2000);
}

/**
 * Clears all notes after confirmation.
 */
function clearNotes() {
  if (!confirm('Clear all notes? This cannot be undone.')) return;
  state.notes = '';
  document.getElementById('notes-area').value = '';
  saveState();
  updateCharCount();
}

/* ══════════════════════════════════════════
   9. LOCALSTORAGE HELPERS
══════════════════════════════════════════ */

/**
 * Saves the entire state object to localStorage as JSON.
 */
function saveState() {
  try {
    localStorage.setItem(LS_KEYS.tasks,     JSON.stringify(state.tasks));
    localStorage.setItem(LS_KEYS.notes,     state.notes);
    localStorage.setItem(LS_KEYS.checklist, JSON.stringify(state.checklist));
    if (state.alarm)     localStorage.setItem(LS_KEYS.alarm,     state.alarm);
    else                 localStorage.removeItem(LS_KEYS.alarm);
    if (state.breakTime) localStorage.setItem(LS_KEYS.breakTime, state.breakTime);
    else                 localStorage.removeItem(LS_KEYS.breakTime);
  } catch (e) {
    console.error('localStorage save failed:', e);
  }
}

/**
 * Loads all saved state from localStorage.
 * Falls back to defaults if nothing is saved.
 */
function loadState() {
  try {
    const tasks     = localStorage.getItem(LS_KEYS.tasks);
    const notes     = localStorage.getItem(LS_KEYS.notes);
    const checklist = localStorage.getItem(LS_KEYS.checklist);
    const alarm     = localStorage.getItem(LS_KEYS.alarm);
    const breakTime = localStorage.getItem(LS_KEYS.breakTime);

    state.tasks     = tasks     ? JSON.parse(tasks)     : [];
    state.notes     = notes     ? notes                 : '';
    const saved = checklist ? JSON.parse(checklist) : [];
state.checklist = saved.length === DEFAULT_CHECKLIST.length
  ? saved
  : deepClone(DEFAULT_CHECKLIST);
    state.alarm     = alarm     || null;
    state.breakTime = breakTime || null;
  } catch (e) {
    console.error('localStorage load failed:', e);
    state.checklist = deepClone(DEFAULT_CHECKLIST);
  }
}

/* ══════════════════════════════════════════
   10. UTILITY FUNCTIONS
══════════════════════════════════════════ */

/** Generates a unique ID string. */
function generateId() {
  return '_' + Math.random().toString(36).slice(2, 11) + Date.now().toString(36);
}

/** Deep clones a plain object/array via JSON. */
function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/** Escapes HTML special characters to prevent XSS. */
function escapeHTML(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Formats a "HH:MM" 24h string to "H:MM AM/PM" for display.
 * @param {string} hhmm - e.g. "14:30"
 * @returns {string} - e.g. "2:30 PM"
 */
function formatHHMM(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm   = h >= 12 ? 'PM' : 'AM';
  const hour   = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

/**
 * Briefly highlights an input with a red border to indicate validation error.
 * @param {HTMLElement} el - The input element to flash
 * @param {string} msg - Optional alert message (skipped if empty)
 */
function flashField(el, msg) {
  el.style.borderColor = 'var(--color-high)';
  el.style.boxShadow   = '0 0 0 3px rgba(239,68,68,0.25)';
  setTimeout(() => {
    el.style.borderColor = '';
    el.style.boxShadow   = '';
  }, 1000);
  el.focus();
}

/**
 * Allows pressing Enter in the task input to add a task.
 */
function setupKeyboardShortcuts() {
  document.getElementById('task-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') addTask();
  });
}

/* ══════════════════════════════════════════
   INIT — Run on page load
══════════════════════════════════════════ */

/**
 * Main initialization function.
 * Loads state, renders all UI components, and starts the clock.
 */
function init() {
  // 1. Load persisted data
  loadState();

  // 2. Start live clock (tick immediately, then every second)
  tickClock();
  setInterval(tickClock, 1000);

  // 3. Render task list
  renderTasks();
  updateSummary();

  // 4. Render checklist
  renderChecklist();

  // 5. Restore alarm & break display states
  updateAlarmDisplay();
  updateBreakDisplay();

  if (state.alarm) {
    document.getElementById('alarm-time').value = state.alarm;
  }
  if (state.breakTime) {
    document.getElementById('break-time').value = state.breakTime;
  }

  // 6. Init notes panel
  initNotes();

  // 7. Keyboard shortcuts
  setupKeyboardShortcuts();

  console.log('%cWarehouseOS loaded ✔', 'color:#f59e0b; font-weight:bold; font-size:14px;');
}

// Kick everything off when the DOM is ready
document.addEventListener('DOMContentLoaded', init);
