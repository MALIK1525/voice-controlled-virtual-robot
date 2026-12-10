"""Unit tests for the local NLP engine.

Each case is (utterance, expected_intent, expected_params_subset).
The params check only verifies the listed keys - extra keys are allowed.
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from nlp import LocalNLPEngine, normalize  # noqa: E402
from nlp.intents import (  # noqa: E402
    HELP, MOVE_BACKWARD, MOVE_FOR_DURATION, MOVE_FORWARD, MOVE_TO_POSITION,
    ROTATE, STATUS, STOP, TURN_LEFT, TURN_RIGHT, UNKNOWN,
)

engine = LocalNLPEngine()


def parse(text):
    return engine.process(text)


def check(text, intent, params=None):
    result = parse(text)
    assert result.intent == intent, \
        f"{text!r}: expected {intent}, got {result.intent} ({result.params})"
    for key, value in (params or {}).items():
        assert key in result.params, f"{text!r}: missing param {key}"
        assert result.params[key] == value, \
            f"{text!r}: param {key}={result.params[key]}, expected {value}"
    return result


# ---------------------------------------------------------------------------
# Core intents - many phrasings for the same meaning
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("text", [
    "move forward", "go forward", "go ahead", "please move ahead",
    "could you please move forward", "MOVE FORWARD", "Move Forward.",
    "advance", "go straight", "walk forward", "proceed forward",
    "head forward", "forward", "onward",
])
def test_move_forward_variations(text):
    check(text, MOVE_FORWARD, {"direction": "forward"})


@pytest.mark.parametrize("text", [
    "move backward", "go back", "reverse", "back up", "move back",
    "step back", "retreat", "backwards", "MOVE BACKWARD!",
])
def test_move_backward_variations(text):
    check(text, MOVE_BACKWARD, {"direction": "backward"})


@pytest.mark.parametrize("text", [
    "turn left", "rotate left", "left turn", "left", "turn to the left",
    "please turn left",
])
def test_turn_left_variations(text):
    check(text, TURN_LEFT, {"angle": 90})


@pytest.mark.parametrize("text", [
    "turn right", "rotate right", "right turn", "right", "turn to the right",
])
def test_turn_right_variations(text):
    check(text, TURN_RIGHT, {"angle": 90})


@pytest.mark.parametrize("text", ["stop", "halt", "freeze", "wait", "STOP!",
                                  "stop moving", "stay", "cancel"])
def test_stop_variations(text):
    check(text, STOP)


# ---------------------------------------------------------------------------
# Parameter extraction
# ---------------------------------------------------------------------------
def test_duration_forward():
    check("move forward for 5 seconds", MOVE_FOR_DURATION,
          {"direction": "forward", "duration": 5.0})


def test_duration_word_number():
    check("go ahead for thirty seconds", MOVE_FOR_DURATION,
          {"direction": "forward", "duration": 30.0})


def test_duration_backward_decimal():
    check("move backward for 2.5 seconds", MOVE_FOR_DURATION,
          {"direction": "backward", "duration": 2.5})


def test_duration_bare_move():
    check("move for 5 seconds", MOVE_FOR_DURATION,
          {"direction": "forward", "duration": 5.0})


def test_turn_angle_right():
    check("turn 90 degrees right", TURN_RIGHT, {"angle": 90})


def test_turn_angle_left_by():
    check("turn right by 45 degrees", TURN_RIGHT, {"angle": 45})


def test_rotate_angle():
    check("rotate 180 degrees", ROTATE, {"angle": 180})


def test_turn_around_is_180():
    check("turn around", ROTATE, {"angle": 180})


def test_rotate_default():
    check("rotate", ROTATE, {"angle": 90})


def test_distance_meters():
    check("move forward 3 meters", MOVE_FORWARD, {"distance": 3})


def test_distance_word_number():
    check("go forward three meters", MOVE_FORWARD, {"distance": 3})


def test_distance_backward():
    check("back up 2 meters", MOVE_BACKWARD, {"distance": 2})


def test_distance_bare_number():
    check("move forward 5", MOVE_FORWARD, {"distance": 5})


def test_position_plain():
    check("move to position 4 7", MOVE_TO_POSITION, {"x": 4, "y": 7})


def test_position_parentheses():
    check("go to (3, 5)", MOVE_TO_POSITION, {"x": 3, "y": 5})


def test_position_xy():
    check("move to x=2 y=5", MOVE_TO_POSITION, {"x": 2, "y": 5})


def test_position_cell():
    check("navigate to cell 8 0", MOVE_TO_POSITION, {"x": 8, "y": 0})


# ---------------------------------------------------------------------------
# STATUS / HELP
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("text", [
    "status", "where are you", "report", "what is your position",
    "report status", "tell me your status",
])
def test_status(text):
    check(text, STATUS)


@pytest.mark.parametrize("text", [
    "help", "what can you do", "commands", "instructions", "help me",
])
def test_help(text):
    result = check(text, HELP)
    assert result.response  # HELP carries a canned response


# ---------------------------------------------------------------------------
# Robustness
# ---------------------------------------------------------------------------
def test_unknown_command():
    result = check("make me a sandwich", UNKNOWN)
    assert "didn't understand" in (result.response or "")


def test_unknown_gibberish():
    check("asdfgh qwerty", UNKNOWN)


def test_empty_text():
    check("", UNKNOWN)
    check("   ", UNKNOWN)


def test_params_only_is_unknown():
    check("5 seconds", UNKNOWN)


def test_negation_is_stop():
    check("do not move", STOP)
    check("don't move forward", STOP)


def test_numbers_converted():
    assert normalize("turn twenty five degrees") == "turn 25 degrees"
    assert normalize("go for three point five seconds") == "go for 3.5 seconds"


def test_confidence_range():
    for text in ["move forward", "go ahead", "stop", "move forward 3 meters"]:
        result = parse(text)
        assert 0 < result.confidence <= 0.99


def test_result_source_is_local():
    assert parse("move forward").source == "local"
