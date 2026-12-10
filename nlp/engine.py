"""Local, rule-based NLP engine: natural-language text -> intent + params.

Pipeline (see README architecture diagram):

    raw text
      -> normalize (lowercase, punctuation, number words -> digits)
      -> parameter extraction (duration / angle / distance / position)
      -> negation check
      -> weighted lexicon matching (token subsequence, not exact keywords)
      -> intent-specific parameter assembly
      -> NLPResult(intent, params, confidence)

The engine is deliberately dependency-free so it runs anywhere Python runs,
and it is swappable: any object exposing ``process(text) -> NLPResult`` can
replace it (see llm_provider.py for an optional LLM-backed implementation).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from .intents import (
    BACKWARD_WORDS, FILLER_WORDS, FORWARD_WORDS, HELP, HELP_RESPONSE,
    INTENT_LEXICON, LEFT_WORDS, MOTION_INTENTS, MOTION_VERBS, MOVE_BACKWARD,
    MOVE_FOR_DURATION, MOVE_FORWARD, MOVE_TO_POSITION, PRIORITY_ORDER,
    RIGHT_WORDS, ROTATE, STOP, TURN_LEFT, TURN_RIGHT, UNKNOWN,
    UNKNOWN_RESPONSE,
)
from .numbers import convert_number_words

THRESHOLD = 1.5


@dataclass
class NLPResult:
    """Structured output of the NLP pipeline."""
    intent: str
    params: Dict[str, Any] = field(default_factory=dict)
    confidence: float = 0.0
    normalized_text: str = ""
    source: str = "local"          # "local" or "llm"
    response: Optional[str] = None  # optional canned response (UNKNOWN/HELP)


# ---------------------------------------------------------------------------
# Normalization
# ---------------------------------------------------------------------------
_CONTRACTIONS = {
    "don't": "do not", "dont": "do not", "can't": "can not",
    "cannot": "can not", "won't": "will not", "won t": "will not",
    "doesn't": "does not", "isn't": "is not", "aren't": "are not",
    "you're": "you are", "it's": "it is", "that's": "that is",
    "let's": "let us", "i'm": "i am",
}
_KEEP_RE = re.compile(r"[^a-z0-9\s.,()=°]+")


def normalize(text: str) -> str:
    """Lowercase, clean punctuation and convert number words to digits."""
    t = (text or "").lower().strip()
    for bad, good in _CONTRACTIONS.items():
        t = t.replace(bad, good)
    t = t.replace("\u2019", "'").replace("-", " ")  # smart quote / hyphen
    t = _KEEP_RE.sub(" ", t)
    t = re.sub(r"\s+", " ", t).strip()
    t = convert_number_words(t)
    return t


# ---------------------------------------------------------------------------
# Parameter extraction regexes
# ---------------------------------------------------------------------------
_DURATION_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b")
_ANGLE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:\°|degrees?|degs?|deg\b)")
_TURN_NUM_RE = re.compile(
    r"\b(turn|rotate|spin|pivot)\s+(?:by\s+|to\s+)?(\d+(?:\.\d+)?)\b")
_POS_PATTERNS = [
    re.compile(r"\b(?:position|cell|square|coordinates?|coordinate|point|spot|location)\s*\(?\s*(\d{1,2})\s*[,;]?\s*(\d{1,2})\s*\)?"),
    re.compile(r"\bx\s*=?\s*(\d{1,2})\s*,?\s*y\s*=?\s*(\d{1,2})"),
    re.compile(r"\(\s*(\d{1,2})\s*[,;]\s*(\d{1,2})\s*\)"),
    re.compile(r"\b(?:to|at)\s+(\d{1,2})\s+(\d{1,2})\b"),
]
_UNIT_DISTANCE_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*(?:meters?|metres?|m\b|units?|cells?|steps?|squares?|blocks?|grids?)")
_BARE_DISTANCE_RE = re.compile(
    r"\b(?:move|go|walk|advance|proceed|step|drive|travel|head)\s+(?:by\s+)?(\d+(?:\.\d+)?)\b")
_DIRECTION_NUM_RE = re.compile(
    r"\b(?:forward|forwards|ahead|straight|backward|backwards|back)\s+(\d+(?:\.\d+)?)\b")
_NEGATION_RE = re.compile(r"\b(?:do not|never)\b")


def _sub_out(pattern: re.Pattern, text: str, group: int = -1) -> Tuple[str, Optional[str]]:
    """Remove first match of ``pattern``; return (new_text, captured value).

    ``group`` selects which capture group to return (-1 = last group).
    """
    m = pattern.search(text)
    if not m:
        return text, None
    if m.groups():
        idx = group if group >= 0 else len(m.groups())
        value = m.group(idx)
    else:
        value = m.group(0)
    return text[:m.start()] + " " + text[m.end():], value


def _extract_position(text: str) -> Tuple[str, Optional[Tuple[int, int]]]:
    for pat in _POS_PATTERNS:
        m = pat.search(text)
        if m:
            x, y = int(m.group(1)), int(m.group(2))
            text = text[:m.start()] + " " + text[m.end():]
            return text, (x, y)
    return text, None


# ---------------------------------------------------------------------------
# Matching helpers
# ---------------------------------------------------------------------------
def _phrase_in_tokens(phrase: str, tokens: List[str]) -> bool:
    """True when the phrase's words appear in order (gaps allowed)."""
    words = phrase.split()
    j = 0
    for tok in tokens:
        if tok == words[j]:
            j += 1
            if j == len(words):
                return True
    return False


def _clean_tokens(tokens: List[str]) -> List[str]:
    # Strip edge punctuation left over by normalization ("left." -> "left")
    # and drop cosmetic filler words.
    stripped = [t.strip(".,;:()=\u00b0") for t in tokens]
    return [t for t in stripped if t and t not in FILLER_WORDS]


def _rotation_direction(tokens: List[str]) -> Optional[str]:
    s = set(tokens)
    if ("counter" in s or "anti" in s) and "clockwise" in s:
        return "counterclockwise"
    if s & {"counterclockwise", "anticlockwise", "ccw"} or "left" in s:
        return "counterclockwise"
    if s & {"clockwise", "cw", "rightward"} or "right" in s:
        return "clockwise"
    return None


def _travel_direction(tokens: List[str]) -> str:
    s = set(tokens)
    if s & BACKWARD_WORDS:
        return "backward"
    return "forward"


# ---------------------------------------------------------------------------
# Engine
# ---------------------------------------------------------------------------
class LocalNLPEngine:
    """Rule-based intent detector + parameter extractor."""

    name = "local"

    # ------------------------------------------------------------------
    def process(self, text: str) -> NLPResult:
        cleaned = normalize(text)
        if not cleaned or not _clean_tokens(cleaned.split()):
            return NLPResult(intent=UNKNOWN, confidence=0.0,
                             normalized_text=cleaned,
                             response="No command received. Try 'help'.")

        params: Dict[str, Any] = {}

        # -- parameter extraction (removing matched spans as we go) --------
        cleaned, dur = _sub_out(_DURATION_RE, cleaned)
        if dur is not None:
            params["duration"] = float(dur)

        cleaned, ang = _sub_out(_ANGLE_RE, cleaned)
        cleaned, turn_num = _sub_out(_TURN_NUM_RE, cleaned, group=2)
        if ang is None and turn_num is not None:
            ang = turn_num
        if ang is not None:
            params["angle"] = float(ang)

        cleaned, pos = _extract_position(cleaned)
        if pos is not None:
            params["x"], params["y"] = pos

        cleaned, dist = _sub_out(_UNIT_DISTANCE_RE, cleaned)
        if dist is None:
            cleaned, dist = _sub_out(_DIRECTION_NUM_RE, cleaned)
        if dist is None:
            cleaned, dist = _sub_out(_BARE_DISTANCE_RE, cleaned)
        if dist is not None:
            params["distance"] = float(dist)

        tokens = _clean_tokens(cleaned.split())
        residue = " ".join(tokens)

        # -- negation: "do not move" -> STOP --------------------------------
        if _NEGATION_RE.search(residue) and any(
                t in MOTION_VERBS or t in FORWARD_WORDS | BACKWARD_WORDS
                for t in tokens):
            return self._result(STOP, {"duration": params.get("duration")}
                                if "duration" in params else {},
                                0.9, cleaned, exact=True)

        # -- forced interpretations from explicit parameters ----------------
        has_turn_word = any(t in {"turn", "rotate", "spin", "pivot"} for t in tokens)
        has_motion_verb = any(t in MOTION_VERBS for t in tokens)

        if pos is not None:
            intent, score, exact = MOVE_TO_POSITION, 3.5, True
        elif dur is not None and has_motion_verb:
            intent, score, exact = MOVE_FOR_DURATION, 3.0, True
        elif ang is not None and has_turn_word and not any(
                t in LEFT_WORDS | RIGHT_WORDS for t in tokens):
            intent, score, exact = ROTATE, 3.0, True
        else:
            intent, score, exact = self._match_lexicon(residue, tokens)

        # -- duration upgrades a plain move ---------------------------------
        if (dur is not None and intent in (MOVE_FORWARD, MOVE_BACKWARD)
                and "distance" not in params):
            intent = MOVE_FOR_DURATION

        if intent is None or score < THRESHOLD:
            return NLPResult(intent=UNKNOWN, confidence=0.0,
                             normalized_text=cleaned,
                             response=UNKNOWN_RESPONSE)

        # -- intent-specific parameter assembly ------------------------------
        final: Dict[str, Any] = {}
        if intent == MOVE_FORWARD:
            final["direction"] = "forward"
            if "distance" in params:
                final["distance"] = params["distance"]
        elif intent == MOVE_BACKWARD:
            final["direction"] = "backward"
            if "distance" in params:
                final["distance"] = params["distance"]
        elif intent in (TURN_LEFT, TURN_RIGHT):
            final["angle"] = params.get("angle", 90.0)
        elif intent == ROTATE:
            final["angle"] = params.get(
                "angle", 180.0 if _has_turn_around(tokens) else 90.0)
            direction = _rotation_direction(tokens)
            final["direction"] = direction or "clockwise"
        elif intent == MOVE_FOR_DURATION:
            final["direction"] = (
                "backward" if any(t in BACKWARD_WORDS for t in tokens)
                else "forward")
            final["duration"] = params.get("duration", 3.0)
            if "distance" in params:
                final["distance"] = params["distance"]
        elif intent == MOVE_TO_POSITION:
            final["x"], final["y"] = params["x"], params["y"]
            for key in ("duration", "distance"):
                if key in params:
                    final[key] = params[key]
        elif intent == STOP:
            if "duration" in params:
                final["duration"] = params["duration"]

        conf = min(0.99, 0.5 + 0.09 * score + (0.12 if exact else 0.0))
        response = HELP_RESPONSE if intent == HELP else None
        return NLPResult(intent=intent, params=final, confidence=round(conf, 2),
                         normalized_text=cleaned, response=response)

    # ------------------------------------------------------------------
    def _match_lexicon(self, residue: str, tokens: List[str]):
        best_intent, best_score, best_exact = None, 0.0, False
        for intent in PRIORITY_ORDER:
            score = 0.0
            exact = False
            for phrase, weight in INTENT_LEXICON[intent]:
                if _phrase_in_tokens(phrase, tokens):
                    score += weight
                    if residue == phrase:
                        exact = True
            if score > best_score:
                best_intent, best_score, best_exact = intent, score, exact
        return best_intent, best_score, best_exact

    # ------------------------------------------------------------------
    @staticmethod
    def _result(intent, params, conf, cleaned, exact=False) -> NLPResult:
        response = HELP_RESPONSE if intent == HELP else None
        return NLPResult(intent=intent, params=params, confidence=conf,
                         normalized_text=cleaned, response=response)


def _has_turn_around(tokens: List[str]) -> bool:
    return _phrase_in_tokens("turn around", tokens) or \
        _phrase_in_tokens("spin around", tokens) or \
        _phrase_in_tokens("u turn", tokens) or "uturn" in tokens
