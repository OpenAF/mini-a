#!/bin/bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
bash "$here/fetch.sh"
cd "$R"
shasum -a 256 -c "$here/SHA256SUMS"
mkdir -p aw
(cd aw && unzip -oq ../aw.zip '*.csv' && ruby ../update_csvs.rb > ../ruby.log)
test ! -e cid
export POSTGRES_PASSWORD=$(openssl rand -hex 24)
docker run -d --rm --cidfile "$R/cid" -e POSTGRES_PASSWORD -p 127.0.0.1::5432 postgres@sha256:ca0bd484cb98bf4b24eb1010e73fb3fcbd6714d240fbc1a10eea5b7dbecb641d
id=$(cat cid)
for i in {1..45}; do
  docker exec "$id" pg_isready -h 127.0.0.1 -U postgres && break
  sleep 1
done
psql_run() {
  docker exec -i -w /tmp "$id" psql -X -q -v ON_ERROR_STOP=1 -U postgres "$@"
}
openssl rand -hex 20 > reader
echo "CREATE ROLE reader LOGIN PASSWORD '$(cat reader)'; ALTER ROLE reader SET default_transaction_read_only=on; ALTER ROLE reader SET statement_timeout='5s'; CREATE DATABASE adventure; CREATE DATABASE pagila;" | psql_run
docker cp aw/. "$id":/tmp/
psql_run adventure < install.sql
psql_run pagila < v2-pagila-schema.sql
psql_run pagila < v2-pagila-data.sql
psql_run < chinook.sql
for db in adventure pagila chinook; do
  psql_run "$db" <<SQL
REVOKE TEMP ON DATABASE $db FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('GRANT USAGE ON SCHEMA %I TO reader; GRANT SELECT ON ALL TABLES IN SCHEMA %I TO reader;',nspname,nspname) FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname != 'information_schema'
\gexec
SQL
done
