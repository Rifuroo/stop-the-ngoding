#!/usr/bin/env bash
# Apply migrations. Usage: bash scripts/migrate.sh [--test] [URL]
# No arg -> $SUPABASE_DB_URL, --test -> $TEST_SUPABASE_DB_URL, explicit URL wins.
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ -f ../.env ]]; then
  set -a
  . ../.env
  set +a
fi
if [[ -f .env ]]; then
  set -a
  . ./.env
  set +a
fi

use_test=0
database_url=""
for arg in "$@"; do
  case "$arg" in
    --test) use_test=1 ;;
    *) database_url="$arg" ;;
  esac
done

if [[ -z "$database_url" ]]; then
  if [[ "$use_test" == 1 ]]; then
    database_url="${TEST_SUPABASE_DB_URL:-}"
  else
    database_url="${SUPABASE_DB_URL:-}"
  fi
fi
if [[ -z "$database_url" ]]; then
  echo "No database URL. Pass one, or set SUPABASE_DB_URL / TEST_SUPABASE_DB_URL." >&2
  exit 1
fi

psql_args=(-v ON_ERROR_STOP=1)
for file in supabase/migrations/0001_schema.sql supabase/migrations/0002_functions.sql supabase/migrations/0003_trace_seq_unique.sql supabase/migrations/0004_buyer_coordinates.sql supabase/migrations/0005_commodity_sort_order.sql supabase/migrations/0006_market_price_unique.sql supabase/seed.sql; do
  if [[ -f "$file" ]]; then
    psql_args+=(-f "$file")
  else
    echo "skip $file (not created yet)"
  fi
done

psql "$database_url" "${psql_args[@]}"
