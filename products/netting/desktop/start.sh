#!/bin/sh
# Netting OS on macOS or Linux: serves this folder on http://localhost:8765/
cd "$(dirname "$0")" && echo "Netting OS: http://localhost:8765/" && (sleep 1; open http://localhost:8765/ 2>/dev/null || xdg-open http://localhost:8765/ 2>/dev/null) & cd "$(dirname "$0")" && python3 -m http.server 8765
