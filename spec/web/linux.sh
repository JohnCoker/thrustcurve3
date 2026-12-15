#!/bin/sh
# Run the Playwright tests on Linux in Docker, as CI does, since text there is set in other fonts,
# which can change what fits. Arguments go to "playwright test", such as a spec file or --project.
#
# MongoDB runs in one container, loaded with the sample database, and the site and the tests in another
# that shares its network, so that both reach the database and the site at 127.0.0.1 as the tests expect.
# The Linux node_modules are kept in a Docker volume, so that later runs are faster.
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
cd "$root"

# Docker Desktop installs the command here, which is not always on the PATH
command -v docker >/dev/null || PATH="$HOME/.docker/bin:$PATH"

# the same versions as CI and the installed Playwright, whose image has browsers that match it
mongo_version=$(sed -n 's/^ *MONGO_VERSION: "\(.*\)"/\1/p' .github/workflows/tests.yml)
playwright_version=$(node -p "require('@playwright/test/package.json').version")

mongo=thrustcurve-e2e-mongo
docker rm -f "$mongo" >/dev/null 2>&1 || true
trap 'docker rm -f "$mongo" >/dev/null 2>&1' EXIT INT TERM
docker run -d --name "$mongo" "mongo:$mongo_version" >/dev/null
until docker exec "$mongo" mongosh --quiet --eval 'db.runCommand({ ping: 1 })' >/dev/null 2>&1; do sleep 1; done
docker exec -i "$mongo" mongorestore --quiet --db=test --archive < database/sample.dump

docker run --rm --network "container:$mongo" \
  -v "$root":/work -v thrustcurve-e2e-node-modules:/work/node_modules -w /work \
  -e TEST_DB_LOADED=1 -e PLAYWRIGHT_HTML_OPEN=never \
  "mcr.microsoft.com/playwright:v$playwright_version-noble" \
  sh -c 'npm ci --no-audit --no-fund --loglevel=error >/dev/null && sh .github/scripts/with-test-server.sh npx playwright test "$@"' \
  sh "$@"
