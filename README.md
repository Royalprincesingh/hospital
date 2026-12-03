# Hospital OS — MERN foundation

Development scaffold, not production-ready. No real patient data should be used.

## Local setup
Requires Node.js and MongoDB running as a replica set (transactions are used).
1. npm install
2. Copy backend/.env.example to backend/.env and configure secrets and database.
3. npm run seed (creates administrator if absent).
4. npm run dev (Vite frontend and Express API).
5. npm run build (frontend build).

Five roles: admin, receptionist, doctor, pharmacist, accountant.
Implemented initial APIs: staff creation, public appointment request, staff confirmation, doctor-scoped queue, master creation, prescription, consultation/package billing records, transactional full-line medicine dispensing. Frontend provides public booking, staff login, module lists and appointment confirmation only.
Pending: complete staff forms, billing print/tax classification, PDF/Excel export, payment reconciliation, patient deduplication/history, scheduling, stock purchase/returns, package utilization, website CMS, audits, backups, privacy review, integration and security tests. Bills are internal records only, not compliant tax documents.
