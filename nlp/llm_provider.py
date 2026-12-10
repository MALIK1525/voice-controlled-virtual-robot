"""Optional LLM-backed NLP provider.

Enabled ONLY when the ``LLM_API_KEY`` environment variable is set.  Uses any
OpenAI-compatible chat-completions endpoint:

    export LLM_API_KEY="sk-..."          # required to enable
    export LLM_BASE_URL="https://api.openai.com/v1"   # optional
    export LLM_MODEL="gpt-4o-mini"                    # optional

If anything goes wrong (missing key, network error, malformed reply), callers
should fall back to :class:`nlp.engine.LocalNLPEngine`.  The application never
*requires* this provider - the local engine is the default.
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from typing import Any, Dict

from .engine import NLPResult
from .intents import ALL_INTENTS, UNKNOWN

SYSTEM_PROMPT = """You are the NLP intent parser of a 2D virtual robot on a 10x10 grid.
Classify the user's command into exactly one intent and extract parameters.

Intents:
- MOVE_FORWARD: move ahead (params: direction="forward", optional distance in meters)
- MOVE_BACKWARD: reverse (params: direction="backward", optional distance)
- TURN_LEFT: turn left (params: angle in degrees, default 90)
- TURN_RIGHT: turn right (params: angle in degrees, default 90)
- ROTATE: rotate in place (params: angle degrees default 90, direction "clockwise"|"counterclockwise")
- STOP: stop moving
- MOVE_FOR_DURATION: keep moving (params: direction "forward"|"backward", duration seconds)
- MOVE_TO_POSITION: navigate to grid cell (params: x, y integers 0..9)
- STATUS: report position/state
- HELP: list abilities

Reply with STRICT JSON only, no markdown:
{"intent": "<INTENT>", "params": {..}, "confidence": 0.0-1.0}
Use {} for params when there are none. Unknown commands -> intent "UNKNOWN"."""


class LLMError(Exception):
    """Raised when the LLM provider cannot produce a valid result."""


class LLMProvider:
    """OpenAI-compatible LLM intent parser (optional, env-configured)."""

    name = "llm"

    def __init__(self) -> None:
        self.api_key = os.environ.get("LLM_API_KEY", "").strip()
        self.base_url = os.environ.get("LLM_BASE_URL",
                                       "https://api.openai.com/v1").rstrip("/")
        self.model = os.environ.get("LLM_MODEL", "gpt-4o-mini")
        self.timeout = float(os.environ.get("LLM_TIMEOUT", "8"))

    # ------------------------------------------------------------------
    def available(self) -> bool:
        return bool(self.api_key)

    # ------------------------------------------------------------------
    def process(self, text: str) -> NLPResult:
        if not self.available():
            raise LLMError("LLM_API_KEY is not configured")
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": (text or "")[:500]},
            ],
            "temperature": 0.0,
            "max_tokens": 200,
        }
        raw = self._chat(payload)
        data = self._parse_json(raw)
        intent = str(data.get("intent", UNKNOWN)).upper().strip()
        if intent not in ALL_INTENTS and intent != UNKNOWN:
            intent = UNKNOWN
        params = self._clean_params(data.get("params") or {})
        try:
            confidence = float(data.get("confidence", 0.75))
        except (TypeError, ValueError):
            confidence = 0.75
        return NLPResult(
            intent=intent if intent != UNKNOWN else UNKNOWN,
            params=params,
            confidence=max(0.0, min(0.99, confidence)),
            normalized_text=(text or "").lower().strip(),
            source="llm",
            response=None,
        )

    # ------------------------------------------------------------------
    def _chat(self, payload: Dict[str, Any]) -> str:
        req = urllib.request.Request(
            self.base_url + "/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + self.api_key,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, urllib.error.HTTPError, OSError,
                json.JSONDecodeError) as exc:
            raise LLMError(f"LLM request failed: {exc}") from exc
        try:
            return body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise LLMError(f"Unexpected LLM response shape: {body}") from exc

    # ------------------------------------------------------------------
    @staticmethod
    def _parse_json(raw: str) -> Dict[str, Any]:
        raw = raw.strip()
        # Tolerate markdown code fences around the JSON.
        fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", raw, re.S)
        if fence:
            raw = fence.group(1)
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise LLMError(f"LLM reply is not valid JSON: {raw[:120]}") from exc
        if not isinstance(data, dict):
            raise LLMError("LLM reply JSON is not an object")
        return data

    # ------------------------------------------------------------------
    @staticmethod
    def _clean_params(params: Dict[str, Any]) -> Dict[str, Any]:
        """Coerce LLM params into the shapes the executor expects."""
        out: Dict[str, Any] = {}
        if not isinstance(params, dict):
            return out
        for key, value in params.items():
            key = str(key).lower().strip()
            try:
                if key in {"angle", "distance", "duration"}:
                    out[key] = float(value)
                elif key in {"x", "y"}:
                    out[key] = int(float(value))
                elif key == "direction":
                    d = str(value).lower().strip()
                    out[key] = d if d in {
                        "forward", "backward", "clockwise", "counterclockwise"
                    } else ("backward" if d == "back" else "forward")
            except (TypeError, ValueError):
                continue  # silently drop malformed values
        return out
