#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm install
npm run build
npm test
docker compose -f compose.test.yaml up -d --wait
docker compose -f compose.test.yaml exec -T mongo mongosh --quiet --eval 'try { rs.status() } catch(e) { rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]}) }'
for i in $(seq 1 40); do
  if docker compose -f compose.test.yaml exec -T mongo mongosh --quiet --eval 'if(!db.hello().isWritablePrimary) quit(1)' >/dev/null 2>&1; then break; fi
  sleep 2
done
TEST_MONGO_URI='mongodb://127.0.0.1:27119/hospital_test?replicaSet=rs0&directConnection=true' npm run test:integration
