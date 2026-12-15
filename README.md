# OrgTrack

OrgTrack is an enterprise organizational performance and goal management application. It supports employee goal sheets, manager approvals, administrator controls, quarterly achievement tracking, dashboards, global search, notifications, audit logs, and role-based access.

## Technology

- React 19 and Vite
- Recharts and Lucide React
- Node.js and Express
- TypeScript
- Prisma ORM
- MySQL 8
- Redis 7
- Socket.IO
- JWT access and refresh tokens
- Docker Compose

## Quick start

1. Copy environment configuration:

   ```powershell
   Copy-Item .env.example backend/.env
   ```

2. Start MySQL and Redis:

   ```powershell
   docker compose up mysql redis -d
   ```

3. Generate and migrate the database:

   ```powershell
   npm run prisma:generate
   npm --prefix backend run prisma:migrate -- --name init
   npm run prisma:seed
   ```

4. Start the API and frontend in separate terminals:

   ```powershell
   npm run dev:api
   npm run dev
   ```

Open `http://localhost:5173`.

## Docker

```powershell
docker compose up --build
```

Open `http://localhost:8000`.

The Compose stack provisions MySQL, Redis, the Node API, and the production React build.

## Demo accounts

All demo accounts use password `password123`.

- Employee: `priya@atomberg.com`
- Employee: `vikram@atomberg.com`
- Manager: `rajesh@atomberg.com`
- Manager: `meera@atomberg.com`
- Administrator: `admin@atomberg.com`

## Core API

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/login` | Login and establish access/refresh cookies |
| POST | `/api/auth/refresh` | Rotate refresh token |
| POST | `/api/auth/logout` | Logout |
| GET | `/api/auth/me` | Get current user |
| GET | `/api/users` | List organization users |
| GET | `/api/teams` | List teams |
| GET | `/api/search?q=` | Search goals, employees, and teams |
| GET | `/api/goals` | List authorized goals |
| POST | `/api/goals` | Create a draft goal |
| PUT | `/api/goals/:id` | Update a goal |
| DELETE | `/api/goals/:id` | Soft delete a goal |
| POST | `/api/goals/submit` | Submit drafts |
| POST | `/api/goals/:id/approve` | Approve a submitted goal |
| POST | `/api/goals/:id/reject` | Reject a submitted goal |
| POST | `/api/goals/:id/achievement` | Record achievement progress |
| POST | `/api/goals/:id/checkin` | Record a manager check-in |
| GET | `/api/dashboard/stats` | Organization dashboard totals |
| GET | `/api/notifications` | User notifications |
| GET | `/api/audit` | Organization audit log |

## Verification

```powershell
npm run build
npm run lint
npm run build:api
npm --prefix backend run prisma:generate
docker compose config
```
