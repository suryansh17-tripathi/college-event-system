(() => {
  const state = {
    user: null,
    events: [],
    myRegistrations: [],
    categories: ['Technical', 'Workshop', 'Cultural', 'Sports', 'Seminar'],
    activeView: 'upcoming',
    selectedCategory: 'All',
    searchQuery: '',
    pendingEventId: null
  };

  // DOM References
  const navAuthArea = document.getElementById('nav-auth-area');
  const eventsGrid = document.getElementById('events-grid');
  const myRegGrid = document.getElementById('my-registrations-grid');
  const categoryPillsEl = document.getElementById('category-pills');
  const searchInput = document.getElementById('event-search');
  const resultsCountEl = document.getElementById('results-count');
  const statUpcomingEl = document.getElementById('stat-upcoming-count');
  const statSeatsEl = document.getElementById('stat-seats-left');

  const viewUpcoming = document.getElementById('view-upcoming');
  const viewMyReg = document.getElementById('view-my-registrations');
  const navTabs = document.querySelectorAll('.nav-tab[data-view]');

  // Auth Modal DOM
  const authModal = document.getElementById('auth-modal');
  const closeAuthBtn = document.getElementById('close-auth-modal');
  const authErrorEl = document.getElementById('auth-error');
  const authTabBtns = document.querySelectorAll('.modal-tab[data-auth-tab]');
  const loginForm = document.getElementById('student-login-form');
  const signupForm = document.getElementById('student-signup-form');

  let searchTimer = null;

  async function init() {
    await restoreSession();
    await loadEvents();
    bindEvents();
  }

  async function restoreSession() {
    if (!Api.getToken('student')) {
      state.user = null;
      renderAuthHeader();
      return;
    }
    try {
      const { user } = await Api.request('/api/auth/me', { role: 'student' });
      if (user.role === 'student') {
        state.user = user;
      } else {
        Api.clearToken('student');
        state.user = null;
      }
    } catch {
      Api.clearToken('student');
      state.user = null;
    }
    renderAuthHeader();
  }

  function renderAuthHeader() {
    if (state.user) {
      navAuthArea.innerHTML = `
        <div class="user-pill">
          <strong>${escapeHtml(state.user.name)}</strong>
          <span>${escapeHtml(state.user.roll_no)} &middot; ${escapeHtml(state.user.department)}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">Logout</button>
      `;
      document.getElementById('logout-btn').addEventListener('click', handleLogout);
    } else {
      navAuthArea.innerHTML = `
        <button type="button" class="btn btn-secondary btn-sm" id="open-login-btn">Student Login</button>
        <button type="button" class="btn btn-primary btn-sm" id="open-signup-btn">Sign Up</button>
      `;
      document.getElementById('open-login-btn').addEventListener('click', () => openAuthModal('login'));
      document.getElementById('open-signup-btn').addEventListener('click', () => openAuthModal('signup'));
    }
  }

  async function loadEvents() {
    const params = new URLSearchParams();
    if (state.searchQuery) params.set('search', state.searchQuery);
    if (state.selectedCategory && state.selectedCategory !== 'All') {
      params.set('category', state.selectedCategory);
    }

    const queryString = params.toString();
    const url = queryString ? `/api/events?${queryString}` : '/api/events';

    try {
      const data = await Api.request(url, { role: 'student' });
      state.events = data.events || [];
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        const merged = new Set(['All', ...data.categories]);
        state.categories = Array.from(merged);
      } else {
        state.categories = ['All', 'Technical', 'Workshop', 'Cultural', 'Sports', 'Seminar'];
      }
      renderCategoryPills();
      renderEvents();
      updateHeroStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function loadMyRegistrations() {
    if (!state.user) {
      myRegGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>Sign in to see your registrations</h3>
          <p>Log in with your college student account to view registered events.</p>
          <button type="button" class="btn btn-primary" id="prompt-login-my-reg">Student Login</button>
        </div>
      `;
      document.getElementById('prompt-login-my-reg').addEventListener('click', () => openAuthModal('login'));
      return;
    }

    try {
      const data = await Api.request('/api/events/my/registrations', { role: 'student' });
      state.myRegistrations = data.registrations || [];
      renderMyRegistrations();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function updateHeroStats() {
    statUpcomingEl.textContent = String(state.events.length);
    const totalRemaining = state.events.reduce((sum, e) => sum + Number(e.remaining_seats || 0), 0);
    statSeatsEl.textContent = String(totalRemaining);
  }

  function renderCategoryPills() {
    categoryPillsEl.innerHTML = state.categories
      .map((cat) => {
        const isActive = cat.toLowerCase() === state.selectedCategory.toLowerCase();
        return `<button type="button" class="pill ${isActive ? 'active' : ''}" data-category="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`;
      })
      .join('');
  }

  function buildEventCard(evt, { showRegisteredAt = false } = {}) {
    const remaining = Number(evt.remaining_seats);
    const total = Number(evt.total_seats);
    const registered = Number(evt.registered_count);
    const pct = total > 0 ? Math.min(100, Math.round((registered / total) * 100)) : 100;
    const isFull = remaining <= 0;
    const isLow = !isFull && remaining <= Math.max(5, Math.floor(total * 0.2));

    let seatBadgeClass = 'badge-open';
    let seatBadgeText = `${remaining} seats left`;
    if (isFull) {
      seatBadgeClass = 'badge-full';
      seatBadgeText = 'Seats Full';
    } else if (isLow) {
      seatBadgeClass = 'badge-low';
      seatBadgeText = `Only ${remaining} left`;
    }

    const progressClass = isFull ? 'full' : isLow ? 'low' : '';

    let actionHtml = '';
    if (evt.is_registered) {
      actionHtml = `
        <button type="button" class="btn btn-success" style="flex: 1;" disabled>Registered &#10003;</button>
        <button type="button" class="btn btn-danger-outline btn-cancel-reg" data-event-id="${evt.id}">Cancel</button>
      `;
    } else if (isFull) {
      actionHtml = `
        <button type="button" class="btn btn-secondary btn-block" disabled>Event Full (0 Seats Left)</button>
      `;
    } else {
      actionHtml = `
        <button type="button" class="btn btn-primary btn-block btn-register" data-event-id="${evt.id}">
          Register Now
        </button>
      `;
    }

    return `
      <article class="event-card" data-event-card-id="${evt.id}">
        <div>
          <div class="card-header">
            <span class="badge ${getCategoryBadgeClass(evt.category)}">${escapeHtml(evt.category)}</span>
            <span class="badge ${seatBadgeClass}">${escapeHtml(seatBadgeText)}</span>
          </div>
          <h3 class="event-title">${escapeHtml(evt.title)}</h3>
          <p class="event-desc">${escapeHtml(evt.description)}</p>
          <div class="event-meta">
            <div class="meta-row">
              <span class="meta-label">Date</span>
              <span>${escapeHtml(formatEventDate(evt.event_date))} at ${escapeHtml(formatTime12h(evt.event_time))}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">Venue</span>
              <span>${escapeHtml(evt.venue)}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">Organizer</span>
              <span>${escapeHtml(evt.organizer)}</span>
            </div>
            ${
              showRegisteredAt && evt.registered_at
                ? `<div class="meta-row"><span class="meta-label">Booked</span><span>${escapeHtml(evt.registered_at)}</span></div>`
                : ''
            }
          </div>
        </div>

        <div class="seat-section">
          <div class="seat-row">
            <span>Remaining Seats: <strong>${remaining}</strong> / ${total}</span>
            <span style="color: var(--text-light);">${registered} registered</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${progressClass}" style="width: ${pct}%;"></div>
          </div>
          <div class="card-actions" style="margin-top: 0.45rem;">
            ${actionHtml}
          </div>
        </div>
      </article>
    `;
  }

  function renderEvents() {
    resultsCountEl.textContent = `${state.events.length} event${state.events.length === 1 ? '' : 's'} found`;

    if (state.events.length === 0) {
      eventsGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No matching upcoming events</h3>
          <p>Try clearing your search keyword or switching to another category filter.</p>
        </div>
      `;
      return;
    }

    eventsGrid.innerHTML = state.events.map((evt) => buildEventCard(evt)).join('');
  }

  function renderMyRegistrations() {
    if (state.myRegistrations.length === 0) {
      myRegGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No event registrations yet</h3>
          <p>Explore the Upcoming Events dashboard and reserve your spot before seats fill up.</p>
        </div>
      `;
      return;
    }

    myRegGrid.innerHTML = state.myRegistrations
      .map((evt) => buildEventCard(evt, { showRegisteredAt: true }))
      .join('');
  }

  function switchView(viewName) {
    state.activeView = viewName;
    navTabs.forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === viewName);
    });

    if (viewName === 'my-registrations') {
      viewUpcoming.classList.add('hidden');
      viewMyReg.classList.remove('hidden');
      loadMyRegistrations();
    } else {
      viewMyReg.classList.add('hidden');
      viewUpcoming.classList.remove('hidden');
      loadEvents();
    }
  }

  function openAuthModal(tab = 'login') {
    authErrorEl.classList.add('hidden');
    authErrorEl.textContent = '';
    setAuthTab(tab);
    authModal.classList.remove('hidden');
  }

  function closeAuthModal() {
    authModal.classList.add('hidden');
    state.pendingEventId = null;
  }

  function setAuthTab(tab) {
    authTabBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.authTab === tab);
    });
    authErrorEl.classList.add('hidden');
    if (tab === 'signup') {
      loginForm.classList.add('hidden');
      signupForm.classList.remove('hidden');
    } else {
      signupForm.classList.add('hidden');
      loginForm.classList.remove('hidden');
    }
  }

  function showAuthError(message) {
    authErrorEl.textContent = message;
    authErrorEl.classList.remove('hidden');
  }

  async function registerForEvent(eventId) {
    if (!state.user) {
      state.pendingEventId = eventId;
      openAuthModal('login');
      showToast('Please log in as a student to register for this event.');
      return;
    }

    try {
      const data = await Api.request(`/api/events/${eventId}/register`, {
        method: 'POST',
        role: 'student'
      });
      showToast(data.message, 'success');
      await loadEvents();
      if (state.activeView === 'my-registrations') {
        await loadMyRegistrations();
      }
    } catch (err) {
      showToast(err.message, 'error');
      await loadEvents();
    }
  }

  async function cancelRegistration(eventId) {
    try {
      const data = await Api.request(`/api/events/${eventId}/register`, {
        method: 'DELETE',
        role: 'student'
      });
      showToast(data.message, 'success');
      await loadEvents();
      if (state.activeView === 'my-registrations') {
        await loadMyRegistrations();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function handleLogout() {
    Api.clearToken('student');
    state.user = null;
    state.myRegistrations = [];
    renderAuthHeader();
    showToast('Logged out successfully.');
    if (state.activeView === 'my-registrations') {
      loadMyRegistrations();
    } else {
      loadEvents();
    }
  }

  function bindEvents() {
    navTabs.forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view));
    });

    document.getElementById('back-to-events-btn').addEventListener('click', () => {
      switchView('upcoming');
    });

    categoryPillsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill[data-category]');
      if (!btn) return;
      state.selectedCategory = btn.dataset.category;
      loadEvents();
    });

    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        loadEvents();
      }, 180);
    });

    document.addEventListener('click', (e) => {
      const regBtn = e.target.closest('.btn-register');
      if (regBtn) {
        registerForEvent(Number(regBtn.dataset.eventId));
        return;
      }
      const cancelBtn = e.target.closest('.btn-cancel-reg');
      if (cancelBtn) {
        cancelRegistration(Number(cancelBtn.dataset.eventId));
      }
    });

    closeAuthBtn.addEventListener('click', closeAuthModal);
    authModal.addEventListener('click', (e) => {
      if (e.target === authModal) closeAuthModal();
    });

    authTabBtns.forEach((btn) => {
      btn.addEventListener('click', () => setAuthTab(btn.dataset.authTab));
    });

    document.querySelectorAll('.demo-fill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('login-identifier').value = btn.dataset.id;
        document.getElementById('login-password').value = btn.dataset.pw;
      });
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      authErrorEl.classList.add('hidden');
      const identifier = document.getElementById('login-identifier').value.trim();
      const password = document.getElementById('login-password').value;

      const submitBtn = document.getElementById('login-submit-btn');
      submitBtn.disabled = true;

      try {
        const data = await Api.request('/api/auth/student/login', {
          method: 'POST',
          body: { identifier, password },
          role: 'student'
        });
        Api.setToken(data.token, 'student');
        state.user = data.user;
        renderAuthHeader();
        const pendingId = state.pendingEventId;
        closeAuthModal();
        loginForm.reset();
        showToast(`Welcome back, ${data.user.name}!`, 'success');

        if (pendingId) {
          await registerForEvent(pendingId);
        } else if (state.activeView === 'my-registrations') {
          await loadMyRegistrations();
        } else {
          await loadEvents();
        }
      } catch (err) {
        showAuthError(err.message);
      } finally {
        submitBtn.disabled = false;
      }
    });

    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      authErrorEl.classList.add('hidden');

      const payload = {
        roll_no: document.getElementById('signup-roll').value.trim(),
        department: document.getElementById('signup-dept').value,
        name: document.getElementById('signup-name').value.trim(),
        email: document.getElementById('signup-email').value.trim(),
        password: document.getElementById('signup-password').value
      };

      const submitBtn = document.getElementById('signup-submit-btn');
      submitBtn.disabled = true;

      try {
        const data = await Api.request('/api/auth/student/signup', {
          method: 'POST',
          body: payload,
          role: 'student'
        });
        Api.setToken(data.token, 'student');
        state.user = data.user;
        renderAuthHeader();
        const pendingId = state.pendingEventId;
        closeAuthModal();
        signupForm.reset();
        showToast('Account created and logged in!', 'success');

        if (pendingId) {
          await registerForEvent(pendingId);
        } else {
          await loadEvents();
        }
      } catch (err) {
        showAuthError(err.message);
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  init();
})();
