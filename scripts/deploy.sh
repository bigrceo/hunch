#!/bin/bash
# Deploy HunchBook on Elysium mainnet (chain 99901) and arm the keeper. Run only after Rayane says go.
#   scripts/deploy.sh [treasury]   (PRIVATE_KEY in .env = deployer + keeper, gitignored; needs ~0.05 HYPE: deploy + ~3 months of hourly list/settle gas)
set -e; cd "$(dirname "$0")/.."; source .env
R=https://rpc.elysium.kinetiq.xyz
ME=$(cast wallet address --private-key "$PRIVATE_KEY"); TREASURY="${1:-$ME}"
echo "deployer/keeper $ME  balance $(cast balance $ME --rpc-url $R --ether) HYPE"
cd contracts && OUT=$(forge create src/HunchBook.sol:HunchBook --rpc-url $R --private-key "$PRIVATE_KEY" --broadcast --constructor-args $ME $TREASURY)
BOOK=$(echo "$OUT" | grep -oE "Deployed to: 0x[0-9a-fA-F]{40}" | cut -d' ' -f3); cd ..
echo "HunchBook $BOOK"
sed -i '' "s|\"BOOK\": \"[^\"]*\"|\"BOOK\": \"$BOOK\"|" wrangler.jsonc
echo "$PRIVATE_KEY" | npx -y wrangler@4 secret put KEEPER_KEY
npx -y wrangler@4 deploy 2>&1 | grep https
git add wrangler.jsonc && git commit -qm "HunchBook live at $BOOK" && (git push -q || true)
