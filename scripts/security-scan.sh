#!/usr/bin/env bash
# The security checks CI runs, in one command. A tool that is not installed is reported as SKIPPED (never silently
# passed); the exit status is non-zero if any check that did run failed.
#
#   scripts/security-scan.sh
#   IMAGE_TAG=0.1.0 scripts/security-scan.sh     # scan ghcr.io/iamenr0s/branchops{,-migrate}:0.1.0 (default: latest)
#   RUN_ZAP=1 scripts/security-scan.sh           # also an OWASP ZAP baseline of a throwaway instance of those images
#
# Needs: pnpm. Optional: uvx (semgrep), gitleaks or docker/podman (to run it), trivy + a built or pulled image.
set -uo pipefail
cd "$(dirname "$0")/.."

failed=0
skipped=()

step() { printf '\n== %s\n' "$1"; }
ok()   { echo "   ok"; }
bad()  { echo "   FAILED"; failed=1; }
skip() { echo "   SKIPPED: $1"; skipped+=("$1"); }

ENGINE=$(command -v docker || command -v podman || true)

step "pnpm audit (shipped dependencies, moderate and above)"
if command -v pnpm >/dev/null; then pnpm audit --prod --audit-level=moderate && ok || bad; else skip "pnpm not installed"; fi

step "semgrep (TypeScript, React, Next.js, OWASP top ten; rules are fetched from semgrep.dev, nothing is uploaded)"
# semgrep-core segfaults on Python 3.15, so it runs on 3.14 via uvx; lift once semgrep supports 3.15
if command -v uvx >/dev/null; then
  uvx --python 3.14 semgrep scan --config p/typescript --config p/react --config p/nextjs --config p/owasp-top-ten \
    --metrics=off --error --quiet src && ok || bad
else skip "uvx not installed (https://docs.astral.sh/uv/)"; fi

step "gitleaks (secrets in the working tree and its git history; known fixtures are in .gitleaksignore)"
if command -v gitleaks >/dev/null; then gitleaks detect --redact --no-banner -s . && ok || bad
elif [ -n "$ENGINE" ]; then
  "$ENGINE" run --rm -v "$PWD:/repo:ro,Z" ghcr.io/gitleaks/gitleaks:v8.30.1 detect --redact --no-banner -s /repo && ok || bad
else skip "gitleaks (or docker/podman to run it) not available"; fi

for name in branchops branchops-migrate; do
  image="ghcr.io/iamenr0s/$name:${IMAGE_TAG:-latest}"
  step "image scan: $image (trivy, fixable HIGH/CRITICAL)"
  if command -v trivy >/dev/null && [ -n "$ENGINE" ] && "$ENGINE" image inspect "$image" >/dev/null 2>&1; then
    # Scan an exported archive: works with docker or podman alike, and never falls back to the registry's copy.
    archive=$(mktemp) report=$(mktemp)
    if "$ENGINE" save -o "$archive" "$image" >/dev/null 2>&1; then
      trivy image -q --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed --input "$archive" && ok || bad
      if command -v jq >/dev/null && trivy image -q --ignore-unfixed --format json -o "$report" --input "$archive"; then
        scripts/vuln-score.sh "$report"
      fi
    else bad; fi
    rm -f "$archive" "$report"
  else skip "trivy or $image is missing (docker compose build, or docker compose pull)"; fi
done

step "OWASP ZAP baseline, signed out and signed in (accepted alerts in .zap/rules.tsv)"
tag="${IMAGE_TAG:-latest}"
if [ "${RUN_ZAP:-0}" = 1 ] && [ -n "$ENGINE" ] && "$ENGINE" image inspect "ghcr.io/iamenr0s/branchops:$tag" >/dev/null 2>&1; then
  # Throwaway database and app: the spider submits forms, such as first-run admin setup.
  db=postgresql://zap:zap@127.0.0.1:55432/zap
  "$ENGINE" rm -f branchops-zap-db branchops-zap-app >/dev/null 2>&1
  "$ENGINE" run -d --name branchops-zap-db -p 55432:5432 -e POSTGRES_USER=zap -e POSTGRES_PASSWORD=zap -e POSTGRES_DB=zap \
    "$(awk '/image: .*postgres/ {print $2; exit}' docker-compose.yml)" >/dev/null # the stack's pinned image
  for _ in $(seq 1 30); do "$ENGINE" exec branchops-zap-db pg_isready -U zap -d zap >/dev/null 2>&1 && break; sleep 1; done
  sleep 2
  if "$ENGINE" run --rm --network host -e DATABASE_URL="$db" "ghcr.io/iamenr0s/branchops-migrate:$tag" >/dev/null 2>&1; then
    "$ENGINE" run -d --name branchops-zap-app --network host -e PORT=3100 -e DEMO_MODE=true -e DATABASE_URL="$db" \
      -e AUTH_SECRET="$(openssl rand -hex 32)" -e AUTH_URL=http://127.0.0.1:3100 "ghcr.io/iamenr0s/branchops:$tag" >/dev/null
    for _ in $(seq 1 30); do curl -sf http://127.0.0.1:3100/api/health >/dev/null && break; sleep 1; done
    "$ENGINE" run --rm --network host -v "$PWD/.zap:/zap/wrk:ro,Z" ghcr.io/zaproxy/zaproxy:2.17.1 \
      zap-baseline.py -t http://127.0.0.1:3100 -c rules.tsv && ok || bad
    # Signed in through the real form by the e2e setup project; the spider must not post forms (log out, password).
    if E2E_PORT=3100 CI= pnpm exec playwright test --project=setup --reporter=line >/dev/null 2>&1; then
      cookie="prcc_admin=$(jq -r '.cookies[] | select(.name == "prcc_admin") | .value' tests/e2e/.auth/admin.json)"
      signed_in() { [ "$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $cookie" http://127.0.0.1:3100/)" = 200 ]; }
      signed_in && "$ENGINE" run --rm --network host -v "$PWD/.zap:/zap/wrk:ro,Z" -e ZAP_AUTH_HEADER=Cookie \
        -e ZAP_AUTH_HEADER_VALUE="$cookie" ghcr.io/zaproxy/zaproxy:2.17.1 zap-baseline.py -t http://127.0.0.1:3100/ \
        -c rules.tsv -z "-config spider.postform=false" && signed_in && ok || bad
    else echo "   signing in failed (pnpm install, pnpm exec playwright install chromium)"; bad; fi
  else bad; fi
  "$ENGINE" rm -f branchops-zap-db branchops-zap-app >/dev/null 2>&1
else skip "set RUN_ZAP=1 (needs docker/podman and ghcr.io/iamenr0s/branchops(-migrate):$tag); it pulls a large image"; fi

printf '\n== summary\n'
[ ${#skipped[@]} -gt 0 ] && printf '   skipped: %s\n' "${skipped[@]}"
if [ "$failed" -eq 0 ]; then echo "   all checks that ran passed"; else echo "   ONE OR MORE CHECKS FAILED"; fi
exit "$failed"
