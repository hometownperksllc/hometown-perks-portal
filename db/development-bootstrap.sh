#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Emit one transaction for the SQL Editor, with no connection or credential handling.
printf '%s\n' 'begin;'
shopt -s nullglob
for migration in baseline.sql merchant-access.sql paid-enrollment.sql recurring-billing.sql \
  square-sandbox.sql merchant-documents.sql advertiser-inquiries.sql migrations/*.sql; do
  printf '\n-- %s\n' "$migration"
  sed -E '/^(begin|commit);$/d' "$migration"
done
printf '\n%s\n' 'commit;'
