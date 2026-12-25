#!/bin/sh
# Build and publish dist/ to the gh-pages branch (GitHub Pages serves that branch).
set -e
cd "$(dirname "$0")"
BUILD=$(date +%s)
VITE_BUILD=$BUILD npx vite build
REMOTE=$(git remote get-url origin)
cd dist
touch .nojekyll
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="deploy" -c user.email="deploy@users.noreply.github.com" commit -q -m "Deploy"
git -c credential.helper= -c credential.helper='!gh auth git-credential' push -q -f "$REMOTE" gh-pages
rm -rf .git
echo "Deployed. build=$BUILD"
