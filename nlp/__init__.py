"""NLP package for the Intelligent Voice-Controlled Virtual Robot.

Public API:

    from nlp import LocalNLPEngine, LLMProvider, NLPResult

    engine = LocalNLPEngine()
    result = engine.process("move forward for 5 seconds")
    # result.intent   -> "MOVE_FOR_DURATION"
    # result.params   -> {"direction": "forward", "duration": 5.0}
"""

from .engine import LocalNLPEngine, NLPResult, normalize
from .intents import (
    ALL_INTENTS, HELP, HELP_RESPONSE, INTENT_INFO, INTENT_LEXICON, UNKNOWN,
    UNKNOWN_RESPONSE,
)
from .llm_provider import LLMError, LLMProvider

__all__ = [
    "LocalNLPEngine", "LLMProvider", "LLMError", "NLPResult", "normalize",
    "ALL_INTENTS", "INTENT_INFO", "INTENT_LEXICON", "HELP", "HELP_RESPONSE",
    "UNKNOWN", "UNKNOWN_RESPONSE",
]
