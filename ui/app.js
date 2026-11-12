const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fmtDateFull = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
const fmtNum = (n, d = 1) => Number(n).toFixed(d);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// State
let SEED = null;
let currentStep = 0;
let wizardData = {};
let aiRefreshing = false;
let profileFormState = null;
let historyFilter = 'all';
let progressRange = 30;
let compareMode = 'weekly';
let progressAiRefreshing = false;

const WIZARD_STEPS = [
  { key: 'general', title: 'About you', icon: '👤' },
  { key: 'metrics', title: 'Body metrics', icon: '⚖️' },
  { key: 'activity', title: 'Activity', icon: '🏃' },
  { key: 'fitness', title: 'Fitness assessment', icon: '💪' },
  { key: 'lifestyle', title: 'Lifestyle', icon: '💧' },
  { key: 'goals', title: 'Your goals', icon: '🎯' },
];

// Load Seed 
async function loadSeed() {
  if (window.SEED_DATA) { SEED = window.SEED_DATA; return true; }
  try {
    const res = await fetch('seed.js');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    SEED = await res.json();
    return true;
  } catch (e) { console.error('Failed to load seed data', e); return false; }
}


// ********** Helpers **********

const currentUser = () => SEED.users[0];
const currentProfile = () => SEED.health_profiles[0];
const latestMetric = () => SEED.health_metrics[SEED.health_metrics.length - 1];
const metricSeries = () => [...SEED.health_metrics].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
const activeGoals = (uid) => SEED.goals.filter(g => g.user_id === uid && g.status === 'active');
const recommendationsFor = (uid) => SEED.ai_recommendations.filter(r => r.user_id === uid && !r.dismissed_at);
const insightsFor = (uid) => SEED.ai_insights.filter(i => i.user_id === uid).sort((a, b) => b.created_at.localeCompare(a.created_at));
const habitsFor = (uid) => SEED.habit_logs.filter(h => h.user_id === uid);

const isMetric = () => currentUser()?.unit_preference === 'metric';
const toDispWeight = (kg) => isMetric() ? kg : +(kg * 2.20462).toFixed(1);
const toDispHeight = (cm) => isMetric() ? cm : +(cm / 2.54).toFixed(1);
const fromDispWeight = (v) => isMetric() ? v : v / 2.20462;
const fromDispHeight = (v) => isMetric() ? v : v * 2.54;
const wUnit = () => isMetric() ? 'kg' : 'lbs';
const hUnit = () => isMetric() ? 'cm' : 'in';

const TOPIC_META = {
  general: { label: 'Wellness Score', icon: '✨', color: '#6366f1' },
  bmi: { label: 'BMI + Weight', icon: '⚖️', color: '#3b82f6' },
  activity: { label: 'Activity Level', icon: '🏃', color: '#10b981' },
  goals: { label: 'Goal Progress', icon: '🎯', color: '#f59e0b' },
  lifestyle: { label: 'Health Habits', icon: '💧', color: '#a855f7' },
};

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 2400);
}

function bmiClassFromValue(bmi) {
  if (bmi < 18.5) return { key: 'underweight', label: 'Underweight', badge: 'badge-info' };
  if (bmi < 25) return { key: 'normal', label: 'Normal', badge: 'badge-success' };
  if (bmi < 30) return { key: 'overweight', label: 'Overweight', badge: 'badge-warning' };
  return { key: 'obese', label: 'Obese', badge: 'badge-danger' };
}

function highlightJSON(obj) {
  const json = JSON.stringify(obj, null, 2);
  return esc(json)
    .replace(/"([^"]+)":/g, '<span class="k">"$1"</span>:')
    .replace(/: "([^"]*)"/g, ': <span class="s">"$1"</span>')
    .replace(/: (\d+\.?\d*)/g, ': <span class="n">$1</span>')
    .replace(/: (true|false)/g, ': <span class="b">$1</span>')
    .replace(/: null/g, ': <span class="null">null</span>');
}

function deltaArrow(current, previous, opts = {}) {
  const { goodWhen = 'up', unit = '', decimal = 1 } = opts;
  const diff = +(current - previous).toFixed(decimal);
  if (Math.abs(diff) < 0.05) return { arrow: '●', cls: 'is-neutral', text: 'no change', diff };
  const up = diff > 0;
  const isGood = goodWhen === 'up' ? up : !up;
  return { arrow: up ? '▲' : '▼', cls: isGood ? 'is-good' : 'is-warn', text: `${up ? '+' : ''}${diff}${unit}`, diff };
}

function milestoneAchieved(m, currentValue, direction) {
  if (m.achieved_at) return true;
  return direction === 'decrease' ? currentValue <= m.threshold : currentValue >= m.threshold;
}

function currentValueFor(metric) {
  const m = latestMetric();
  if (!m) return 0;
  if (metric === 'weight_kg') return m.weight_kg;
  if (metric === 'activity_days') return m.activity_days;
  if (metric === 'endurance_minutes') return (currentProfile().endurance_run_minutes || 0);
  if (metric === 'wellness_score') return m.wellness_score;
  if (metric === 'strength') return ((currentProfile().strength_pushups || 0) + (currentProfile().strength_squats || 0)) / 2;
  return 0;
}

function goalLabel(g) {
  const labels = { weight_kg: 'Weight loss', activity_days: 'Activity level', endurance_minutes: 'Endurance', wellness_score: 'Habits', strength: 'Muscle gain' };
  return labels[g.metric] || g.metric;
}

function goalSemantic(g) {
  const cur = currentValueFor(g.metric);
  const dist = +(g.target_value - cur).toFixed(1);
  const reached = g.direction === 'decrease' ? cur <= g.target_value : cur >= g.target_value;
  if (reached) return { cls: 'badge-success', icon: '✓', label: 'Reached' };
  const totalSpan = Math.abs(g.target_value - g.start_value);
  const progressPct = totalSpan === 0 ? 1 : Math.abs(cur - g.start_value) / totalSpan;
  const started = new Date(g.started_at).getTime();
  const target = g.target_date ? new Date(g.target_date).getTime() : null;
  const now = new Date('2026-11-04').getTime();
  let pace = 'on track';
  if (target) {
    const timePct = Math.max(0, Math.min(1, (now - started) / (target - started)));
    if (progressPct > timePct + 0.1) pace = 'ahead';
    else if (progressPct < timePct - 0.1) pace = 'behind';
  }
  return {
    cls: pace === 'ahead' ? 'badge-success' : pace === 'behind' ? 'badge-warning' : 'badge-info',
    icon: pace === 'ahead' ? '↗' : pace === 'behind' ? '↘' : '→',
    label: `${Math.abs(dist).toFixed(1)} to go · ${pace}`
  };
}

// Chart registry
const charts = {};
function destroyCharts() {
  Object.values(charts).forEach(c => c && c.destroy && c.destroy());
  Object.keys(charts).forEach(k => delete charts[k]);
}
function baseChartOptions(extra = {}) {
  const css = getComputedStyle(document.documentElement);
  const textMuted = css.getPropertyValue('--text-muted').trim() || '#94a3b8';
  const border = css.getPropertyValue('--border').trim() || '#2d3a52';
  const surface = css.getPropertyValue('--surface').trim() || '#1a2332';
  return {
    responsive: true, maintainAspectRatio: false, resizeDelay: 120,
    interaction: { intersect: false, mode: 'index' },
    plugins: {
      legend: { display: false },
      tooltip: {
        intersect: false, mode: 'index',
        backgroundColor: surface, borderColor: border, borderWidth: 1,
        titleColor: textMuted, bodyColor: textMuted, padding: 12, cornerRadius: 8
      }
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 }, color: textMuted, maxRotation: 0, autoSkip: true } },
      y: { grid: { color: border }, ticks: { font: { size: 11 }, color: textMuted } },
      ...(extra.scales || {}),
    },
    ...extra,
  };
}


// Theme
function initTheme() {
  const saved = localStorage.getItem('vitalis_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeIcon(saved);
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('vitalis_theme', next);
  updateThemeIcon(next);
  const hash = location.hash.replace(/^#\/?/, '') || 'dashboard';
  if (ROUTES[hash] && $('#app') && !$('#app').hidden) navigate(hash);
}
function updateThemeIcon(theme) {
  const btn = $('#theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
}


// Nav
const NAV = [
  { group: 'Overview' },
  { id: 'dashboard', label: 'Dashboard', icon: '📊' },
  { id: 'progress', label: 'Progress', icon: '📈' },
  { group: 'Health' },
  { id: 'profile', label: 'Health Profile', icon: '🩺' },
  { id: 'history', label: 'History', icon: '🕘' },
  { group: 'Account' },
  { id: 'settings', label: 'Privacy & Settings', icon: '🔒' },
  { id: 'export', label: 'Export Data', icon: '⬇️' },
];

function renderNav(active) {
  const nav = $('#nav');
  if (!nav) return;
  nav.innerHTML = NAV.map(item => {
    if (item.group) return `<div class="nav-group">${item.group}</div>`;
    return `<a class="nav-item ${active === item.id ? 'active' : ''}" data-route="${item.id}"><span class="ico">${item.icon}</span>${item.label}</a>`;
  }).join('');
}

// Modals
function openModal(kind) {
  const el = document.getElementById('modal-' + kind);
  if (!el) return;
  el.hidden = false;
  const when = el.querySelector('input[type=datetime-local]');
  if (when && !when.value) {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    when.value = now.toISOString().slice(0, 16);
  }
  if (kind === 'weight') {
    el.querySelector('.unit-weight').textContent = wUnit();
    const toggle = el.querySelector('#weight-unit-toggle');
    if (toggle) {
      toggle.querySelectorAll('button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.unit === (isMetric() ? 'metric' : 'imperial'));
        btn.onclick = () => {
          currentUser().unit_preference = btn.dataset.unit;
          el.querySelector('.unit-weight').textContent = wUnit();
          toggle.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.unit === btn.dataset.unit));
        };
      });
    }
  }
  if (kind === 'activity') {
    const form = el.querySelector('#form-activity');
    const tabRadios = form.querySelectorAll('input[name="act_log_type"]');
    tabRadios.forEach(r => { r.checked = r.value === 'activity'; });
    switchActPanel('activity');

    form.querySelectorAll('input[type=datetime-local]').forEach(inp => {
      if (!inp.value) {
        const now = new Date();
        now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
        inp.value = now.toISOString().slice(0, 16);
      }
    });

    tabRadios.forEach(r => r.onchange = () => { if (r.checked) switchActPanel(r.value); });

    const customInput = el.querySelector('#act-type-custom');
    const actTypeRadios = form.querySelectorAll('input[name="act_type"]');
    actTypeRadios.forEach(r => {
      r.onchange = () => {
        customInput.style.display = r.value === 'other' && r.checked ? 'block' : 'none';
      };
    });
  }
  if (kind === 'lifestyle') {
    const customInput = el.querySelector('#hab-type-custom');
    const radios = el.querySelectorAll('input[name="hab_type"]');
    radios.forEach(r => {
      r.onchange = () => {
        customInput.style.display = r.value === 'other' && r.checked ? 'block' : 'none';
      };
    });
  }
  setTimeout(() => { const f = el.querySelector('input, select, textarea'); f && f.focus(); }, 50);
}

function switchActPanel(type) {
  $$('#form-activity .act-panel').forEach(p => {
    p.hidden = p.dataset.actPanel !== type;
  });
}

function closeModal(kind) {
  const el = document.getElementById('modal-' + kind);
  if (el) el.hidden = true;
}

// Router
const ROUTES = {
  dashboard: renderDashboard,
  progress: renderProgress,
  profile: renderProfile,
  history: renderHistory,
  settings: renderSettings,
  export: renderExport,
  logout: renderLogout,
};

function navigate(route) {
  destroyCharts();
  const fn = ROUTES[route] || renderDashboard;
  $('#view').innerHTML = '';
  fn();
  const item = NAV.find(n => n.id === route);
  $('#page-title').textContent = item ? item.label : 'Dashboard';
  renderNav(route);
  window.scrollTo(0, 0);
  $('#sidebar').classList.remove('open');
  $('#drawer-backdrop').hidden = true;
  location.hash = '#/' + route;
}

// Auth / Consent / Wizard
function showAuth() {
  $('#auth-shell').hidden = false;
  $('#app').hidden = true;
  $('#auth-form-container').hidden = false;
  $('#consent-container').hidden = true;
  $('#wizard-container').hidden = true;
  renderAuth('login');
}

function showConsent() {
  $('#auth-form-container').hidden = true;
  $('#consent-container').hidden = false;
  $('#wizard-container').hidden = true;
  $('#consent-tos').checked = false;
  $('#consent-health').checked = false;
  $('#consent-ai').checked = false;
  $('#consent-continue').disabled = true;
  ['consent-tos', 'consent-health', 'consent-ai'].forEach(id => {
    $('#' + id).onchange = updateConsentButton;
  });
  $('#consent-continue').onclick = () => {
    const aiConsent = $('#consent-ai').checked;
    SEED.consent_records.push({
      id: 'cr_' + (SEED.consent_records.length + 1),
      user_id: currentUser().id,
      consent_type: 'ai_processing',
      granted: aiConsent,
      policy_version: '2026-01-01',
      granted_at: new Date().toISOString(),
      revoked_at: null,
    });
    SEED.privacy_settings[0].allow_ai_processing = aiConsent;
    showWizard();
  };
}

function updateConsentButton() {
  const tos = $('#consent-tos').checked;
  const health = $('#consent-health').checked;
  $('#consent-continue').disabled = !(tos && health);
}

function showWizard() {
  $('#auth-form-container').hidden = true;
  $('#consent-container').hidden = true;
  $('#wizard-container').hidden = false;
  const p = currentProfile();
  wizardData = {
    age: p.age, gender: p.gender,
    height_cm: p.height_cm, weight_kg: p.weight_kg,
    occupation_type: p.occupation_type, activity_level: p.activity_level,
    weekly_activity_days: p.weekly_activity_days, avg_session_length: p.avg_session_length,
    fitness_level: p.fitness_level, preferred_environment: p.preferred_environment,
    preferred_time_of_day: p.preferred_time_of_day,
    exercise_types: [...(p.exercise_types || [])],
    endurance_run_minutes: p.endurance_run_minutes || 20,
    endurance_walk_minutes: p.endurance_walk_minutes || 45,
    strength_pushups: p.strength_pushups || 10,
    strength_squats: p.strength_squats || 15,
    avg_sleep_hours: p.avg_sleep_hours || 7,
    water_goal_glasses: p.water_goal_glasses || 8,
    meditation_minutes: p.meditation_minutes || 10,
    outdoor_walking_minutes: p.outdoor_walking_minutes || p.walking_minutes || 30,
    dietary_preferences: [...(p.dietary_preferences || [])],
    dietary_restrictions: [...(p.dietary_restrictions || [])],
    health_limitations: [...(p.health_limitations || [])],
    goals: {},
  };
  currentStep = 0;
  renderWizardStep();
}

function showApp() {
  $('#auth-shell').hidden = true;
  $('#app').hidden = false;
  bootApp();
}

function renderAuth(mode) {
  const wrap = $('#auth-card-wrap');
  if (mode === 'login') {
    wrap.innerHTML = `
      <div class="auth-card">
        <h1 class="auth-title">Welcome back</h1>
        <p class="auth-sub">Sign in to view your health insights.</p>
        <form id="login-form">
          <div class="field"><label>Email</label><input type="email" value="alex.rivera@example.com" required /></div>
          <div class="field"><label>Password</label><input type="password" value="demo-password" required /></div>
          <div class="flex between center mb-16" style="gap:8px;">
            <label style="display:flex;align-items:center;gap:8px;font-weight:400;margin:0;cursor:pointer;"><input type="checkbox" style="width:auto" checked/> Remember me</label>
            <a data-auth="forgot" style="color:var(--primary);font-size:13px;cursor:pointer;font-weight:600;">Forgot password?</a>
          </div>
          <button class="btn btn-primary btn-block btn-lg" type="submit">Sign in</button>
        </form>
        <div class="divider">or continue with</div>
        <div class="oauth-row">
          <button class="btn btn-ghost" onclick="toast('OAuth: Google (mock)')">Google</button>
          <button class="btn btn-ghost" onclick="toast('OAuth: GitHub (mock)')">GitHub</button>
        </div>
        <div class="auth-switch">No account? <a data-auth="register">Create one</a></div>
      </div>`;
    $('#login-form').addEventListener('submit', e => {
      e.preventDefault();
      if (!localStorage.getItem('vitalis_onboarded')) showConsent();
      else showApp();
    });
  } else if (mode === 'register') {
    wrap.innerHTML = `
      <div class="auth-card">
        <h1 class="auth-title">Create your account</h1>
        <p class="auth-sub">We'll email you a verification link.</p>
        <form id="register-form">
          <div class="field"><label>Display name</label><input type="text" placeholder="Alex Rivera" required /></div>
          <div class="field"><label>Email</label><input type="email" placeholder="you@example.com" required /></div>
          <div class="field"><label>Password</label><input type="password" placeholder="At least 8 characters" minlength="8" required /></div>
          <div class="field"><label>Confirm password</label><input type="password" minlength="8" required /></div>
          <button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button>
        </form>
        <div class="divider">or sign up with</div>
        <div class="oauth-row">
          <button class="btn btn-ghost" onclick="toast('OAuth: Google (mock)')">Google</button>
          <button class="btn btn-ghost" onclick="toast('OAuth: GitHub (mock)')">GitHub</button>
        </div>
        <div class="auth-switch">Have an account? <a data-auth="login">Sign in</a></div>
      </div>`;
    $('#register-form').addEventListener('submit', e => {
      e.preventDefault();
      showConsent();
    });
  } else if (mode === 'forgot') {
    wrap.innerHTML = `
      <div class="auth-card">
        <h1 class="auth-title">Reset your password</h1>
        <p class="auth-sub">We'll send a reset link to your email.</p>
        <form id="forgot-form">
          <div class="field"><label>Email</label><input type="email" placeholder="you@example.com" required /></div>
          <button class="btn btn-primary btn-block btn-lg" type="submit">Send reset link</button>
        </form>
        <div class="auth-switch"><a data-auth="login">← Back to sign in</a></div>
      </div>`;
    $('#forgot-form').addEventListener('submit', e => {
      e.preventDefault();
      toast('Reset link sent (mock)');
      renderAuth('login');
    });
  }
  $$('[data-auth]', wrap).forEach(el => el.addEventListener('click', e => {
    e.preventDefault();
    renderAuth(el.dataset.auth);
  }));
}

// Wizard
function renderWizardStep() {
  const step = WIZARD_STEPS[currentStep];
  const card = $('#wizard-card');
  const totalSteps = WIZARD_STEPS.length;
  const progressPct = ((currentStep + 1) / totalSteps) * 100;

  let content = '';

  if (step.key === 'general') {
    content = `
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Age</label>
          <input type="number" id="wiz-age" value="${wizardData.age}" min="13" max="120" />
        </div>
        <div class="wizard-field">
          <label>Gender</label>
          <select id="wiz-gender">
            <option value="female" ${wizardData.gender === 'female' ? 'selected' : ''}>Female</option>
            <option value="male" ${wizardData.gender === 'male' ? 'selected' : ''}>Male</option>
            <option value="other" ${wizardData.gender === 'other' ? 'selected' : ''}>Other</option>
            <option value="prefer_not_to_say" ${wizardData.gender === 'prefer_not_to_say' ? 'selected' : ''}>Prefer not to say</option>
          </select>
        </div>
      </div>
    `;
  } else if (step.key === 'metrics') {
    content = `
      <div class="unit-toggle" id="wiz-unit-toggle">
        <button data-unit="metric" class="${isMetric() ? 'active' : ''}">Metric</button>
        <button data-unit="imperial" class="${!isMetric() ? 'active' : ''}">Imperial</button>
      </div>
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Height (${hUnit()})</label>
          <input type="number" id="wiz-height" value="${toDispHeight(wizardData.height_cm)}" step="0.1" />
        </div>
        <div class="wizard-field">
          <label>Weight (${wUnit()})</label>
          <input type="number" id="wiz-weight" value="${toDispWeight(wizardData.weight_kg)}" step="0.1" />
        </div>
      </div>
    `;
    setTimeout(() => {
      $$('#wiz-unit-toggle button').forEach(btn => btn.onclick = () => {
        saveWizardStep();
        currentUser().unit_preference = btn.dataset.unit;
        renderWizardStep();
      });
    }, 0);
  } else if (step.key === 'activity') {
    content = `
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Occupation type <span class="muted" style="font-weight:400;text-transform:none;">(optional)</span></label>
          <select id="wiz-occupation">
            <option value="">— None —</option>
            ${['desk_job', 'active_job', 'mixed', 'student', 'retired', 'other'].map(v => `<option value="${v}" ${wizardData.occupation_type === v ? 'selected' : ''}>${v.replace(/_/g, ' ')}</option>`).join('')}
          </select>
        </div>
        <div class="wizard-field">
          <label>Current activity level</label>
          <select id="wiz-activity-level">
            ${['sedentary', 'light', 'moderate', 'active', 'very_active'].map(v => `<option value="${v}" ${wizardData.activity_level === v ? 'selected' : ''}>${v.replace(/_/g, ' ')}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="wizard-field">
        <label>Weekly activity days (0-7)</label>
        <div class="weekly-days-wrap">
          <input type="range" id="wiz-weekly-days" min="0" max="7" value="${wizardData.weekly_activity_days}" />
          <div class="weekly-days-value" id="weekly-days-display">${wizardData.weekly_activity_days} / 7</div>
        </div>
      </div>
      <div class="wizard-field">
        <label>Exercise types you enjoy</label>
        <div class="chip-grid" data-topic="activity">
          ${['cardio', 'strength', 'flexibility', 'sports'].map(v => `
            <label class="chip"><input type="checkbox" name="wiz-exercise" value="${v}" ${wizardData.exercise_types.includes(v) ? 'checked' : ''} /><span>${v.charAt(0).toUpperCase() + v.slice(1)}</span></label>
          `).join('')}
        </div>
      </div>
      <div class="wizard-field">
        <label>Preferred time to exercise</label>
        <div class="chip-grid" data-topic="activity">
          ${['morning', 'afternoon', 'evening', 'flexible'].map(t => `
            <label class="chip"><input type="radio" name="wiz-time" value="${t}" ${wizardData.preferred_time_of_day === t ? 'checked' : ''} /><span>${t.charAt(0).toUpperCase() + t.slice(1)}</span></label>
          `).join('')}
        </div>
      </div>
    `;
    setTimeout(() => {
      const slider = $('#wiz-weekly-days');
      if (slider) slider.oninput = () => {
        $('#weekly-days-display').textContent = slider.value + ' / 7';
        wizardData.weekly_activity_days = parseInt(slider.value);
      };
    }, 0);
  } else if (step.key === 'fitness') {
    content = `
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Fitness level</label>
          <select id="wiz-fitness-level">
            ${['beginner', 'intermediate', 'advanced'].map(v => `<option value="${v}" ${wizardData.fitness_level === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
          </select>
        </div>
        <div class="wizard-field">
          <label>Average session length</label>
          <select id="wiz-session-length">
            ${[['15_30', '15-30 min'], ['30_60', '30-60 min'], ['60_plus', '60+ min']].map(([v, t]) => `<option value="${v}" ${wizardData.avg_session_length === v ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="wizard-field">
        <label>Preferred environment</label>
        <select id="wiz-environment">
          ${['home', 'gym', 'outdoors', 'mixed'].map(v => `<option value="${v}" ${wizardData.preferred_environment === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
        </select>
      </div>
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Can run (minutes)</label>
          <input type="number" id="wiz-endurance-run" value="${wizardData.endurance_run_minutes}" min="0" />
        </div>
        <div class="wizard-field">
          <label>Can walk (minutes)</label>
          <input type="number" id="wiz-endurance-walk" value="${wizardData.endurance_walk_minutes}" min="0" />
        </div>
      </div>
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Push-ups in a row</label>
          <input type="number" id="wiz-pushups" value="${wizardData.strength_pushups}" min="0" />
        </div>
        <div class="wizard-field">
          <label>Squats in a row</label>
          <input type="number" id="wiz-squats" value="${wizardData.strength_squats}" min="0" />
        </div>
      </div>
    `;
  } else if (step.key === 'lifestyle') {
    content = `
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Average sleep (hours)</label>
          <input type="number" id="wiz-sleep" value="${wizardData.avg_sleep_hours}" step="0.1" min="0" max="24" />
        </div>
        <div class="wizard-field">
          <label>Water goal (glasses/day)</label>
          <input type="number" id="wiz-water" value="${wizardData.water_goal_glasses}" min="1" />
        </div>
      </div>
      <div class="wizard-field-row">
        <div class="wizard-field">
          <label>Meditation (min/day)</label>
          <input type="number" id="wiz-meditation" value="${wizardData.meditation_minutes}" min="0" />
        </div>
        <div class="wizard-field">
          <label>Outdoors / walking time (min/day)</label>
          <input type="number" id="wiz-outdoor-walk" value="${wizardData.outdoor_walking_minutes}" min="0" />
        </div>
      </div>
      <div class="wizard-field">
        <label>Dietary preferences</label>
        <div class="chip-grid" data-topic="lifestyle" id="wiz-diet-prefs"></div>
        <div class="chip-add-row">
          <input type="text" class="chip-add-input" id="wiz-pref-custom" placeholder="Add custom preference…" />
          <button type="button" class="btn btn-ghost btn-xs" onclick="addWizardCustomChip('dietary_preferences','wiz-pref-custom','wiz-diet-prefs')">+ Add</button>
        </div>
      </div>
      <div class="wizard-field">
        <label>Dietary restrictions</label>
        <div class="chip-grid" data-topic="lifestyle" id="wiz-diet-rest"></div>
        <div class="chip-add-row">
          <input type="text" class="chip-add-input" id="wiz-rest-custom" placeholder="Add custom restriction…" />
          <button type="button" class="btn btn-ghost btn-xs" onclick="addWizardCustomChip('dietary_restrictions','wiz-rest-custom','wiz-diet-rest')">+ Add</button>
        </div>
      </div>
      <div class="wizard-field">
        <label>Health limitations</label>
        <div class="chip-grid" data-topic="lifestyle" id="wiz-health-lim"></div>
        <div class="chip-add-row">
          <input type="text" class="chip-add-input" id="wiz-lim-custom" placeholder="Add custom limitation…" />
          <button type="button" class="btn btn-ghost btn-xs" onclick="addWizardCustomChip('health_limitations','wiz-lim-custom','wiz-health-lim')">+ Add</button>
        </div>
      </div>
    `;
    setTimeout(() => {
      renderWizardChips('dietary_preferences', 'wiz-diet-prefs', ['vegetarian', 'vegan', 'pescatarian', 'keto', 'high_protein', 'mediterranean']);
      renderWizardChips('dietary_restrictions', 'wiz-diet-rest', ['dairy_free', 'gluten_free', 'nut_free', 'egg_free', 'shellfish_free', 'soy_free']);
      renderWizardChips('health_limitations', 'wiz-health-lim', ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma']);
    }, 0);
  } else if (step.key === 'goals') {
    content = `
      <p class="muted" style="margin-bottom:16px;">Choose any or all fitness goals. You can adjust targets later.</p>
      ${[
        { key: 'weight_loss', topic: 'bmi', icon: '⚖️', label: 'Weight loss', input: `Target weight (${wUnit()})`, inputType: 'weight', def: toDispWeight(wizardData.weight_kg - 5) },
        {
          key: 'muscle_gain', topic: 'bmi', icon: '💪', label: 'Muscle gain', inputs: [
            { sub: 'pushups', label: 'Target pushups', def: wizardData.strength_pushups + 5 },
            { sub: 'squats', label: 'Target squats', def: wizardData.strength_squats + 5 },
          ]
        },
        {
          key: 'general_fitness', topic: 'activity', icon: '🏃', label: 'General fitness', inputs: [
            { sub: 'run', label: 'Target run (min)', def: wizardData.endurance_run_minutes + 10 },
            { sub: 'walk', label: 'Target walk (min)', def: wizardData.endurance_walk_minutes + 15 },
          ]
        },
        {
          key: 'activity_level_goal', topic: 'activity', icon: '📅', label: 'Activity level', inputs: [
            { sub: 'days', label: 'Weekly days', def: Math.min(7, wizardData.weekly_activity_days + 2) },
            { sub: 'minutes', label: 'Weekly duration (min)', def: wizardData.weekly_activity_days * 45 + 60 },
          ]
        },
      ].map(g => `
        <div class="goal-form-card ${wizardData.goals[g.key] ? 'selected' : ''}" data-goal="${g.key}" style="border-left-color: var(--t-${g.topic}); ${wizardData.goals[g.key] ? 'background: var(--primary-soft);' : ''}">
          <div class="goal-form-head">
            <div class="goal-form-title">${g.icon} ${g.label}</div>
            <label style="display:flex;align-items:center;gap:8px;font-weight:400;margin:0;cursor:pointer;">
              <input type="checkbox" class="wiz-goal-toggle" data-goal="${g.key}" ${wizardData.goals[g.key] ? 'checked' : ''} style="width:auto" />
              <span>Enable</span>
            </label>
          </div>
          <div class="goal-inputs" style="display:${wizardData.goals[g.key] ? 'grid' : 'none'};">
            ${g.input ? `
              <div class="field"><label>${g.input}</label>
                <input type="number" step="0.1" data-goal-input="${g.key}" value="${wizardData.goals[g.key + '_value'] || g.def.toFixed(1)}" /></div>
            ` : ''}
            ${g.inputs ? g.inputs.map(inp => `
              <div class="field"><label>${inp.label}</label>
                <input type="number" data-goal-input="${g.key}_${inp.sub}" value="${wizardData.goals[g.key + '_' + inp.sub] || inp.def}" /></div>
            `).join('') : ''}
          </div>
        </div>
      `).join('')}
    `;
    setTimeout(() => {
      $$('.wiz-goal-toggle').forEach(cb => cb.onchange = () => {
        const key = cb.dataset.goal;
        const card = cb.closest('.goal-form-card');
        const inputs = card.querySelector('.goal-inputs');
        if (cb.checked) { inputs.style.display = 'grid'; card.style.background = 'var(--primary-soft)'; }
        else { inputs.style.display = 'none'; card.style.background = ''; }
        wizardData.goals[key] = cb.checked ? true : undefined;
      });
      $$('.goal-form-card').forEach(card => {
        card.addEventListener('click', (e) => {
          if (e.target.tagName === 'INPUT' || e.target.tagName === 'LABEL') return;
          const cb = card.querySelector('.wiz-goal-toggle');
          cb.checked = !cb.checked;
          cb.dispatchEvent(new Event('change'));
        });
      });
    }, 0);
  }

  card.innerHTML = `
    <div class="wizard-progress">
      <div class="wizard-progress-bar"><div class="wizard-progress-fill" style="width:${progressPct}%"></div></div>
      <div class="wizard-steps">
        ${WIZARD_STEPS.map((s, i) => `<div class="wizard-step ${i === currentStep ? 'active' : i < currentStep ? 'done' : ''}">${s.title}</div>`).join('')}
      </div>
    </div>
    <h2 class="wizard-section-title">${step.icon} ${step.title}</h2>
    <div id="wizard-content">${content}</div>
    <div class="wizard-nav">
      ${currentStep > 0 ? '<button class="btn btn-ghost" id="wiz-back">← Back</button>' : '<div></div>'}
      <button class="btn btn-primary btn-lg" id="wiz-next">${currentStep < totalSteps - 1 ? 'Next →' : 'Finish & open dashboard'}</button>
    </div>
  `;

  if (currentStep > 0) $('#wiz-back').onclick = () => { saveWizardStep(); currentStep--; renderWizardStep(); };
  $('#wiz-next').onclick = () => {
    saveWizardStep();
    if (currentStep < totalSteps - 1) { currentStep++; renderWizardStep(); }
    else finishWizard();
  };
}

function renderWizardChips(field, containerId, defaults) {
  const container = $('#' + containerId);
  if (!container) return;
  const values = wizardData[field] || [];
  const all = [...new Set([...defaults, ...values])];
  container.innerHTML = all.map(v => `
    <label class="chip"><input type="checkbox" data-field="${field}" value="${esc(v)}" ${values.includes(v) ? 'checked' : ''} /><span>${esc(v).replace(/_/g, ' ')}</span></label>
  `).join('');
}

function addWizardCustomChip(field, inputId, containerId) {
  const input = $('#' + inputId);
  if (!input) return;
  const val = input.value.trim().toLowerCase().replace(/\s+/g, '_');
  if (!val) return;
  if (!wizardData[field].includes(val)) wizardData[field].push(val);
  renderWizardChips(field, containerId, field === 'dietary_preferences'
    ? ['vegetarian', 'vegan', 'pescatarian', 'keto', 'high_protein', 'mediterranean']
    : field === 'dietary_restrictions'
      ? ['dairy_free', 'gluten_free', 'nut_free', 'egg_free', 'shellfish_free', 'soy_free']
      : ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma']);
  input.value = '';
}

function saveWizardStep() {
  const step = WIZARD_STEPS[currentStep];
  if (step.key === 'general') {
    const age = $('#wiz-age'), gender = $('#wiz-gender');
    if (age) wizardData.age = parseInt(age.value) || wizardData.age;
    if (gender) wizardData.gender = gender.value;
  } else if (step.key === 'metrics') {
    const h = $('#wiz-height'), w = $('#wiz-weight');
    if (h) wizardData.height_cm = fromDispHeight(parseFloat(h.value) || 168);
    if (w) wizardData.weight_kg = fromDispWeight(parseFloat(w.value) || 70);
  } else if (step.key === 'activity') {
    const occ = $('#wiz-occupation'), al = $('#wiz-activity-level');
    if (occ) wizardData.occupation_type = occ.value || null;
    if (al) wizardData.activity_level = al.value;
    const timePref = $$('input[name="wiz-time"]:checked');
    if (timePref.length) wizardData.preferred_time_of_day = timePref[0].value;
    wizardData.exercise_types = $$('input[name="wiz-exercise"]:checked').map(e => e.value);
  } else if (step.key === 'fitness') {
    wizardData.fitness_level = $('#wiz-fitness-level')?.value || wizardData.fitness_level;
    wizardData.avg_session_length = $('#wiz-session-length')?.value || wizardData.avg_session_length;
    wizardData.preferred_environment = $('#wiz-environment')?.value || wizardData.preferred_environment;
    wizardData.endurance_run_minutes = parseInt($('#wiz-endurance-run')?.value) || 0;
    wizardData.endurance_walk_minutes = parseInt($('#wiz-endurance-walk')?.value) || 0;
    wizardData.strength_pushups = parseInt($('#wiz-pushups')?.value) || 0;
    wizardData.strength_squats = parseInt($('#wiz-squats')?.value) || 0;
  } else if (step.key === 'lifestyle') {
    wizardData.avg_sleep_hours = parseFloat($('#wiz-sleep')?.value) || wizardData.avg_sleep_hours;
    wizardData.water_goal_glasses = parseInt($('#wiz-water')?.value) || wizardData.water_goal_glasses;
    wizardData.meditation_minutes = parseInt($('#wiz-meditation')?.value) || wizardData.meditation_minutes;
    wizardData.outdoor_walking_minutes = parseInt($('#wiz-outdoor-walk')?.value) || wizardData.outdoor_walking_minutes;
    ['dietary_preferences', 'dietary_restrictions', 'health_limitations'].forEach(field => {
      const checks = $$(`input[data-field="${field}"]:checked`);
      if (checks.length) wizardData[field] = checks.map(c => c.value);
    });
  } else if (step.key === 'goals') {
    $$('[data-goal-input]').forEach(inp => { wizardData.goals[inp.dataset.goalInput] = parseFloat(inp.value); });
  }
}

function finishWizard() {
  const p = currentProfile();
  Object.assign(p, {
    age: wizardData.age,
    gender: wizardData.gender,
    height_cm: wizardData.height_cm,
    weight_kg: wizardData.weight_kg,
    occupation_type: wizardData.occupation_type,
    activity_level: wizardData.activity_level,
    weekly_activity_days: wizardData.weekly_activity_days,
    avg_session_length: wizardData.avg_session_length,
    fitness_level: wizardData.fitness_level,
    preferred_environment: wizardData.preferred_environment,
    preferred_time_of_day: wizardData.preferred_time_of_day,
    exercise_types: wizardData.exercise_types,
    endurance_run_minutes: wizardData.endurance_run_minutes,
    endurance_walk_minutes: wizardData.endurance_walk_minutes,
    strength_pushups: wizardData.strength_pushups,
    strength_squats: wizardData.strength_squats,
    avg_sleep_hours: wizardData.avg_sleep_hours,
    water_goal_glasses: wizardData.water_goal_glasses,
    meditation_minutes: wizardData.meditation_minutes,
    outdoor_walking_minutes: wizardData.outdoor_walking_minutes,
    dietary_preferences: wizardData.dietary_preferences,
    dietary_restrictions: wizardData.dietary_restrictions,
    health_limitations: wizardData.health_limitations,
    updated_at: new Date().toISOString(),
  });

  const uid = p.user_id;
  const now = new Date().toISOString();
  SEED.goals = SEED.goals.filter(g => g.user_id !== uid);

  if (wizardData.goals.weight_loss) {
    SEED.goals.push({
      id: 'gl_w_' + Date.now(), user_id: uid, topic: 'bmi', metric: 'weight_kg',
      direction: 'decrease', start_value: wizardData.weight_kg,
      target_value: fromDispWeight(wizardData.goals.weight_loss || wizardData.weight_kg - 5),
      started_at: now.slice(0, 10), target_date: null, status: 'active', created_at: now
    });
  }
  if (wizardData.goals.muscle_gain) {
    SEED.goals.push({
      id: 'gl_m_' + Date.now(), user_id: uid, topic: 'bmi', metric: 'strength',
      direction: 'increase', start_value: (wizardData.strength_pushups + wizardData.strength_squats) / 2,
      target_value: ((wizardData.goals.muscle_gain_pushups || 0) + (wizardData.goals.muscle_gain_squats || 0)) / 2 || 25,
      started_at: now.slice(0, 10), target_date: null, status: 'active', created_at: now
    });
  }
  if (wizardData.goals.general_fitness) {
    SEED.goals.push({
      id: 'gl_g_' + Date.now(), user_id: uid, topic: 'activity', metric: 'endurance_minutes',
      direction: 'increase', start_value: wizardData.endurance_run_minutes,
      target_value: wizardData.goals.general_fitness_run || wizardData.endurance_run_minutes + 10,
      started_at: now.slice(0, 10), target_date: null, status: 'active', created_at: now
    });
  }
  if (wizardData.goals.activity_level_goal) {
    SEED.goals.push({
      id: 'gl_a_' + Date.now(), user_id: uid, topic: 'goals', metric: 'activity_days',
      direction: 'increase', start_value: wizardData.weekly_activity_days,
      target_value: wizardData.goals.activity_level_goal_days || Math.min(7, wizardData.weekly_activity_days + 2),
      started_at: now.slice(0, 10), target_date: null, status: 'active', created_at: now
    });
  }

  localStorage.setItem('vitalis_onboarded', '1');
  toast('Profile saved — welcome to Vitalis!');
  showApp();
}

// Dashboard
function renderDashboard() {
  const p = currentProfile();
  const u = currentUser();
  const m = latestMetric();
  const prev = SEED.health_metrics[SEED.health_metrics.length - 2] || m;
  const recs = recommendationsFor(p.user_id);
  const bmiMeta = bmiClassFromValue(m.bmi);
  const weightDelta = deltaArrow(m.weight_kg, prev.weight_kg, { goodWhen: 'down', unit: ' ' + wUnit(), decimal: 1 });
  const scoreDelta = deltaArrow(m.wellness_score, prev.wellness_score, { goodWhen: 'up', unit: ' pts', decimal: 0 });
  const bmiDelta = deltaArrow(m.bmi, prev.bmi, { goodWhen: 'down', unit: '', decimal: 1 });
  const activityDelta = deltaArrow(m.activity_days, prev.activity_days, { goodWhen: 'up', unit: ' days', decimal: 0 });
  const bmiPct = Math.max(0, Math.min(100, ((m.bmi - 15) / 25) * 100));
  const comp = m.score_components;
  const uid = p.user_id;
  const dispWeight = toDispWeight(m.weight_kg);
  const achievedIds = new Set(SEED.user_achievements.filter(a => a.user_id === uid).map(a => a.achievement_id));
  const achList = SEED.achievements.map(a => ({ ...a, reached: achievedIds.has(a.id) }));

  const scorePct = m.wellness_score / 100;
  const scoreClr = m.wellness_score >= 75 ? '#10b981' : m.wellness_score >= 50 ? '#f59e0b' : '#ef4444';
  const ringBg = `conic-gradient(${scoreClr} 0% ${scorePct * 100}%, var(--surface-2) ${scorePct * 100}% 100%)`;

  const compRows = [
    { key: 'bmi', label: 'BMI', value: comp.bmi, weight: '30%', color: '#3b82f6' },
    { key: 'activity', label: 'Activity', value: comp.activity, weight: '30%', color: '#10b981' },
    { key: 'progress', label: 'Progress', value: comp.progress, weight: '20%', color: '#f59e0b' },
    { key: 'habits', label: 'Habits', value: comp.habits, weight: '20%', color: '#a855f7' },
  ].map(r => `
    <div class="wc-row">
      <div class="wc-label">${r.label} <span class="muted" style="font-weight:500;">(${r.weight})</span></div>
      <div class="wc-bar"><div class="wc-bar-fill" style="width:${r.value}%;background:${r.color}"></div></div>
      <div class="wc-value">${r.value}</div>
    </div>`).join('');

  const weekStart = new Date('2026-10-28T00:00:00Z');
  const weekEnd = new Date('2026-11-04T23:59:59Z');
  const thisWeekActivities = SEED.activity_logs.filter(a => {
    const d = new Date(a.performed_at);
    return d >= weekStart && d <= weekEnd;
  });

  const activityByType = {};
  thisWeekActivities.forEach(a => {
    if (!activityByType[a.activity_type]) {
      activityByType[a.activity_type] = { count: 0, minutes: 0 };
    }
    activityByType[a.activity_type].count++;
    activityByType[a.activity_type].minutes += a.duration_minutes;
  });

  const totalActivityMinutes = thisWeekActivities.reduce((sum, a) => sum + a.duration_minutes, 0);
  const totalActivityCount = thisWeekActivities.length;

  const activityTypeIcons = {
    walk: '🚶', run: '🏃', cycle: '🚴', strength: '🏋️', yoga: '🧘', swim: '🏊', sport: '⚽', other: '➕'
  };

  const activityRows = Object.entries(activityByType)
    .sort((a, b) => b[1].minutes - a[1].minutes)
    .map(([type, data]) => `
      <div class="activity-type-row">
        <span class="activity-type-icon">${activityTypeIcons[type] || '➕'}</span>
        <span class="activity-type-label">${type.charAt(0).toUpperCase() + type.slice(1)}</span>
        <div class="activity-type-stats">
          <span><span class="activity-type-count">${data.count}</span> session${data.count > 1 ? 's' : ''}</span>
          <span><span class="activity-type-count">${data.minutes}</span> min</span>
        </div>
      </div>
    `).join('');

  const thisWeekHabits = SEED.habit_logs.filter(h => {
    const d = new Date(h.logged_at);
    return d >= weekStart && d <= weekEnd;
  });

  const habitAverages = {
    sleep_hours: { total: 0, count: 0, icon: '😴', label: 'Sleep', unit: 'h', target: 8 },
    water_glasses: { total: 0, count: 0, icon: '💧', label: 'Water', unit: 'glasses', target: 8 },
    outdoor_minutes: { total: 0, count: 0, icon: '🌳', label: 'Outdoors', unit: 'min', target: 60 },
    meditation_minutes: { total: 0, count: 0, icon: '🧘', label: 'Meditation', unit: 'min', target: 15 },
  };

  thisWeekHabits.forEach(h => {
    if (habitAverages[h.habit_type]) {
      habitAverages[h.habit_type].total += h.value;
      habitAverages[h.habit_type].count++;
    }
  });

  const habitCards = Object.entries(habitAverages).map(([key, data]) => {
    const avg = data.count > 0 ? data.total / data.count : 0;
    const pct = Math.min(100, (avg / data.target) * 100);
    const habitColor = key === 'sleep_hours' ? 'var(--t-lifestyle)' :
      key === 'water_glasses' ? 'var(--t-bmi)' :
        key === 'outdoor_minutes' ? 'var(--t-activity)' : 'var(--t-general)';
    return `
      <div class="habit-stat" data-topic="${key === 'sleep_hours' || key === 'meditation_minutes' ? 'lifestyle' : key === 'water_glasses' ? 'bmi' : 'activity'}">
        <div class="habit-stat-header">
          <span class="habit-stat-icon">${data.icon}</span>
          <span class="habit-stat-label">${data.label}</span>
        </div>
        <div>
          <span class="habit-stat-value">${fmtNum(avg, 1)}</span>
          <span class="habit-stat-unit">${data.unit}/day</span>
        </div>
        <div class="habit-stat-target">Target: ${data.target} ${data.unit}</div>
        <div class="habit-progress-bar">
          <div class="habit-progress-fill" style="width:${pct}%;background:${habitColor}"></div>
        </div>
      </div>
    `;
  }).join('');

  const goalsList = activeGoals(p.user_id);
  const goalOrder = ['weight_kg', 'strength', 'endurance_minutes', 'activity_days', 'wellness_score'];
  const goalColors = {
    weight_kg: '#3b82f6',
    strength: '#10b981',
    endurance_minutes: '#10b981',
    activity_days: '#10b981',
    wellness_score: '#a855f7',
  };

  const sortedGoals = [...goalsList].sort((a, b) => {
    const ia = goalOrder.indexOf(a.metric);
    const ib = goalOrder.indexOf(b.metric);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const goalsHtml = sortedGoals.map(g => {
    const cur = currentValueFor(g.metric);
    const startVal = g.start_value;
    const targetVal = g.target_value;
    const span = Math.abs(targetVal - startVal);
    const rawProgress = span > 0 ? Math.abs(cur - startVal) / span * 100 : (cur === targetVal ? 100 : 0);
    const progress = Math.min(100, Math.max(0, rawProgress));
    const color = goalColors[g.metric] || 'var(--primary)';

    const startedAt = new Date(g.started_at);
    const now = new Date('2026-11-04');
    const daysElapsed = Math.max(1, Math.floor((now - startedAt) / (1000 * 60 * 60 * 24)));
    const dailyRate = (cur - startVal) / daysElapsed;
    const remaining = targetVal - cur;
    let projectedDate = null;
    if (Math.abs(dailyRate) > 0.001 && Math.sign(dailyRate) === Math.sign(remaining) && remaining !== 0) {
      const daysRemaining = Math.abs(remaining / dailyRate);
      const proj = new Date(now);
      proj.setDate(proj.getDate() + Math.ceil(daysRemaining));
      projectedDate = proj;
    }

    let label = goalLabel(g);

    const segments = [0, 1, 2, 3].map(i => {
      const segStart = i * 25;
      const fillPct = Math.max(0, Math.min(100, (progress - segStart) / 25 * 100));
      return `<div class="goal-segment"><div class="goal-segment-fill" style="width:${fillPct}%;background:${color}"></div></div>`;
    }).join('');

    const milestonesCount = progress >= 100 ? 4 : Math.floor(progress / 25);

    const isWeight = g.metric === 'weight_kg';
    const fmtVal = (v) => isWeight ? fmtNum(toDispWeight(v), 1) : fmtNum(v, g.metric === 'activity_days' ? 0 : 1);
    const unit = isWeight ? ' ' + wUnit() : '';

    let fitnessMetricsHtml = '';
    if (g.metric === 'strength') {
      fitnessMetricsHtml = `
        <div class="goal-fitness-metrics">
          <div class="goal-fitness-metric">
            <span class="goal-fitness-metric-label">Pushups</span>
            <span class="goal-fitness-metric-value">${p.strength_pushups || 0}</span>
          </div>
          <div class="goal-fitness-metric">
            <span class="goal-fitness-metric-label">Squats</span>
            <span class="goal-fitness-metric-value">${p.strength_squats || 0}</span>
          </div>
        </div>
      `;
    } else if (g.metric === 'endurance_minutes') {
      fitnessMetricsHtml = `
        <div class="goal-fitness-metrics">
          <div class="goal-fitness-metric">
            <span class="goal-fitness-metric-label">Run</span>
            <span class="goal-fitness-metric-value">${p.endurance_run_minutes || 0} min</span>
          </div>
          <div class="goal-fitness-metric">
            <span class="goal-fitness-metric-label">Walk</span>
            <span class="goal-fitness-metric-value">${p.endurance_walk_minutes || 0} min</span>
          </div>
        </div>
      `;
    }

    return `
      <div class="goal-progress-item" data-topic="${g.topic}">
        <div class="goal-progress-header">
          <span class="goal-progress-label">${label}</span>
          <span class="goal-progress-pct" style="color:${color}">${Math.round(progress)}%</span>
        </div>
        <div class="goal-segmented-bar">${segments}</div>
        <div class="goal-progress-meta">
          <span>${fmtVal(startVal)}${unit} → ${fmtVal(targetVal)}${unit}</span>
          <span>${milestonesCount}/4</span>
        </div>
        ${projectedDate ? `<div class="goal-projected-date">Est. ${fmtDateFull(projectedDate.toISOString())}</div>` : ''}
        ${fitnessMetricsHtml}
      </div>
    `;
  }).join('');

  const insights = insightsFor(uid);

  const referenceLinks = {
    weight_loss: { label: 'CDC – Healthy Weight', url: 'https://www.cdc.gov/healthyweight/assessing/index.html' },
    muscle_gain: { label: 'ACSM – Resistance Training Guidelines', url: 'https://www.acsm.org/education-resources/trending-topics-resources/resistance-training' },
    endurance: { label: 'Mayo Clinic – Aerobic Exercise', url: 'https://www.mayoclinic.org/healthy-lifestyle/fitness/basics/art-20045514' },
    activity: { label: 'WHO – Physical Activity Guidelines', url: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity' },
    habits: { label: 'Harvard Health – Sleep & Health', url: 'https://www.health.harvard.edu/topics/sleep' },
  };

  const insightsByGoalType = {
    weight_loss: [],
    muscle_gain: [],
    endurance: [],
    activity: [],
    habits: [],
  };

  recs.forEach(r => {
    const ins = SEED.ai_insights.find(i => i.id === r.insight_id);
    if (!ins) return;
    const topicToGoal = {
      bmi: 'weight_loss',
      activity: 'activity',
      lifestyle: 'habits',
      general: 'habits',
      nutrition: 'habits',
    };
    const goalType = topicToGoal[ins.topic] || 'habits';
    if (insightsByGoalType[goalType]) {
      insightsByGoalType[goalType].push({ rec: r, insight: ins });
    }
  });

  const goalTypeLabels = {
    weight_loss: 'Weight loss',
    muscle_gain: 'Muscle gain',
    endurance: 'Endurance',
    activity: 'Activity',
    habits: 'Habits',
  };

  const renderAiCard = (goalType, items) => {
    if (!items.length) {
      return `
        <div class="ai-rec" data-topic="${goalType === 'weight_loss' ? 'bmi' : goalType === 'habits' ? 'lifestyle' : 'activity'}" style="opacity:0.6;">
          <div class="ai-priority-dot low"></div>
          <div class="ai-rec-body">
            <div class="ai-rec-title">
              <span>No insights yet</span>
              <span class="ai-goal-capsule ${goalType}">${goalTypeLabels[goalType]}</span>
            </div>
            <div class="ai-rec-text">Keep logging to generate personalized insights for this goal.</div>
          </div>
        </div>
      `;
    }

    const ref = referenceLinks[goalType];

    return items.slice(0, 1).map(({ rec: r, insight: ins }) => {
      const topic = ins.topic;
      const topicColor = topic === 'bmi' ? 'bmi' : topic === 'activity' ? 'activity' : 'lifestyle';
      return `
        <div class="ai-rec" data-topic="${topicColor}" data-insight-id="${r.id}" onclick="toggleAiRec(this)">
          <div class="ai-priority-dot ${r.priority}"></div>
          <div class="ai-rec-body">
            <div class="ai-rec-header">
              <div class="ai-rec-content">
                <div class="ai-rec-title">
                  ${esc(r.title)}
                  <span class="badge ${r.priority === 'high' ? 'badge-danger' : r.priority === 'medium' ? 'badge-warning' : 'badge-info'}">${r.priority}</span>
                  <span class="ai-goal-capsule ${goalType}">${goalTypeLabels[goalType]}</span>
                </div>
                <div class="ai-rec-text">${esc(r.body)}</div>
              </div>
              <span class="ai-rec-expand-icon">▼</span>
            </div>
            <div class="ai-rec-details">
              <p><strong>Finding:</strong> ${esc(ins.observation)}</p>
              <p><strong>Impact:</strong> ${esc(ins.impact)}</p>
              ${ref ? `<p><strong>Useful reference:</strong> <a href="${ref.url}" target="_blank" rel="noopener noreferrer">${ref.label}</a></p>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');
  };

  const aiCardsHtml = Object.entries(insightsByGoalType).map(([goalType, items]) => renderAiCard(goalType, items)).join('');

  const firstName = esc(u.display_name.split(' ')[0]);
  const weightChange = Math.abs(+(prev.weight_kg - m.weight_kg).toFixed(1));
  const weightDir = prev.weight_kg > m.weight_kg ? 'down' : prev.weight_kg < m.weight_kg ? 'up' : 'flat';
  const activityDir = activityDelta.diff > 0 ? 'up' : activityDelta.diff < 0 ? 'down' : 'steady';
  const scoreDir = scoreDelta.diff > 0 ? 'climbed' : scoreDelta.diff < 0 ? 'dipped' : 'held steady';
  const summaryNarrative = `
    <strong>Strong week, ${firstName}.</strong>
    You logged <strong>${m.activity_days} activity days</strong> (${activityDir} from ${prev.activity_days} last week),
    your wellness score ${scoreDir} from <strong>${prev.wellness_score} → ${m.wellness_score}</strong>,
    and your weight moved <strong>${weightDir} ${weightChange} ${wUnit()}</strong> — ${weightDir === 'down' ? 'right in the sustainable range.' : weightDir === 'up' ? 'worth keeping an eye on.' : 'holding steady.'}
    Your BMI now sits at <strong>${fmtNum(m.bmi)} (${bmiMeta.label.toLowerCase()})</strong>, ${bmiMeta.key === 'normal' ? 'inside the healthy band.' : 'just outside the healthy band — keep the momentum.'}
  `;

  $('#view').innerHTML = `
    <div class="wellness-hero" data-topic="general">
      <div class="wellness-hero-head">
        <div>
          <div class="wellness-hero-title">✨ Wellness score</div>
        </div>
        <div class="flex gap-8 center wrap">
          <span class="badge badge-muted">${scoreDelta.arrow} ${scoreDelta.text} this week</span>
        </div>
      </div>
      <div class="wellness-hero-grid">
        <div class="wellness-gauge">
          <div class="wellness-ring" style="background:${ringBg}">
            <div class="wellness-ring-inner">
              <div class="wellness-ring-value">${m.wellness_score}</div>
              <div class="wellness-ring-label">of 100</div>
            </div>
          </div>
          <div class="wellness-legend">${m.wellness_score >= 75 ? 'Great — keep it up' : m.wellness_score >= 50 ? 'Good progress' : 'Needs improvement'}</div>
        </div>
        <div class="wellness-components">${compRows}</div>
      </div>
    </div>

    <div class="dashboard-row-3">
      <div class="card bmi-card-compact" data-topic="bmi">
        <div class="card-header"><div class="card-title"><span class="topic-dot"></span>BMI · Weight</div><span class="badge ${bmiMeta.badge}">${bmiMeta.label}</span></div>
        <div class="bmi-card-charts">
          <div class="bmi-card-top">
            <div class="bmi-card-info">
              <div class="stat-value">${fmtNum(m.bmi)}</div>
              <div class="bmi-gauge"><div class="bmi-marker" style="left:${bmiPct}%"></div></div>
              <div class="bmi-scale"><span>15</span><span>18.5</span><span>25</span><span>30</span><span>40</span></div>
              <div class="hint">Healthy: 18.5–24.9</div>
            </div>
          </div>
          <div class="bmi-card-chart">
            <div class="chart-wrap short"><canvas id="dash-weight"></canvas></div>
          </div>
        </div>
      </div>
      <div class="card" data-topic="activity">
        <div class="card-header"><div class="card-title"><span class="topic-dot"></span>This week's activity</div><span class="badge badge-success">${totalActivityCount} · ${totalActivityMinutes} min</span></div>
        <div>${activityRows || '<div class="empty" style="padding:16px"><div class="empty-icon">🏃</div>No activity this week</div>'}</div>
      </div>
      <div class="card" data-topic="lifestyle">
        <div class="card-header"><div class="card-title"><span class="topic-dot"></span>Health habits</div><a class="card-sub" data-route="progress" style="cursor:pointer;color:var(--primary);">Details →</a></div>
        <div class="habits-grid">${habitCards}</div>
      </div>
    </div>

    <div class="card mb-24" data-topic="goals">
      <div class="card-header"><div class="card-title"><span class="topic-dot"></span>Goals progress</div><a class="card-sub" data-route="progress" style="cursor:pointer;color:var(--primary);">Details →</a></div>
      <div id="dash-goals" class="goals-progress-grid">${goalsHtml || '<div class="empty"><div class="empty-icon">🎯</div>No active goals</div>'}</div>
    </div>

    <div class="card mb-24">
      <div class="card-header">
        <div class="card-title">🏆 Achievements</div>
        <span class="badge badge-success">${achList.filter(a => a.reached).length}/${achList.length} unlocked</span>
      </div>
      <div class="ach-bar">
        ${achList.map(a => `<span class="ach-pill ${a.reached ? 'reached' : ''}" data-topic="${a.topic}" data-tip="${esc(a.description)}">${a.reached ? '' : '<span class="ap-lock">🔒</span>'}<span class="ap-ico">${a.icon}</span>${esc(a.title)}</span>`).join('')}
      </div>
    </div>

    <div class="ai-section">
      <div class="ai-head">
        <div class="ai-title"><span class="ai-title-icon">✨</span> AI Insights</div>
        <div class="flex gap-8 center wrap">
          <span class="badge badge-muted">Week of Oct 28 – Nov 3, 2026</span>
          <button class="ai-refresh-btn" id="ai-refresh" onclick="refreshAiInsights()">
            <span class="refresh-icon">↺</span> Refresh
          </button>
        </div>
      </div>
      <div id="ai-summary-container">
        <div class="ai-summary">${summaryNarrative}</div>
      </div>
      <div class="ai-insights-grid" id="ai-recs-container">${aiCardsHtml}</div>
    </div>`;

  const series = metricSeries();
  charts['dash-weight'] = new Chart($('#dash-weight'), {
    type: 'line',
    data: {
      labels: series.map(r => fmtDate(r.recorded_at)),
      datasets: [{
        label: 'Weight', data: series.map(r => toDispWeight(r.weight_kg)),
        borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,.15)',
        fill: true, tension: .35, pointRadius: 2, borderWidth: 2,
      }, {
        label: 'Target', data: series.map(() => {
          const g = SEED.goals.find(x => x.topic === 'bmi' && x.status === 'active' && x.metric === 'weight_kg');
          return g ? toDispWeight(g.target_value) : toDispWeight(p.target_weight_kg || 65);
        }),
        borderColor: '#3b82f6', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5,
      }],
    },
    options: baseChartOptions(),
  });
}

function toggleAiRec(el) {
  el.classList.toggle('expanded');
}

async function refreshAiInsights() {
  if (aiRefreshing) return;
  aiRefreshing = true;

  const btn = $('#ai-refresh');
  const summaryContainer = $('#ai-summary-container');
  const container = $('#ai-recs-container');

  if (btn) {
    btn.classList.add('refreshing');
    btn.innerHTML = '<span class="refresh-icon">↺</span> Refreshing...';
  }

  if (summaryContainer) {
    summaryContainer.innerHTML = `
      <div class="ai-summary-skeleton">
        <div class="ai-skeleton-line tall"></div>
        <div class="ai-skeleton-line medium"></div>
        <div class="ai-skeleton-line short"></div>
      </div>`;
  }

  if (container) {
    container.innerHTML = Array(5).fill(0).map(() => `
      <div class="ai-skeleton">
        <div class="ai-skeleton-header">
          <div class="ai-skeleton-dot"></div>
          <div class="ai-skeleton-line short"></div>
        </div>
        <div class="ai-skeleton-line tall"></div>
        <div class="ai-skeleton-line medium"></div>
      </div>
    `).join('');
  }

  await new Promise(resolve => setTimeout(resolve, 1800));

  renderDashboard();

  if (btn) {
    btn.classList.remove('refreshing');
  }

  aiRefreshing = false;
  toast('AI insights refreshed');
}

// Progress & goals
function linearTrend(values) {
  const n = values.length;
  if (n < 2) return values.slice();
  const xs = values.map((_, i) => i);
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = values.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - meanX) * (values[i] - meanY); den += (xs[i] - meanX) ** 2; }
  const slope = den === 0 ? 0 : num / den;
  const intercept = meanY - slope * meanX;
  return xs.map(x => intercept + slope * x);
}

function renderGoalProgressItem(uid, g) {
  const p = currentProfile();
  const cur = currentValueFor(g.metric);
  const startVal = g.start_value;
  const targetVal = g.target_value;
  const span = Math.abs(targetVal - startVal);
  const rawProgress = span > 0 ? Math.abs(cur - startVal) / span * 100 : (cur === targetVal ? 100 : 0);
  const progress = Math.min(100, Math.max(0, rawProgress));
  const goalColors = { weight_kg: '#3b82f6', strength: '#10b981', endurance_minutes: '#10b981', activity_days: '#10b981', wellness_score: '#a855f7' };
  const color = goalColors[g.metric] || 'var(--primary)';

  const startedAt = new Date(g.started_at);
  const now = new Date('2026-11-04');
  const daysElapsed = Math.max(1, Math.floor((now - startedAt) / (1000 * 60 * 60 * 24)));
  const dailyRate = (cur - startVal) / daysElapsed;
  const remaining = targetVal - cur;
  let projectedDate = null;
  if (Math.abs(dailyRate) > 0.001 && Math.sign(dailyRate) === Math.sign(remaining) && remaining !== 0) {
    const daysRemaining = Math.abs(remaining / dailyRate);
    const proj = new Date(now);
    proj.setDate(proj.getDate() + Math.ceil(daysRemaining));
    projectedDate = proj;
  }

  const label = goalLabel(g);

  const segments = [0, 1, 2, 3].map(i => {
    const segStart = i * 25;
    const fillPct = Math.max(0, Math.min(100, (progress - segStart) / 25 * 100));
    return `<div class="goal-segment"><div class="goal-segment-fill" style="width:${fillPct}%;background:${color}"></div></div>`;
  }).join('');

  const milestonesCount = progress >= 100 ? 4 : Math.floor(progress / 25);

  const isWeight = g.metric === 'weight_kg';
  const fmtVal = (v) => isWeight ? fmtNum(toDispWeight(v), 1) : fmtNum(v, g.metric === 'activity_days' ? 0 : 1);
  const unit = isWeight ? ' ' + wUnit() : '';

  let fitnessMetricsHtml = '';
  if (g.metric === 'strength') {
    fitnessMetricsHtml = `
      <div class="goal-fitness-metrics">
        <div class="goal-fitness-metric">
          <span class="goal-fitness-metric-label">Pushups</span>
          <span class="goal-fitness-metric-value">${p.strength_pushups || 0}</span>
        </div>
        <div class="goal-fitness-metric">
          <span class="goal-fitness-metric-label">Squats</span>
          <span class="goal-fitness-metric-value">${p.strength_squats || 0}</span>
        </div>
      </div>
    `;
  } else if (g.metric === 'endurance_minutes') {
    fitnessMetricsHtml = `
      <div class="goal-fitness-metrics">
        <div class="goal-fitness-metric">
          <span class="goal-fitness-metric-label">Run</span>
          <span class="goal-fitness-metric-value">${p.endurance_run_minutes || 0} min</span>
        </div>
        <div class="goal-fitness-metric">
          <span class="goal-fitness-metric-label">Walk</span>
          <span class="goal-fitness-metric-value">${p.endurance_walk_minutes || 0} min</span>
        </div>
      </div>
    `;
  }

  return `
    <div class="goal-progress-item" data-topic="${g.topic}">
      <div class="goal-progress-header">
        <span class="goal-progress-label">${label}</span>
        <span class="goal-progress-pct" style="color:${color}">${Math.round(progress)}%</span>
      </div>
      <div class="goal-segmented-bar">${segments}</div>
      <div class="goal-progress-meta">
        <span>${fmtVal(startVal)}${unit} → ${fmtVal(targetVal)}${unit}</span>
        <span>${milestonesCount}/4</span>
      </div>
      ${projectedDate ? `<div class="goal-projected-date">Est. ${fmtDateFull(projectedDate.toISOString())}</div>` : ''}
      ${fitnessMetricsHtml}
    </div>
  `;
}

function renderProgressAiCard(uid, goalType, referenceLinks, goalTypeLabels, scopeId) {
  const recs = recommendationsFor(uid);
  const items = [];
  recs.forEach(r => {
    const ins = SEED.ai_insights.find(i => i.id === r.insight_id);
    if (!ins) return;
    const topicToGoal = { bmi: 'weight_loss', activity: 'activity', lifestyle: 'habits', general: 'habits', nutrition: 'habits' };
    if ((topicToGoal[ins.topic] || 'habits') === goalType) items.push({ rec: r, insight: ins });
  });

  if (!items.length) {
    return `
      <div class="ai-rec" data-topic="${goalType === 'weight_loss' ? 'bmi' : goalType === 'habits' ? 'lifestyle' : 'activity'}" style="opacity:0.6;">
        <div class="ai-priority-dot low"></div>
        <div class="ai-rec-body">
          <div class="ai-rec-title">
            <span>No insights yet</span>
            <span class="ai-goal-capsule ${goalType}">${goalTypeLabels[goalType]}</span>
          </div>
          <div class="ai-rec-text">Keep logging to generate personalized insights.</div>
        </div>
      </div>
    `;
  }

  const ref = referenceLinks[goalType];
  return items.slice(0, 1).map(({ rec: r, insight: ins }) => {
    const topic = ins.topic;
    const topicColor = topic === 'bmi' ? 'bmi' : topic === 'activity' ? 'activity' : 'lifestyle';
    return `
      <div class="ai-rec" data-topic="${topicColor}" data-insight-id="${r.id}" data-scope="${scopeId}" onclick="toggleAiRec(this)">
        <div class="ai-priority-dot ${r.priority}"></div>
        <div class="ai-rec-body">
          <div class="ai-rec-header">
            <div class="ai-rec-content">
              <div class="ai-rec-title">
                ${esc(r.title)}
                <span class="badge ${r.priority === 'high' ? 'badge-danger' : r.priority === 'medium' ? 'badge-warning' : 'badge-info'}">${r.priority}</span>
                <span class="ai-goal-capsule ${goalType}">${goalTypeLabels[goalType]}</span>
              </div>
              <div class="ai-rec-text">${esc(r.body)}</div>
            </div>
            <span class="ai-rec-expand-icon">▼</span>
          </div>
          <div class="ai-rec-details">
            <p><strong>Finding:</strong> ${esc(ins.observation)}</p>
            <p><strong>Impact:</strong> ${esc(ins.impact)}</p>
            ${ref ? `<p><strong>Useful reference:</strong> <a href="${ref.url}" target="_blank" rel="noopener noreferrer">${ref.label}</a></p>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function aiSkeletonSingle() {
  return `
    <div class="ai-skeleton">
      <div class="ai-skeleton-header">
        <div class="ai-skeleton-dot"></div>
        <div class="ai-skeleton-line short"></div>
      </div>
      <div class="ai-skeleton-line tall"></div>
      <div class="ai-skeleton-line medium"></div>
    </div>
  `;
}

const PROGRESS_REF_LINKS = {
  weight_loss: { label: 'CDC – Healthy Weight', url: 'https://www.cdc.gov/healthyweight/assessing/index.html' },
  muscle_gain: { label: 'ACSM – Resistance Training Guidelines', url: 'https://www.acsm.org/education-resources/trending-topics-resources/resistance-training' },
  endurance: { label: 'Mayo Clinic – Aerobic Exercise', url: 'https://www.mayoclinic.org/healthy-lifestyle/fitness/basics/art-20045514' },
  activity: { label: 'WHO – Physical Activity Guidelines', url: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity' },
  habits: { label: 'Harvard Health – Sleep & Health', url: 'https://www.health.harvard.edu/topics/sleep' },
};
const PROGRESS_GOAL_LABELS = {
  weight_loss: 'Weight loss',
  muscle_gain: 'Muscle gain',
  endurance: 'Endurance',
  activity: 'Activity',
  habits: 'Habits',
};

function renderProgress() {
  const uid = currentProfile().user_id;
  const allSeries = metricSeries();
  const cutoff = new Date('2026-11-04T07:45:00Z');
  cutoff.setDate(cutoff.getDate() - progressRange);
  const series = progressRange === 0 ? allSeries : allSeries.filter(r => new Date(r.recorded_at) >= cutoff);
  const goals = activeGoals(uid);
  const compareLabel = progressRange === 0 ? 'All time' : `Last ${progressRange} days`;

  const now = new Date('2026-11-04T07:45:00Z');
  const periodDays = compareMode === 'weekly' ? 7 : 30;
  const currentPeriodStart = new Date(now);
  currentPeriodStart.setDate(currentPeriodStart.getDate() - periodDays);
  const previousPeriodStart = new Date(currentPeriodStart);
  previousPeriodStart.setDate(previousPeriodStart.getDate() - periodDays);

  const inRange = (iso, start, end) => {
    const d = new Date(iso);
    return d >= start && d <= end;
  };

  const currentActivity = SEED.activity_logs.filter(a => inRange(a.performed_at, currentPeriodStart, now));
  const previousActivity = SEED.activity_logs.filter(a => inRange(a.performed_at, previousPeriodStart, currentPeriodStart));
  const currentHabits = SEED.habit_logs.filter(h => inRange(h.logged_at, currentPeriodStart, now));
  const previousHabits = SEED.habit_logs.filter(h => inRange(h.logged_at, previousPeriodStart, currentPeriodStart));
  const currentMetrics = SEED.health_metrics.filter(m => inRange(m.recorded_at, currentPeriodStart, now));
  const previousMetrics = SEED.health_metrics.filter(m => inRange(m.recorded_at, previousPeriodStart, currentPeriodStart));

  const calcActivityDays = (logs) => new Set(logs.map(a => a.performed_at.slice(0, 10))).size;
  const calcActivityMinutes = (logs) => logs.reduce((s, a) => s + a.duration_minutes, 0);
  const calcHabitScore = (habits) => {
    if (!habits.length) return 0;
    let total = 0, count = 0;
    habits.forEach(h => {
      if (h.habit_type === 'sleep_hours') { total += Math.min(100, (h.value / 8) * 100); count++; }
      if (h.habit_type === 'water_glasses') { total += Math.min(100, (h.value / 8) * 100); count++; }
      if (h.habit_type === 'meditation_minutes') { total += Math.min(100, (h.value / 15) * 100); count++; }
      if (h.habit_type === 'outdoor_minutes') { total += Math.min(100, (h.value / 60) * 100); count++; }
    });
    return count > 0 ? Math.round(total / count) : 0;
  };

  const profile = currentProfile();
  const currentWeight = latestMetric()?.weight_kg || 0;
  const previousWeightVal = previousMetrics.length ? previousMetrics[previousMetrics.length - 1].weight_kg : currentWeight;

  const currentPushups = profile.strength_pushups || 0;
  const currentSquats = profile.strength_squats || 0;
  const previousPushups = Math.max(0, currentPushups - 2);
  const previousSquats = Math.max(0, currentSquats - 3);

  const currentRun = profile.endurance_run_minutes || 0;
  const currentWalk = profile.endurance_walk_minutes || 0;
  const previousRun = Math.max(0, currentRun - 3);
  const previousWalk = Math.max(0, currentWalk - 5);

  const currentActDays = calcActivityDays(currentActivity);
  const previousActDays = calcActivityDays(previousActivity);
  const currentActMinutes = calcActivityMinutes(currentActivity);
  const previousActMinutes = calcActivityMinutes(previousActivity);

  const currentHabitScore = calcHabitScore(currentHabits);
  const previousHabitScore = calcHabitScore(previousHabits);

  const makeDelta = (current, previous, goodWhen = 'up') => {
    if (previous === 0 && current === 0) return { icon: '●', pct: 0, label: 'no change', cls: 'is-flat' };
    if (previous === 0) {
      const up = current > 0;
      const good = goodWhen === 'up' ? up : !up;
      return { icon: up ? '↗' : '↘', pct: 100, label: good ? 'improved' : 'worsened', cls: up ? 'is-up' : 'is-down' };
    }
    const pctChange = Math.round(((current - previous) / Math.abs(previous)) * 100);
    if (Math.abs(pctChange) < 1) return { icon: '●', pct: 0, label: 'steady', cls: 'is-flat' };
    const up = pctChange > 0;
    const good = goodWhen === 'up' ? up : !up;
    return { icon: up ? '↗' : '↘', pct: Math.abs(pctChange), label: good ? 'ahead' : 'behind', cls: good ? 'is-up' : 'is-down' };
  };

  const buildCompareChart = (indicators, unit = '') => {
    const max = Math.max(...indicators.flatMap(i => [i.current, i.previous]), 1);
    return `
      <div class="compare-bars-chart">
        ${indicators.map(ind => {
      const curH = Math.max(6, (ind.current / max) * 52);
      const prevH = Math.max(6, (ind.previous / max) * 52);
      return `
            <div class="compare-bar-group">
              <div class="compare-bar-value">${ind.current}${unit}</div>
              <div class="compare-bar-pair">
                <div class="compare-bar previous" style="height:${prevH}px" title="Previous: ${ind.previous}${unit}"></div>
                <div class="compare-bar current" style="height:${curH}px" title="Current: ${ind.current}${unit}"></div>
              </div>
              <div class="compare-bar-label">${ind.label}</div>
            </div>
          `;
    }).join('')}
      </div>
    `;
  };

  const currentLabelShort = compareMode === 'weekly' ? 'this week' : 'this month';

  const weightDelta = makeDelta(currentWeight, previousWeightVal, 'down');
  const weightCard = `
    <div class="compare-item-enhanced" data-topic="bmi">
      <div class="ci-label">⚖️ Weight loss</div>
      ${buildCompareChart([{ label: 'kg', current: +toDispWeight(currentWeight).toFixed(1), previous: +toDispWeight(previousWeightVal).toFixed(1) }], ' ' + wUnit())}
      <div class="ci-delta">
        <span class="ci-capsule ${weightDelta.cls}">${weightDelta.icon} ${weightDelta.pct}% · ${weightDelta.label}</span>
      </div>
    </div>
  `;

  const strengthDelta = makeDelta((currentPushups + currentSquats) / 2, (previousPushups + previousSquats) / 2, 'up');
  const muscleCard = `
    <div class="compare-item-enhanced" data-topic="activity">
      <div class="ci-label">💪 Muscle gain</div>
      ${buildCompareChart([
    { label: 'Pushups', current: currentPushups, previous: previousPushups },
    { label: 'Squats', current: currentSquats, previous: previousSquats },
  ])}
      <div class="ci-delta"><span class="ci-capsule ${strengthDelta.cls}">${strengthDelta.icon} ${strengthDelta.pct}% · ${strengthDelta.label}</span></div>
    </div>
  `;

  const enduranceDelta = makeDelta((currentRun + currentWalk) / 2, (previousRun + previousWalk) / 2, 'up');
  const enduranceCard = `
    <div class="compare-item-enhanced" data-topic="activity">
      <div class="ci-label">🏃 Endurance</div>
      ${buildCompareChart([
    { label: 'Walk min', current: currentWalk, previous: previousWalk },
    { label: 'Run min', current: currentRun, previous: previousRun },
  ])}
      <div class="ci-delta"><span class="ci-capsule ${enduranceDelta.cls}">${enduranceDelta.icon} ${enduranceDelta.pct}% · ${enduranceDelta.label}</span></div>
    </div>
  `;

  const activityDelta = makeDelta(currentActDays, previousActDays, 'up');
  const activityCard = `
    <div class="compare-item-enhanced" data-topic="activity">
      <div class="ci-label">📅 Activity level</div>
      ${buildCompareChart([
    { label: 'Days', current: currentActDays, previous: previousActDays },
    { label: 'Duration', current: currentActMinutes, previous: previousActMinutes },
  ])}
      <div class="ci-delta"><span class="ci-capsule ${activityDelta.cls}">${activityDelta.icon} ${activityDelta.pct}% · ${activityDelta.label}</span></div>
    </div>
  `;

  const lifestyleDelta = makeDelta(currentHabitScore, previousHabitScore, 'up');
  const lifestyleCard = `
    <div class="compare-item-enhanced" data-topic="lifestyle">
      <div class="ci-label">💧 Lifestyle</div>
      ${buildCompareChart([{ label: 'Score', current: currentHabitScore, previous: previousHabitScore }])}
      <div class="ci-delta"><span class="ci-capsule ${lifestyleDelta.cls}">${lifestyleDelta.icon} ${lifestyleDelta.pct}% · ${lifestyleDelta.label}</span></div>
    </div>
  `;

  const compareCardsHtml = weightCard + muscleCard + enduranceCard + activityCard + lifestyleCard;

  const weightGoalItem = goals.find(g => g.metric === 'weight_kg');
  const activityGoals = goals.filter(g => g.metric === 'activity_days' || g.metric === 'strength' || g.metric === 'endurance_minutes');
  const habitsGoal = goals.find(g => g.metric === 'wellness_score');

  const heatmapEnd = new Date('2026-11-04T07:45:00Z');
  let heatmapStart;
  if (progressRange === 0) heatmapStart = new Date(allSeries[0]?.recorded_at || '2026-08-06');
  else { heatmapStart = new Date(heatmapEnd); heatmapStart.setDate(heatmapStart.getDate() - (progressRange - 1)); }
  const heatmapDays = [];
  for (let d = new Date(heatmapStart); d <= heatmapEnd; d.setDate(d.getDate() + 1)) {
    const dayKey = d.toISOString().slice(0, 10);
    const daysActivities = SEED.activity_logs.filter(a => a.performed_at.slice(0, 10) === dayKey);
    const minutes = daysActivities.reduce((s, a) => s + a.duration_minutes, 0);
    const metricMatch = SEED.health_metrics.find(m => m.recorded_at.slice(0, 10) === dayKey);
    heatmapDays.push({ date: new Date(d), minutes, activityDays: metricMatch ? metricMatch.activity_days : 0 });
  }
  const maxMinutes = Math.max(...heatmapDays.map(d => d.minutes), 1);
  const heatmapHtml = `
    <div class="heatmap-grid-full">
      ${heatmapDays.map(d => {
    const intensity = d.minutes / maxMinutes;
    const bg = d.minutes === 0 ? 'var(--surface-2)' : `rgba(16,185,129,${0.15 + intensity * 0.85})`;
    const textColor = intensity > 0.45 ? '#fff' : 'var(--text)';
    return `<div class="heatmap-cell-full" style="background:${bg};color:${textColor}" data-tip="${fmtDateFull(d.date.toISOString())} · ${d.minutes} min">${d.minutes > 0 ? d.minutes : ''}</div>`;
  }).join('')}
    </div>
    <div class="heatmap-legend-row">
      <span>Less</span>
      <span class="heatmap-legend-swatch" style="background:var(--surface-2)"></span>
      <span class="heatmap-legend-swatch" style="background:rgba(16,185,129,.35)"></span>
      <span class="heatmap-legend-swatch" style="background:rgba(16,185,129,.65)"></span>
      <span class="heatmap-legend-swatch" style="background:rgba(16,185,129,1)"></span>
      <span>More</span>
    </div>
  `;

  const hl = habitsFor(uid);
  const recentHabits = hl.filter(h => new Date(h.logged_at) >= currentPeriodStart && new Date(h.logged_at) <= now);
  const sumHabit = (t) => recentHabits.filter(h => h.habit_type === t).reduce((a, h) => a + h.value, 0);
  const cntHabit = (t) => recentHabits.filter(h => h.habit_type === t).length;
  const avgHabit = (t) => cntHabit(t) ? sumHabit(t) / cntHabit(t) : 0;
  const radarData = [
    { label: 'Sleep', value: Math.min(100, avgHabit('sleep_hours') / 8 * 100) },
    { label: 'Water', value: Math.min(100, avgHabit('water_glasses') / 8 * 100) },
    { label: 'Meditation', value: Math.min(100, avgHabit('meditation_minutes') / 15 * 100) },
    { label: 'Outdoors', value: Math.min(100, avgHabit('outdoor_minutes') / 60 * 100) },
    { label: 'Activity', value: Math.min(100, (currentActDays / 7) * 100) },
  ];

  const aiWeightLossHtml = renderProgressAiCard(uid, 'weight_loss', PROGRESS_REF_LINKS, PROGRESS_GOAL_LABELS, 'bmi');
  const aiActivityHtml = renderProgressAiCard(uid, 'activity', PROGRESS_REF_LINKS, PROGRESS_GOAL_LABELS, 'activity-activity');
  const aiMuscleHtml = renderProgressAiCard(uid, 'muscle_gain', PROGRESS_REF_LINKS, PROGRESS_GOAL_LABELS, 'activity-muscle');
  const aiEnduranceHtml = renderProgressAiCard(uid, 'endurance', PROGRESS_REF_LINKS, PROGRESS_GOAL_LABELS, 'activity-endurance');
  const aiHabitsHtml = renderProgressAiCard(uid, 'habits', PROGRESS_REF_LINKS, PROGRESS_GOAL_LABELS, 'lifestyle');

  const actGoal = activityGoals.find(g => g.metric === 'activity_days');
  const strengthGoal = activityGoals.find(g => g.metric === 'strength');
  const enduranceGoal = activityGoals.find(g => g.metric === 'endurance_minutes');

  $('#view').innerHTML = `
    <div class="flex between center mb-16 wrap gap-12">
      <p class="muted" style="margin:0;">Goals, charts, and AI insights for each topic — side by side.</p>
      <div class="progress-header-controls">
        <div class="segmented" id="range-tabs">
          ${[7, 30, 60, 90, 365, 0].map(d => `<button class="seg ${progressRange === d ? 'active' : ''}" data-range="${d}">${d === 0 ? 'All' : d === 365 ? 'Year' : d + 'd'}</button>`).join('')}
        </div>
        <div class="compare-toggle" id="compare-toggle">
          <button data-mode="weekly" class="${compareMode === 'weekly' ? 'active' : ''}">Weekly</button>
          <button data-mode="monthly" class="${compareMode === 'monthly' ? 'active' : ''}">Monthly</button>
        </div>
        <button class="progress-ai-refresh" id="progress-ai-refresh" onclick="refreshProgressAi()">
          <span class="refresh-icon">↺</span> Refresh AI
        </button>
      </div>
    </div>

    <div class="card mb-24">
      <div class="card-header">
        <div class="card-title">📊 Goal comparison · ${currentLabelShort} vs previous · ${series.length} entries</div>
        <div class="chart-target-legend">
          <span class="target-line-sample"></span>
          <span>Target</span>
        </div>
      </div>
      <div class="compare-cards-grid">${compareCardsHtml}</div>
    </div>

    <div class="card mb-24" data-topic="general">
      <div class="card-header"><div class="card-title"><span class="topic-dot"></span>Wellness score</div>${renderTopicGoalBadge(uid, 'goals')}</div>
      <div class="chart-wrap tall"><canvas id="chart-wellness"></canvas></div>
    </div>

    <div class="card mb-24" data-topic="bmi">
      <div class="card-header"><div class="card-title"><span class="topic-dot"></span>BMI · Weight</div>${renderTopicGoalBadge(uid, 'bmi')}</div>
      <div class="topic-card">
        <div class="topic-main">
          <div class="dual-legend">
            <span><span class="swatch weight"></span>Weight</span>
            <span><span class="swatch bmi"></span>BMI</span>
            <span><span class="swatch target"></span>Target</span>
            <span><span class="swatch trend"></span>Trend</span>
          </div>
          <div class="chart-wrap tall"><canvas id="chart-bmi-weight"></canvas></div>
        </div>
        <div class="topic-side">
          ${weightGoalItem ? renderGoalProgressItem(uid, weightGoalItem) : '<div class="muted" style="font-size:13px;">No weight goal set.</div>'}
          <div class="progress-side-section">
            <div class="progress-side-label"><span class="icon">✨</span> AI insight</div>
            <div class="progress-ai-stack" id="progress-ai-bmi">${aiWeightLossHtml}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="card mb-24" data-topic="activity">
      <div class="card-header"><div class="card-title"><span class="topic-dot"></span>Activity</div>${renderTopicGoalBadge(uid, 'activity')}</div>
      <div class="topic-card">
        <div class="topic-main">
          <div id="heatmap">${heatmapHtml}</div>
          <div class="hint mt-8">Darker = more minutes logged that day. Spans the full selected range.</div>
        </div>
        <div class="topic-side">
          ${actGoal ? renderGoalProgressItem(uid, actGoal) : ''}
          ${strengthGoal ? renderGoalProgressItem(uid, strengthGoal) : ''}
          ${enduranceGoal ? renderGoalProgressItem(uid, enduranceGoal) : ''}
          ${(!actGoal && !strengthGoal && !enduranceGoal) ? '<div class="muted" style="font-size:13px;">No activity goals set.</div>' : ''}
          <div class="progress-side-section">
            <div class="progress-side-label"><span class="icon">✨</span> AI insights</div>
            <div class="progress-ai-stack" id="progress-ai-activity">
              <div data-ai-sub="activity"><div class="progress-ai-stack">${aiActivityHtml}</div></div>
              <div data-ai-sub="muscle"><div class="progress-ai-stack">${aiMuscleHtml}</div></div>
              <div data-ai-sub="endurance"><div class="progress-ai-stack">${aiEnduranceHtml}</div></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card mb-24" data-topic="lifestyle">
      <div class="card-header"><div class="card-title"><span class="topic-dot"></span>Lifestyle habits</div>${renderTopicGoalBadge(uid, 'lifestyle')}</div>
      <div class="topic-card">
        <div class="topic-main">
          <div class="chart-wrap tall"><canvas id="chart-habits-radar"></canvas></div>
          <div class="hint mt-8">Radar of your current week's habit balance (sleep, water, meditation, outdoors, activity).</div>
        </div>
        <div class="topic-side">
          ${habitsGoal ? renderGoalProgressItem(uid, habitsGoal) : '<div class="muted" style="font-size:13px;">No habits goal set.</div>'}
          <div class="progress-side-section">
            <div class="progress-side-label"><span class="icon">✨</span> AI insight</div>
            <div class="progress-ai-stack" id="progress-ai-lifestyle">${aiHabitsHtml}</div>
          </div>
        </div>
      </div>
    </div>`;

  $('#range-tabs').addEventListener('click', e => {
    const tab = e.target.closest('.seg'); if (!tab) return;
    progressRange = Number(tab.dataset.range);
    renderProgress();
  });
  $('#compare-toggle').addEventListener('click', e => {
    const btn = e.target.closest('button'); if (!btn) return;
    compareMode = btn.dataset.mode;
    renderProgress();
  });

  const habitsGoalObj = goals.find(g => g.metric === 'wellness_score');
  const weightGoal = goals.find(g => g.metric === 'weight_kg');

  charts['chart-wellness'] = new Chart($('#chart-wellness'), {
    type: 'line',
    data: {
      labels: series.map(r => fmtDate(r.recorded_at)),
      datasets: [
        { label: 'BMI (30%)', data: series.map(r => r.score_components.bmi * 0.3), borderColor: 'transparent', backgroundColor: 'rgba(59,130,246,.35)', fill: true, tension: .35, pointRadius: 0, stack: 'c' },
        { label: 'Activity (30%)', data: series.map(r => r.score_components.activity * 0.3), borderColor: 'transparent', backgroundColor: 'rgba(16,185,129,.35)', fill: true, tension: .35, pointRadius: 0, stack: 'c' },
        { label: 'Progress (20%)', data: series.map(r => r.score_components.progress * 0.2), borderColor: 'transparent', backgroundColor: 'rgba(245,158,11,.35)', fill: true, tension: .35, pointRadius: 0, stack: 'c' },
        { label: 'Habits (20%)', data: series.map(r => r.score_components.habits * 0.2), borderColor: 'transparent', backgroundColor: 'rgba(168,85,247,.35)', fill: true, tension: .35, pointRadius: 0, stack: 'c' },
        { label: 'Total', data: series.map(r => r.wellness_score), borderColor: '#f1f5f9', borderWidth: 2.5, tension: .35, pointRadius: 3, pointBackgroundColor: '#f1f5f9', fill: false },
        { label: 'Target', data: series.map(() => habitsGoalObj ? habitsGoalObj.target_value : 80), borderColor: '#6366f1', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 },
      ],
    },
    options: baseChartOptions({
      plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 }, usePointStyle: true } } },
      scales: { y: { stacked: true, suggestedMin: 0, suggestedMax: 100 } },
    }),
  });

  const weightVals = series.map(r => toDispWeight(r.weight_kg));
  const bmiVals = series.map(r => r.bmi);
  const weightTrend = linearTrend(weightVals);
  const bmiTrend = linearTrend(bmiVals);
  const weightTarget = weightGoal ? toDispWeight(weightGoal.target_value) : toDispWeight(currentProfile().target_weight_kg || 65);
  const bmiTarget = 24.9;

  charts['chart-bmi-weight'] = new Chart($('#chart-bmi-weight'), {
    type: 'line',
    data: {
      labels: series.map(r => fmtDate(r.recorded_at)),
      datasets: [
        { label: 'Weight (' + wUnit() + ')', data: weightVals, borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,.15)', fill: true, tension: .35, pointRadius: 3, pointBackgroundColor: '#3b82f6', borderWidth: 2.4, yAxisID: 'y' },
        { label: 'BMI', data: bmiVals, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,.10)', fill: true, tension: .35, pointRadius: 2, pointBackgroundColor: '#f59e0b', borderWidth: 2, yAxisID: 'y1' },
        { label: 'Weight trend', data: weightTrend, borderColor: '#10b981', borderDash: [4, 4], tension: .2, pointRadius: 0, borderWidth: 1.6, yAxisID: 'y' },
        { label: 'BMI trend', data: bmiTrend, borderColor: '#10b981', borderDash: [4, 4], tension: .2, pointRadius: 0, borderWidth: 1.3, yAxisID: 'y1' },
        { label: 'Weight target', data: series.map(() => weightTarget), borderColor: '#3b82f6', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.6, yAxisID: 'y' },
        { label: 'BMI target', data: series.map(() => bmiTarget), borderColor: '#f59e0b', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.6, yAxisID: 'y1' },
      ],
    },
    options: baseChartOptions({
      plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 10 }, usePointStyle: true } } },
      scales: {
        y: { position: 'left', title: { display: true, text: 'Weight (' + wUnit() + ')', color: '#3b82f6', font: { size: 11, weight: '700' } }, ticks: { color: '#3b82f6' } },
        y1: { position: 'right', grid: { display: false }, title: { display: true, text: 'BMI', color: '#f59e0b', font: { size: 11, weight: '700' } }, ticks: { color: '#f59e0b' } },
      },
    }),
  });

  charts['chart-habits-radar'] = new Chart($('#chart-habits-radar'), {
    type: 'radar',
    data: {
      labels: radarData.map(r => r.label),
      datasets: [{
        label: 'This week',
        data: radarData.map(r => Math.round(r.value)),
        borderColor: '#a855f7',
        backgroundColor: 'rgba(168,85,247,.25)',
        pointBackgroundColor: '#a855f7',
        pointBorderColor: '#fff',
        pointRadius: 4,
        pointHoverRadius: 6,
        borderWidth: 2.5,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, resizeDelay: 120,
      plugins: { legend: { display: false } },
      scales: {
        r: {
          min: 0, max: 100,
          ticks: { display: false, stepSize: 25 },
          grid: { color: 'rgba(168,85,247,.25)' },
          angleLines: { color: 'rgba(168,85,247,.25)' },
          pointLabels: { font: { size: 11, weight: '600' }, color: '#a855f7' },
        },
      },
    },
  });
}

async function refreshProgressAi() {
  if (progressAiRefreshing) return;
  progressAiRefreshing = true;

  const btn = $('#progress-ai-refresh');
  if (btn) {
    btn.classList.add('refreshing');
    btn.innerHTML = '<span class="refresh-icon">↺</span> Refreshing...';
  }

  const skeleton = aiSkeletonSingle();
  const targets = [
    '#progress-ai-bmi',
    '#progress-ai-lifestyle',
    '[data-ai-sub="activity"] .progress-ai-stack',
    '[data-ai-sub="muscle"] .progress-ai-stack',
    '[data-ai-sub="endurance"] .progress-ai-stack',
  ];
  const saved = [];
  targets.forEach(sel => {
    const el = $(sel);
    if (el) { saved.push([el, el.innerHTML]); el.innerHTML = skeleton; }
  });

  await new Promise(resolve => setTimeout(resolve, 1500));

  saved.forEach(([el, html]) => { if (el) el.innerHTML = html; });
  if (btn) { btn.classList.remove('refreshing'); btn.innerHTML = '<span class="refresh-icon">↺</span> Refresh AI'; }
  progressAiRefreshing = false;
  toast('Progress AI insights refreshed');
}

function renderTopicGoalBadge(uid, topic) {
  const g = SEED.goals.find(x => x.user_id === uid && x.topic === topic && x.status === 'active');
  if (!g) return `<span class="badge badge-muted">No goal</span>`;
  const sem = goalSemantic(g);
  return `<span class="badge ${sem.cls}">${sem.icon} ${sem.label}</span>`;
}

// Health profile
function deepEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function profileDefaults() {
  const p = currentProfile();
  return {
    age: p.age || '', gender: p.gender || '',
    height_cm: p.height_cm || '', weight_kg: p.weight_kg || '',
    occupation_type: p.occupation_type || '', activity_level: p.activity_level || '',
    avg_sleep_hours: p.avg_sleep_hours || '', water_goal_glasses: p.water_goal_glasses || '',
    outdoor_walking_minutes: p.outdoor_walking_minutes || p.outdoor_minutes || p.walking_minutes || '',
    meditation_minutes: p.meditation_minutes || '',
    dietary_preferences: [...(p.dietary_preferences || [])],
    dietary_restrictions: [...(p.dietary_restrictions || [])],
    health_limitations: [...(p.health_limitations || [])],
    weekly_activity_days: p.weekly_activity_days ?? '',
    exercise_types: [...(p.exercise_types || [])],
    avg_session_length: p.avg_session_length || '',
    fitness_level: p.fitness_level || '',
    preferred_environment: p.preferred_environment || '',
    preferred_time_of_day: p.preferred_time_of_day || '',
    endurance_run_minutes: p.endurance_run_minutes || '',
    endurance_walk_minutes: p.endurance_walk_minutes || '',
    strength_pushups: p.strength_pushups || '',
    strength_squats: p.strength_squats || '',
    goals: activeGoals(p.user_id).map(g => ({
      id: g.id,
      key: g.metric === 'weight_kg' ? 'weight_loss' : g.metric === 'activity_days' ? 'activity_level_goal' : g.metric === 'endurance_minutes' ? 'general_fitness' : g.metric === 'strength' ? 'muscle_gain' : 'other',
      metric: g.metric, topic: g.topic, direction: g.direction,
      start_value: g.start_value, target_value: g.target_value,
    })),
  };
}

function renderProfile() {
  const p = currentProfile();
  const uid = p.user_id;
  const m = latestMetric();
  const comp = m.score_components;
  if (!profileFormState) {
    profileFormState = profileDefaults();
    profileFormState._orig = JSON.parse(JSON.stringify(profileFormState));
  }

  const s = profileFormState;
  const hasChanges = !deepEqual(s, s._orig);
  const unitTxt = { kg: wUnit(), cm: hUnit() };

  function chipsField(label, fieldKey, defaults) {
    const values = s[fieldKey] || [];
    const all = [...new Set([...defaults, ...values])];
    return `
      <div class="pf-field span-2">
        <label>${esc(label)}</label>
        <div class="chip-grid" data-topic="lifestyle">
          ${all.map(v => `
            <label class="chip">
              <input type="checkbox" data-field="${fieldKey}" value="${esc(v)}" ${values.includes(v) ? 'checked' : ''} />
              <span>${esc(v).replace(/_/g, ' ')}</span>
            </label>
          `).join('')}
        </div>
        <div class="chip-add-row">
          <input type="text" class="chip-add-input" placeholder="Add custom…" data-custom-input="${fieldKey}" />
          <button type="button" class="btn btn-ghost btn-xs" data-add-chip="${fieldKey}" data-defaults="${defaults.join(',')}">+ Add</button>
        </div>
      </div>`;
  }

  function goalCard(goalKey, opts) {
    const existing = s.goals.find(g => g.key === goalKey);
    const enabled = !!existing;
    return `
      <div class="goal-form-card" data-goal="${goalKey}">
        <div class="goal-form-head">
          <div class="goal-form-title">${opts.icon} ${opts.label}</div>
          <label style="display:flex;align-items:center;gap:8px;font-weight:400;margin:0;cursor:pointer;">
            <input type="checkbox" class="goal-toggle" data-goal-toggle="${goalKey}" ${enabled ? 'checked' : ''} style="width:auto" />
            <span>Enable goal</span>
          </label>
        </div>
        <div class="goal-inputs" style="display:${enabled ? 'grid' : 'none'};">
          ${opts.inputs(existing)}
        </div>
      </div>`;
  }

  const bmiVal = m.bmi;
  const healthyMin = 18.5, healthyMax = 24.9;
  let bmiNote = '';
  if (bmiVal < healthyMin) bmiNote = `${fmtNum(bmiVal)} is ${fmtNum(healthyMin - bmiVal)} below the healthy floor (18.5).`;
  else if (bmiVal > healthyMax) bmiNote = `${fmtNum(bmiVal)} is ${fmtNum(bmiVal - healthyMax)} above the healthy ceiling (24.9).`;
  else bmiNote = `${fmtNum(bmiVal)} is inside the healthy band (18.5–24.9) → full points.`;

  const activityDays = m.activity_days;
  const activityBasePct = Math.round((activityDays / 7) * 100);

  const activeGoalsList = activeGoals(uid);
  const avgGoalPct = activeGoalsList.length === 0 ? 0 :
    Math.round(activeGoalsList.reduce((acc, g) => {
      const cur = currentValueFor(g.metric);
      const span = Math.abs(g.target_value - g.start_value) || 1;
      return acc + Math.min(100, Math.abs(cur - g.start_value) / span * 100);
    }, 0) / activeGoalsList.length);

  const sleep = Number(p.avg_sleep_hours || 0);
  const water = Number(p.water_goal_glasses || 0);
  const medit = Number(p.meditation_minutes || 0);
  const outdoorWalk = Number(p.outdoor_walking_minutes || p.walking_minutes || 0);

  const habitBullets = [
    `Sleep ${fmtNum(sleep, 1)} h / 8 h → ${Math.min(100, Math.round(sleep / 8 * 100))}%`,
    `Water ${water} / 8 glasses → ${Math.min(100, Math.round(water / 8 * 100))}%`,
    `Meditation ${medit} min → ${Math.min(100, Math.round(medit / 15 * 100))}%`,
    `Outdoors / walking ${outdoorWalk} min → ${Math.min(100, Math.round(outdoorWalk / 60 * 100))}%`,
  ];

  $('#view').innerHTML = `
    <div class="flex between center mb-16 wrap gap-12">
      <p class="muted" style="margin:0;">Your health profile powers AI insights and goal tracking.</p>
      <div class="unit-toggle" id="profile-unit-toggle">
        <button data-unit="metric" class="${isMetric() ? 'active' : ''}">Metric</button>
        <button data-unit="imperial" class="${!isMetric() ? 'active' : ''}">Imperial</button>
      </div>
    </div>

    <div class="profile-section" data-topic="general">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Basic demographics</div>
          <div class="profile-section-desc">Used to calibrate recommendations and BMI context.</div>
        </div>
      </div>
      <div class="profile-form-grid">
        <div class="pf-field">
          <label>Age</label>
          <input type="number" min="13" max="120" value="${s.age ?? ''}" data-field="age" />
        </div>
        <div class="pf-field">
          <label>Gender</label>
          <select data-field="gender">
            <option value="">— Select —</option>
            ${['female', 'male', 'other', 'prefer_not_to_say'].map(v => `<option value="${v}" ${s.gender === v ? 'selected' : ''}>${v.replace(/_/g, ' ')}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div class="profile-section" data-topic="bmi">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Physical metrics</div>
          <div class="profile-section-desc">Stored in metric internally — display follows your unit preference.</div>
        </div>
      </div>
      <div class="profile-form-grid">
        <div class="pf-field">
          <label>Height (${unitTxt.cm})</label>
          <input type="number" step="0.1" value="${s.height_cm ? toDispHeight(s.height_cm).toFixed(1) : ''}" data-field="height_cm" data-unit-field="height" />
        </div>
        <div class="pf-field">
          <label>Weight (${unitTxt.kg})</label>
          <input type="number" step="0.1" value="${s.weight_kg ? toDispWeight(s.weight_kg).toFixed(1) : ''}" data-field="weight_kg" data-unit-field="weight" />
        </div>
      </div>
    </div>

    <div class="profile-section" data-topic="lifestyle">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Lifestyle indicators</div>
          <div class="profile-section-desc">These directly influence your wellness habit score.</div>
        </div>
      </div>
      <div class="profile-form-grid">
        <div class="pf-field">
          <label>Occupation type <span class="muted" style="font-weight:400;text-transform:none;">(optional)</span></label>
          <select data-field="occupation_type">
            <option value="">— None —</option>
            ${['desk_job', 'active_job', 'mixed', 'student', 'retired', 'other'].map(v => `<option value="${v}" ${s.occupation_type === v ? 'selected' : ''}>${v.replace(/_/g, ' ')}</option>`).join('')}
          </select>
        </div>
        <div class="pf-field">
          <label>Activity level</label>
          <select data-field="activity_level">
            ${['sedentary', 'light', 'moderate', 'active', 'very_active'].map(v => `<option value="${v}" ${s.activity_level === v ? 'selected' : ''}>${v.replace(/_/g, ' ')}</option>`).join('')}
          </select>
        </div>
        <div class="pf-field">
          <label>Sleep hours (avg)</label>
          <input type="number" step="0.1" min="0" max="24" value="${s.avg_sleep_hours ?? ''}" data-field="avg_sleep_hours" />
        </div>
        <div class="pf-field">
          <label>Water intake (glasses/day)</label>
          <input type="number" min="0" value="${s.water_goal_glasses ?? ''}" data-field="water_goal_glasses" />
        </div>
        <div class="pf-field">
          <label>Meditation (min/day)</label>
          <input type="number" min="0" value="${s.meditation_minutes ?? ''}" data-field="meditation_minutes" />
        </div>
        <div class="pf-field">
          <label>Outdoors / walking time (min/day)</label>
          <input type="number" min="0" value="${s.outdoor_walking_minutes ?? ''}" data-field="outdoor_walking_minutes" />
        </div>
      </div>
    </div>

    <div class="profile-section" data-topic="lifestyle">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Dietary preferences &amp; restrictions</div>
          <div class="profile-section-desc">Used to tailor nutrition recommendations.</div>
        </div>
      </div>
      <div class="profile-form-grid">
        ${chipsField('Dietary preferences', 'dietary_preferences', ['vegetarian', 'vegan', 'pescatarian', 'keto', 'high_protein', 'mediterranean'])}
        ${chipsField('Dietary restrictions', 'dietary_restrictions', ['dairy_free', 'gluten_free', 'nut_free', 'egg_free', 'shellfish_free', 'soy_free'])}
      </div>
    </div>

    <div class="profile-section" data-topic="lifestyle">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Health limitations</div>
          <div class="profile-section-desc">Used to avoid suggesting exercises that could hurt you.</div>
        </div>
      </div>
      <div class="profile-form-grid">
        ${chipsField('Health limitations', 'health_limitations', ['knee_injury', 'back_injury', 'shoulder_injury', 'asthma'])}
      </div>
    </div>

    <div class="profile-section" data-topic="activity">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Initial fitness assessment</div>
          <div class="profile-section-desc">Baseline fitness helps calibrate recommendations.</div>
        </div>
      </div>
      <div class="profile-form-grid">
        <div class="pf-field">
          <label>Weekly activity days (0-7)</label>
          <select data-field="weekly_activity_days">
            ${[0, 1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}" ${Number(s.weekly_activity_days) === n ? 'selected' : ''}>${n} ${n === 1 ? 'day' : 'days'}</option>`).join('')}
          </select>
        </div>
        <div class="pf-field">
          <label>Average session duration</label>
          <select data-field="avg_session_length">
            <option value="">— Select —</option>
            <option value="15_30" ${s.avg_session_length === '15_30' ? 'selected' : ''}>15–30 min</option>
            <option value="30_60" ${s.avg_session_length === '30_60' ? 'selected' : ''}>30–60 min</option>
            <option value="60_plus" ${s.avg_session_length === '60_plus' ? 'selected' : ''}>60+ min</option>
          </select>
        </div>
        <div class="pf-field">
          <label>Fitness level</label>
          <select data-field="fitness_level">
            <option value="">— Select —</option>
            ${['beginner', 'intermediate', 'advanced'].map(v => `<option value="${v}" ${s.fitness_level === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
          </select>
        </div>
        <div class="pf-field">
          <label>Preferred environment</label>
          <select data-field="preferred_environment">
            <option value="">— Select —</option>
            ${['home', 'gym', 'outdoors', 'mixed'].map(v => `<option value="${v}" ${s.preferred_environment === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
          </select>
        </div>
        <div class="pf-field">
          <label>Time of day preference</label>
          <select data-field="preferred_time_of_day">
            <option value="">— Select —</option>
            ${['morning', 'afternoon', 'evening', 'flexible'].map(v => `<option value="${v}" ${s.preferred_time_of_day === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
          </select>
        </div>
        <div class="pf-field">
          <label>Exercise types</label>
          <div class="chip-grid" data-topic="activity">
            ${['cardio', 'strength', 'flexibility', 'sports'].map(v => `
              <label class="chip"><input type="checkbox" data-field-multi="exercise_types" value="${v}" ${(s.exercise_types || []).includes(v) ? 'checked' : ''} /><span>${v.charAt(0).toUpperCase() + v.slice(1)}</span></label>
            `).join('')}
          </div>
        </div>
        <div class="pf-field">
          <label>Endurance · can run (min)</label>
          <input type="number" min="0" value="${s.endurance_run_minutes ?? ''}" data-field="endurance_run_minutes" />
        </div>
        <div class="pf-field">
          <label>Endurance · can walk (min)</label>
          <input type="number" min="0" value="${s.endurance_walk_minutes ?? ''}" data-field="endurance_walk_minutes" />
        </div>
        <div class="pf-field">
          <label>Strength · pushups in a row</label>
          <input type="number" min="0" value="${s.strength_pushups ?? ''}" data-field="strength_pushups" />
        </div>
        <div class="pf-field">
          <label>Strength · squats in a row</label>
          <input type="number" min="0" value="${s.strength_squats ?? ''}" data-field="strength_squats" />
        </div>
      </div>
    </div>

    <div class="profile-section" data-topic="goals">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>Fitness goals</div>
          <div class="profile-section-desc">Enable any or all — each becomes an active goal.</div>
        </div>
      </div>
      ${goalCard('weight_loss', {
    icon: '⚖️', label: 'Weight loss',
    inputs: (ex) => `
          <div class="field"><label>Target weight (${wUnit()})</label>
            <input type="number" step="0.1" data-goal-metric="weight_kg" value="${ex ? toDispWeight(ex.target_value).toFixed(1) : toDispWeight((s.weight_kg || 70) - 5).toFixed(1)}" /></div>
        `,
  })}
      ${goalCard('muscle_gain', {
    icon: '💪', label: 'Muscle gain (strength indicators)',
    inputs: (ex) => `
          <div class="field"><label>Target pushups</label>
            <input type="number" data-goal-strength="pushups" value="${ex ? ex.target_value : ((s.strength_pushups || 10) + 5)}" /></div>
          <div class="field"><label>Target squats</label>
            <input type="number" data-goal-strength="squats" value="${ex ? ex.target_value : ((s.strength_squats || 15) + 5)}" /></div>
        `,
  })}
      ${goalCard('general_fitness', {
    icon: '🏃', label: 'General fitness (endurance + strength)',
    inputs: (ex) => `
          <div class="field"><label>Target run (minutes)</label>
            <input type="number" data-goal-metric="endurance_minutes" value="${ex ? ex.target_value : ((s.endurance_run_minutes || 20) + 10)}" /></div>
          <div class="field"><label>Target walk (minutes)</label>
            <input type="number" data-goal-walk="1" value="${((s.endurance_walk_minutes || 45) + 15)}" /></div>
        `,
  })}
      ${goalCard('activity_level_goal', {
    icon: '📅', label: 'Activity level',
    inputs: (ex) => `
          <div class="field"><label>Target weekly activity days</label>
            <input type="number" min="0" max="7" data-goal-metric="activity_days" value="${ex ? ex.target_value : Math.min(7, (s.weekly_activity_days || 3) + 2)}" /></div>
          <div class="field"><label>Target weekly duration (minutes)</label>
            <input type="number" data-goal-duration="1" value="${((s.weekly_activity_days || 3) * 45 + 60)}" /></div>
        `,
  })}
    </div>

    <div class="profile-section" data-topic="general">
      <div class="profile-section-head">
        <div>
          <div class="profile-section-title"><span class="topic-dot"></span>How your wellness score is calculated</div>
          <div class="profile-section-desc">Every component normalised to 0–100, then weighted.</div>
        </div>
      </div>
      <div class="breakdown-grid">
        ${renderBreakdownCard('bmi', 'BMI range', 30, comp.bmi, 'Based on BMI distance from healthy band (18.5–24.9).', [
    bmiNote,
    `Weight ${fmtNum(toDispWeight(m.weight_kg))} ${wUnit()} · Height ${fmtNum(toDispHeight(m.height_cm))} ${hUnit()} → BMI ${fmtNum(m.bmi)}`,
    `BMI component score = ${comp.bmi} / 100`,
  ])}
        ${renderBreakdownCard('activity', 'Activity level', 30, comp.activity, 'Based on weekly activity days vs 7-day max.', [
    `You log ${activityDays} of 7 days → ${activityBasePct}% baseline`,
    activityDays >= 3 ? 'Consistency bonus active (≥3 days/week)' : 'No consistency bonus (<3 days/week)',
    `Activity component score = ${comp.activity} / 100`,
  ])}
        ${renderBreakdownCard('progress', 'Goal progress', 20, comp.progress, 'Average progress % across all active goals.', [
    `${activeGoalsList.length} active goal${activeGoalsList.length === 1 ? '' : 's'} tracked`,
    `Average progress across goals = ${avgGoalPct}%`,
    `Progress component score = ${comp.progress} / 100`,
  ])}
        ${renderBreakdownCard('lifestyle', 'Health habits', 20, comp.habits, 'Sleep, water, meditation and outdoors/walking.', habitBullets.concat([`Habits component score = ${comp.habits} / 100`]))}
      </div>
      <div class="info-box" style="margin-top:16px;">
        <strong>Final wellness score = </strong>
        <code>(${comp.bmi} × 0.30) + (${comp.activity} × 0.30) + (${comp.progress} × 0.20) + (${comp.habits} × 0.20) = ${m.wellness_score}</code>
      </div>
    </div>

    <div class="save-bar">
      <span class="save-status">${hasChanges ? 'Unsaved changes' : 'All changes saved'}</span>
      <button class="btn btn-ghost" onclick="profileFormState=null;renderProfile()" ${hasChanges ? '' : 'disabled'}>Discard</button>
      <button class="btn btn-primary" onclick="saveProfileForm()" ${hasChanges ? '' : 'disabled'}>Save changes</button>
    </div>
  `;

  bindProfileForm();
}

function renderBreakdownCard(topic, title, weightPct, value, subtitle, bullets) {
  return `
    <div class="breakdown-card" data-topic="${topic}">
      <div class="breakdown-card-head">
        <div class="breakdown-card-title"><span class="topic-dot"></span>${esc(title)}</div>
        <span class="breakdown-card-weight">${weightPct}% weight</span>
      </div>
      <div class="breakdown-score">${value}<span style="font-size:14px;font-weight:500;color:var(--text-muted);"> / 100</span></div>
      <div class="breakdown-score-sub">${esc(subtitle)}</div>
      <div class="breakdown-formula">contribution = ${value} × ${(weightPct / 100).toFixed(2)} = <strong>${(value * weightPct / 100).toFixed(1)}</strong></div>
      <div class="breakdown-details">
        <ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>
      </div>
    </div>`;
}

function bindProfileForm() {
  const s = profileFormState;
  const update = () => {
    const saveBar = $('.save-bar');
    if (!saveBar) return;
    const hasChanges = !deepEqual(profileFormState, profileFormState._orig);
    saveBar.querySelector('.save-status').textContent = hasChanges ? 'Unsaved changes' : 'All changes saved';
    saveBar.querySelectorAll('button').forEach(b => { if (b.textContent !== 'Discard' && b.textContent !== 'Save changes') return; b.disabled = !hasChanges; });
  };

  $$('[data-field]').forEach(el => {
    el.addEventListener('input', () => {
      const f = el.dataset.field;
      const unitField = el.dataset.unitField;
      let v = el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value;
      if (unitField === 'weight' && v !== '') v = fromDispWeight(v);
      if (unitField === 'height' && v !== '') v = fromDispHeight(v);
      s[f] = v;
      update();
    });
    el.addEventListener('change', () => el.dispatchEvent(new Event('input')));
  });

  $$('[data-field-multi]').forEach(el => {
    el.addEventListener('change', () => {
      const f = el.dataset.fieldMulti;
      s[f] = $$(`input[data-field-multi="${f}"]:checked`).map(x => x.value);
      update();
    });
  });

  $$('input[data-field]').forEach(el => {
    if (el.type !== 'checkbox') return;
    el.addEventListener('change', () => {
      const f = el.dataset.field;
      s[f] = $$(`input[data-field="${f}"]:checked`).map(x => x.value);
      update();
    });
  });

  $$('[data-add-chip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.addChip;
      const input = $(`[data-custom-input="${field}"]`);
      if (!input) return;
      const val = input.value.trim().toLowerCase().replace(/\s+/g, '_');
      if (!val) return;
      if (!s[field]) s[field] = [];
      if (!s[field].includes(val)) s[field].push(val);
      input.value = '';
      renderProfile();
    });
  });

  $$('[data-goal-toggle]').forEach(cb => {
    cb.addEventListener('change', () => {
      const key = cb.dataset.goalToggle;
      if (cb.checked) {
        if (!s.goals.find(g => g.key === key)) {
          s.goals.push({ key, metric: defaultMetricFor(key), topic: defaultTopicFor(key), direction: defaultDirectionFor(key), start_value: 0, target_value: defaultTargetFor(key), id: null, _new: true });
        }
      } else {
        s.goals = s.goals.filter(g => g.key !== key);
      }
      renderProfile();
    });
  });

  $$('#profile-unit-toggle button').forEach(btn => {
    btn.addEventListener('click', () => {
      currentUser().unit_preference = btn.dataset.unit;
      renderProfile();
    });
  });
}

function defaultMetricFor(key) {
  return { weight_loss: 'weight_kg', muscle_gain: 'strength', general_fitness: 'endurance_minutes', activity_level_goal: 'activity_days' }[key] || 'weight_kg';
}
function defaultTopicFor(key) {
  return { weight_loss: 'bmi', muscle_gain: 'bmi', general_fitness: 'activity', activity_level_goal: 'activity' }[key] || 'bmi';
}
function defaultDirectionFor(key) {
  return { weight_loss: 'decrease', muscle_gain: 'increase', general_fitness: 'increase', activity_level_goal: 'increase' }[key] || 'increase';
}
function defaultTargetFor(key) {
  const p = currentProfile();
  if (key === 'weight_loss') return toDispWeight((p.weight_kg || 70) - 5);
  if (key === 'muscle_gain') return (p.strength_pushups || 10) + 5;
  if (key === 'general_fitness') return (p.endurance_run_minutes || 20) + 10;
  if (key === 'activity_level_goal') return Math.min(7, (p.weekly_activity_days || 3) + 2);
  return 0;
}

function saveProfileForm() {
  const s = profileFormState;
  const p = currentProfile();
  ['age', 'gender', 'height_cm', 'weight_kg', 'occupation_type', 'activity_level', 'avg_sleep_hours', 'water_goal_glasses', 'outdoor_walking_minutes', 'meditation_minutes', 'dietary_preferences', 'dietary_restrictions', 'health_limitations', 'weekly_activity_days', 'exercise_types', 'avg_session_length', 'fitness_level', 'preferred_environment', 'preferred_time_of_day', 'endurance_run_minutes', 'endurance_walk_minutes', 'strength_pushups', 'strength_squats'].forEach(k => {
    if (k in s) p[k] = s[k];
  });
  p.walking_minutes = p.outdoor_walking_minutes;
  p.outdoor_minutes = p.outdoor_walking_minutes;

  const uid = p.user_id;
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const weightTargetEl = document.querySelector('[data-goal-metric="weight_kg"]');
  const activityTargetEl = document.querySelector('[data-goal-metric="activity_days"]');
  const enduranceTargetEl = document.querySelector('[data-goal-metric="endurance_minutes"]');
  const pushupTargetEl = document.querySelector('[data-goal-strength="pushups"]');
  const squatTargetEl = document.querySelector('[data-goal-strength="squats"]');

  const formGoalValues = {
    weight_loss: weightTargetEl ? fromDispWeight(Number(weightTargetEl.value)) : null,
    activity_level_goal: activityTargetEl ? Number(activityTargetEl.value) : null,
    general_fitness: enduranceTargetEl ? Number(enduranceTargetEl.value) : null,
    muscle_gain: (pushupTargetEl && squatTargetEl) ? (Number(pushupTargetEl.value) + Number(squatTargetEl.value)) / 2 : null,
  };

  s.goals.forEach(g => {
    const formVal = formGoalValues[g.key];
    if (formVal != null) g.target_value = formVal;
    const existing = SEED.goals.find(x => x.id === g.id);
    if (existing) { existing.target_value = g.target_value; }
    else {
      const cur = g.key === 'weight_loss' ? (p.weight_kg || 70)
        : g.key === 'activity_level_goal' ? (p.weekly_activity_days || 3)
          : g.key === 'general_fitness' ? (p.endurance_run_minutes || 20)
            : g.key === 'muscle_gain' ? ((p.strength_pushups || 10) + (p.strength_squats || 15)) / 2
              : 0;
      SEED.goals.push({
        id: 'gl_' + Date.now() + '_' + g.key, user_id: uid, topic: g.topic, metric: g.metric, direction: g.direction,
        start_value: cur, target_value: g.target_value, started_at: today, target_date: null, status: 'active', created_at: now,
      });
    }
  });

  const enabledKeys = new Set(s.goals.map(g => g.key));
  SEED.goals.forEach(g => {
    if (g.user_id !== uid || g.status !== 'active') return;
    const key = g.metric === 'weight_kg' ? 'weight_loss' : g.metric === 'activity_days' ? 'activity_level_goal' : g.metric === 'endurance_minutes' ? 'general_fitness' : g.metric === 'strength' ? 'muscle_gain' : null;
    if (key && !enabledKeys.has(key)) g.status = 'abandoned';
  });

  profileFormState = null;
  toast('Profile saved');
  renderProfile();
}

// History
function renderHistory() {
  const uid = currentProfile().user_id;
  const events = [];

  // ---------- WEIGHT ENTRIES ----------
  // Weight affects: BMI wc only. Weight-loss goal only when is_milestone.
  const sortedMetrics = [...SEED.health_metrics]
    .filter(m => m.user_id === uid)
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));

  sortedMetrics.forEach((m, idx) => {
    const prev = idx > 0 ? sortedMetrics[idx - 1] : null;
    const bmiMeta = bmiClassFromValue(m.bmi);

    const changes = [
      { label: 'Weight', value: `${toDispWeight(m.weight_kg)} ${wUnit()}`, note: m.note || '' },
    ];

    // Weight impacts only BMI wellness component
    const metricChanges = [];
    const prevBmiComp = prev ? prev.score_components.bmi : null;
    if (prevBmiComp === null || m.score_components.bmi !== prevBmiComp) {
      metricChanges.push({ label: 'BMI wc', value: m.score_components.bmi, prev: prevBmiComp });
    }

    // Goal change only on milestone events
    let goalEntry = null;
    if (m.is_milestone) {
      const weightGoal = SEED.goals.find(g => g.user_id === uid && g.metric === 'weight_kg' && g.status === 'active');
      if (weightGoal) {
        goalEntry = {
          label: 'Weight loss',
          goalType: 'weight_loss',
          value: `${fmtNum(toDispWeight(m.weight_kg))} ${wUnit()}`,
        };
      }
    }

    events.push({
      when: m.recorded_at,
      type: 'Weight',
      typeKey: 'weight',
      icon: '⚖️',
      changes,
      goal: goalEntry,
      metrics: metricChanges,
    });
  });

  // Activity entries
  SEED.activity_logs.filter(a => a.user_id === uid).forEach(a => {
    const changes = [
      { label: 'Activity', value: `${a.activity_type} — ${a.duration_minutes} min (${a.intensity})`, note: a.note || '' },
    ];

    let goalEntry = null;
    const metricChanges = [];

    if (a.activity_type === 'strength') {
      const strengthGoal = SEED.goals.find(g => g.user_id === uid && g.metric === 'strength' && g.status === 'active');
      if (strengthGoal) {
        const avg = ((currentProfile().strength_pushups || 0) + (currentProfile().strength_squats || 0)) / 2;
        goalEntry = {
          label: 'Muscle gain',
          goalType: 'muscle_gain',
          value: `avg ${fmtNum(avg, 1)} reps`,
        };
      }
    } else if (a.activity_type === 'run') {
      const endGoal = SEED.goals.find(g => g.user_id === uid && g.metric === 'endurance_minutes' && g.status === 'active');
      if (endGoal) {
        goalEntry = {
          label: 'Endurance',
          goalType: 'endurance',
          value: `${currentProfile().endurance_run_minutes || 0} min`,
        };
      }
    } else {
      // Cardio/walk/cycle/yoga/swim/sport → affects Activity level goal (days/week) and Activity wc
      const actGoal = SEED.goals.find(g => g.user_id === uid && g.metric === 'activity_days' && g.status === 'active');
      if (actGoal) {
        const m = latestMetric();
        goalEntry = {
          label: 'Activity level',
          goalType: 'activity',
          value: `${m.activity_days} / ${actGoal.target_value} days`,
        };
      }
      const m = latestMetric();
      metricChanges.push({ label: 'Activity wc', value: m.score_components.activity, prev: null });
    }

    events.push({
      when: a.performed_at,
      type: 'Activity',
      typeKey: 'activity',
      icon: '🏃',
      changes,
      goal: goalEntry,
      metrics: metricChanges,
    });
  });

  // Lifestyle habits entries
  // Sleep/meditation → Habits wc + Habits goal
  // Water/outdoor → Habits wc only
  SEED.habit_logs.filter(h => h.user_id === uid).forEach(h => {
    const habitLabel = h.habit_type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    const changes = [
      { label: habitLabel, value: `${h.value} ${h.unit}`, note: h.note || '' },
    ];

    const metricChanges = [];
    let goalEntry = null;

    const m = latestMetric();
    const isHabitMetric = ['sleep_hours', 'meditation_minutes', 'water_glasses', 'outdoor_minutes'].includes(h.habit_type);
    if (isHabitMetric) {
      metricChanges.push({ label: 'Habits wc', value: m.score_components.habits, prev: null });
    }

    if (h.habit_type === 'sleep_hours' || h.habit_type === 'meditation_minutes') {
      const habitsGoal = SEED.goals.find(g => g.user_id === uid && g.metric === 'wellness_score' && g.status === 'active');
      if (habitsGoal) {
        goalEntry = {
          label: 'Habits',
          goalType: 'habits',
          value: `Wellness ${m.wellness_score} / ${habitsGoal.target_value}`,
        };
      }
    }

    events.push({
      when: h.logged_at,
      type: 'Lifestyle habits',
      typeKey: 'lifestyle',
      icon: '💧',
      changes,
      goal: goalEntry,
      metrics: metricChanges,
    });
  });

  // Privacy and settings entries
  SEED.consent_records.filter(c => c.user_id === uid).forEach(c => {
    const consentLabels = {
      terms_of_service: 'Terms of Service',
      health_data: 'Health Data Processing',
      ai_processing: 'AI Processing',
      data_sharing: 'Data Sharing',
      marketing_email: 'Marketing Email',
    };
    const changes = [
      { label: 'Consent', value: `${consentLabels[c.consent_type] || c.consent_type}: ${c.granted ? 'Granted' : 'Declined'}`, note: `Policy v${c.policy_version}` },
    ];

    events.push({
      when: c.granted_at,
      type: 'Privacy & settings',
      typeKey: 'privacy',
      icon: '🔒',
      changes,
      goal: null,
      metrics: [],
    });
  });

  // Health profile updates
  const profile = currentProfile();
  if (profile.updated_at && profile.updated_at !== profile.created_at) {
    events.push({
      when: profile.updated_at,
      type: 'Health profile',
      typeKey: 'profile',
      icon: '🩺',
      changes: [
        { label: 'Profile', value: `Age ${profile.age}, ${profile.gender}`, note: 'Health metrics and preferences synced' },
      ],
      goal: null,
      metrics: [],
    });
  }

  events.sort((a, b) => b.when.localeCompare(a.when));

  const filters = [
    { key: 'all', label: 'All' },
    { key: 'profile', label: 'Health profile' },
    { key: 'privacy', label: 'Privacy & settings' },
    { key: 'weight', label: 'Weight' },
    { key: 'activity', label: 'Activity' },
    { key: 'lifestyle', label: 'Lifestyle habits' },
  ];

  const filtered = historyFilter === 'all' ? events : events.filter(e => e.typeKey === historyFilter);

  $('#view').innerHTML = `
    <p class="muted mt-0">Complete timeline of all your health data changes, goals, and settings updates.</p>

    <div class="history-filters">
      ${filters.map(f => `<button class="history-filter ${historyFilter === f.key ? 'active' : ''}" data-filter="${f.key}">${f.label}</button>`).join('')}
    </div>

    <div class="history-table-wrap">
      ${filtered.length ? `
        <table class="history-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Entry type</th>
              <th>Updated log &amp; notes</th>
              <th>Goal change</th>
              <th>Metric change</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(e => {
    const dt = new Date(e.when);
    const dateStr = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

    const changesHtml = e.changes.map(c => `
                <div class="ht-change-line">
                  <span class="ht-change-label">${esc(c.label)}:</span>
                  <span class="ht-change-value">${esc(c.value)}</span>
                </div>
                ${c.note ? `<div class="ht-change-note">${esc(c.note)}</div>` : ''}
              `).join('');

    const goalHtml = e.goal ? `
                <span class="ht-goal-capsule ${e.goal.goalType}">
                  ${esc(e.goal.label)}
                  <span class="ht-metric-delta neutral" style="margin-left:6px;">${esc(e.goal.value)}</span>
                </span>
              ` : `<span class="ht-goal-empty">—</span>`;

    let metricsHtml = '<span class="ht-metric-empty">—</span>';
    if (e.metrics.length) {
      metricsHtml = `<div class="ht-metric-list">${e.metrics.map(m => {
        let deltaCls = 'neutral';
        let deltaTxt = '';
        if (m.prev != null) {
          const d = m.value - m.prev;
          if (Math.abs(d) >= 1) {
            deltaTxt = `${d > 0 ? '+' : ''}${d}`;
            deltaCls = d > 0 ? 'up' : 'down';
          }
        }
        return `
                    <div class="ht-metric-item">
                      <span class="ht-metric-label">${esc(m.label)}:</span>
                      <span class="ht-metric-value">${m.value}</span>
                      ${deltaTxt ? `<span class="ht-metric-delta ${deltaCls}">${deltaTxt}</span>` : ''}
                    </div>
                  `;
      }).join('')}</div>`;
    }

    return `
                <tr data-type="${e.typeKey}">
                  <td class="ht-first ht-timestamp">
                    ${dateStr}
                    <span class="ht-time">${timeStr}</span>
                  </td>
                  <td>
                    <span class="ht-type"><span class="ht-type-icon">${e.icon}</span>${esc(e.type)}</span>
                  </td>
                  <td>
                    <div class="ht-changes">${changesHtml}</div>
                  </td>
                  <td><div class="ht-goal">${goalHtml}</div></td>
                  <td><div class="ht-metric">${metricsHtml}</div></td>
                </tr>
              `;
  }).join('')}
          </tbody>
        </table>
      ` : `
        <div class="ht-empty">
          <div class="ht-empty-icon">📭</div>
          No entries in this filter.
        </div>
      `}
    </div>
  `;

  $$('.history-filter').forEach(b => b.addEventListener('click', () => {
    historyFilter = b.dataset.filter;
    renderHistory();
  }));
}

// Settings
function renderSettings() {
  const ps = SEED.privacy_settings[0];
  const user = currentUser();
  const consents = SEED.consent_records.filter(c => c.user_id === user.id);
  const catalog = SEED.ai_field_catalog;

  $('#view').innerHTML = `
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header"><div class="card-title">Account</div></div>
        <dl class="kv">
          <dt>Display name</dt><dd>${esc(user.display_name)}</dd>
          <dt>Email</dt><dd>${esc(user.email)} ${user.email_verified ? '<span class="badge badge-success">verified</span>' : '<span class="badge badge-warning">unverified</span>'}</dd>
          <dt>2FA</dt><dd>${user.totp_enabled ? 'Enabled' : 'Disabled'}</dd>
          <dt>OAuth</dt><dd>${SEED.oauth_accounts.filter(o => o.user_id === user.id).map(o => o.provider).join(', ')}</dd>
          <dt>Member since</dt><dd>${fmtDateFull(user.created_at)}</dd>
        </dl>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Preferences</div></div>
        <div class="list">
          <div class="list-item">
            <div><div class="list-label">Measurement System</div><div class="list-desc">Metric (kg/cm) or Imperial (lbs/in).</div></div>
            <select id="unit-pref" style="width:140px;">
              <option value="metric" ${user.unit_preference === 'metric' ? 'selected' : ''}>Metric</option>
              <option value="imperial" ${user.unit_preference === 'imperial' ? 'selected' : ''}>Imperial</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <div class="section-title">Privacy & consent</div>
    <div class="card">
      <div class="list">
        <div class="list-item"><div><div class="list-label">Allow AI processing</div><div class="list-desc">When off, AI insights pause but core data works.</div></div>
          <label class="toggle"><input type="checkbox" ${ps.allow_ai_processing ? 'checked' : ''} onchange="toast('AI processing updated')"/><span class="track"></span></label></div>
        <div class="list-item"><div><div class="list-label">Public profile</div><div class="list-desc">Let others see your display name and goals.</div></div>
          <label class="toggle"><input type="checkbox" ${ps.allow_public_profile ? 'checked' : ''} onchange="toast('Public profile updated')"/><span class="track"></span></label></div>
        <div class="list-item"><div><div class="list-label">Email notifications</div><div class="list-desc">Weekly summaries and goal reminders.</div></div>
          <label class="toggle"><input type="checkbox" ${ps.email_notifications ? 'checked' : ''} onchange="toast('Notifications updated')"/><span class="track"></span></label></div>
        <div class="list-item"><div><div class="list-label">Include free-text notes in AI</div><div class="list-desc">Off by default. Notes may contain identifiers.</div></div>
          <label class="toggle"><input type="checkbox" ${ps.allow_notes_in_ai ? 'checked' : ''} onchange="toast('Notes setting updated')"/><span class="track"></span></label></div>
      </div>
    </div>

    <div class="section-title">Fields shared with AI</div>
    <div class="card">
      <p class="muted mt-0">Validated against <code>ai_field_catalog</code>.</p>
      <div class="grid grid-2">
        ${catalog.map(f => `
          <label style="display:flex;align-items:center;gap:10px;font-weight:400;margin:0;padding:10px 0;cursor:pointer;">
            <input type="checkbox" style="width:auto" ${ps.ai_allowed_fields.includes(f.field_name) ? 'checked' : ''} onchange="toast('Field ${f.field_name} updated')"/>
            <span><code>${f.field_name}</code> <span class="muted" style="font-size:12px;">— ${f.description}</span></span>
          </label>
        `).join('')}
      </div>
    </div>

    <div class="section-title">Consent history (GDPR audit trail)</div>
    <div class="card" style="overflow-x:auto;">
      <table class="table">
        <thead><tr><th>Type</th><th>Granted</th><th>Policy version</th><th>When</th><th>Revoked</th></tr></thead>
        <tbody>
          ${consents.map(c => `
            <tr>
              <td><code>${c.consent_type}</code></td>
              <td>${c.granted ? '<span class="badge badge-success">Yes</span>' : '<span class="badge badge-muted">No</span>'}</td>
              <td><code>${c.policy_version}</code></td>
              <td>${fmtDateFull(c.granted_at)}</td>
              <td class="muted">${c.revoked_at ? fmtDateFull(c.revoked_at) : '—'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <div class="section-title">Danger zone</div>
    <div class="card">
      <div class="list-item" style="padding:0;">
        <div><div class="list-label">Delete account & all data</div><div class="list-desc">Irreversible. Removes profiles, metrics, goals, and AI insights.</div></div>
        <button class="btn btn-danger btn-sm" onclick="toast('Deletion flow (mocked)')">Delete account</button>
      </div>
    </div>`;

  $('#unit-pref').addEventListener('change', (e) => {
    currentUser().unit_preference = e.target.value;
    toast('Units updated');
    const hash = location.hash.replace(/^#\/?/, '');
    if (['profile', 'dashboard', 'progress', 'history'].includes(hash)) navigate(hash);
  });
}

// Export
function renderExport() {
  $('#view').innerHTML = `
    <div class="card mb-16">
      <div class="card-header"><div class="card-title">Export your data</div></div>
      <p class="muted mt-0">Download everything you've stored on the platform.</p>
      <div class="flex gap-8 wrap">
        <button class="btn btn-primary" onclick="downloadExport('json')">⬇ Download JSON</button>
        <button class="btn btn-ghost" onclick="downloadExport('csv')">⬇ Download metrics CSV</button>
        <button class="btn btn-ghost" onclick="toast('Export emailed')">📧 Email me a copy</button>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><div class="card-title">Export preview (JSON)</div></div>
      <div class="json">${highlightJSON({
    user_id: currentUser().id,
    exported_at: new Date().toISOString(),
    profile: currentProfile(),
    metrics: SEED.health_metrics,
    activity_logs: SEED.activity_logs,
    habit_logs: SEED.habit_logs,
    goals: SEED.goals,
    milestones: SEED.goal_milestones,
    achievements: SEED.achievements,
    user_achievements: SEED.user_achievements,
    ai_insights: SEED.ai_insights.map(i => ({ id: i.id, ref_number: i.ref_number, kind: i.kind, topic: i.topic, insight_type: i.insight_type, model: i.model, prompt_version: i.prompt_version, status: i.status, created_at: i.created_at })),
  })}</div>
    </div>`;
}

function downloadExport(kind) {
  if (kind === 'json') {
    const blob = new Blob([JSON.stringify({
      user_id: currentUser().id, exported_at: new Date().toISOString(),
      profile: currentProfile(), metrics: SEED.health_metrics,
      activity_logs: SEED.activity_logs, habit_logs: SEED.habit_logs,
      goals: SEED.goals, milestones: SEED.goal_milestones,
      achievements: SEED.achievements, user_achievements: SEED.user_achievements,
      ai_insights: SEED.ai_insights, ai_recommendations: SEED.ai_recommendations,
    }, null, 2)], { type: 'application/json' });
    triggerDownload(blob, 'vitalis-export.json');
  } else {
    const rows = [['recorded_at', 'weight_kg', 'height_cm', 'bmi', 'bmi_class', 'activity_days', 'wellness_score', 'note']];
    SEED.health_metrics.forEach(m => rows.push([m.recorded_at, m.weight_kg, m.height_cm, m.bmi, m.bmi_class, m.activity_days, m.wellness_score, m.note || '']));
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    triggerDownload(new Blob([csv], { type: 'text/csv' }), 'vitalis-metrics.csv');
  }
  toast('Export ready');
}
function triggerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

// Logout
function renderLogout() {
  toast('Signed out');
  localStorage.removeItem('vitalis_onboarded');
  location.reload();
}

// Boot the app
function bootApp() {
  renderNav('dashboard');
  const user = currentUser();
  if (!user) return;
  const initials = (user.display_name || 'U').split(' ').map(w => w[0]).join('').toUpperCase();
  const verifiedIcon = user.email_verified
    ? '<span style="color:var(--success);font-weight:900;margin-left:4px;">✓</span>'
    : '<span style="color:var(--warning);font-weight:900;margin-left:4px;">!</span>';
  $('#user-chip').innerHTML = `
    <div class="avatar">${initials}</div>
    <div>
      <div style="font-weight:600;font-size:13.5px;">${esc(user.display_name || 'User')}</div>
      <div class="muted" style="font-size:11.5px;">${esc(user.email || '')}${verifiedIcon}</div>
    </div>`;
  $('#footer-ts').textContent = 'Seed loaded ' + new Date().toLocaleString();

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-route]');
    if (el) { e.preventDefault(); navigate(el.dataset.route); }
  });

  const trigger = $('#add-menu-trigger');
  const panel = $('#add-menu-panel');
  if (trigger && panel) {
    trigger.addEventListener('click', e => {
      e.stopPropagation();
      panel.hidden = !panel.hidden;
      trigger.setAttribute('aria-expanded', String(!panel.hidden));
    });
    panel.addEventListener('click', e => {
      const item = e.target.closest('.add-menu-item');
      if (!item) return;
      openModal(item.dataset.add);
      panel.hidden = true;
    });
    document.addEventListener('click', () => { panel.hidden = true; });
  }

  $$('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', e => { if (e.target === bd) bd.hidden = true; });
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') $$('.modal-backdrop:not([hidden])').forEach(m => m.hidden = true);
  });

  const intInput = $('#act-intensity');
  const labels = $$('.intensity-labels span');
  const updateLabels = () => labels.forEach(l => l.classList.toggle('active', Number(l.dataset.i) === Number(intInput.value)));
  if (intInput) { intInput.addEventListener('input', updateLabels); updateLabels(); }

  // Activity form submit
  $('#form-activity').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const logType = fd.get('act_log_type') || 'activity';
    const when = new Date().toISOString();

    if (logType === 'activity') {
      let actType = fd.get('act_type');
      if (!actType) { toast('Pick an activity type'); return; }
      if (actType === 'other') {
        const customType = fd.get('act_type_custom');
        if (customType && customType.trim()) actType = customType.trim().toLowerCase().replace(/\s+/g, '_');
      }
      const intensityVal = Number(fd.get('act_intensity'));
      const intensityStr = intensityVal <= 2 ? 'light' : intensityVal <= 3 ? 'moderate' : 'vigorous';
      const whenAct = fd.get('act_when') ? new Date(fd.get('act_when')).toISOString() : when;

      SEED.activity_logs.push({
        id: 'al_' + (SEED.activity_logs.length + 1) + '_' + Date.now(),
        user_id: currentUser().id,
        activity_type: actType,
        intensity: intensityStr,
        duration_minutes: Number(fd.get('act_duration')),
        performed_at: whenAct,
        note: fd.get('act_note') || null,
        created_at: when,
      });
    } else if (logType === 'strength') {
      const pushups = fd.get('str_pushups');
      const squats = fd.get('str_squats');
      if (pushups) SEED.health_profiles[0].strength_pushups = Number(pushups);
      if (squats) SEED.health_profiles[0].strength_squats = Number(squats);

      // Strength entries don't require duration — default 30 for internal log only
      SEED.activity_logs.push({
        id: 'al_' + (SEED.activity_logs.length + 1) + '_' + Date.now(),
        user_id: currentUser().id,
        activity_type: 'strength',
        intensity: 'moderate',
        duration_minutes: 30,
        performed_at: fd.get('str_when') ? new Date(fd.get('str_when')).toISOString() : when,
        note: fd.get('str_note') || null,
        created_at: when,
      });
    } else if (logType === 'endurance') {
      const run = fd.get('end_run');
      const walk = fd.get('end_walk');
      if (run) SEED.health_profiles[0].endurance_run_minutes = Number(run);
      if (walk) SEED.health_profiles[0].endurance_walk_minutes = Number(walk);

      // Endurance entries don't require duration — default 30 for internal log only
      SEED.activity_logs.push({
        id: 'al_' + (SEED.activity_logs.length + 1) + '_' + Date.now(),
        user_id: currentUser().id,
        activity_type: 'run',
        intensity: 'moderate',
        duration_minutes: 30,
        performed_at: fd.get('end_when') ? new Date(fd.get('end_when')).toISOString() : when,
        note: fd.get('end_note') || null,
        created_at: when,
      });
    }

    closeModal('activity');
    e.target.reset();
    document.querySelector('#act-type-custom').style.display = 'none';
    toast('Entry saved');
    const hash = location.hash.replace(/^#\/?/, '');
    if (['dashboard', 'progress', 'history', 'profile'].includes(hash)) navigate(hash);
  });

  // Weight form submit
  $('#form-weight').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    let w = Number(fd.get('w_weight'));
    if (!isMetric()) { w = fromDispWeight(w); }
    if (!w || w < 20 || w > 500) { toast('Weight must be 20–500 kg'); return; }
    const h = currentProfile().height_cm || 168;
    const bmi = +(w / Math.pow(h / 100, 2)).toFixed(1);
    const when = fd.get('w_when') ? new Date(fd.get('w_when')).toISOString() : new Date().toISOString();
    SEED.health_metrics.push({
      id: 'hm_' + (SEED.health_metrics.length + 1),
      user_id: currentUser().id, recorded_at: when,
      weight_kg: w, height_cm: h,
      activity_days: latestMetric().activity_days,
      session_minutes: 45, bmi,
      bmi_class: bmi < 18.5 ? 'underweight' : bmi < 25 ? 'normal' : bmi < 30 ? 'overweight' : 'obese',
      wellness_score: latestMetric().wellness_score,
      score_components: { ...latestMetric().score_components },
      note: fd.get('w_note') || null, is_milestone: false,
      created_at: new Date().toISOString(),
    });
    SEED.health_profiles[0].weight_kg = w;
    closeModal('weight'); e.target.reset();
    toast('Entry saved');
    const hash = location.hash.replace(/^#\/?/, '');
    if (['dashboard', 'history', 'profile', 'progress'].includes(hash)) navigate(hash);
  });

  // Lifestyle form submit
  $$('input[name="hab_type"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      const r = e.target;
      $('#hab_unit_select').value = r.dataset.unit;
      $('#hab_value').step = r.dataset.step;
      $('#hab_value').placeholder = r.dataset.ph;
    });
  });
  $('#form-lifestyle').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    let habType = fd.get('hab_type');
    if (!habType) { toast('Pick a habit'); return; }
    if (habType === 'other') {
      const customType = fd.get('hab_type_custom');
      if (customType && customType.trim()) habType = customType.trim().toLowerCase().replace(/\s+/g, '_');
    }
    const when = fd.get('hab_when') ? new Date(fd.get('hab_when')).toISOString() : new Date().toISOString();
    SEED.habit_logs.push({
      id: 'hl_' + (SEED.habit_logs.length + 1),
      user_id: currentUser().id,
      habit_type: habType,
      value: Number(fd.get('hab_value')),
      unit: fd.get('hab_unit'),
      logged_at: when,
      note: fd.get('hab_note') || null,
      created_at: new Date().toISOString(),
    });
    closeModal('lifestyle'); e.target.reset();
    document.querySelector('#hab-type-custom').style.display = 'none';
    toast('Entry saved');
    const hash = location.hash.replace(/^#\/?/, '');
    if (['dashboard', 'progress', 'history'].includes(hash)) navigate(hash);
  });

  $('#menu-toggle').addEventListener('click', () => {
    $('#sidebar').classList.toggle('open');
    $('#drawer-backdrop').hidden = !$('#sidebar').classList.contains('open');
  });
  $('#drawer-backdrop').addEventListener('click', () => {
    $('#sidebar').classList.remove('open');
    $('#drawer-backdrop').hidden = true;
  });

  const hash = location.hash.replace(/^#\/?/, '') || 'dashboard';
  navigate(ROUTES[hash] ? hash : 'dashboard');
}

// Boot sequence
async function boot() {
  initTheme();
  const loaded = await loadSeed();
  if (!loaded) { console.error('Failed to load seed data'); return; }
  $('#theme-toggle').addEventListener('click', toggleTheme);
  if (localStorage.getItem('vitalis_onboarded')) showApp();
  else showAuth();
}

document.addEventListener('DOMContentLoaded', boot);