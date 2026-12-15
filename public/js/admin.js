(() => {
  const state = {
    admin: null,
    events: [],
    stats: {
      totalEvents: 0,
      totalRegistrations: 0,
      remainingSeats: 0,
      fullEvents: 0
    },
    searchQuery: '',
    rosterEventId: null,
    rosterList: [],
    rosterSearch: ''
  };

  // Views & Nav
  const loginView = document.getElementById('admin-login-view');
  const dashboardView = document.getElementById('admin-dashboard-view');
  const adminNavActions = document.getElementById('admin-nav-actions');

  // Login Elements
  const adminLoginForm = document.getElementById('admin-login-form');
  const adminLoginError = document.getElementById('admin-login-error');

  // Dashboard Elements
  const eventsTbody = document.getElementById('admin-events-tbody');
  const eventSearchInput = document.getElementById('admin-event-search');

  // Event Form Modal
  const eventFormModal = document.getElementById('event-form-modal');
  const eventModalTitle = document.getElementById('event-modal-title');
  const eventFormError = document.getElementById('event-form-error');
  const eventForm = document.getElementById('event-form');

  // Registered Students Modal
  const studentsModal = document.getElementById('students-modal');
  const studentsModalTitle = document.getElementById('students-modal-title');
  const studentsModalSubtitle = document.getElementById('students-modal-subtitle');
  const rosterTbody = document.getElementById('students-roster-tbody');
  const rosterSearchInput = document.getElementById('roster-search');
  const modalExportBtn = document.getElementById('modal-export-csv-btn');

  async function init() {
    await restoreAdminSession();
    bindEvents();
  }

  async function restoreAdminSession() {
    if (!Api.getToken('admin')) {
      showLoginView();
      return;
    }
    try {
      const { user } = await Api.request('/api/auth/me', { role: 'admin' });
      if (user.role === 'admin') {
        state.admin = user;
        showDashboardView();
        await loadAdminEvents();
      } else {
        Api.clearToken('admin');
        showLoginView();
      }
    } catch {
      Api.clearToken('admin');
      showLoginView();
    }
  }

  function showLoginView() {
    state.admin = null;
    loginView.classList.remove('hidden');
    dashboardView.classList.add('hidden');
    adminNavActions.innerHTML = '';
  }

  function showDashboardView() {
    loginView.classList.add('hidden');
    dashboardView.classList.remove('hidden');
    adminNavActions.innerHTML = `
      <div class="user-pill">
        <strong>${escapeHtml(state.admin.name)}</strong>
        <span>@${escapeHtml(state.admin.username)}</span>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" id="admin-logout-btn">Logout</button>
    `;
    document.getElementById('admin-logout-btn').addEventListener('click', handleLogout);
  }

  async function loadAdminEvents() {
    try {
      const data = await Api.request('/api/admin/events', { role: 'admin' });
      state.events = data.events || [];
      state.stats = data.stats || state.stats;
      renderStats();
      renderEventsTable();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderStats() {
    document.getElementById('adm-stat-events').textContent = String(state.stats.totalEvents || 0);
    document.getElementById('adm-stat-regs').textContent = String(state.stats.totalRegistrations || 0);
    document.getElementById('adm-stat-remaining').textContent = String(state.stats.remainingSeats || 0);
    document.getElementById('adm-stat-full').textContent = String(state.stats.fullEvents || 0);
  }

  function renderEventsTable() {
    const q = state.searchQuery.toLowerCase();
    const filtered = q
      ? state.events.filter(
          (evt) =>
            evt.title.toLowerCase().includes(q) ||
            evt.category.toLowerCase().includes(q) ||
            evt.venue.toLowerCase().includes(q) ||
            evt.organizer.toLowerCase().includes(q)
        )
      : state.events;

    if (filtered.length === 0) {
      eventsTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            No events found. Click <strong>+ Add Event</strong> to create one.
          </td>
        </tr>
      `;
      return;
    }

    eventsTbody.innerHTML = filtered
      .map((evt) => {
        const isFull = evt.remaining_seats === 0;
        const seatLabel = isFull
          ? `<span class="badge badge-full">Full (${evt.registered_count}/${evt.total_seats})</span>`
          : `<span class="badge badge-open">${evt.remaining_seats} left (${evt.registered_count}/${evt.total_seats})</span>`;

        return `
          <tr>
            <td>
              <div style="font-weight: 700; color: var(--navy);">${escapeHtml(evt.title)}</div>
              <div style="font-size: 0.78rem; color: var(--text-light);">${escapeHtml(evt.organizer)}</div>
            </td>
            <td><span class="badge ${getCategoryBadgeClass(evt.category)}">${escapeHtml(evt.category)}</span></td>
            <td>
              <div>${escapeHtml(formatEventDate(evt.event_date))}</div>
              <div style="font-size: 0.78rem; color: var(--text-light);">${escapeHtml(formatTime12h(evt.event_time))}</div>
            </td>
            <td>${escapeHtml(evt.venue)}</td>
            <td>${seatLabel}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm btn-view-students" data-id="${evt.id}">
                  Students (${evt.registered_count})
                </button>
                <button type="button" class="btn btn-secondary btn-sm btn-export-csv" data-id="${evt.id}">
                  CSV
                </button>
                <button type="button" class="btn btn-secondary btn-sm btn-edit-event" data-id="${evt.id}">
                  Edit
                </button>
                <button type="button" class="btn btn-danger-outline btn-sm btn-delete-event" data-id="${evt.id}">
                  Delete
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function openEventModal(eventToEdit = null) {
    eventFormError.classList.add('hidden');
    eventForm.reset();

    if (eventToEdit) {
      eventModalTitle.textContent = 'Edit Event';
      document.getElementById('evt-id').value = String(eventToEdit.id);
      document.getElementById('evt-title').value = eventToEdit.title;
      document.getElementById('evt-category').value = eventToEdit.category;
      document.getElementById('evt-seats').value = String(eventToEdit.total_seats);
      document.getElementById('evt-date').value = eventToEdit.event_date;
      document.getElementById('evt-time').value = eventToEdit.event_time;
      document.getElementById('evt-venue').value = eventToEdit.venue;
      document.getElementById('evt-organizer').value = eventToEdit.organizer;
      document.getElementById('evt-description').value = eventToEdit.description;
    } else {
      eventModalTitle.textContent = 'Add New Event';
      document.getElementById('evt-id').value = '';
      document.getElementById('evt-organizer').value = 'Student Council';
    }

    eventFormModal.classList.remove('hidden');
  }

  function closeEventModal() {
    eventFormModal.classList.add('hidden');
  }

  async function openStudentsModal(eventId) {
    state.rosterEventId = eventId;
    state.rosterSearch = '';
    rosterSearchInput.value = '';
    rosterTbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 1.5rem;">Loading registered students...</td></tr>';
    studentsModal.classList.remove('hidden');

    try {
      const data = await Api.request(`/api/admin/events/${eventId}/registrations`, { role: 'admin' });
      state.rosterList = data.registrations || [];
      studentsModalTitle.textContent = `Registered Students — ${data.event.title}`;
      studentsModalSubtitle.textContent = `${formatEventDate(data.event.event_date)} • ${data.event.registered_count} of ${data.event.total_seats} seats filled`;
      renderRosterTable();
    } catch (err) {
      showToast(err.message, 'error');
      studentsModal.classList.add('hidden');
    }
  }

  function renderRosterTable() {
    const q = state.rosterSearch.toLowerCase();
    const filtered = q
      ? state.rosterList.filter(
          (row) =>
            row.roll_no.toLowerCase().includes(q) ||
            row.name.toLowerCase().includes(q) ||
            row.email.toLowerCase().includes(q) ||
            row.department.toLowerCase().includes(q)
        )
      : state.rosterList;

    if (filtered.length === 0) {
      rosterTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            ${state.rosterList.length === 0 ? 'No students have registered for this event yet.' : 'No students match your search.'}
          </td>
        </tr>
      `;
      return;
    }

    rosterTbody.innerHTML = filtered
      .map(
        (row, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(row.roll_no)}</strong></td>
          <td>${escapeHtml(row.name)}</td>
          <td>${escapeHtml(row.email)}</td>
          <td>${escapeHtml(row.department)}</td>
          <td style="font-size: 0.82rem; color: var(--text-light);">${escapeHtml(row.registered_at)}</td>
        </tr>
      `
      )
      .join('');
  }

  async function exportEventCsv(eventId) {
    try {
      await Api.downloadCsv(`/api/admin/events/${eventId}/registrations/export`, `event-${eventId}-registrations.csv`);
      showToast('CSV exported successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function deleteEvent(eventId) {
    const target = state.events.find((e) => e.id === eventId);
    const label = target ? `"${target.title}"` : 'this event';
    if (!window.confirm(`Delete ${label}? All associated student registrations will also be removed.`)) {
      return;
    }

    try {
      const data = await Api.request(`/api/admin/events/${eventId}`, {
        method: 'DELETE',
        role: 'admin'
      });
      showToast(data.message, 'success');
      await loadAdminEvents();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function handleLogout() {
    Api.clearToken('admin');
    showLoginView();
    showToast('Signed out of Admin Portal.');
  }

  function bindEvents() {
    document.getElementById('fill-demo-admin').addEventListener('click', () => {
      document.getElementById('admin-username').value = 'admin';
      document.getElementById('admin-password').value = 'Admin@123';
    });

    adminLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      adminLoginError.classList.add('hidden');
      const username = document.getElementById('admin-username').value.trim();
      const password = document.getElementById('admin-password').value;

      const btn = document.getElementById('admin-login-btn');
      btn.disabled = true;

      try {
        const data = await Api.request('/api/auth/admin/login', {
          method: 'POST',
          body: { username, password },
          role: 'admin'
        });
        Api.setToken(data.token, 'admin');
        state.admin = data.user;
        adminLoginForm.reset();
        showDashboardView();
        await loadAdminEvents();
        showToast('Signed in as administrator.', 'success');
      } catch (err) {
        adminLoginError.textContent = err.message;
        adminLoginError.classList.remove('hidden');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('open-add-event-btn').addEventListener('click', () => openEventModal());
    document.getElementById('toolbar-add-event-btn').addEventListener('click', () => openEventModal());
    document.getElementById('close-event-modal').addEventListener('click', closeEventModal);
    document.getElementById('cancel-event-modal').addEventListener('click', closeEventModal);
    eventFormModal.addEventListener('click', (e) => {
      if (e.target === eventFormModal) closeEventModal();
    });

    eventForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      eventFormError.classList.add('hidden');

      const eventId = document.getElementById('evt-id').value;
      const payload = {
        title: document.getElementById('evt-title').value.trim(),
        category: document.getElementById('evt-category').value,
        total_seats: Number.parseInt(document.getElementById('evt-seats').value, 10),
        event_date: document.getElementById('evt-date').value,
        event_time: document.getElementById('evt-time').value,
        venue: document.getElementById('evt-venue').value.trim(),
        organizer: document.getElementById('evt-organizer').value.trim(),
        description: document.getElementById('evt-description').value.trim()
      };

      const saveBtn = document.getElementById('save-event-btn');
      saveBtn.disabled = true;

      try {
        const isEdit = Boolean(eventId);
        const path = isEdit ? `/api/admin/events/${eventId}` : '/api/admin/events';
        const method = isEdit ? 'PUT' : 'POST';
        const data = await Api.request(path, { method, body: payload, role: 'admin' });
        closeEventModal();
        showToast(data.message, 'success');
        await loadAdminEvents();
      } catch (err) {
        eventFormError.textContent = err.message;
        eventFormError.classList.remove('hidden');
      } finally {
        saveBtn.disabled = false;
      }
    });

    eventSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim();
      renderEventsTable();
    });

    eventsTbody.addEventListener('click', (e) => {
      const studentsBtn = e.target.closest('.btn-view-students');
      if (studentsBtn) {
        openStudentsModal(Number(studentsBtn.dataset.id));
        return;
      }
      const csvBtn = e.target.closest('.btn-export-csv');
      if (csvBtn) {
        exportEventCsv(Number(csvBtn.dataset.id));
        return;
      }
      const editBtn = e.target.closest('.btn-edit-event');
      if (editBtn) {
        const target = state.events.find((evt) => evt.id === Number(editBtn.dataset.id));
        if (target) openEventModal(target);
        return;
      }
      const delBtn = e.target.closest('.btn-delete-event');
      if (delBtn) {
        deleteEvent(Number(delBtn.dataset.id));
      }
    });

    document.getElementById('close-students-modal').addEventListener('click', () => {
      studentsModal.classList.add('hidden');
    });
    studentsModal.addEventListener('click', (e) => {
      if (e.target === studentsModal) studentsModal.classList.add('hidden');
    });
    rosterSearchInput.addEventListener('input', (e) => {
      state.rosterSearch = e.target.value.trim();
      renderRosterTable();
    });
    modalExportBtn.addEventListener('click', () => {
      if (state.rosterEventId) {
        exportEventCsv(state.rosterEventId);
      }
    });
  }

  init();
})();
