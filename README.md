# Kadalarasan Silambam Sports & Martial Arts Academy — Attendance Management System

Long-term, relational PostgreSQL-backed attendance management and student portal built for **Kadalarasan Silambam Sports & Martial Arts Academy**, led by **Master Moorthi** (Contact: `9840161381`).

## Key Capabilities

- **Dual Login Portals**:
  - **Administrator Portal**: Strictly limited to **2 authorized administrator accounts** (Slots 1 and 2). Supports individual username/password login (`scrypt` salted password hashing), optional linked Google Sign-In (Firebase Authentication), password changes, co-administrator password resets, and server-key emergency recovery.
  - **Student Portal**: Supports unlimited student accounts with unique auto-generated Student IDs (`KSA-YYYY-XXXX`). Strictly read-only access showing assigned class timing, current month attendance percentage, overall attendance percentage, total present days, total scheduled class days, and personal attendance history.
- **Three Independently Manageable Class Sessions**:
  - **Class 1**: `Saturday - Sunday`
  - **Class 2**: `Wednesday - Friday`
  - **Class 3**: `Thursday - Sunday`
  - Administrators can configure exact start and end times for each session. Class transfers automatically record enrollment history while preserving all prior attendance records under the session in which they were taken.
- **Duplicate-Safe Attendance & Auditing**:
  - Enforces a database-level unique index on `(student_id, attendance_date)`.
  - Supports daily roll-call marking, bulk class marking, explicit attendance corrections, and daily/weekly/monthly CSV reports.
  - Records every administrative action in an immutable `audit_logs` table.
- **10-Year Retention & Backup / Restore**:
  - Student accounts and attendance records are never auto-deleted (use Activate/Deactivate instead).
  - Automated daily snapshots stored persistently in PostgreSQL `database_backups` with SHA-256 checksums, plus manual backup creation, JSON download export, and transactional database restoration.

## Relational Database Schema (`src/db/schema.ts`)

1. `admins` — Exactly 2 administrator slots (`slot_number` unique `1` or `2`), salted `scrypt` password hashes, optional Google recovery email/UID.
2. `class_sessions` — The 3 independently configurable Silambam class batches.
3. `students` — Permanent student directory (`student_code`, `full_name`, `date_of_birth`, `mobile_number`, `parent_contact`, `address`, `joining_date`, `class_id`, `username`, `password_hash`, `is_active`).
4. `student_class_history` — Audit log of initial enrollment and every class session transfer.
5. `attendance_records` — Daily attendance linked to both `student_id` and `class_id` at the time of attendance, guarded by `UNIQUE (student_id, attendance_date)`.
6. `audit_logs` — Complete chronological trail of administrative and automated backup actions.
7. `database_backups` — Persistent daily, manual, and pre-restore full JSON snapshots with SHA-256 verification.

## Installation & Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, and optional `ADMIN_RECOVERY_SECRET` in `.env` / Secrets).
3. Push the PostgreSQL schema via Drizzle:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts --force
   ```
4. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```

## Deployment Instructions

1. Build the frontend bundle:
   ```bash
   npm run build
   ```
2. Start the production Express + PostgreSQL server:
   ```bash
   NODE_ENV=production npm start
   ```
3. Ensure `ADMIN_RECOVERY_SECRET` is configured in production secrets for emergency administrator account recovery, and download periodic `.json` backups from **Backups & Admins** for off-site archival.

## Initial Administrator Account Setup

No administrator passwords are hardcoded in the source code.

1. Open the website and click **Admin Login**.
2. On first run (when 0 administrators exist in the database), the **Initial Admin Setup** form is displayed automatically.
3. Enter **Administrator 1** details (e.g., `Master Moorthi`, chosen username, optional Google email for SSO, and a strong 8+ character password) and optionally configure **Administrator 2** right away (or add Administrator 2 later inside **Backups & Admins**).
4. Once both slots are configured, the setup screen locks permanently.
