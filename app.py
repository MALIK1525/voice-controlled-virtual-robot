"""Intelligent Voice-Controlled Virtual Robot - local application server.

Run:
    python app.py                # serves on http://127.0.0.1:8000
    python app.py --port 3000    # custom port

Endpoints:
    GET  /               -> the web UI (static/index.html)
    GET  /api/health     -> {"status": "ok", "llm_enabled": bool}
    GET  /api/intents    -> supported intents + example phrases
    POST /api/command    -> {"text": "..."} -> intent + params + confidence
    GET  /docs           -> interactive API documentation (Swagger UI)

The NLP layer is modular: if the LLM_API_KEY environment variable is set the
server uses the optional LLM provider, otherwise it uses the built-in local
rule-based engine. Any LLM failure silently falls back to the local engine.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from nlp import (
    ALL_INTENTS, HELP_RESPONSE, INTENT_INFO, LLMProvider, LocalNLPEngine,
    UNKNOWN, UNKNOWN_RESPONSE,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="Voice-Controlled Virtual Robot - NLP API",
    description="Natural-language command understanding for a 2D virtual "
                "robot. Fully local rule-based engine by default; optional "
                "LLM provider via LLM_API_KEY.",
    version="1.0.0",
)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
# index.html references assets relatively ("css/style.css"), so when the UI
# is served at "/" the browser requests /css/... and /js/... directly:
app.mount("/css", StaticFiles(directory=str(STATIC_DIR / "css")), name="css")
app.mount("/js", StaticFiles(directory=str(STATIC_DIR / "js")), name="js")

_engine = LocalNLPEngine()
_llm = LLMProvider()


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
class CommandRequest(BaseModel):
    text: str = Field(default="", max_length=500)


class CommandResponse(BaseModel):
    ok: bool
    source: str
    intent: str
    params: Dict[str, Any]
    confidence: float
    normalized_text: str
    response: Optional[str] = None
    llm_enabled: bool


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "llm_enabled": _llm.available(),
        "engine": "llm+local-fallback" if _llm.available() else "local",
        "version": app.version,
    }


@app.get("/api/intents")
def intents() -> Dict[str, Any]:
    return {
        "llm_enabled": _llm.available(),
        "intents": [
            {"intent": name, "description": INTENT_INFO[name]["description"],
             "examples": INTENT_INFO[name]["examples"]}
            for name in ALL_INTENTS
        ],
    }


@app.post("/api/command", response_model=CommandResponse)
def command(req: CommandRequest) -> CommandResponse:
    text = (req.text or "").strip()
    if not text:
        return CommandResponse(
            ok=True, source="local", intent=UNKNOWN, params={},
            confidence=0.0, normalized_text="",
            response="No command received. Try 'help'.",
            llm_enabled=_llm.available())

    result = None
    if _llm.available():
        try:
            result = _llm.process(text)
        except Exception:  # noqa: BLE001 - any LLM failure falls back local
            result = None
    if result is None:
        result = _engine.process(text)

    return CommandResponse(
        ok=True,
        source=result.source,
        intent=result.intent,
        params=result.params,
        confidence=result.confidence,
        normalized_text=result.normalized_text,
        response=result.response,
        llm_enabled=_llm.available(),
    )


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def main() -> None:
    parser = argparse.ArgumentParser(
        description="Voice-Controlled Virtual Robot server")
    parser.add_argument("--host", default="127.0.0.1",
                        help="bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000,
                        help="bind port (default: 8000)")
    args = parser.parse_args()

    import uvicorn
    print("=" * 56)
    print("  Intelligent Voice-Controlled Virtual Robot (NLP MVP)")
    print("  Software-only - no hardware required")
    print("-" * 56)
    print(f"  Open the app :  http://{args.host}:{args.port}")
    print(f"  API docs     :  http://{args.host}:{args.port}/docs")
    print(f"  NLP engine   :  "
          + ("LLM + local fallback" if _llm.available() else "local rules"))
    print("  Stop server  :  Ctrl+C")
    print("=" * 56)
    try:
        uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
    except OSError as exc:
        print(f"\nCould not start server on port {args.port}: {exc}")
        print("Try another port:  python app.py --port 8080")
        sys.exit(1)


if __name__ == "__main__":
    main()
