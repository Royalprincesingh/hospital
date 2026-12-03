# Deployment runbook — staging first

## 1. Prerequisites
Node.js 22+, npm, PM2, Apache with valid TLS certificates, authenticated MongoDB replica set (writable primary), MongoDB database tools, a private persistent media directory and a separate encrypted backup location. Use a dedicated unprivileged OS account. Never run with production patient data in GitHub CI.

## 2. First install
Clone the verified commit into a private application directory; do not replace an existing live website. Copy backend/.env.example to backend/.env and restrict permissions with chmod 600. Configure a unique unused port, loopback host, authenticated least-privilege database credentials, random JWT secret (openssl rand -hex 32), HTTPS site origin and persistent MEDIA_DIR. Set TRUST_PROXY_HOPS=1 only if Apache is the only trusted proxy. Never commit secrets, patient data or uploads. Create the first admin with a strong unique password, run npm run seed, then remove ADMIN_PASSWORD from the .env file. The seed script does not reset an existing password.

```sh
npm install
npm run build
npm test
npm run seed
npm run preflight
pm2 start ecosystem.config.cjs
curl --fail http://127.0.0.1:5000/api/health
curl --fail http://127.0.0.1:5000/api/ready
```
Replace 5000 with the configured port. Apply the example Apache configuration only after adjusting domain/SSL paths/port and reviewing the existing vhost; validate with apachectl configtest before graceful reload. Verify HTTPS, /api/ready, sitemap, media upload and staff login. Save PM2 state only after staging verification.

## 3. Backup and restore
Use authenticated database tools with a protected config file (chmod 600), not a credential-bearing shell argument. Schedule a consistent database and media backup during a maintenance window: stop application writes, take mongodump --config=/secure/mongodump.yml --db=hospital --archive=/secure/backup/hospital.archive.gz --gzip, archive MEDIA_DIR separately, encrypt both files with an organization-controlled key, store off-host with restricted access, and resume service. Use the real database name. Do not back up into the website or Git repository. For restore verification use an isolated replica set with a different database name and isolated media location; never use --drop against live data. Verify record counts, sample synthetic workflow, billing sequences and file recovery. Establish retention, access and deletion policies and a written recovery procedure. No backup has been executed by this runbook.

## 4. Release gate
Latest CI run 47100184940 passed seven unit tests, one integration workflow, one browser smoke suite (47 role-menu visits), and npm audit found zero known vulnerabilities at that time. Run tests again for the exact deployment commit. Verify all mutation forms, PDF appearance/printing, ten-day operational simulation, backup restore, privacy/security review, signed-off billing classification and numbering, role access and actual hospital details before release. Known gaps include refunds, taxable pharmacy invoices, batch substitution and patient deduplication. No live deployment or comprehensive clinical/security certification is implied.
