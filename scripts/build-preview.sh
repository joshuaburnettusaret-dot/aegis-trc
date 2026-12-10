#!/usr/bin/env bash
# Builds the view-only preview (demo data in the browser, no backend) into dist-preview/.
# The output is a static bundle with relative paths, suitable for any static host.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist-preview
VITE_PREVIEW=true pnpm exec vite build --base ./ --outDir dist-preview
cd dist-preview
grep -v 'src="/env.js"' index.html | grep -v 'href="/vite.svg"' > index.tmp && mv index.tmp index.html
sed -i 's#<title>[^<]*</title>#<title>Aegis TRC preview</title>\n    <meta name="claude:search" content="View-only preview of the Aegis TRC cyber risk quantification dashboard running on built-in demo data. Browse an asset inventory classified by asset and control class, recent risk events, members and an audit trail for a demo portfolio. Dark navy dashboard with tabs and KPI cards." />#' index.html
sed -i 's#"/assets/\([A-Za-z0-9_-]*\.png\)"#"./assets/\1"#g' assets/*.js
# Trust-page badges are not used in the preview.
rm -f assets/soc2-badge.png assets/iso27001-badge.png assets/security-shield.png
# Fail if anything key-like slipped into the bundle.
if grep -qE 'eyJ[A-Za-z0-9_-]{20,}\.|sk_(live|test)_[A-Za-z0-9]{10,}|[a-z0-9]{20}\.supabase\.co' assets/*.js; then
  echo "secret-like string found in preview bundle" >&2; exit 1
fi
echo "preview built in dist-preview/"
