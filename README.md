# CampusPulse — College Event Management System

## Submitted By

- **Name:** Suryansh Tripathi
- **Roll Number:** 25261102362
- **College:** PSIT College of Higher Education

A full-stack College Event Management System built with **Node.js**, **Express**, **SQLite** (`node:sqlite`), and **HTML/CSS/JavaScript**.

## Core Features

1. **Student Login & Signup** — Register with Roll No, Name, Email, Department, and Password; log in with Email or Roll No.
2. **Upcoming Events Dashboard** — Live search by title/venue/organizer, category filter pills, and real-time remaining seat indicators.
3. **Event Registration** — Atomic transaction-backed registration that prevents duplicate bookings and blocks registration once seats are full, plus cancellation support.
4. **Event Management Admin Panel** — Dedicated Admin Portal (`/admin.html`) with separate admin authentication and full Add / Edit / Delete event management.
5. **Registered Students List & CSV Export** — View registered students per event in a searchable roster and export the list as an RFC 4180 CSV file.

## Project Structure

```
college-event-system/
├── package.json
├── server.js
├── src/
│   ├── db/
│   │   └── database.js        # SQLite schema initialization & seed data
│   ├── middleware/
│   │   └── auth.js            # JWT auth & role guards (student / admin)
│   └── routes/
│       ├── auth.js            # Student signup/login, admin login, /me
│       ├── events.js          # Event listing, filtering, registration
│       └── admin.js           # Admin CRUD, student rosters, CSV export
├── public/
│   ├── index.html             # Student portal & upcoming events dashboard
│   ├── admin.html             # Separate admin login & management dashboard
│   ├── css/
│   │   └── styles.css
│   └── js/
│       ├── api.js
│       ├── app.js
│       └── admin.js
└── tests/
    └── api.test.js            # Integration test suite (node:test)
```

## Quick Start

> Requires Node.js v22.5+ (tested on Node v24.20.0).

```bash
npm install
npm start
```

Open:
- **Student Portal:** http://localhost:3000
- **Admin Portal:** http://localhost:3000/admin.html

## Seeded Demo Accounts

| Role | Identifier | Password |
| --- | --- | --- |
| **Admin** | `admin` (or `admin@college.edu`) | `Admin@123` |
| **Student 1** | `CS2024001` (or `aarav.sharma@college.edu`) | `Student@123` |
| **Student 2** | `EC2024014` (or `priya.nair@college.edu`) | `Student@123` |

## Run Tests

```bash
npm test
```
