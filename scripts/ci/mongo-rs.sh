#!/usr/bin/env bash
# Start a pinned MongoDB as a single-node replica set `rs0` on 127.0.0.1:27017
# and wait until it is a writable PRIMARY. Used by CI only.
set -euo pipefail
IMG="${MONGO_IMAGE:-mongo:8.0.4}"
docker rm -f mongo-rs >/dev/null 2>&1 || true
docker run -d --name mongo-rs -p 127.0.0.1:27017:27017 "$IMG" --replSet rs0 --bind_ip_all >/dev/null

for i in $(seq 1 60); do
  docker exec mongo-rs mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -q '^1$' && break
  sleep 1
  [ "$i" = 60 ] && { echo "mongod did not start" >&2; docker logs mongo-rs | tail -n 30 >&2; exit 1; }
done

docker exec mongo-rs mongosh --quiet --eval \
  'try { rs.status() } catch (e) { rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]}) }' >/dev/null

for i in $(seq 1 60); do
  docker exec mongo-rs mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -q '^true$' && { echo "PRIMARY ready after ${i}s"; break; }
  sleep 1
  [ "$i" = 60 ] && { echo "replica set did not elect a primary" >&2; docker logs mongo-rs | tail -n 30 >&2; exit 1; }
done
docker exec mongo-rs mongosh --quiet --eval 'JSON.stringify({version: db.version(), set: rs.status().set, myState: rs.status().myState})'
