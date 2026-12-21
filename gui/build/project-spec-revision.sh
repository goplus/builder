#!/bin/bash
set -e
cd "$(dirname "$0")/../.."

# A shallow boundary looks like a root commit, even when it didn't change the spec.
revision=$(git log -1 --format=%H -- project-spec/)
shallow=$(git rev-parse --git-path shallow)
if [[ -f "$shallow" ]] && grep -Fxq "$revision" "$shallow"; then
  exit 0
fi
echo "$revision"
