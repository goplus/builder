#!/bin/bash
set -e

export PATH=/usr/local/go/bin:$PATH

./build-wasm.sh
# Vercel can reuse dependencies across install/build phases, so do not rely on
# postinstall leaving the versioned public SPX link in the build workspace.
./link-spx.sh
# The install and build phases may use different Vercel environments.
corepack enable
corepack install --global pnpm@11.9.0
# Fetch older trees only when the checkout ends before the last spec change.
if [[ -z "${PROJECT_SPEC_REVISION:-}" && "$(git rev-parse --is-shallow-repository)" == true && -z "$(bash build/project-spec-revision.sh)" ]]; then
  git fetch --no-tags --filter=blob:none --unshallow origin "$(git rev-parse HEAD)" ||
    echo "Could not resolve the project specification revision" >&2
fi
pnpm run build
