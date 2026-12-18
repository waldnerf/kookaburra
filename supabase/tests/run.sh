#!/usr/bin/env bash
# Applies a Supabase stub + migrations to a scratch DB on the local Postgres 16 cluster and runs rpc_assertions.sql.
# Needs root (su postgres). SQL is piped via stdin so the postgres user needs no file access.
# Usage: supabase/tests/run.sh   (starts cluster 16/main if it is down, stops it again only if this script started it)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
DB=kb_test
started=0
if ! pg_lsclusters -h | awk '$1=="16" && $2=="main" {print $4}' | grep -q online; then
  pg_ctlcluster 16 main start; started=1; sleep 3
fi
cleanup() { su postgres -c "psql -q -c 'drop database if exists $DB'" >/dev/null 2>&1 || true
            [ "$started" = 1 ] && pg_ctlcluster 16 main stop || true; }
trap cleanup EXIT
su postgres -c "psql -q -c 'drop database if exists $DB' -c 'create database $DB'"
{ cat "$here/00_supabase_stub.sql"; for f in "$root"/supabase/migrations/*.sql; do cat "$f"; echo; done; cat "$here/rpc_assertions.sql"; } \
  | su postgres -c "psql -X -q -v ON_ERROR_STOP=1 -d $DB"
