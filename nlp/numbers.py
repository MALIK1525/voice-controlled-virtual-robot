"""Number-word to digit conversion.

Converts spoken-style number words inside a sentence into digits so that
parameter extraction can rely on simple numeric regexes.

    "move forward three meters"      -> "move forward 3 meters"
    "turn twenty five degrees"       -> "turn 25 degrees"
    "go for three point five seconds" -> "go for 3.5 seconds"

Supports zero..999 plus simple decimals via the word "point".
"""

from __future__ import annotations

import re
from typing import List, Optional, Tuple

_SMALL = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14,
    "fifteen": 15, "sixteen": 16, "seventeen": 17, "eighteen": 18,
    "nineteen": 19,
}
_TENS = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50,
    "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
}
_NUMBER_WORDS = set(_SMALL) | set(_TENS) | {"hundred", "point"}

_WORD_TOKEN_RE = re.compile(r"[a-z]+")


def _strip_edge(token: str) -> str:
    """Remove punctuation stuck to the edges of a token."""
    return token.strip(".,!?;:()[]\"'")


def _parse_run(tokens: List[str]) -> Tuple[Optional[int], int]:
    """Try to parse a run of number words starting at ``tokens[0]``.

    Returns ``(value, tokens_consumed)`` or ``(None, 0)`` when the run does
    not start with a number word.  Handles compounds such as
    "twenty five" (25), "one hundred fifty" (150) and "three point five" (3.5).
    """
    value = 0
    pending = 0
    consumed = 0
    seen_hundred = False
    frac_tokens: List[str] = []
    in_fraction = False

    for tok in tokens:
        word = _strip_edge(tok)
        if in_fraction:
            if word in _SMALL and _SMALL[word] <= 9:
                frac_tokens.append(word)
                consumed += 1
                continue
            break  # fraction finished
        if word == "point":
            if consumed == 0:
                break
            in_fraction = True
            consumed += 1
            continue
        if word in _SMALL:
            pending += _SMALL[word]
            consumed += 1
        elif word in _TENS:
            pending += _TENS[word]
            consumed += 1
        elif word == "hundred":
            if pending == 0:
                pending = 1
            value += pending * 100
            pending = 0
            seen_hundred = True
            consumed += 1
        else:
            break

    if consumed == 0:
        return None, 0
    if in_fraction and not frac_tokens:
        # A dangling "point" - drop it from the count.
        consumed -= 1
        if consumed == 0:
            return None, 0

    total = float(value + pending)
    if frac_tokens:
        frac_value = "".join(str(_SMALL[w]) for w in frac_tokens)
        total += float("0." + frac_value)
    if total == int(total):
        return int(total), consumed
    return total, consumed


def convert_number_words(text: str) -> str:
    """Replace runs of number words in ``text`` with their digit form."""
    tokens = text.split()
    out: List[str] = []
    i = 0
    while i < len(tokens):
        value, used = _parse_run(tokens[i:])
        if value is not None:
            out.append(str(value))
            i += used
        else:
            out.append(tokens[i])
            i += 1
    return " ".join(out)


def is_number_word(token: str) -> bool:
    return _strip_edge(token).lower() in _NUMBER_WORDS
