#!/usr/bin/env python3
"""Command-line bridge to the NLP engine.

Two uses:

1. Sandbox preview: the Next.js API routes spawn this script per request, so
   the browser can reach the Python NLP engine without a long-running server
   process (sandboxed hosting may reap background daemons).
2. Manual testing without the web server:

    python nlp_cli.py --health
    python nlp_cli.py --parse "turn 90 degrees right"
    echo "move forward for 5 seconds" | python nlp_cli.py --parse

Output is always a single JSON line, mirroring the /api/health and
/api/command response shapes of app.py.
"""

from __future__ import annotations

import argparse
import json
import sys

from nlp import LLMProvider, LocalNLPEngine

VERSION = "1.0.0"


def _health() -> dict:
    llm = LLMProvider()
    available = llm.available()
    return {
        "status": "ok",
        "llm_enabled": available,
        "engine": "llm+local-fallback" if available else "local",
        "version": VERSION,
    }


def _parse(text: str) -> dict:
    llm = LLMProvider()
    result = None
    if llm.available():
        try:
            result = llm.process(text)
        except Exception:  # noqa: BLE001 - any LLM failure falls back local
            result = None
    if result is None:
        result = LocalNLPEngine().process(text)
    return {
        "ok": True,
        "source": result.source,
        "intent": result.intent,
        "params": result.params,
        "confidence": result.confidence,
        "normalized_text": result.normalized_text,
        "response": result.response,
        "llm_enabled": llm.available(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="NLP engine CLI bridge")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--health", action="store_true",
                      help="print the /api/health JSON")
    mode.add_argument("--parse", nargs="?", const="", default=None,
                      metavar="TEXT",
                      help="parse TEXT (or stdin when omitted) and print the"
                           " /api/command JSON")
    args = parser.parse_args()

    if args.health:
        print(json.dumps(_health()))
        return

    text = args.parse if args.parse else sys.stdin.read()
    try:
        print(json.dumps(_parse(text.strip())))
    except Exception as exc:  # pragma: no cover - defensive
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
