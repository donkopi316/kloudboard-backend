# Kloud-New Backend Overview

This document provides a senior-level, comprehensive overview of the Kloud-New backend codebase. It is designed to give engineers, architects, and maintainers a clear understanding of the system's structure, major modules, and integration points.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Core Modules & Features](#core-modules--features)
3. [API & Integration](#api--integration)
4. [Configuration & Tooling](#configuration--tooling)
5. [Authentication Flow](#authentication-flow)
6. [Getting Started](#getting-started)
7. [Contributing](#contributing)
8. [References](#references)

---

## Architecture

- **Framework:** NestJS (Node.js, TypeScript)
- **Language:** TypeScript
- **Directory Structure:**
  - `src/` — Modularized features (auth, chat, storage, etc.)
  - `test/` — Unit and integration tests
  - `scripts/` — Utility scripts for maintenance and automation
  - `.env.local` — Environment variables
  - `package.json`, `tsconfig.json`, `.eslintrc.js` — Config files

---

## Core Modules & Features

- **Authentication (`auth/`):**
  - User registration, login, JWT/session management
  - OAuth callback handling (Google, etc.)
- **Chat (`chat/`):**
  - Real-time chat, message persistence, avatars, reactions
- **Documents/Drive/Storage:**
  - File/document upload, download, sharing, and storage
- **Economy/Finance:**
  - Transaction management, analytics, reporting
- **Events/Meetings:**
  - Scheduling, event management, calendar integration
- **Notifications:**
  - Real-time and persistent notifications, user preferences
- **Projects/Invitations:**
  - Project management, team invitations, onboarding
- **Supabase Integration:**
  - Database and authentication via Supabase (if used)
- **Common/Shared:**
  - Shared utilities, guards, interceptors, DTOs

---

## API & Integration

- **RESTful Endpoints:**
  - Modular controllers and services per feature
  - DTOs for request/response validation
- **Authentication Endpoints:**
  - `POST /api/auth/register` — Register new user
  - `POST /api/auth/login` — Login
  - `POST /api/auth/verify` — Verify token
  - `POST /api/auth/refresh` — Refresh token
  - `POST /api/auth/me` — Get user profile
- **Database:**
  - Likely uses TypeORM or Prisma (see codebase for details)
  - Environment config via `.env.local`
- **Real-Time:**
  - WebSocket or similar for chat and notifications
- **Security:**
  - JWT, guards, role-based access control

---

## Configuration & Tooling

- **Environment:** `.env.local` for secrets and config
- **Linting/Formatting:** ESLint, Prettier
- **Build:** TypeScript, Nest CLI
- **Testing:** Jest (NestJS default)
- **Automation:** Shell scripts for setup, test user creation, and maintenance

---

## Authentication Flow

- **Email/Password:**
  1. Frontend sends credentials to backend
  2. Backend authenticates with Supabase
  3. JWT token issued and returned
  4. Token used for protected endpoints
- **OAuth (Google, etc.):**
  1. Frontend redirects to OAuth provider
  2. Provider redirects to backend callback
  3. Backend exchanges code for token
  4. JWT token issued and returned

---

## Getting Started

```bash
cd kloud-new/backend
npm install
npm run start:dev
```

---

## Contributing

- Follow code style and linting rules
- Write modular, testable code
- Document new features in `kloudboard/`
- Use feature folders for scalability

---

## References

- See `kloudboard/` for architecture, migration, and feature documentation
- Review scripts in project root for setup and automation
- [NestJS Documentation](https://docs.nestjs.com/)
- [TypeORM Documentation](https://typeorm.io/)
- [Supabase Documentation](https://supabase.com/docs)

---

_For further details, refer to the codebase and documentation in kloudboard/._
