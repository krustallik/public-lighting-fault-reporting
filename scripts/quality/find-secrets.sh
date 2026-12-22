#!/usr/bin/env bash
# Looks for passwords and keys in every commit. The repository is public, so even a deleted one counts as published.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W 2>/dev/null || pwd):/repo:ro" \
  zricethezav/gitleaks:v8.30.0@sha256:691af3c7c5a48b16f187ce3446d5f194838f91238f27270ed36eef6359a574d9 \
  git /repo --no-banner --redact --verbose
