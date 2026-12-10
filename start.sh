#!/usr/bin/env bash
# Intelligent Voice-Controlled Virtual Robot - macOS/Linux launcher
set -e
cd "$(dirname "$0")"
PY=python3
command -v python3 >/dev/null 2>&1 || PY=python
$PY -m pip install -r requirements.txt
$PY app.py "$@"
