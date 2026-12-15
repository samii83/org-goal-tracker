# Organization Goal Tracker

A full-stack goal management app with employee goal tracking, manager approvals, and administrator controls.

## Stack

- React and Vite frontend
- Node.js and Express REST API
- MySQL relational database
- Docker Compose deployment

## Features

- Employee registration and JWT-based sign-in
- Role-based access for employees, managers, and administrators
- Goal creation, editing, progress updates, submission, and deletion
- Manager approvals for direct reports, with approval/rejection comments
- Audit history for each goal submission and review
- Server-side request validation and password hashing
- Admin controls for assigning roles and managers

## Run with Docker

1. Add the values from `.env.example` to `.env` (or copy it if you do not already have a local `.env`) and set a unique `JWT_SECRET` and database passwords. Preserve any existing local settings.
2. Start the stack:

   ```sh
   docker compose up --build
   ```

3. Open `http://localhost:8080`.
4. Create an administrator from another terminal:

   ```sh
   docker compose exec api npm run create-admin -- "Organization Admin" admin@example.com "a-long-unique-password"
   ```

   The password must be at least 12 characters. Register normal accounts through the app; an administrator can promote accounts to manager and assign direct reports.

MySQL initializes the schema on the first start. To apply a changed schema to an existing local database, recreate the local database volume after backing up any data you need.

## Run locally

Start a MySQL 8 instance and apply `backend/sql/schema.sql`, then create `backend/.env` (or set these variables in your shell) with:

```env
PORT=4000
JWT_SECRET=replace-with-a-long-random-secret
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=organization_goals
DB_USER=goals_app
DB_PASSWORD=change-me
```

In separate terminals:

```sh
cd backend
npm ci
npm run create-admin -- "Organization Admin" admin@example.com "a-long-unique-password"
npm run dev
```

```sh
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` requests to `http://localhost:4000`. The API health check is `GET /api/health`.

## REST API

All endpoints are under `/api`. Authenticated requests use `Authorization: Bearer <token>`.

| Method | Endpoint | Access |
|---|---|---|
| POST | `/auth/register` | Public; creates an employee |
| POST | `/auth/login` | Public |
| GET | `/auth/me` | Authenticated |
| GET, POST | `/goals` | Authenticated; list permitted goals or create a goal |
| GET, PATCH, DELETE | `/goals/:id` | Owner, manager of owner, or admin according to operation |
| POST | `/goals/:id/submit` | Goal owner |
| POST | `/goals/:id/review` | Assigned manager or admin |
| GET | `/users` | Manager (direct reports) or admin (all users) |
| PATCH | `/users/:id` | Admin; assign employee/manager role and reporting manager |
| GET | `/health` | Public |

Goal status moves from `draft` to `pending` on submission, then to `approved` or `rejected` on review. Rejected goals can be edited and resubmitted. Every submission and decision is stored in `approval_records`.

## Tests and build

```sh
cd backend
npm ci
npm test
```

```sh
cd frontend
npm ci
npm run build
```
