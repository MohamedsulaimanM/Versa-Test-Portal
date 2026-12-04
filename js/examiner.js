/* ── Session ── */
const examSess = {
  set(data) { sessionStorage.setItem('_tp_exam', JSON.stringify(data)); },
  get()     { try { return JSON.parse(sessionStorage.getItem('_tp_exam')); } catch { return null; } },
  clear()   { sessionStorage.removeItem('_tp_exam'); }
};

/* ── State ── */
let examCurrentView = 'tests';
let examEditingTest = null;
let examEditingQIdx = null;
let _examTests = [];
let _examSubs  = [];

/* ── Boot ── */
document.addEventListener('DOMContentLoaded', async () => {

  /* Wire up all event handlers first so elements are ready regardless of which screen shows */
  qs('#loginBtn').onclick    = handleLogin;
  qs('#registerBtn').onclick = handleRegister;

  qs('#examLogoutBtn').onclick = () => { examSess.clear(); location.reload(); };

  qs('#examAddQBtn').onclick      = () => openExamQModal(null);
  qs('#examSaveTestBtn').onclick  = saveExamTest;

  qs('#examQModalCancel').onclick  = closeExamQModal;
  qs('#examQModalClose').onclick   = closeExamQModal;
  qs('#examQModalOverlay').onclick = e => { if (e.target === qs('#examQModalOverlay')) closeExamQModal(); };
  qs('#examSaveQBtn').onclick      = saveExamQuestion;

  qs('#examSubDetailClose').onclick   = () => { qs('#examSubDetailOverlay').style.display = 'none'; };
  qs('#examSubDetailOverlay').onclick = e => { if (e.target === qs('#examSubDetailOverlay')) qs('#examSubDetailOverlay').style.display = 'none'; };

  qs('#examExportCsvBtn').onclick  = exportExamCsv;
  qs('#examResultFilter').onchange = renderExamResults;

  qs('#examEditorAllowedEmails').oninput = examUpdateEmailCount;
  qs('#examEditorRequireOTP').onchange   = examCheckOtpWarning;

  /* Sidebar nav — only items with data-view get the nav handler; logout is wired above */
  qsa('.admin-nav-item[data-view]').forEach(el => {
    el.onclick = () => examNav(el.dataset.view);
  });

  /* Session check */
  const sess = examSess.get();
  if (sess && sess.id) {
    try {
      const examiner = await DB.getExaminerByEmail(sess.email);
      if (examiner) {
        if (examiner.status === 'approved') {
          examSess.set({ id: examiner.id, name: examiner.name, email: examiner.email });
          showExamApp();
        } else {
          showPending(examiner.status);
        }
      } else {
        examSess.clear();
        showAuth();
      }
    } catch (e) {
      examSess.clear();
      showAuth();
    }
  } else {
    showAuth();
  }
});

/* ════════════════════════════════════════════
   AUTH / SCREEN VISIBILITY
════════════════════════════════════════════ */

function showAuth() {
  qs('#authScreen').style.display    = '';
  qs('#pendingScreen').style.display = 'none';
  qs('#appScreen').style.display     = 'none';
  initO365();
}

function showPending(status) {
  qs('#authScreen').style.display    = 'none';
  qs('#pendingScreen').style.display = '';
  qs('#appScreen').style.display     = 'none';
  const msg = qs('#pendingMessage');
  if (status === 'rejected') {
    msg.className   = 'alert alert-danger';
    msg.textContent = 'Your account request has been rejected. Please contact the administrator for more information.';
  } else {
    msg.className   = 'alert alert-warning';
    msg.textContent = 'Your account is pending approval from the administrator. You will be notified once approved.';
  }
}

function showExamApp() {
  qs('#authScreen').style.display    = 'none';
  qs('#pendingScreen').style.display = 'none';
  qs('#appScreen').style.display     = '';
  DRIVE.init();
  examNav('tests');
}

/* ── Tab switcher ── */
function switchAuthTab(tab) {
  const loginTab = qs('#tabLogin');
  const regTab   = qs('#tabRegister');
  const loginBtn = qs('#tabLoginBtn');
  const regBtn   = qs('#tabRegBtn');
  qs('#authError').style.display = 'none';

  if (tab === 'login') {
    loginTab.style.display          = '';
    regTab.style.display            = 'none';
    loginBtn.style.borderBottomColor = 'var(--primary)';
    loginBtn.style.fontWeight        = '600';
    regBtn.style.borderBottomColor   = 'transparent';
    regBtn.style.fontWeight          = '400';
  } else {
    loginTab.style.display          = 'none';
    regTab.style.display            = '';
    loginBtn.style.borderBottomColor = 'transparent';
    loginBtn.style.fontWeight        = '400';
    regBtn.style.borderBottomColor   = 'var(--primary)';
    regBtn.style.fontWeight          = '600';
  }
}

/* ════════════════════════════════════════════
   LOGIN
════════════════════════════════════════════ */

async function handleLogin() {
  const email = qs('#loginEmail').value.trim().toLowerCase();
  const pw    = qs('#loginPw').value;
  const err   = qs('#authError');
  const btn   = qs('#loginBtn');

  err.style.display = 'none';
  if (!email || !pw) {
    err.textContent   = 'Email and password are required.';
    err.style.display = 'block';
    return;
  }

  btn.disabled    = true;
  btn.textContent = 'Logging in…';

  try {
    const examiner = await DB.getExaminerByEmail(email);
    if (!examiner) {
      err.textContent   = 'No account found with that email address.';
      err.style.display = 'block';
      btn.disabled      = false;
      btn.textContent   = 'Login';
      return;
    }

    if (examiner.password !== DB._hash(pw)) {
      err.textContent   = 'Incorrect password.';
      err.style.display = 'block';
      btn.disabled      = false;
      btn.textContent   = 'Login';
      return;
    }

    if (examiner.status === 'approved') {
      examSess.set({ id: examiner.id, name: examiner.name, email: examiner.email });
      showExamApp();
    } else {
      showPending(examiner.status);
    }
  } catch (e) {
    err.textContent   = 'Login failed: ' + e.message;
    err.style.display = 'block';
    btn.disabled      = false;
    btn.textContent   = 'Login';
  }
}

/* ════════════════════════════════════════════
   O365 / MICROSOFT LOGIN
════════════════════════════════════════════ */

let _o365Config = null;

async function initO365() {
  _o365Config = await DB.getO365Config();
  if (_o365Config && _o365Config.clientId) {
    qs('#msLoginSection').style.display = '';
  }
}

function loadMsal() {
  return new Promise((resolve, reject) => {
    if (window.msal) { resolve(); return; }
    const urls = [
      'https://cdn.jsdelivr.net/npm/@azure/msal-browser@2.38.3/lib/msal-browser.min.js',
      'https://unpkg.com/@azure/msal-browser@2.38.3/lib/msal-browser.min.js',
      'https://alcdn.msauth.net/browser/2.38.3/js/msal-browser.min.js'
    ];
    let idx = 0;
    function tryNext() {
      if (idx >= urls.length) { reject(new Error('Could not load Microsoft sign-in library. Check your network and try again.')); return; }
      const s = document.createElement('script');
      s.src = urls[idx++];
      s.onload  = resolve;
      s.onerror = tryNext;
      document.head.appendChild(s);
    }
    tryNext();
  });
}

qs('#msLoginBtn').addEventListener('click', async () => {
  const btn = qs('#msLoginBtn');
  const err = qs('#authError');
  err.style.display = 'none';

  if (!_o365Config || !_o365Config.clientId) {
    err.textContent = 'O365 sign-in is not configured.';
    err.style.display = 'block';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Opening Microsoft login…';

  try {
    await loadMsal();

    const msalApp = new msal.PublicClientApplication({
      auth: {
        clientId:    _o365Config.clientId,
        authority:   `https://login.microsoftonline.com/${_o365Config.tenantId || 'common'}`,
        redirectUri: window.location.origin + '/examiner.html',
      },
      cache: { cacheLocation: 'sessionStorage', storeAuthStateInCookie: false }
    });

    await msalApp.initialize();
    await msalApp.handleRedirectPromise();

    const result = await msalApp.loginPopup({
      scopes: ['openid', 'profile', 'email'],
      prompt: 'select_account'
    });

    const email  = (result.account.username || '').toLowerCase();
    const domain = email.split('@')[1] || '';

    if (domain !== (_o365Config.domain || '').toLowerCase()) {
      err.textContent   = `O365 sign-in is only available for @${_o365Config.domain} accounts.`;
      err.style.display = 'block';
      btn.disabled = false;
      btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 21 21" fill="none"><rect x="1" y="1" width="9" height="9" fill="#F25022"/><rect x="11" y="1" width="9" height="9" fill="#7FBA00"/><rect x="1" y="11" width="9" height="9" fill="#00A4EF"/><rect x="11" y="11" width="9" height="9" fill="#FFB900"/></svg> Sign in with Microsoft';
      return;
    }

    const name = result.account.name || email.split('@')[0];
    let examiner = await DB.getExaminerByEmail(email);

    if (!examiner) {
      examiner = {
        id:        uid(),
        name,
        email,
        password:  '',
        status:    'pending',
        authType:  'o365',
        createdAt: new Date().toISOString()
      };
      await DB.upsertExaminer(examiner);
    }

    if (examiner.status === 'approved') {
      examSess.set({ id: examiner.id, name: examiner.name, email: examiner.email });
      showExamApp();
    } else {
      showPending(examiner.status);
    }

  } catch (e) {
    if (e.errorCode !== 'user_cancelled') {
      err.textContent   = 'Microsoft sign-in failed: ' + (e.message || e.errorCode || e);
      err.style.display = 'block';
    }
    btn.disabled = false;
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 21 21" fill="none"><rect x="1" y="1" width="9" height="9" fill="#F25022"/><rect x="11" y="1" width="9" height="9" fill="#7FBA00"/><rect x="1" y="11" width="9" height="9" fill="#00A4EF"/><rect x="11" y="11" width="9" height="9" fill="#FFB900"/></svg> Sign in with Microsoft';
  }
});

/* ════════════════════════════════════════════
   REGISTER
════════════════════════════════════════════ */

async function handleRegister() {
  const name  = qs('#regName').value.trim();
  const email = qs('#regEmail').value.trim().toLowerCase();
  const pw    = qs('#regPw').value;
  const pw2   = qs('#regPw2').value;
  const err   = qs('#authError');
  const btn   = qs('#registerBtn');

  err.style.display = 'none';

  if (!name)          { err.textContent = 'Full name is required.';                   err.style.display = 'block'; return; }
  if (!email)         { err.textContent = 'Email is required.';                       err.style.display = 'block'; return; }
  if (pw.length < 4)  { err.textContent = 'Password must be at least 4 characters.'; err.style.display = 'block'; return; }
  if (pw !== pw2)     { err.textContent = 'Passwords do not match.';                  err.style.display = 'block'; return; }

  btn.disabled    = true;
  btn.textContent = 'Creating account…';

  try {
    const allowedDomains = await DB.getExaminerDomains();
    if (!allowedDomains.length) {
      err.textContent   = 'Registration is currently not available. Contact the administrator.';
      err.style.display = 'block';
      btn.disabled      = false;
      btn.textContent   = 'Create Account';
      return;
    }
    const emailDomain = email.split('@')[1] || '';
    if (!allowedDomains.includes(emailDomain)) {
      err.textContent   = `Registration is restricted. Your email domain (@${emailDomain}) is not allowed.`;
      err.style.display = 'block';
      btn.disabled      = false;
      btn.textContent   = 'Create Account';
      return;
    }

    const existing = await DB.getExaminerByEmail(email);
    if (existing) {
      err.textContent   = 'An account with that email address already exists.';
      err.style.display = 'block';
      btn.disabled      = false;
      btn.textContent   = 'Create Account';
      return;
    }

    const examiner = {
      id:        uid(),
      name,
      email,
      password:  DB._hash(pw),
      status:    'pending',
      createdAt: new Date().toISOString()
    };

    await DB.upsertExaminer(examiner);
    showPending('pending');
  } catch (e) {
    err.textContent   = 'Registration failed: ' + e.message;
    err.style.display = 'block';
    btn.disabled      = false;
    btn.textContent   = 'Create Account';
  }
}

/* ════════════════════════════════════════════
   NAVIGATION
════════════════════════════════════════════ */

function examNav(view) {
  examCurrentView = view;
  qsa('.admin-nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  qsa('.admin-view').forEach(el => el.style.display = el.id === `view_${view}` ? '' : 'none');

  if (view === 'tests')                      renderExamTests();
  if (view === 'results')                    renderExamResults();
  if (view === 'downloads')                  renderExamDownloads();
  if (view === 'survey')                     renderExamSurveyView();
  if (view === 'create' && !examEditingTest) openExamCreateTest();
}

/* ════════════════════════════════════════════
   TESTS LIST
════════════════════════════════════════════ */

async function renderExamTests() {
  const tbody = qs('#examTestsBody');
  tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:2rem;color:var(--gray-400)">Loading…</td></tr>`;

  const sess = examSess.get();
  if (!sess) return;

  const tests = await DB.getExaminerTests(sess.id);
  if (!tests.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:2.5rem;color:var(--gray-400)">No tests yet. Click "New Test" to create one.</td></tr>`;
    return;
  }

  const subCounts = await Promise.all(tests.map(t => DB.getTestSubs(t.id).then(s => s.length)));

  tbody.innerHTML = tests.map((t, i) => {
    const qCount = (t.questions || []).length;
    return `
      <tr>
        <td>
          <strong>${escHtml(t.title)}</strong>
          ${(t.allowedEmails || []).length > 0
            ? `<br><span class="badge badge-warning" style="margin-top:.25rem;font-size:.7rem">&#128274; ${t.allowedEmails.length} allowed email${t.allowedEmails.length > 1 ? 's' : ''}</span>`
            : ''}
          ${t.requireOTP
            ? `<span class="badge badge-info" style="margin-top:.25rem;margin-left:.25rem;font-size:.7rem">&#9993; OTP</span>`
            : ''}
          ${t.driveFolderId ? `<br><a href="https://drive.google.com/drive/folders/${t.driveFolderId}" target="_blank" class="badge badge-info" style="margin-top:.25rem;font-size:.7rem;text-decoration:none">&#128193; Drive Folder</a>` : ''}
        </td>
        <td>${qCount}</td>
        <td><span class="badge badge-${t.published ? 'success' : 'gray'}">${t.published ? 'Published' : 'Draft'}</span></td>
        <td>${subCounts[i]}</td>
        <td>${t.timeLimit ? t.timeLimit + ' min' : 'None'}</td>
        <td>
          <div style="display:flex;gap:.4rem;flex-wrap:wrap">
            <button class="btn btn-secondary btn-sm" onclick="openExamEditTest('${t.id}')">Edit</button>
            <button class="btn btn-${t.published ? 'warning' : 'success'} btn-sm" onclick="examTogglePublish('${t.id}')">${t.published ? 'Unpublish' : 'Publish'}</button>
            <button class="btn btn-ghost btn-sm" onclick="examCopyLink('${t.id}')">Copy Test Link</button>
            <button class="btn btn-ghost btn-sm" onclick="examCopyDlLink('${t.id}')">📥 Download Link</button>
            <button class="btn btn-ghost btn-sm" onclick="examExportTemplate('${t.id}')">&#8659; Export Template</button>
            ${t.createdByExaminer ? `<button class="btn btn-danger btn-sm" onclick="examDeleteTest('${t.id}')">Delete</button>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');
}

/* ════════════════════════════════════════════
   TEST EDITOR — CREATE / EDIT
════════════════════════════════════════════ */

function openExamCreateTest() {
  const sess = examSess.get();
  examEditingTest = {
    id:                uid(),
    title:             '',
    description:       '',
    timeLimit:         0,
    passingScore:      70,
    published:         false,
    questions:         [],
    examinerId:        sess ? sess.id : '',
    createdByExaminer: true,
    createdAt:         new Date().toISOString()
  };
  renderExamEditor();
}

async function openExamEditTest(id) {
  examEditingTest = JSON.parse(JSON.stringify(await DB.getTest(id)));
  examNav('create');
  renderExamEditor();
}

function renderExamEditor() {
  qs('#examEditorTitle').value          = examEditingTest.title || '';
  qs('#examEditorDesc').value           = examEditingTest.description || '';
  qs('#examEditorTime').value           = examEditingTest.timeLimit || '';
  qs('#examEditorPassing').value        = examEditingTest.passingScore || '';
  qs('#examEditorAllowedEmails').value  = (examEditingTest.allowedEmails || []).join('\n');
  qs('#examEditorPrivate').checked      = !!examEditingTest.isPrivate;
  qs('#examEditorRequireOTP').checked   = !!examEditingTest.requireOTP;
  qs('#examEditorSurveyEnabled').checked = !!examEditingTest.surveyEnabled;
  examSurveyToggle(!!examEditingTest.surveyEnabled);
  DB.getExaminerSurveys(examSess.get().id).then(surveys => {
    const sel = qs('#examEditorSurveyId');
    sel.innerHTML = '<option value="">— Select a survey —</option>' +
      surveys.map(s => `<option value="${s.id}" ${s.id === examEditingTest.surveyId ? 'selected' : ''}>${escHtml(s.name)}</option>`).join('');
  });
  examUpdateEmailCount();
  examCheckOtpWarning();
  renderExamQList();
  renderExamDlFileList();
}

function renderExamDlFileList() {
  const files = examEditingTest ? (examEditingTest.downloads || []) : [];
  const el    = qs('#examDlFileList');
  if (!el) return;
  if (!files.length) {
    el.innerHTML = `<div style="color:var(--gray-400);font-size:.8rem;padding:.2rem 0">No files added yet.</div>`;
    return;
  }
  el.innerHTML = files.map((f, i) => `
    <div style="display:flex;align-items:center;gap:.5rem;padding:.35rem 0;border-bottom:1px solid var(--gray-100)">
      <span style="flex:1;font-size:.875rem">&#128196; ${escHtml(f.name)}</span>
      <button class="btn btn-danger btn-sm" onclick="removeExamDownloadFile(${i})">&#10005;</button>
    </div>`).join('');
}

function removeExamDownloadFile(idx) {
  if (!examEditingTest) return;
  examEditingTest.downloads.splice(idx, 1);
  renderExamDlFileList();
}

async function examCheckOtpWarning() {
  const warn = qs('#examOtpWarn');
  if (!warn) return;
  if (!qs('#examEditorRequireOTP').checked) { warn.style.display = 'none'; return; }
  const cfg = await DB.getEmailJS();
  warn.style.display = (!cfg || !cfg.serviceId) ? '' : 'none';
}

function examUpdateEmailCount() {
  const emails = examParseAllowedEmails();
  const badge  = qs('#examEmailCountBadge');
  if (emails.length > 0) {
    badge.style.display = '';
    qs('#examEmailCountText').textContent = `${emails.length} email${emails.length > 1 ? 's' : ''} allowed`;
  } else {
    badge.style.display = 'none';
  }
}

function examParseAllowedEmails() {
  return (qs('#examEditorAllowedEmails').value || '')
    .split('\n')
    .map(e => e.trim().toLowerCase())
    .filter(e => e.length > 0);
}

function renderExamQList() {
  const container = qs('#examQList');
  const questions = examEditingTest.questions || [];

  if (!questions.length) {
    container.innerHTML = `<div style="text-align:center;padding:2rem;color:var(--gray-400);font-size:.875rem">No questions yet. Add one above.</div>`;
    return;
  }

  const typeLabels = {
    single:    'Multiple Choice',
    truefalse: 'True / False',
    fillblank: 'Fill in the Blank',
    multi:     'Multi-Select'
  };

  container.innerHTML = questions.map((q, i) => `
    <div class="q-editor">
      <div class="q-editor-header">
        <div class="q-number-badge">${i + 1}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:.875rem;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(q.text || '(empty)')}</div>
          <div class="q-type-tag">${typeLabels[q.type] || q.type} &middot; ${q.points || 1} pt</div>
        </div>
        <div style="display:flex;gap:.3rem;flex-shrink:0">
          <button class="btn btn-secondary btn-sm" onclick="openExamQModal(${i})">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="removeExamQuestion(${i})">&#10005;</button>
        </div>
      </div>
    </div>`).join('');
}

/* ── Save Test ── */
async function saveExamTest() {
  const btn   = qs('#examSaveTestBtn');
  const title = qs('#examEditorTitle').value.trim();
  if (!title) { toast('Test title is required.', 'danger'); return; }
  if (!examParseAllowedEmails().length) { toast('At least one allowed email is required.', 'danger'); return; }

  btn.disabled    = true;
  btn.textContent = 'Saving…';

  const sess = examSess.get();
  examEditingTest.title         = title;
  examEditingTest.description   = qs('#examEditorDesc').value.trim();
  examEditingTest.timeLimit     = parseInt(qs('#examEditorTime').value) || 0;
  examEditingTest.passingScore  = parseInt(qs('#examEditorPassing').value) || 0;
  examEditingTest.allowedEmails = examParseAllowedEmails();
  examEditingTest.isPrivate     = qs('#examEditorPrivate').checked;
  examEditingTest.requireOTP    = qs('#examEditorRequireOTP').checked;
  examEditingTest.surveyEnabled = qs('#examEditorSurveyEnabled').checked;
  examEditingTest.surveyId      = qs('#examEditorSurveyEnabled').checked ? (qs('#examEditorSurveyId').value || '') : '';
  examEditingTest.examinerId    = sess ? sess.id : (examEditingTest.examinerId || '');
  examEditingTest.downloads     = examEditingTest.downloads || [];

  await DB.upsertTest(examEditingTest);

  const otpStatus = examEditingTest.requireOTP ? 'Email OTP: ON' : 'Email OTP: OFF';
  toast(`Test saved! (${otpStatus})`);

  examEditingTest = null;
  btn.disabled    = false;
  btn.textContent = 'Save Test';
  examNav('tests');
}

/* ── Publish Toggle ── */
async function examTogglePublish(id) {
  const t = await DB.getTest(id);
  if (!t) return;
  if (!t.published && !(t.questions && t.questions.length)) {
    toast('Add at least one question before publishing.', 'warning');
    return;
  }
  t.published = !t.published;
  await DB.upsertTest(t);
  renderExamTests();
  toast(t.published ? 'Test published!' : 'Test moved to draft.');
}

/* ── Delete Test ── */
async function examDeleteTest(id) {
  const t = await DB.getTest(id);
  if (!t) return;
  const subs = await DB.getTestSubs(id);
  if (!confirm(`Delete "${t.title}"? This will also remove all ${subs.length} submission(s). This cannot be undone.`)) return;
  await DB.deleteTest(id);
  renderExamTests();
  toast('Test deleted.', 'warning');
}

/* ── Copy Link ── */
function examCopyLink(id) {
  const url = `${location.origin}${location.pathname.replace('examiner.html', '')}test.html?id=${id}`;
  navigator.clipboard
    .writeText(url)
    .then(() => toast('Link copied!'))
    .catch(() => { prompt('Copy this link:', url); });
}

/* ════════════════════════════════════════════
   QUESTION MODAL
════════════════════════════════════════════ */

function openExamQModal(idx) {
  examEditingQIdx = idx;
  const q = idx !== null
    ? examEditingTest.questions[idx]
    : { type: 'single', text: '', points: 1, options: ['', ''], correctIndex: 0 };

  qs('#examQModalTitle').textContent = idx !== null ? 'Edit Question' : 'Add Question';
  qs('#examQType').value    = q.type    || 'single';
  qs('#examQText').value    = q.text    || '';
  qs('#examQPoints').value  = q.points  || 1;
  qs('#examQExplain').value = q.explanation || '';

  renderExamQTypeFields(q);
  qs('#examQModalOverlay').style.display = 'flex';

  qs('#examQType').onchange = () => {
    const defaults = {
      single:    { options: ['', ''], correctIndex: 0 },
      truefalse: { correctBool: true },
      fillblank: { correctText: '' },
      multi:     { options: ['', ''], correctIndices: [0] }
    };
    renderExamQTypeFields({ type: qs('#examQType').value, ...defaults[qs('#examQType').value] });
  };
}

function renderExamQTypeFields(q) {
  const type     = q.type || qs('#examQType').value;
  const fieldsEl = qs('#examQTypeFields');

  if (type === 'single') {
    const opts = q.options && q.options.length ? q.options : ['', ''];
    fieldsEl.innerHTML = `
      <div class="form-group">
        <label class="form-label">Options <span class="req">*</span></label>
        <div id="examOptList">${opts.map((o, i) => examOptRowHtml(i, o, q.correctIndex === i)).join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm" style="margin-top:.4rem" onclick="examAddOptRow()">+ Add Option</button>
        <div class="form-hint">Select the radio button next to the correct answer.</div>
      </div>`;

  } else if (type === 'multi') {
    const opts    = q.options && q.options.length ? q.options : ['', ''];
    const correct = q.correctIndices || [0];
    fieldsEl.innerHTML = `
      <div class="form-group">
        <label class="form-label">Options <span class="req">*</span></label>
        <div id="examOptList">${opts.map((o, i) => examOptRowHtmlMulti(i, o, correct.includes(i))).join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm" style="margin-top:.4rem" onclick="examAddOptRow()">+ Add Option</button>
        <div class="form-hint">Check all correct answers.</div>
      </div>`;

  } else if (type === 'truefalse') {
    fieldsEl.innerHTML = `
      <div class="form-group">
        <label class="form-label">Correct Answer <span class="req">*</span></label>
        <div style="display:flex;gap:1rem;margin-top:.25rem">
          <label class="option-label" style="flex:1"><input type="radio" name="examTfCorrect" value="true" ${q.correctBool !== false ? 'checked' : ''}> True</label>
          <label class="option-label" style="flex:1"><input type="radio" name="examTfCorrect" value="false" ${q.correctBool === false ? 'checked' : ''}> False</label>
        </div>
      </div>`;

  } else if (type === 'fillblank') {
    fieldsEl.innerHTML = `
      <div class="form-group">
        <label class="form-label">Correct Answer <span class="req">*</span></label>
        <input type="text" id="examFibAnswer" class="form-control" value="${escHtml(q.correctText || '')}" placeholder="Accepted answer (case-insensitive)">
      </div>`;
  }
}

function examOptRowHtml(i, val, checked) {
  return `<div class="option-row" id="examOptRow_${i}">
    <input type="radio" name="examOptCorrect" value="${i}" class="option-correct-check" ${checked ? 'checked' : ''} title="Mark as correct">
    <input type="text" class="form-control" id="examOpt_${i}" value="${escHtml(val)}" placeholder="Option ${i + 1}">
    <button type="button" class="btn btn-ghost btn-sm" onclick="examRemoveOptRow(${i})" title="Remove">&#10005;</button>
  </div>`;
}

function examOptRowHtmlMulti(i, val, checked) {
  return `<div class="option-row" id="examOptRow_${i}">
    <input type="checkbox" name="examOptCorrect" value="${i}" class="option-correct-check" ${checked ? 'checked' : ''} title="Mark as correct">
    <input type="text" class="form-control" id="examOpt_${i}" value="${escHtml(val)}" placeholder="Option ${i + 1}">
    <button type="button" class="btn btn-ghost btn-sm" onclick="examRemoveOptRow(${i})" title="Remove">&#10005;</button>
  </div>`;
}

function examAddOptRow() {
  const list = qs('#examOptList');
  const rows = qsa('.option-row', list);
  const i    = rows.length;
  const type = qs('#examQType').value;
  const div  = document.createElement('div');
  div.innerHTML = type === 'multi' ? examOptRowHtmlMulti(i, '', false) : examOptRowHtml(i, '', false);
  list.appendChild(div.firstElementChild);
}

function examRemoveOptRow(i) {
  const row = qs(`#examOptRow_${i}`);
  if (row) row.remove();
  qsa('.option-row', qs('#examOptList')).forEach((r, ni) => {
    r.id = `examOptRow_${ni}`;
    const radio = r.querySelector('input[type="radio"],input[type="checkbox"]');
    const text  = r.querySelector('input[type="text"]');
    const btn   = r.querySelector('button');
    if (radio) radio.value = ni;
    if (text)  { text.id = `examOpt_${ni}`; text.placeholder = `Option ${ni + 1}`; }
    if (btn)   btn.setAttribute('onclick', `examRemoveOptRow(${ni})`);
  });
}

function removeExamQuestion(idx) {
  if (!confirm('Remove this question?')) return;
  examEditingTest.questions.splice(idx, 1);
  renderExamQList();
}

/* ── Save Question ── */
function saveExamQuestion() {
  const type        = qs('#examQType').value;
  const text        = qs('#examQText').value.trim();
  const points      = parseInt(qs('#examQPoints').value) || 1;
  const explanation = qs('#examQExplain').value.trim();

  if (!text) { toast('Question text is required.', 'danger'); return; }

  const q = { type, text, points, explanation };

  if (type === 'single') {
    const rows      = qsa('.option-row', qs('#examOptList'));
    const options   = rows.map(r => r.querySelector('input[type="text"]').value.trim());
    const correctEl = qs('input[name="examOptCorrect"]:checked');
    if (!correctEl)              { toast('Select the correct answer.', 'danger'); return; }
    if (options.some(o => !o))   { toast('All options must have text.', 'danger'); return; }
    q.options      = options;
    q.correctIndex = rows.findIndex(r => r.querySelector('input[type="radio"]') === correctEl);

  } else if (type === 'multi') {
    const rows       = qsa('.option-row', qs('#examOptList'));
    const options    = rows.map(r => r.querySelector('input[type="text"]').value.trim());
    const checkedEls = qsa('input[name="examOptCorrect"]:checked');
    if (!checkedEls.length)    { toast('Select at least one correct answer.', 'danger'); return; }
    if (options.some(o => !o)) { toast('All options must have text.', 'danger'); return; }
    q.options        = options;
    q.correctIndices = checkedEls.map(el => parseInt(el.value));

  } else if (type === 'truefalse') {
    const checked = qs('input[name="examTfCorrect"]:checked');
    if (!checked) { toast('Select True or False.', 'danger'); return; }
    q.correctBool = checked.value === 'true';

  } else if (type === 'fillblank') {
    const ans = qs('#examFibAnswer').value.trim();
    if (!ans) { toast('Enter the correct answer.', 'danger'); return; }
    q.correctText = ans;
  }

  if (examEditingQIdx !== null) {
    examEditingTest.questions[examEditingQIdx] = q;
  } else {
    examEditingTest.questions.push(q);
  }

  const wasEditing = examEditingQIdx !== null;
  closeExamQModal();
  renderExamQList();
  toast(wasEditing ? 'Question updated.' : 'Question added.');
  examEditingQIdx = null;
}

function closeExamQModal() {
  qs('#examQModalOverlay').style.display = 'none';
}

/* ── Download Files — Add button ── */
qs('#examDlAddBtn').addEventListener('click', () => {
  if (!examEditingTest) return;
  const name = qs('#examDlFileName').value.trim();
  const url  = qs('#examDlFileUrl').value.trim();
  if (!name) { toast('Enter a file name.', 'warning'); return; }
  if (!url)  { toast('Paste the SharePoint link.', 'warning'); return; }
  if (!examEditingTest.downloads) examEditingTest.downloads = [];
  examEditingTest.downloads.push({ name, url });
  qs('#examDlFileName').value = '';
  qs('#examDlFileUrl').value  = '';
  renderExamDlFileList();
  toast('File added.');
});

/* ── Excel Import ── */
qs('#examImportExcelBtn').addEventListener('click', () => {
  if (typeof XLSX !== 'undefined') { qs('#examExcelFileInput').click(); return; }
  const btn = qs('#examImportExcelBtn');
  btn.textContent = 'Loading…';
  btn.disabled = true;
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  s.onload  = () => { btn.textContent = '↑ Import Excel'; btn.disabled = false; qs('#examExcelFileInput').click(); };
  s.onerror = () => { btn.textContent = '↑ Import Excel'; btn.disabled = false; toast('Failed to load Excel parser.', 'danger'); };
  document.head.appendChild(s);
});

qs('#examExcelFileInput').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = evt => {
    const wb   = XLSX.read(evt.target.result, { type: 'binary' });
    const ws   = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });

    if (rows.length < 2) { toast('No data rows found in Excel.', 'warning'); return; }

    let imported = 0, skipped = 0;

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.every(c => !c)) continue;

      const get  = idx => String(row[idx] || '').trim();
      const type = get(0).toLowerCase();
      const text = get(1);
      if (!text || !['single','truefalse','fillblank','multi'].includes(type)) { skipped++; continue; }

      const opts   = [get(2), get(3), get(4), get(5)].filter(o => o);
      const answer = get(6);
      const points = parseInt(get(7)) || 1;
      let q = { text, points };

      if (type === 'single') {
        if (!opts.length || !answer) { skipped++; continue; }
        const ansUp = answer.toUpperCase();
        let idx = ['A','B','C','D'].includes(ansUp) ? ['A','B','C','D'].indexOf(ansUp) : (parseInt(answer) || 0);
        if (idx >= opts.length) idx = 0;
        q = { ...q, type: 'single', options: opts, correctIndex: idx };

      } else if (type === 'truefalse') {
        q = { ...q, type: 'truefalse', correctBool: answer.toLowerCase() === 'true' };

      } else if (type === 'fillblank') {
        if (!answer) { skipped++; continue; }
        q = { ...q, type: 'fillblank', correctText: answer };

      } else if (type === 'multi') {
        if (!opts.length || !answer) { skipped++; continue; }
        const correctIndices = answer.split(',').map(a => {
          const up = a.trim().toUpperCase();
          return ['A','B','C','D'].includes(up) ? ['A','B','C','D'].indexOf(up) : (parseInt(a) || 0);
        }).filter(idx => idx < opts.length);
        q = { ...q, type: 'multi', options: opts, correctIndices: correctIndices.length ? correctIndices : [0] };
      }

      examEditingTest.questions.push(q);
      imported++;
    }

    e.target.value = '';
    renderExamQList();
    if (imported) toast(`${imported} question${imported > 1 ? 's' : ''} imported!`);
    if (skipped)  toast(`${skipped} row${skipped > 1 ? 's' : ''} skipped (invalid format).`, 'warning');
  };
  reader.readAsBinaryString(file);
});

/* ── Download CSV Template ── */
function downloadExamTemplate() {
  const rows = [
    ['Type', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Points'],
    ['single',    'What is 2 + 2?',               '3', '4', '5', '6',  'B',     '1'],
    ['truefalse', 'The sky is blue.',              '',  '',  '',  '',   'True',  '1'],
    ['fillblank', 'The capital of France is ___', '',  '',  '',  '',   'Paris', '1'],
    ['multi',     'Select all prime numbers.',     '2', '3', '4', '5',  'A,B,D', '2'],
  ];
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const a   = document.createElement('a');
  a.href    = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  a.download = 'question_template.csv';
  a.click();
  toast('Template downloaded!');
}

qs('#examDlTemplateBtn').addEventListener('click', downloadExamTemplate);
qs('#examDlTemplateBtnMain').addEventListener('click', downloadExamTemplate);

/* ════════════════════════════════════════════
   RESULTS
════════════════════════════════════════════ */

async function renderExamResults() {
  const tbody = qs('#examResultsBody');
  tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:2rem;color:var(--gray-400)">Loading…</td></tr>`;

  const sess = examSess.get();
  if (!sess) return;

  // Query subs directly by examinerId (frozen at submit time) so results
  // persist even after admin revokes or reassigns the test.
  const [allSubs, allTests] = await Promise.all([
    DB.getExaminerSubs(sess.id),
    DB.getTests()
  ]);
  _examSubs  = allSubs;

  // Only show tests that actually have submissions for this examiner
  const testIdsInSubs = [...new Set(allSubs.map(s => s.testId))];
  const tests = allTests.filter(t => testIdsInSubs.includes(t.id));
  _examTests  = tests;

  qs('#statExamTests').textContent = tests.length;
  qs('#statExamSubs').textContent  = allSubs.length;
  const passCount = allSubs.filter(s => s.passed === true).length;
  qs('#statExamPass').textContent  = allSubs.length
    ? Math.round((passCount / allSubs.length) * 100) + '%'
    : '—';

  const currentFilter = qs('#examResultFilter').value;
  qs('#examResultFilter').innerHTML = `<option value="">All My Tests</option>` +
    tests.map(t => `<option value="${t.id}" ${t.id === currentFilter ? 'selected' : ''}>${escHtml(t.title)}</option>`).join('');
  if (currentFilter) qs('#examResultFilter').value = currentFilter;

  const filterTestId = qs('#examResultFilter').value;
  const subs = filterTestId ? allSubs.filter(s => s.testId === filterTestId) : allSubs;

  if (!subs.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:2.5rem;color:var(--gray-400)">No submissions yet.</td></tr>`;
    return;
  }

  const sorted = [...subs].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  tbody.innerHTML = sorted.map(s => {
    const t = allTests.find(t => t.id === s.testId);
    const passedBadge = s.passed === true
      ? `<span class="badge badge-success">Passed</span>`
      : s.passed === false
        ? `<span class="badge badge-danger">Failed</span>`
        : `<span class="badge badge-gray">Completed</span>`;
    return `
      <tr>
        <td>${escHtml(s.name)}</td>
        <td>${escHtml(s.email)}</td>
        <td>${escHtml(t ? t.title : '—')}</td>
        <td><strong>${s.score}%</strong> <span style="color:var(--gray-400);font-size:.8rem">(${s.earned}/${s.total}pts)</span></td>
        <td>${passedBadge}</td>
        <td>${fmtDuration(s.timeTaken)}</td>
        <td>${fmtDate(s.submittedAt)}</td>
        <td><button class="btn btn-secondary btn-sm" onclick="examViewSub('${s.id}')">View</button></td>
      </tr>`;
  }).join('');
}

/* ── Export CSV ── */
async function exportExamCsv() {
  if (!_examSubs.length) { toast('No results to export.', 'warning'); return; }

  const filterTestId = qs('#examResultFilter').value;
  const subs = filterTestId ? _examSubs.filter(s => s.testId === filterTestId) : _examSubs;

  if (!subs.length) { toast('No results to export.', 'warning'); return; }

  const rows = [['Name', 'Email', 'Test', 'Score (%)', 'Points Earned', 'Total Points', 'Status', 'Time Taken', 'Submitted At']];
  subs.forEach(s => {
    const t      = _examTests.find(t => t.id === s.testId);
    const status = s.passed === true ? 'Passed' : s.passed === false ? 'Failed' : 'Completed';
    rows.push([
      s.name, s.email,
      t ? t.title : '',
      s.score, s.earned, s.total,
      status,
      fmtDuration(s.timeTaken),
      fmtDate(s.submittedAt)
    ]);
  });
  downloadCsv(rows, `exam_results_${Date.now()}.csv`);
  toast('CSV downloaded!');
}

/* ════════════════════════════════════════════
   SUBMISSION DETAIL
════════════════════════════════════════════ */

async function examViewSub(subId) {
  const sub  = _examSubs.find(s => s.id === subId);
  const test = _examTests.find(t => t.id === (sub && sub.testId));
  if (!sub || !test) { toast('Could not load submission details.', 'danger'); return; }

  qs('#examSubDetailTitle').textContent = `${escHtml(sub.name)} — ${escHtml(test.title)}`;

  const statusBadge = sub.passed === true
    ? `<span class="badge badge-success">Passed</span>`
    : sub.passed === false
      ? `<span class="badge badge-danger">Failed</span>`
      : `<span class="badge badge-gray">Completed</span>`;

  const questions = test.questions || [];
  const answers   = sub.answers   || [];

  window._examSubDetailSub  = sub;
  window._examSubDetailTest = test;

  const examHtml = `
    <div style="display:flex;gap:1.5rem;flex-wrap:wrap;margin-bottom:1.25rem;padding-bottom:1rem;border-bottom:1px solid var(--gray-200)">
      <div><span style="color:var(--gray-500);font-size:.8rem">Score</span><br><strong>${sub.score}%</strong></div>
      <div><span style="color:var(--gray-500);font-size:.8rem">Points</span><br><strong>${sub.earned}/${sub.total}</strong></div>
      <div><span style="color:var(--gray-500);font-size:.8rem">Status</span><br>${statusBadge}</div>
      <div><span style="color:var(--gray-500);font-size:.8rem">Time</span><br><strong>${fmtDuration(sub.timeTaken)}</strong></div>
      <div><span style="color:var(--gray-500);font-size:.8rem">Email</span><br><strong>${escHtml(sub.email)}</strong></div>
    </div>
    ${answers.map((ans, i) => {
      const q = questions[ans.originalIdx !== undefined ? ans.originalIdx : i] || questions[i];
      return renderSubAnswer(q, i, ans);
    }).join('')}`;

  qs('#examSubDetailBody').innerHTML = `
    <div style="display:flex;align-items:center;border-bottom:2px solid var(--gray-200);margin-bottom:1.25rem">
      <button id="esdTabExam" onclick="esdSwitchTab('exam')"
        style="padding:.5rem 1.25rem;font-size:.875rem;font-weight:600;border:none;background:none;cursor:pointer;border-bottom:2px solid var(--primary);margin-bottom:-2px;color:var(--primary)">
        Exam Result
      </button>
      <button id="esdTabSurvey" onclick="esdSwitchTab('survey')"
        style="padding:.5rem 1.25rem;font-size:.875rem;font-weight:600;border:none;background:none;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px;color:var(--gray-400)">
        Survey Response
      </button>
      <div style="flex:1"></div>
      <button onclick="downloadExamResult(window._examSubDetailSub, window._examSubDetailTest)"
        style="padding:.35rem .85rem;font-size:.8rem;font-weight:600;border:1px solid var(--gray-200);border-radius:6px;background:#fff;cursor:pointer;display:flex;align-items:center;gap:.35rem;margin-bottom:4px">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Download
      </button>
    </div>
    <div id="esdPaneExam">${examHtml}</div>
    <div id="esdPaneSurvey" style="display:none">
      <div style="text-align:center;padding:2rem;color:var(--gray-400);font-size:.875rem">Loading…</div>
    </div>`;

  qs('#examSubDetailOverlay').style.display = 'flex';

  try {
    const surveyResp = await DB.getSurveyResponseBySubId(subId);
    const pane = qs('#esdPaneSurvey');
    if (!pane) return;
    if (!surveyResp) { pane.innerHTML = `<div style="text-align:center;padding:2.5rem;color:var(--gray-400)">No survey response submitted.</div>`; return; }
    const survey = await DB.getSurvey(surveyResp.surveyId);
    if (!survey || !survey.questions?.length) { pane.innerHTML = `<div style="text-align:center;padding:2.5rem;color:var(--gray-400)">Survey data unavailable.</div>`; return; }
    const rows = survey.questions.map(q => {
      const ans = (surveyResp.answers || []).find(a => a.questionId === q.id);
      const val = ans ? ans.value : '—';
      const display = q.type === 'rating'
        ? '★'.repeat(Number(val) || 0) + '☆'.repeat(Math.max(0, 5 - (Number(val) || 0)))
        : escHtml(String(val));
      return `<tr>
        <td style="padding:.5rem .75rem;color:var(--gray-600);font-size:.8rem;width:55%;border-bottom:1px solid var(--gray-100)">${escHtml(q.text)}</td>
        <td style="padding:.5rem .75rem;font-size:.875rem;border-bottom:1px solid var(--gray-100)">${display}</td>
      </tr>`;
    }).join('');
    pane.innerHTML = `
      <div style="font-size:.8rem;color:var(--gray-500);margin-bottom:.75rem">${escHtml(survey.name)}</div>
      <table style="width:100%;border-collapse:collapse;border:1px solid var(--gray-200);border-radius:6px;overflow:hidden">
        ${rows}
      </table>`;
  } catch (_) {
    const pane = qs('#esdPaneSurvey');
    if (pane) pane.innerHTML = `<div style="text-align:center;padding:2.5rem;color:var(--gray-400)">No survey response submitted.</div>`;
  }
}

function esdSwitchTab(tab) {
  const isExam = tab === 'exam';
  qs('#esdPaneExam').style.display   = isExam ? '' : 'none';
  qs('#esdPaneSurvey').style.display = isExam ? 'none' : '';
  qs('#esdTabExam').style.borderBottomColor  = isExam ? 'var(--primary)' : 'transparent';
  qs('#esdTabExam').style.color              = isExam ? 'var(--primary)' : 'var(--gray-400)';
  qs('#esdTabSurvey').style.borderBottomColor = isExam ? 'transparent' : 'var(--primary)';
  qs('#esdTabSurvey').style.color             = isExam ? 'var(--gray-400)' : 'var(--primary)';
}

function downloadExamResult(sub, test) {
  const questions = test.questions || [];
  const answers   = sub.answers   || [];
  const status    = sub.passed === true ? 'Passed' : sub.passed === false ? 'Failed' : 'Completed';
  const statusColor = sub.passed === true ? '#16a34a' : sub.passed === false ? '#dc2626' : '#6b7280';

  const qaRows = answers.map((ans, i) => {
    const q = questions[ans.originalIdx !== undefined ? ans.originalIdx : i] || questions[i];
    if (!q) return '';
    const correct = ans.correct;
    const bg      = correct ? '#f0fdf4' : '#fff7f7';
    const border  = correct ? '#bbf7d0' : '#fecaca';
    const icon    = correct ? '✓' : '✗';
    const iconCol = correct ? '#16a34a' : '#dc2626';

    let answerLine = '';
    if (q.type === 'single' || q.type === 'truefalse') {
      const opts = q.type === 'single' ? (q.options || []) : ['True', 'False'];
      answerLine = opts.map((opt, oi) => {
        const val = q.type === 'truefalse' ? (opt === 'True') : oi;
        const sel = ans.given === val, isAns = q.type === 'truefalse' ? val === q.correctBool : oi === q.correctIndex;
        const mark = sel && isAns ? '✓ ' : sel && !isAns ? '✗ ' : isAns ? '→ ' : '○ ';
        return `<div style="margin:.2rem 0;font-size:.85rem">${mark}${escHtml(String(opt))}</div>`;
      }).join('');
    } else if (q.type === 'fillblank') {
      answerLine = `<div style="font-size:.85rem">Answer: <strong>${escHtml(String(ans.given ?? ''))}</strong></div>`;
      if (!correct) answerLine += `<div style="font-size:.85rem;color:#16a34a">Correct: <strong>${escHtml(q.correctText || '')}</strong></div>`;
    } else if (q.type === 'multi') {
      const givenArr = Array.isArray(ans.given) ? ans.given : [];
      const corrArr  = q.correctIndices || [];
      answerLine = (q.options || []).map((opt, oi) => {
        const sel = givenArr.includes(oi), isAns = corrArr.includes(oi);
        const mark = sel && isAns ? '✓ ' : sel && !isAns ? '✗ ' : isAns ? '→ ' : '○ ';
        return `<div style="margin:.2rem 0;font-size:.85rem">${mark}${escHtml(opt)}</div>`;
      }).join('');
    }

    return `<div style="margin-bottom:.75rem;padding:.75rem;border-radius:6px;background:${bg};border:1px solid ${border}">
      <div style="display:flex;justify-content:space-between;margin-bottom:.4rem">
        <span style="font-weight:600;font-size:.875rem">Q${i+1}. ${escHtml(q.text)}</span>
        <span style="color:${iconCol};font-weight:700">${icon}</span>
      </div>
      ${answerLine}
    </div>`;
  }).join('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
  <title>${escHtml(sub.name)} — ${escHtml(test.title)}</title>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:720px;margin:0 auto;padding:2rem;color:#111}
    h1{font-size:1.4rem;font-weight:800;margin:0 0 .25rem}
    .meta{display:flex;gap:2rem;flex-wrap:wrap;margin:1rem 0 1.5rem;padding:1rem;background:#f8fafc;border-radius:8px}
    .meta-item span{display:block;font-size:.75rem;color:#6b7280}
    .meta-item strong{font-size:.95rem}
    @media print{button{display:none}}
  </style>
  </head><body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:1rem">
    <div>
      <h1>${escHtml(test.title)}</h1>
      <div style="font-size:.9rem;color:#6b7280">${escHtml(sub.name)} · ${escHtml(sub.email)}</div>
    </div>
    <button onclick="window.print()" style="padding:.5rem 1rem;background:#2563eb;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:.875rem">Print / Save PDF</button>
  </div>
  <div class="meta">
    <div class="meta-item"><span>Score</span><strong>${sub.score}%</strong></div>
    <div class="meta-item"><span>Points</span><strong>${sub.earned}/${sub.total}</strong></div>
    <div class="meta-item"><span>Status</span><strong style="color:${statusColor}">${status}</strong></div>
    <div class="meta-item"><span>Time Taken</span><strong>${fmtDuration(sub.timeTaken)}</strong></div>
    <div class="meta-item"><span>Submitted</span><strong>${fmtDate(sub.submittedAt)}</strong></div>
  </div>
  <hr style="border:none;border-top:1px solid #e2e8f0;margin-bottom:1rem">
  ${qaRows}
  </body></html>`;

  const w = window.open('', '_blank');
  w.document.write(html);
  w.document.close();
}

/* ════════════════════════════════════════════
   DOWNLOADS
════════════════════════════════════════════ */

function renderExamDownloads() {
  const container = qs('#examSharePointContent');
  if (!container) return;
  container.innerHTML = `
    <div class="card">
      <div class="card-body" style="text-align:center;padding:2.5rem 1.5rem">
        <div style="font-size:2rem;margin-bottom:.75rem">&#128193;</div>
        <p style="color:var(--gray-500);margin-bottom:1rem">Upload and manage training files directly in SharePoint.</p>
        <div style="margin-bottom:1.5rem;padding:.65rem .85rem;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;font-size:.85rem;color:#92400e;line-height:1.6;text-align:left;max-width:460px;margin-left:auto;margin-right:auto">
          <strong>Note:</strong> Create a folder with your <strong>test name</strong> and upload the files that need to be shared with the test takers.
        </div>
        <a href="https://versanetworks.sharepoint.com/:f:/g/IgAEhhHXCJCxQIqNOG6SFdZIAW7S9-BKJ59Oa0xnYtxd5Fo?e=g57niV"
           target="_blank" class="btn btn-primary">Open SharePoint Folder</a>
      </div>
    </div>`;
}

async function examLoadFolderFiles(testId, folderId) {
  const el = qs(`#examFolder_${testId}`);
  if (!el) return true;
  try {
    const files = await DRIVE.listFolderFiles(folderId);
    if (!files.length) {
      el.innerHTML = `<span style="color:var(--gray-400)">No files yet — click Upload to add files.</span>`;
      return true;
    }
    el.innerHTML = `
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="color:var(--gray-500);font-size:.75rem;text-transform:uppercase;border-bottom:1px solid var(--gray-200)">
            <th style="text-align:left;padding:.35rem 0;font-weight:500">Name</th>
            <th style="text-align:left;padding:.35rem 0;font-weight:500">Size</th>
            <th style="text-align:right;padding:.35rem 0;font-weight:500">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${files.map(f => `
            <tr style="border-bottom:1px solid var(--gray-100)">
              <td style="padding:.45rem 0">&#128196; ${escHtml(f.name)}</td>
              <td style="padding:.45rem 0;color:var(--gray-500)">${fmtFileSize(parseInt(f.size) || 0)}</td>
              <td style="padding:.45rem 0;text-align:right">
                <a href="https://drive.google.com/uc?export=download&id=${f.id}" target="_blank" class="btn btn-secondary btn-sm">&#8595; Download</a>
                <button class="btn btn-danger btn-sm"
                  onclick="examDeleteDriveFile('${testId}','${folderId}','${f.id}','${escHtml(f.name).replace(/'/g,"\\'")}')">Delete</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
    return true;
  } catch (e) {
    el.innerHTML = `<span style="color:var(--gray-400);font-size:.8rem">⚠️ ${escHtml(e.message)}</span>`;
  }
}

async function examExportTemplate(id) {
  const t = await DB.getTest(id);
  if (!t || !t.questions || !t.questions.length) { toast('No questions to export.', 'warning'); return; }

  const letters = ['A','B','C','D','E','F'];
  const rows = [['Type','Question','Option A','Option B','Option C','Option D','Answer','Points']];

  for (const q of t.questions) {
    const opts = q.options || [];
    let answer = '';
    if (q.type === 'single')    answer = letters[q.correctIndex] ?? '';
    if (q.type === 'multi')     answer = (q.correctIndices || []).map(i => letters[i]).join(',');
    if (q.type === 'truefalse') answer = q.correctBool ? 'True' : 'False';
    if (q.type === 'fillblank') answer = q.correctText || '';
    rows.push([q.type, q.text, opts[0]||'', opts[1]||'', opts[2]||'', opts[3]||'', answer, q.points ?? 1]);
  }

  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  a.download = `${(t.title || 'questions').replace(/[^a-z0-9]/gi,'_')}_template.csv`;
  a.click();
  toast('Template exported!');
}

function examCopyDlLink(testId) {
  const base = location.href.replace(/examiner\.html.*$/, 'downloads.html');
  const url  = `${base}?test=${testId}`;
  navigator.clipboard.writeText(url)
    .then(() => toast('Download link copied!'))
    .catch(() => prompt('Copy this link:', url));
}

async function examUploadToDriveFolder(testId, folderId, input) {
  const files = Array.from(input.files);
  if (!files.length) return;
  input.value = '';
  const test = await DB.getTest(testId);
  const folderEl = qs(`#examFolder_${testId}`);
  for (const file of files) {
    if (folderEl) folderEl.innerHTML = `<span style="color:var(--gray-400)">Uploading ${escHtml(file.name)}…</span>`;
    try {
      const uploaded = await DRIVE.uploadFile(folderId, file);
      await DB.upsertDriveFile({
        id: uploaded.id, name: file.name, size: file.size,
        testId, testTitle: test ? test.title : '', folderId,
        uploadedAt: new Date().toISOString()
      });
      toast(`${file.name} uploaded!`);
    } catch (e) {
      toast(`Upload failed: ${e.message}`, 'danger');
    }
  }
  await examLoadFolderFiles(testId, folderId);
}

async function examDeleteDriveFile(testId, folderId, fileId, fileName) {
  if (!confirm(`Delete "${fileName}" from Google Drive? This cannot be undone.`)) return;
  try {
    await DRIVE.deleteFile(fileId);
    await DB.deleteDriveFile(fileId);
    toast('File deleted.', 'warning');
    await examLoadFolderFiles(testId, folderId);
  } catch (e) {
    toast(`Delete failed: ${e.message}`, 'danger');
  }
}

/* ════════════════════════════════════════════
   SURVEY TEMPLATES
════════════════════════════════════════════ */

let _examSurveyEditing = null;

async function renderExamSurveyView() {
  const container = qs('#examSurveyContent');
  container.innerHTML = `<div style="text-align:center;padding:2rem;color:var(--gray-400)">Loading…</div>`;
  try {
    const surveys = await DB.getExaminerSurveys(examSess.get().id);
    renderExamSurveyList(surveys);
  } catch (e) {
    container.innerHTML = `<div style="color:var(--danger);padding:2rem">Failed to load: ${escHtml(e.message)}</div>`;
  }
}

function renderExamSurveyList(surveys) {
  const container = qs('#examSurveyContent');
  const ownerId   = examSess.get().id;
  const ownSurveys    = surveys.filter(s => s.examinerId === ownerId);
  const globalSurveys = surveys.filter(s => !s.examinerId);

  const header = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1.25rem">
      <div style="font-size:.875rem;color:var(--gray-500)">Create reusable feedback surveys. Assign them to any test via <strong>My Tests → Edit</strong>.</div>
      <button class="btn btn-primary btn-sm" onclick="examOpenNewSurvey()">+ New Survey</button>
    </div>`;

  if (!ownSurveys.length && !globalSurveys.length) {
    container.innerHTML = header + `<div class="card"><div class="card-body" style="text-align:center;padding:2.5rem;color:var(--gray-400)">No surveys yet. Create your first one above.</div></div>`;
    return;
  }

  let html = header;
  html += ownSurveys.map(s => examSurveyTemplateCardHtml(s, true)).join('');
  if (globalSurveys.length) {
    html += `<div style="margin:1.25rem 0 .75rem;font-weight:600;font-size:.78rem;text-transform:uppercase;letter-spacing:.05em;color:var(--gray-400)">Admin Templates (read-only)</div>`;
    html += globalSurveys.map(s => examSurveyTemplateCardHtml(s, false)).join('');
  }
  container.innerHTML = html;
}

function examSurveyTemplateCardHtml(survey, canEdit) {
  const qCount   = (survey.questions || []).length;
  const qPreview = (survey.questions || []).slice(0, 3).map(q =>
    `<div style="font-size:.8rem;color:var(--gray-600);padding:.15rem 0">• ${escHtml(q.text)} <span style="color:var(--gray-400)">(${q.type})</span></div>`
  ).join('');
  const more = qCount > 3 ? `<div style="font-size:.78rem;color:var(--gray-400)">…and ${qCount - 3} more</div>` : '';

  return `
  <div class="card" style="margin-bottom:1rem">
    <div class="card-body" style="padding:1.25rem 1.5rem">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:1rem">
        <div style="flex:1">
          <div style="font-weight:700;font-size:.95rem;margin-bottom:.5rem">${escHtml(survey.name)}</div>
          <div>${qPreview || '<div style="font-size:.8rem;color:var(--gray-400)">No questions yet.</div>'}${more}</div>
          <div style="font-size:.78rem;color:var(--gray-400);margin-top:.4rem">${qCount} question${qCount !== 1 ? 's' : ''}</div>
        </div>
        <div style="display:flex;gap:.4rem;flex-shrink:0">
          <button class="btn btn-ghost btn-sm" onclick="examViewSurveyResponses('${survey.id}','${escHtml(survey.name)}')">📊 Responses</button>
          ${canEdit ? `<button class="btn btn-secondary btn-sm" onclick="examEditSurveyTemplate('${survey.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="examDeleteSurveyTemplate('${survey.id}')">Delete</button>` : ''}
        </div>
      </div>
    </div>
  </div>`;
}

function examOpenNewSurvey() {
  _examSurveyEditing = { id: uid(), name: '', questions: [], examinerId: examSess.get().id, createdAt: new Date().toISOString() };
  renderExamSurveyEditor();
}

async function examEditSurveyTemplate(id) {
  const surveys = await DB.getExaminerSurveys(examSess.get().id);
  _examSurveyEditing = JSON.parse(JSON.stringify(surveys.find(s => s.id === id) || {}));
  renderExamSurveyEditor();
}

function renderExamSurveyEditor() {
  const s         = _examSurveyEditing;
  const container = qs('#examSurveyContent');
  const qRows     = (s.questions || []).map((q, i) => examSurveyTplQRow(q, i)).join('')
    || '<div style="color:var(--gray-400);font-size:.85rem;margin-bottom:.5rem">No questions yet.</div>';

  container.innerHTML = `
    <div style="display:flex;align-items:center;gap:.75rem;margin-bottom:1.25rem">
      <button class="btn btn-ghost btn-sm" onclick="examCancelSurveyEdit()">&#8592; Back</button>
      <div style="font-weight:700;font-size:1rem">${s.name ? escHtml(s.name) : 'New Survey'}</div>
    </div>
    <div class="card">
      <div class="card-body" style="padding:1.5rem">
        <div class="form-group" style="margin-bottom:1rem">
          <label class="form-label">Survey Name <span class="req">*</span></label>
          <input id="examTplName" class="form-control" value="${escHtml(s.name)}" placeholder="e.g. General Feedback">
        </div>
        <label class="form-label">Questions</label>
        <div id="examTplQList" style="margin-bottom:.75rem">${qRows}</div>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.75rem">
          <select id="examTplQType" class="form-control" style="width:auto;font-size:.8rem;padding:.25rem .5rem">
            <option value="text">Text</option>
            <option value="rating">Rating (stars)</option>
            <option value="yesno">Yes / No</option>
            <option value="choice">Multiple choice</option>
          </select>
          <input id="examTplQText" class="form-control" placeholder="Question text…" style="flex:1;min-width:200px;font-size:.85rem;padding:.3rem .6rem">
          <input id="examTplQOpts" class="form-control" placeholder="Options (comma-sep, choice only)" style="flex:1;min-width:140px;font-size:.85rem;padding:.3rem .6rem">
          <button class="btn btn-secondary btn-sm" onclick="examSurveyTplAddQ()">+ Add</button>
        </div>
        <div style="display:flex;gap:.5rem">
          <button class="btn btn-primary" onclick="examSaveSurveyTemplate()">Save Survey</button>
          <button class="btn btn-ghost" onclick="examCancelSurveyEdit()">Cancel</button>
        </div>
      </div>
    </div>`;
}

function examSurveyTplQRow(q, i) {
  return `<div style="display:flex;align-items:center;gap:.5rem;padding:.5rem .75rem;border-radius:6px;background:var(--gray-50);margin-bottom:.4rem">
    <span style="flex:1;font-size:.85rem;color:var(--gray-700)">${escHtml(q.text)}
      <span style="color:var(--gray-400);font-size:.75rem;margin-left:.4rem">(${q.type})</span>
    </span>
    <button onclick="examSurveyTplDeleteQ(${i})" style="background:none;border:none;cursor:pointer;color:var(--danger);font-size:1rem;padding:0 4px" title="Remove">✕</button>
  </div>`;
}

async function examCancelSurveyEdit() {
  _examSurveyEditing = null;
  await renderExamSurveyView();
}

function examSurveyTplAddQ() {
  const text = (qs('#examTplQText').value || '').trim();
  const type = qs('#examTplQType').value;
  if (!text) { toast('Enter question text.', 'warning'); return; }

  const q = { id: uid(), type, text };
  if (type === 'choice') {
    q.options = (qs('#examTplQOpts').value || '').split(',').map(o => o.trim()).filter(Boolean);
    if (q.options.length < 2) { toast('Choice questions need at least 2 options.', 'warning'); return; }
  }

  _examSurveyEditing.questions.push(q);
  qs('#examTplQText').value = '';
  qs('#examTplQOpts').value = '';
  qs('#examTplQList').innerHTML = _examSurveyEditing.questions.map((q2, i) => examSurveyTplQRow(q2, i)).join('');
}

function examSurveyTplDeleteQ(idx) {
  _examSurveyEditing.questions.splice(idx, 1);
  qs('#examTplQList').innerHTML = _examSurveyEditing.questions.length
    ? _examSurveyEditing.questions.map((q, i) => examSurveyTplQRow(q, i)).join('')
    : '<div style="color:var(--gray-400);font-size:.85rem">No questions yet.</div>';
}

async function examSaveSurveyTemplate() {
  const name = (qs('#examTplName').value || '').trim();
  if (!name) { toast('Survey name is required.', 'warning'); return; }
  _examSurveyEditing.name = name;
  try {
    await DB.upsertSurvey(_examSurveyEditing);
    toast('Survey saved!', 'success');
    _examSurveyEditing = null;
    renderExamSurveyView();
  } catch (e) {
    toast(`Save failed: ${e.message}`, 'danger');
  }
}

async function examDeleteSurveyTemplate(id) {
  if (!confirm('Delete this survey? Tests using it will no longer show a survey to candidates.')) return;
  try {
    await DB.deleteSurvey(id);
    toast('Survey deleted.', 'success');
    renderExamSurveyView();
  } catch (e) {
    toast(`Delete failed: ${e.message}`, 'danger');
  }
}

function examSurveyToggle(enabled) {
  const wrap = qs('#examSurveySelectWrap');
  if (wrap) wrap.style.display = enabled ? '' : 'none';
}

async function examViewSurveyResponses(surveyId, surveyName) {
  const container = qs('#examSurveyContent');
  container.innerHTML = `<div style="text-align:center;padding:2rem;color:var(--gray-400)">Loading responses…</div>`;

  try {
    const [survey, responses, allTests] = await Promise.all([
      DB.getSurvey(surveyId),
      DB.getSurveyResponsesBySurveyId(surveyId),
      DB.getExaminerTests(examSess.get().id)
    ]);

    const testMap = Object.fromEntries(allTests.map(t => [t.id, t.title]));
    const questions = survey ? survey.questions || [] : [];

    window._examSurveyAllResponses = responses;
    window._examSurveyQuestions    = questions;
    window._examSurveyTestMap      = testMap;
    window._examSurveyName         = surveyName;

    const uniqueTestIds = [...new Set(responses.map(r => r.testId).filter(Boolean))];
    const testOpts = uniqueTestIds.map(id =>
      `<option value="${id}">${escHtml(testMap[id] || id)}</option>`).join('');

    container.innerHTML = `
      <div style="display:flex;align-items:center;gap:.75rem;margin-bottom:1rem;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" onclick="renderExamSurveyView()">&#8592; Back</button>
        <div style="flex:1">
          <div class="page-title" style="font-size:1.1rem">${escHtml(surveyName)} — Responses</div>
          <div id="examSurveyRespCount" style="font-size:.85rem;color:var(--gray-500)">${responses.length} response${responses.length !== 1 ? 's' : ''}</div>
        </div>
        <button class="btn btn-danger btn-sm" onclick="examClearSurveyResponses()">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>
          Clear Responses
        </button>
        <button class="btn btn-secondary btn-sm" onclick="exportSurveyResponsesCsv(window._examSurveyQuestions, window._examSurveyResponses, window._examSurveyName)">⬇ Export CSV</button>
      </div>
      <div style="display:flex;gap:.75rem;margin-bottom:1.25rem;flex-wrap:wrap;align-items:center">
        <select id="examSurveyTestFilter" onchange="examApplySurveyFilter()"
          style="flex:1;min-width:160px;padding:.4rem .65rem;border:1px solid var(--gray-200);border-radius:6px;font-size:.875rem">
          <option value="">All Tests</option>${testOpts}
        </select>
        <input type="date" id="examSurveyDateFrom" onchange="examApplySurveyFilter()"
          style="padding:.4rem .65rem;border:1px solid var(--gray-200);border-radius:6px;font-size:.875rem" title="From date">
        <input type="date" id="examSurveyDateTo" onchange="examApplySurveyFilter()"
          style="padding:.4rem .65rem;border:1px solid var(--gray-200);border-radius:6px;font-size:.875rem" title="To date">
      </div>
      <div id="examSurveyResponseCards"></div>`;

    examApplySurveyFilter();
  } catch (e) {
    container.innerHTML = `<div style="color:var(--danger);padding:1rem">Failed to load responses: ${escHtml(e.message)}</div>`;
  }
}

function examApplySurveyFilter() {
  const testFilter = (qs('#examSurveyTestFilter') || {}).value || '';
  const dateFrom   = (qs('#examSurveyDateFrom')   || {}).value || '';
  const dateTo     = (qs('#examSurveyDateTo')     || {}).value || '';
  let filtered = window._examSurveyAllResponses || [];
  if (testFilter) filtered = filtered.filter(r => r.testId === testFilter);
  if (dateFrom)   filtered = filtered.filter(r => (r.submittedAt || '') >= dateFrom);
  if (dateTo)     filtered = filtered.filter(r => (r.submittedAt || '') <= dateTo + 'T23:59:59');

  window._examSurveyResponses = filtered;

  const countEl = qs('#examSurveyRespCount');
  if (countEl) countEl.textContent = `${filtered.length} response${filtered.length !== 1 ? 's' : ''}`;

  const cards = qs('#examSurveyResponseCards');
  if (!cards) return;

  const questions = window._examSurveyQuestions || [];
  const testMap   = window._examSurveyTestMap   || {};

  if (!filtered.length) {
    cards.innerHTML = `<div class="card"><div class="card-body" style="text-align:center;padding:2.5rem;color:var(--gray-400)">No responses match the selected filter.</div></div>`;
    return;
  }

  cards.innerHTML = filtered.map(r => {
    const testTitle = testMap[r.testId] || r.testId;
    const takerName = r.name ? escHtml(r.name) : '<em style="color:var(--gray-400)">Unknown</em>';
    const answerRows = questions.map(q => {
      const ans = (r.answers || []).find(a => a.questionId === q.id);
      const val = ans ? ans.value : '—';
      const display = q.type === 'rating'
        ? '★'.repeat(Number(val) || 0) + '☆'.repeat(Math.max(0, 5 - (Number(val) || 0)))
        : escHtml(String(val));
      return `<tr>
        <td style="padding:.4rem .75rem;color:var(--gray-600);font-size:.8rem;width:50%">${escHtml(q.text)}</td>
        <td style="padding:.4rem .75rem;font-size:.875rem">${display}</td>
      </tr>`;
    }).join('');
    return `<div class="card" style="margin-bottom:.75rem">
      <div class="card-body" style="padding:1rem 1.25rem">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:.6rem">
          <div>
            <div style="font-weight:600;font-size:.9rem">${takerName}</div>
            <div style="font-size:.8rem;color:var(--gray-500)">📋 ${escHtml(testTitle)}</div>
          </div>
          <span style="font-size:.8rem;color:var(--gray-500)">${fmtDate(r.submittedAt)}</span>
        </div>
        <table style="width:100%;border-collapse:collapse;border:1px solid var(--gray-100);border-radius:6px;overflow:hidden">
          ${answerRows}
        </table>
      </div>
    </div>`;
  }).join('');
}

async function examClearSurveyResponses() {
  const testFilter = (qs('#examSurveyTestFilter') || {}).value || '';
  const dateFrom   = (qs('#examSurveyDateFrom')   || {}).value || '';
  const dateTo     = (qs('#examSurveyDateTo')     || {}).value || '';

  let label = 'ALL responses for this survey';
  if (testFilter) label = 'responses for this test';
  if (dateFrom || dateTo) label += ' in the selected date range';

  if (!confirm(`Are you sure you want to delete ${label}? This cannot be undone.`)) return;

  const toDelete = (window._examSurveyResponses || []).map(r => r.id);
  if (!toDelete.length) { toast('No responses to clear.', 'warning'); return; }

  try {
    await DB.clearSurveyResponsesByIds(toDelete);
    window._examSurveyAllResponses = (window._examSurveyAllResponses || []).filter(r => !toDelete.includes(r.id));
    examApplySurveyFilter();
    toast('Responses cleared.', 'success');
  } catch (e) {
    toast(`Failed to clear: ${e.message}`, 'danger');
  }
}

function exportSurveyResponsesCsv(questions, responses, surveyName) {
  const csvEsc = v => '"' + String(v).replace(/"/g, '""') + '"';
  const header = ['Name', 'Email', 'Test', 'Date', ...questions.map(q => q.text)];
  const rows = (responses || []).map(r => {
    const cols = [
      r.name || '',
      r.email || '',
      r.testTitle || r.testId || '',
      r.submittedAt ? r.submittedAt.slice(0, 10) : ''
    ];
    questions.forEach(q => {
      const ans = (r.answers || []).find(a => a.questionId === q.id);
      cols.push(ans ? ans.value : '');
    });
    return cols.map(csvEsc).join(',');
  });
  const csv = [header.map(csvEsc).join(','), ...rows].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = (surveyName || 'survey') + '_responses.csv';
  a.click();
}

/* ════════════════════════════════════════════
   SUBMISSION DETAIL
════════════════════════════════════════════ */

function renderSubAnswer(q, idx, ans) {
  if (!q) {
    return `<div style="margin-bottom:1rem;padding:.875rem;border-radius:8px;border:1px solid var(--gray-200);background:var(--gray-50)">
      <em style="color:var(--gray-400)">Question data unavailable.</em>
    </div>`;
  }

  const correct   = ans && ans.correct;
  const given     = ans && ans.given;
  const cardStyle = correct
    ? 'border:1px solid #bbf7d0;background:#f0fdf4'
    : 'border:1px solid #fecaca;background:#fff7f7';
  const icon      = correct ? '&#10003;' : '&#10007;';
  const iconColor = correct ? 'var(--success)' : 'var(--danger)';

  let bodyHtml = '';

  if (q.type === 'single') {
    bodyHtml = (q.options || []).map((opt, i) => {
      const sel   = given === i;
      const isAns = i === q.correctIndex;
      const bg    = sel && isAns  ? '#dcfce7;border-color:#86efac'
                  : sel && !isAns ? '#fee2e2;border-color:#fca5a5'
                  : isAns         ? '#f0fdf4;border-color:#86efac'
                  : '';
      const prefix = sel ? (isAns ? '&#10003; ' : '&#10007; ') : isAns ? '&#8594; ' : '&#9675; ';
      return `<div class="option-label" style="margin-bottom:.3rem;${bg ? 'background:' + bg : ''}">${prefix}${escHtml(opt)}</div>`;
    }).join('');

  } else if (q.type === 'truefalse') {
    ['True', 'False'].forEach(v => {
      const val   = v === 'True';
      const sel   = given === val;
      const isAns = val === q.correctBool;
      const bg    = sel && isAns  ? '#dcfce7;border-color:#86efac'
                  : sel && !isAns ? '#fee2e2;border-color:#fca5a5'
                  : isAns         ? '#f0fdf4;border-color:#86efac' : '';
      const prefix = sel ? (isAns ? '&#10003; ' : '&#10007; ') : isAns ? '&#8594; ' : '&#9675; ';
      bodyHtml += `<div class="option-label" style="margin-bottom:.3rem;${bg ? 'background:' + bg : ''}">${prefix}${v}</div>`;
    });

  } else if (q.type === 'fillblank') {
    const userAns = given !== undefined && given !== null && given !== ''
      ? escHtml(String(given))
      : '<em style="color:var(--gray-400)">No answer</em>';
    bodyHtml = `<div style="margin-bottom:.3rem">
      <span style="color:var(--gray-500);font-size:.8rem">Answered:</span>
      <strong style="color:${correct ? 'var(--success)' : 'var(--danger)'}">${userAns}</strong>
    </div>`;
    if (!correct) {
      bodyHtml += `<div><span style="color:var(--gray-500);font-size:.8rem">Correct answer:</span> <strong style="color:var(--success)">${escHtml(q.correctText || '')}</strong></div>`;
    }

  } else if (q.type === 'multi') {
    const givenArr   = Array.isArray(given) ? given : [];
    const correctArr = q.correctIndices || [];
    bodyHtml = (q.options || []).map((opt, i) => {
      const sel   = givenArr.includes(i);
      const isAns = correctArr.includes(i);
      const bg    = sel && isAns  ? '#dcfce7;border-color:#86efac'
                  : sel && !isAns ? '#fee2e2;border-color:#fca5a5'
                  : isAns         ? '#f0fdf4;border-color:#86efac' : '';
      const prefix = sel ? (isAns ? '&#10003; ' : '&#10007; ') : isAns ? '&#8594; ' : '&#9675; ';
      return `<div class="option-label" style="margin-bottom:.3rem;${bg ? 'background:' + bg : ''}">${prefix}${escHtml(opt)}</div>`;
    }).join('');
  }

  return `<div style="margin-bottom:1rem;padding:.875rem;border-radius:8px;${cardStyle}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:.6rem;gap:.5rem">
      <div style="font-size:.875rem;font-weight:600">Q${idx + 1}. ${escHtml(q.text)}</div>
      <span style="color:${iconColor};font-weight:700;flex-shrink:0">${icon}</span>
    </div>
    ${bodyHtml}
  </div>`;
}
