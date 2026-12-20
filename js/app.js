let sessionToken = null;
let currentSession = null;
let appState = null;
let activeTab = 'submissions';
let pendingUpload = null;

const el = (id) => document.getElementById(id);
const cid = () => window.CLASSLEDGER_CONFIG.CLASSROOM_ID;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

function showAuthForm(formId) {
  ['facultyLoginForm', 'facultyRegisterForm', 'facultyForgotForm', 'studentLoginForm'].forEach((id) => {
    el(id).classList.toggle('hidden', id !== formId);
  });
  el('authMsg').textContent = '';
}

el('tabFaculty').onclick = () => {
  el('tabFaculty').className = 'btn active-tab';
  el('tabStudent').className = 'btn btn-outline';
  showAuthForm('facultyLoginForm');
};
el('tabStudent').onclick = () => {
  el('tabStudent').className = 'btn active-tab';
  el('tabFaculty').className = 'btn btn-outline';
  showAuthForm('studentLoginForm');
};
el('linkRegister').onclick = (e) => { e.preventDefault(); showAuthForm('facultyRegisterForm'); };
el('linkForgot').onclick = (e) => { e.preventDefault(); showAuthForm('facultyForgotForm'); };
el('backToLoginFromReg').onclick = (e) => { e.preventDefault(); showAuthForm('facultyLoginForm'); };
el('backToLoginFromForgot').onclick = (e) => { e.preventDefault(); showAuthForm('facultyLoginForm'); };

el('facultyLoginForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const res = await Api.call('faculty.login', { facultyId: el('fId').value, password: el('fPass').value });
    await onSignedIn(res.data.token, res.data.session);
  } catch (err) { el('authMsg').textContent = err.message; }
};

el('facultyRegisterForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const res = await Api.call('faculty.register', {
      facultyId: el('regId').value, name: el('regName').value,
      email: el('regEmail').value, password: el('regPass').value
    });
    await onSignedIn(res.data.token, res.data.session);
  } catch (err) { el('authMsg').textContent = err.message; }
};

el('btnSendResetCode').onclick = async () => {
  try {
    const res = await Api.call('faculty.forgotVerify', { email: el('rstEmail').value });
    el('authMsg').style.color = '#166534';
    el('authMsg').textContent = res.message;
  } catch (err) { el('authMsg').style.color = '#991b1b'; el('authMsg').textContent = err.message; }
};

el('facultyForgotForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await Api.call('faculty.resetPassword', {
      email: el('rstEmail').value, code: el('rstCode').value, newPassword: el('rstNewPass').value
    });
    showAuthForm('facultyLoginForm');
    el('authMsg').style.color = '#166534';
    el('authMsg').textContent = 'Password updated. Please sign in.';
  } catch (err) { el('authMsg').style.color = '#991b1b'; el('authMsg').textContent = err.message; }
};

el('studentLoginForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const res = await Api.call('student.login', { classroomId: cid(), email: el('sEmail').value, passcode: el('sPass').value });
    await onSignedIn(res.data.token, res.data.session);
  } catch (err) { el('authMsg').textContent = err.message; }
};

el('btnLogout').onclick = () => {
  sessionToken = null; currentSession = null; appState = null;
  el('workspaceView').classList.add('hidden');
  el('topActions').classList.add('hidden');
  el('authView').classList.remove('hidden');
};

el('btnExportXlsx').onclick = async () => {
  const res = await Api.call('export.xlsx', {}, sessionToken);
  Api.downloadBase64Xlsx(res.base64, res.fileName);
};

document.querySelectorAll('#tabBar button').forEach((btn) => {
  btn.onclick = () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll('#tabBar button').forEach((b) => {
      b.classList.toggle('active-tab', b === btn);
      b.classList.toggle('btn-outline', b !== btn);
    });
    renderActiveTab();
  };
});

el('hiddenPdfInput').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !pendingUpload) return;
  try {
    const dataUrl = await Api.fileToDataUrl(file);
    const action = currentSession.role === 'student' ? 'student.uploadPdf' : 'faculty.uploadPdf';
    await Api.call(action, {
      classroomId: cid(), assessmentId: pendingUpload.assessmentId, studentId: pendingUpload.studentId,
      fileName: file.name, fileBase64: dataUrl, tzOffsetMinutes: new Date().getTimezoneOffset()
    }, sessionToken);
    await loadAndRender();
  } catch (err) { alert(err.message); }
  pendingUpload = null;
};

async function onSignedIn(token, session) {
  sessionToken = token; currentSession = session; activeTab = 'submissions';
  el('authView').classList.add('hidden');
  el('topActions').classList.remove('hidden');
  el('workspaceView').classList.remove('hidden');
  document.querySelectorAll('.faculty-only').forEach((node) => {
    node.classList.toggle('hidden', session.role !== 'faculty');
  });
  el('workspaceHeader').innerHTML = session.role === 'student'
    ? `<h3 style="margin:0;">${esc(session.studentName)} (${esc(session.studentId)}) — Single-Row Access: ${esc(session.email)}</h3>`
    : `<h3 style="margin:0;">Faculty Workspace — ${esc(session.name)} (${esc(session.facultyId)})</h3>`;
  await loadAndRender();
}

async function loadAndRender() {
  const action = currentSession.role === 'student' ? 'student.dashboard' : 'faculty.state';
  const res = await Api.call(action, {}, sessionToken);
  appState = res.data;
  renderActiveTab();
}

function renderActiveTab() {
  if (!appState) return;
  if (activeTab === 'submissions') return renderSubmissions();
  if (activeTab === 'evaluation') return renderEvaluation();
  if (activeTab === 'dashboard') return renderDashboard();
  if (activeTab === 'announcements') return renderAnnouncements();
  if (activeTab === 'roster') return renderRoster();
}

function getRowsList() {
  return currentSession.role === 'student'
    ? [{ studentId: appState.student.studentId, name: appState.student.name }]
    : (appState.roster || []);
}

function findSubmission(assessmentId, studentId) {
  return (appState.submissions || []).find(
    (s) => s[2] === assessmentId && String(s[3]).toUpperCase() === String(studentId).toUpperCase()
  );
}

function renderSubmissions() {
  const rows = getRowsList();
  const asgs = appState.assessments || [];
  const headCols = asgs.map((a) => `<th>${esc(a[3])}<br><span class="muted">Due: ${esc(a[5] || '-')}</span></th>`).join('');
  const body = rows.map((stu) => {
    const cells = asgs.map((a) => {
      const m = findSubmission(a[0], stu.studentId);
      const cls = !m ? 'box-missing' : (m[9] === 'late' ? 'box-late' : 'box-on-time');
      const label = !m ? 'Not Submitted' : (m[9] === 'late' ? `${esc(m[5])} [Late]` : esc(m[5]));
      const openBtn = m ? `<button class="btn btn-outline btn-sm" onclick="openPdf('${esc(m[0])}')">Open</button>` : '';
      return `<td class="${cls}">
        <div>${label}</div>
        <div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap;">
          ${openBtn}
          <button class="btn btn-sm" onclick="triggerPdfUpload('${esc(a[0])}','${esc(stu.studentId)}')">${m ? 'Replace PDF' : 'Attach PDF'}</button>
        </div>
      </td>`;
    }).join('');
    return `<tr><td>${esc(stu.studentId)}</td><td>${esc(stu.name)}</td>${cells}</tr>`;
  }).join('');
  el('sheetContainer').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Roll No.</th><th>Student Name</th>${headCols}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderEvaluation() {
  const rows = getRowsList();
  const asgs = appState.assessments || [];
  const isFac = currentSession.role === 'faculty';
  const trs = [];
  rows.forEach((stu) => {
    asgs.forEach((a) => {
      const m = findSubmission(a[0], stu.studentId);
      const cls = !m ? 'box-missing' : (m[9] === 'late' ? 'box-late' : 'box-on-time');
      const pdfHtml = m ? `<a href="#" onclick="openPdf('${esc(m[0])}');return false;">${esc(m[5])}</a>` : 'Not Submitted';
      const rating = m ? (m[10] || '') : '';
      const ratingCell = isFac
        ? `<select onchange="rateCell('${esc(a[0])}','${esc(stu.studentId)}',this.value)">
             <option value="" ${rating===''?'selected':''}>Pending</option>
             <option value="A" ${rating==='A'?'selected':''}>A (100%)</option>
             <option value="B" ${rating==='B'?'selected':''}>B (75%)</option>
             <option value="C" ${rating==='C'?'selected':''}>C (50%)</option>
             <option value="D" ${rating==='D'?'selected':''}>D (25%)</option>
           </select>`
        : esc(rating || '-');
      trs.push(`<tr>
        <td>${esc(stu.studentId)}</td><td>${esc(stu.name)}</td><td>${esc(a[3])}</td><td>${esc(a[6])}</td>
        <td class="${cls}">${pdfHtml}</td><td>${ratingCell}</td><td>${m && m[11] !== '' ? esc(m[11]) : '-'}</td>
      </tr>`);
    });
  });
  el('sheetContainer').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Roll No.</th><th>Student</th><th>Assessment</th><th>Max</th><th>Attached PDF</th><th>Rating</th><th>Converted</th></tr></thead><tbody>${trs.join('')}</tbody></table></div>`;
}

function renderDashboard() {
  const rows = (appState.dashboard || []).map((r) => `<tr>
    <td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td>
    <td><strong>${esc(r[4])}</strong></td><td>${esc(r[5])}%</td><td>${esc(r[6])}</td><td>${esc(r[7])}%</td><td>${esc(r[8])}</td>
  </tr>`).join('');
  el('sheetContainer').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Roll No.</th><th>Student</th><th>Internal</th><th>External</th><th>Grand Total</th><th>%</th><th>Grade</th><th>Attendance %</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderAnnouncements() {
  const isFac = currentSession.role === 'faculty';
  const studentOpts = (appState.roster || []).map((s) => `<option value="${esc(s.studentId)}">${esc(s.name)} (${esc(s.studentId)})</option>`).join('');
  const formHtml = isFac ? `<form id="annForm" style="margin-bottom:16px;padding:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;">
    <h4 style="margin-top:0;">Post Announcement</h4>
    <div class="grid-2">
      <select id="annPri"><option value="normal">Normal</option><option value="important">Important</option></select>
      <select id="annTarget"><option value="">All Students</option>${studentOpts}</select>
    </div>
    <input id="annTitle" placeholder="Title / Subject" required />
    <textarea id="annBody" rows="3" placeholder="Announcement message..." required></textarea>
    <button class="btn" type="submit">Publish Announcement</button>
  </form>` : '';

  const rows = (appState.announcements || []).slice().reverse().map((a) => `<tr>
    <td>${esc(a[0])}</td>
    <td><span class="badge ${a[1]==='Important'?'badge-imp':'badge-norm'}">${esc(a[1])}</span></td>
    <td>${esc(a[2])}</td><td><strong>${esc(a[3])}</strong><br>${esc(a[4])}</td><td>${esc(a[5])}</td><td class="muted">${esc(a[6])}</td>
  </tr>`).join('');

  el('sheetContainer').innerHTML = `${formHtml}<div class="table-wrap"><table><thead><tr><th>#</th><th>Priority</th><th>Audience</th><th>Announcement</th><th>Posted By</th><th>Date</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No announcements yet.</td></tr>'}</tbody></table></div>`;
  if (isFac) {
    el('annForm').onsubmit = async (e) => {
      e.preventDefault();
      await Api.call('faculty.postAnnouncement', {
        classroomId: cid(), priority: el('annPri').value, targetStudentId: el('annTarget').value,
        title: el('annTitle').value, body: el('annBody').value
      }, sessionToken);
      await loadAndRender();
    };
  }
}

function renderRoster() {
  const rows = (appState.roster || []).map((stu) => {
    const email = (appState.studentEmails || {})[stu.studentId] || '';
    return `<tr>
      <td><input id="roll_${stu.row}" value="${esc(stu.studentId)}" style="margin:0;" /></td>
      <td><input id="name_${stu.row}" value="${esc(stu.name)}" style="margin:0;" /></td>
      <td><button class="btn btn-sm" onclick="saveIdentity(${stu.row})">Sync Roll &amp; Name</button></td>
      <td><input id="email_${esc(stu.studentId)}" value="${esc(email)}" placeholder="student@school.edu" style="margin:0;" /></td>
      <td><input id="pass_${esc(stu.studentId)}" type="password" placeholder="Passcode (min 4)" style="margin:0;" /></td>
      <td><button class="btn btn-outline btn-sm" onclick="saveAccess('${esc(stu.studentId)}')">Save Email/Pass</button></td>
    </tr>`;
  }).join('');
  el('sheetContainer').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Roll No.</th><th>Student Name</th><th>Live Sync</th><th>Assigned Email ID</th><th>Passcode</th><th>Row Access</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

window.triggerPdfUpload = (assessmentId, studentId) => {
  pendingUpload = { assessmentId, studentId };
  el('hiddenPdfInput').click();
};

window.openPdf = async (submissionId) => {
  const res = await Api.call('pdf.getBase64', { submissionId }, sessionToken);
  Api.openBase64Pdf(res.base64);
};

window.rateCell = async (assessmentId, studentId, rating) => {
  await Api.call('faculty.rateSubmission', { classroomId: cid(), assessmentId, studentId, rating }, sessionToken);
  await loadAndRender();
};

window.saveIdentity = async (rowIndex) => {
  await Api.call('faculty.renameStudent', {
    classroomId: cid(), rowIndex, newRollNo: el(`roll_${rowIndex}`).value, newName: el(`name_${rowIndex}`).value
  }, sessionToken);
  await loadAndRender();
};

window.saveAccess = async (studentId) => {
  try {
    await Api.call('faculty.assignStudentAccess', {
      classroomId: cid(), studentId, email: el(`email_${studentId}`).value, passcode: el(`pass_${studentId}`).value
    }, sessionToken);
    alert('Student email access saved!');
    await loadAndRender();
  } catch (err) { alert(err.message); }
};
