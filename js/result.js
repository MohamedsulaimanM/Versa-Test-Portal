document.addEventListener('DOMContentLoaded', async () => {
  const subId = param('id');
  if (!subId) { location.href = 'test.html'; return; }

  const cached = JSON.parse(sessionStorage.getItem('_tp_last_sub') || 'null');
  const sub  = (cached && cached.id === subId) ? cached : await DB.getSub(subId);
  const test = sub ? await DB.getTest(sub.testId) : null;

  if (!sub || !test) {
    document.body.innerHTML = `
      <div class="empty-state" style="margin-top:5rem">
        <h3>Result not found</h3>
        <p>This result may have been cleared from storage.</p>
        <a href="test.html" class="btn btn-primary" style="margin-top:1rem">Back to Tests</a>
      </div>`;
    return;
  }

  // Ensure submission is saved to Firestore (in case fire-and-forget from test.js is still pending)
  if (cached && cached.id === subId) DB.addSub(cached).catch(() => {});

  qs('#metaTestTitle').textContent = test.title;
  qs('#metaName').textContent      = sub.name;
  qs('#metaTime').textContent      = fmtDuration(sub.timeTaken);
  qs('#metaDate').textContent      = fmtDate(sub.submittedAt);

  // Show hint if the tab cannot be closed programmatically
  setTimeout(() => {
    if (!window.closed) qs('#closeHint').style.display = '';
  }, 500);

  // ── Survey ──
  if (test.surveyEnabled && test.surveyId) {
    try {
      const survey = await DB.getSurvey(test.surveyId);
      if (survey && survey.questions && survey.questions.length) {
        const existing = await DB.getSurveyResponseBySubId(subId);
        if (!existing) {
          renderSurveyQuestions(survey.questions);
          qs('#surveySection').style.display = '';
          qs('#surveySubmitBtn').onclick = () => submitSurvey(sub, test, survey.questions);
        }
      }
    } catch (_) {}
  }
});

function renderSurveyQuestions(questions) {
  const container = qs('#surveyQuestions');
  container.innerHTML = questions.map((q, i) => {
    const num = `<div style="font-size:.8rem;font-weight:600;color:var(--primary);margin-bottom:.3rem">Q${i + 1}</div>`;
    const label = `<div style="font-size:.9rem;font-weight:600;color:var(--gray-800);margin-bottom:.6rem">${escHtml(q.text)}</div>`;

    let input = '';
    if (q.type === 'text') {
      input = `<textarea class="form-control" id="sq_${q.id}" rows="2" placeholder="Your answer…" style="resize:vertical"></textarea>`;

    } else if (q.type === 'rating') {
      const stars = [1,2,3,4,5].map(v =>
        `<button type="button" class="sq-star" data-sq="${q.id}" data-val="${v}"
          onclick="surveyStarClick('${q.id}',${v})"
          style="background:none;border:none;cursor:pointer;font-size:1.6rem;color:var(--gray-200);padding:0 2px;transition:color .15s">★</button>`
      ).join('');
      input = `<div id="sq_${q.id}" style="display:flex;gap:2px">${stars}</div>`;

    } else if (q.type === 'yesno') {
      input = `<div style="display:flex;gap:.5rem">
        <button type="button" class="btn btn-secondary btn-sm sq-yn" data-sq="${q.id}" data-val="Yes"
          onclick="surveyYNClick('${q.id}','Yes')">Yes</button>
        <button type="button" class="btn btn-secondary btn-sm sq-yn" data-sq="${q.id}" data-val="No"
          onclick="surveyYNClick('${q.id}','No')">No</button>
      </div>`;

    } else if (q.type === 'choice') {
      const opts = (q.options || []).map(o =>
        `<label style="display:flex;align-items:center;gap:.5rem;margin-bottom:.35rem;cursor:pointer;font-size:.875rem">
          <input type="radio" name="sq_${q.id}" value="${escHtml(o)}" style="accent-color:var(--primary)">
          ${escHtml(o)}
        </label>`
      ).join('');
      input = `<div>${opts}</div>`;
    }

    return `<div style="margin-bottom:1.25rem;padding-bottom:1.25rem;border-bottom:1px solid var(--gray-100)">
      ${num}${label}${input}
    </div>`;
  }).join('');
}

function surveyStarClick(qId, val) {
  document.querySelectorAll(`.sq-star[data-sq="${qId}"]`).forEach(btn => {
    btn.style.color = parseInt(btn.dataset.val) <= val ? '#f59e0b' : 'var(--gray-200)';
  });
  const container = qs(`#sq_${qId}`);
  container.dataset.selected = val;
}

function surveyYNClick(qId, val) {
  document.querySelectorAll(`.sq-yn[data-sq="${qId}"]`).forEach(btn => {
    btn.classList.toggle('btn-primary', btn.dataset.val === val);
    btn.classList.toggle('btn-secondary', btn.dataset.val !== val);
  });
  const first = document.querySelector(`.sq-yn[data-sq="${qId}"]`);
  if (first) first.closest('div').dataset.selected = val;
}

async function submitSurvey(sub, test, questions) {
  const answers = [];
  let allAnswered = true;

  for (const q of questions) {
    let value = '';
    if (q.type === 'text') {
      value = (qs(`#sq_${q.id}`) || {}).value || '';
    } else if (q.type === 'rating') {
      value = qs(`#sq_${q.id}`).dataset.selected || '';
    } else if (q.type === 'yesno') {
      const ynBtns = document.querySelector(`.sq-yn[data-sq="${q.id}"]`);
      value = ynBtns ? (ynBtns.closest('div').dataset.selected || '') : '';
    } else if (q.type === 'choice') {
      const checked = document.querySelector(`input[name="sq_${q.id}"]:checked`);
      value = checked ? checked.value : '';
    }
    if (!value) { allAnswered = false; break; }
    answers.push({ questionId: q.id, value });
  }

  if (!allAnswered) {
    alert('Please answer all questions before submitting.');
    return;
  }

  const btn = qs('#surveySubmitBtn');
  btn.disabled = true;
  btn.textContent = 'Submitting…';

  try {
    await DB.addSurveyResponse({
      id: uid(),
      submissionId: sub.id,
      testId: test.id,
      surveyId: test.surveyId || '',
      examinerId: test.examinerId || '',
      name: sub.name || '',
      email: sub.email || '',
      answers,
      submittedAt: new Date().toISOString()
    });
    qs('#surveySection').innerHTML = `
      <div class="card">
        <div class="card-body" style="padding:2rem;text-align:center">
          <div style="font-size:2rem;margin-bottom:.75rem">🙏</div>
          <h3 style="font-size:1rem;font-weight:700;margin-bottom:.25rem">Thank you for your feedback!</h3>
          <p style="color:var(--gray-500);font-size:.875rem">Your response has been recorded.</p>
        </div>
      </div>`;
  } catch (e) {
    btn.disabled = false;
    btn.textContent = 'Submit Feedback';
    alert('Failed to submit. Please try again.');
  }
}
