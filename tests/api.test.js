const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../server');
const { closeDb } = require('../src/db/database');

let server;
let baseUrl;

test.before(async () => {
  const app = createApp({ dbPath: ':memory:' });
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, data };
}

test('Seeded data provides 4 sample events with remaining seats, search, and category filter', async () => {
  const res = await api('/api/events');
  assert.equal(res.status, 200);
  assert.equal(res.data.events.length, 4);

  const hackathon = res.data.events.find((e) => e.title.includes('AI & Robotics'));
  assert.ok(hackathon);
  assert.equal(hackathon.total_seats, 60);
  assert.equal(hackathon.registered_count, 2);
  assert.equal(hackathon.remaining_seats, 58);

  const techOnly = await api('/api/events?category=Technical');
  assert.equal(techOnly.status, 200);
  assert.equal(techOnly.data.events.length, 1);
  assert.equal(techOnly.data.events[0].category, 'Technical');

  const searchRes = await api('/api/events?search=Badminton');
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.events.length, 1);
  assert.equal(searchRes.data.events[0].category, 'Sports');
});

test('Student signup, duplicate checks, and demo student login work', async () => {
  const signup = await api('/api/auth/student/signup', {
    method: 'POST',
    body: {
      roll_no: 'ME2024055',
      name: 'Rohan Verma',
      email: 'rohan.verma@college.edu',
      department: 'Mechanical Engineering',
      password: 'Password123'
    }
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.roll_no, 'ME2024055');

  // Duplicate roll number rejected
  const dupRoll = await api('/api/auth/student/signup', {
    method: 'POST',
    body: {
      roll_no: 'me2024055',
      name: 'Someone Else',
      email: 'other@college.edu',
      department: 'Civil Engineering',
      password: 'Password123'
    }
  });
  assert.equal(dupRoll.status, 409);

  // Demo student login by roll_no
  const demoLogin = await api('/api/auth/student/login', {
    method: 'POST',
    body: { identifier: 'CS2024001', password: 'Student@123' }
  });
  assert.equal(demoLogin.status, 200);
  assert.equal(demoLogin.data.user.name, 'Aarav Sharma');
});

test('Admin login, role guard, event CRUD, full-seat & duplicate-registration enforcement, and CSV export', async () => {
  // Student cannot access admin routes
  const studentLogin = await api('/api/auth/student/login', {
    method: 'POST',
    body: { identifier: 'EC2024014', password: 'Student@123' }
  });
  const studentToken = studentLogin.data.token;

  const forbiddenAdmin = await api('/api/admin/events', { token: studentToken });
  assert.equal(forbiddenAdmin.status, 403);

  // Admin logs in
  const adminLogin = await api('/api/auth/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  // Admin creates a 1-seat event to test capacity exhaustion
  const createEvt = await api('/api/admin/events', {
    method: 'POST',
    token: adminToken,
    body: {
      title: 'Exclusive Quantum Computing Lab',
      description: 'Hands-on quantum circuit simulator lab.',
      category: 'Seminar',
      venue: 'Physics Lab 1',
      event_date: '2027-02-10',
      event_time: '11:00',
      total_seats: 1,
      organizer: 'Physics Dept'
    }
  });
  assert.equal(createEvt.status, 201);
  const evtId = createEvt.data.event.id;

  // Student 1 (Priya) registers -> succeeds
  const reg1 = await api(`/api/events/${evtId}/register`, {
    method: 'POST',
    token: studentToken
  });
  assert.equal(reg1.status, 201);
  assert.equal(reg1.data.event.remaining_seats, 0);

  // Duplicate registration by Priya -> 409 Conflict
  const dupReg = await api(`/api/events/${evtId}/register`, {
    method: 'POST',
    token: studentToken
  });
  assert.equal(dupReg.status, 409);

  // Student 2 (Aarav) tries to register when seats are full -> 400
  const aaravLogin = await api('/api/auth/student/login', {
    method: 'POST',
    body: { identifier: 'CS2024001', password: 'Student@123' }
  });
  const regFull = await api(`/api/events/${evtId}/register`, {
    method: 'POST',
    token: aaravLogin.data.token
  });
  assert.equal(regFull.status, 400);

  // Admin views registered students list
  const rosterRes = await api(`/api/admin/events/${evtId}/registrations`, {
    token: adminToken
  });
  assert.equal(rosterRes.status, 200);
  assert.equal(rosterRes.data.registrations.length, 1);
  assert.equal(rosterRes.data.registrations[0].roll_no, 'EC2024014');

  // Admin exports CSV
  const csvRes = await api(`/api/admin/events/${evtId}/registrations/export`, {
    token: adminToken
  });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.headers.get('content-type').includes('text/csv'));
  assert.ok(csvRes.data.includes('S.No,Roll No,Name,Email,Department,Registered At'));
  assert.ok(csvRes.data.includes('EC2024014,Priya Nair'));

  // Admin edits event seats from 1 to 2 -> Aarav can now register
  const editEvt = await api(`/api/admin/events/${evtId}`, {
    method: 'PUT',
    token: adminToken,
    body: {
      title: 'Exclusive Quantum Computing Lab',
      description: 'Hands-on quantum circuit simulator lab.',
      category: 'Seminar',
      venue: 'Physics Lab 1',
      event_date: '2027-02-10',
      event_time: '11:00',
      total_seats: 2,
      organizer: 'Physics Dept'
    }
  });
  assert.equal(editEvt.status, 200);
  assert.equal(editEvt.data.event.remaining_seats, 1);

  const reg2 = await api(`/api/events/${evtId}/register`, {
    method: 'POST',
    token: aaravLogin.data.token
  });
  assert.equal(reg2.status, 201);
  assert.equal(reg2.data.event.remaining_seats, 0);

  // Admin cannot reduce seats below current registered count (2)
  const shrinkErr = await api(`/api/admin/events/${evtId}`, {
    method: 'PUT',
    token: adminToken,
    body: {
      title: 'Exclusive Quantum Computing Lab',
      description: 'Hands-on quantum circuit simulator lab.',
      category: 'Seminar',
      venue: 'Physics Lab 1',
      event_date: '2027-02-10',
      event_time: '11:00',
      total_seats: 1,
      organizer: 'Physics Dept'
    }
  });
  assert.equal(shrinkErr.status, 400);

  // Admin deletes event
  const delRes = await api(`/api/admin/events/${evtId}`, {
    method: 'DELETE',
    token: adminToken
  });
  assert.equal(delRes.status, 200);
});
