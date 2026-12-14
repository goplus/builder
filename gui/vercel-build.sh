#!/bin/bash
set -e

export PATH=/usr/local/go/bin:$PATH

./build-wasm.sh
ispx_debug=$(NODE_ENV=production node --input-type=module <<'EOF'
import { loadEnv } from 'vite'

const env = loadEnv(process.env.VITE_MODE || 'production', 'src/apps/xbuilder', 'VITE_ISPX_DEBUG')
console.log(env.VITE_ISPX_DEBUG === 'true')
EOF
)
if [[ "$ispx_debug" == "true" ]]; then
    ./build-ispx-debug.sh
fi

# Vercel can reuse dependencies across install/build phases, so do not rely on
# postinstall leaving the versioned public SPX link in the build workspace.
./link-spx.sh
# The install and build phases may use different Vercel environments.
corepack enable
corepack install --global pnpm@11.9.0
pnpm run build
