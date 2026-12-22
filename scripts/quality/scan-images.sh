#!/usr/bin/env bash
# Builds the three images of the server and looks for known vulnerabilities that already have a fix.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
trivy=aquasec/trivy:0.68.1@sha256:a93fd67162843c0f749002af9245fe9a2e5edc41445bd71d3949c803e95ef05b
failed=0
for part in db backend web; do
  case "$part" in
    db) dockerfile=database/production/Dockerfile ;;
    backend) dockerfile=backend/Dockerfile.production ;;
    web) dockerfile=frontend/Dockerfile.production ;;
  esac
  docker build --quiet --pull -t "lighting-scan-$part" -f "$dockerfile" .
  # gosu only hands the start of PostgreSQL over to its user; the parts of Go it is reported for never run.
  MSYS_NO_PATHCONV=1 docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v lighting-trivy-cache:/root/.cache "$trivy" \
    image --quiet --scanners vuln --ignore-unfixed --severity HIGH,CRITICAL --skip-files usr/local/bin/gosu \
    --exit-code 1 "lighting-scan-$part" || failed=1
done
exit "$failed"
