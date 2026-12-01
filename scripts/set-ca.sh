#!/bin/bash
# Put the $HUNCH CA in the footer, deploy, push:  scripts/set-ca.sh 0x<token>
set -e; cd "$(dirname "$0")/.."
CA="$1"; [[ "$CA" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "bad CA: $CA"; exit 1; }
sed -i '' "s|ca:'[^']*'|ca:'$CA'|" public/brand.js
npx -y wrangler@4 deploy 2>&1 | grep -E "https|ERROR"
git add public/brand.js && git commit -qm "Set \$HUNCH CA $CA" && (git push -q || true) && echo done
