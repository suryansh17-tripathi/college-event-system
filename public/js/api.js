/**
 * Shared API helper for Student and Admin portals.
 * Keeps student and admin JWT tokens isolated in localStorage.
 */
const Api = {
  STUDENT_TOKEN_KEY: 'campus_student_token',
  ADMIN_TOKEN_KEY: 'campus_admin_token',

  getToken(role = 'student') {
    const key = role === 'admin' ? this.ADMIN_TOKEN_KEY : this.STUDENT_TOKEN_KEY;
    return localStorage.getItem(key);
  },

  setToken(token, role = 'student') {
    const key = role === 'admin' ? this.ADMIN_TOKEN_KEY : this.STUDENT_TOKEN_KEY;
    localStorage.setItem(key, token);
  },

  clearToken(role = 'student') {
    const key = role === 'admin' ? this.ADMIN_TOKEN_KEY : this.STUDENT_TOKEN_KEY;
    localStorage.removeItem(key);
  },

  async request(path, { method = 'GET', body, role = 'student' } = {}) {
    const headers = {};
    const token = this.getToken(role);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await res.json()
      : await res.text();

    if (!res.ok) {
      const message =
        typeof data === 'object' && data !== null && data.error
          ? data.error
          : `Request failed (${res.status})`;
      const error = new Error(message);
      error.status = res.status;
      throw error;
    }

    return data;
  },

  async downloadCsv(path, fallbackFilename = 'registrations.csv') {
    const token = this.getToken('admin');
    const res = await fetch(path, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });

    if (!res.ok) {
      let msg = 'Failed to export CSV';
      try {
        const errData = await res.json();
        if (errData.error) msg = errData.error;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(msg);
    }

    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    const filename = match ? match[1] : fallbackFilename;

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEventDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function formatTime12h(timeStr) {
  if (!timeStr || !timeStr.includes(':')) return timeStr || '';
  const [hStr, mStr] = timeStr.split(':');
  let h = Number.parseInt(hStr, 10);
  if (Number.isNaN(h)) return timeStr;
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${mStr} ${suffix}`;
}

function getCategoryBadgeClass(category) {
  const key = (category || '').toLowerCase();
  if (key === 'technical') return 'badge-technical';
  if (key === 'workshop') return 'badge-workshop';
  if (key === 'cultural') return 'badge-cultural';
  if (key === 'sports') return 'badge-sports';
  if (key === 'seminar') return 'badge-seminar';
  return 'badge-default';
}

function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3600);
}
