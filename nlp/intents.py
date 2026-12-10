"""Intent definitions, lexicon and help text for the NLP engine.

The lexicon is intentionally *not* a list of rigid keywords: each intent owns
weighted trigger phrases and matching is done as token-subsequence matching,
so many natural variations ("please move ahead", "could you go forward",
"turn to the left") resolve to the same intent.

To add a new intent:
  1. add a constant below,
  2. add lexicon entries in ``INTENT_LEXICON``,
  3. describe it in ``INTENT_INFO`` (used by /api/intents and the UI help),
  4. handle it in the front-end command executor (static/js/executor.js).
"""

from __future__ import annotations

# ---------------------------------------------------------------------------
# Intent constants
# ---------------------------------------------------------------------------
MOVE_FORWARD = "MOVE_FORWARD"
MOVE_BACKWARD = "MOVE_BACKWARD"
TURN_LEFT = "TURN_LEFT"
TURN_RIGHT = "TURN_RIGHT"
STOP = "STOP"
ROTATE = "ROTATE"
MOVE_FOR_DURATION = "MOVE_FOR_DURATION"
MOVE_TO_POSITION = "MOVE_TO_POSITION"
STATUS = "STATUS"
HELP = "HELP"
UNKNOWN = "UNKNOWN"

ALL_INTENTS = [
    MOVE_FORWARD, MOVE_BACKWARD, TURN_LEFT, TURN_RIGHT, STOP, ROTATE,
    MOVE_FOR_DURATION, MOVE_TO_POSITION, STATUS, HELP,
]

# Order used to break score ties (earlier = higher priority).
PRIORITY_ORDER = [
    STOP, MOVE_TO_POSITION, MOVE_FOR_DURATION, MOVE_BACKWARD, MOVE_FORWARD,
    TURN_LEFT, TURN_RIGHT, ROTATE, STATUS, HELP,
]

MOTION_INTENTS = {MOVE_FORWARD, MOVE_BACKWARD, TURN_LEFT, TURN_RIGHT,
                  ROTATE, MOVE_FOR_DURATION, MOVE_TO_POSITION}

MOTION_VERBS = {"move", "go", "walk", "advance", "proceed", "head",
                "travel", "drive", "step", "come", "march", "roll"}

FORWARD_WORDS = {"forward", "forwards", "ahead", "straight", "onward", "forth"}
BACKWARD_WORDS = {"backward", "backwards", "back", "reverse", "retreat"}
LEFT_WORDS = {"left", "counterclockwise", "anticlockwise", "ccw"}
RIGHT_WORDS = {"right", "clockwise", "cw", "rightward"}

# Cosmetic filler words removed before matching (matching is subsequence
# based, so this list only needs obvious noise).
FILLER_WORDS = {"hey", "um", "uh", "ah", "oh", "please", "pls", "kindly",
                "now", "just", "ok", "okay"}

# ---------------------------------------------------------------------------
# Weighted trigger phrases  (phrase, weight)
# ---------------------------------------------------------------------------
INTENT_LEXICON = {
    MOVE_FORWARD: [
        ("move forward", 3.0), ("go forward", 3.0), ("go ahead", 3.0),
        ("move ahead", 3.0), ("go straight", 2.5), ("move straight", 2.5),
        ("walk forward", 2.5), ("proceed forward", 2.5), ("march forward", 2.5),
        ("advance", 2.5), ("come forward", 2.0), ("head forward", 2.0),
        ("head straight", 2.0), ("keep going", 2.0), ("drive forward", 2.5),
        ("step forward", 2.0), ("forward", 1.5), ("ahead", 1.5),
        ("onward", 1.5), ("forth", 1.2), ("straight", 1.2),
        ("move", 1.5), ("go", 1.5),
    ],
    MOVE_BACKWARD: [
        ("move backward", 3.0), ("move backwards", 3.0), ("go backward", 3.0),
        ("go backwards", 3.0), ("go back", 2.5), ("move back", 2.5),
        ("back up", 2.5), ("backup", 2.5), ("reverse", 2.5), ("retreat", 2.5),
        ("step back", 2.5), ("walk backward", 2.5), ("come back", 2.0),
        ("drive backward", 2.5), ("backward", 1.5), ("backwards", 1.5),
        ("back", 1.3),
    ],
    TURN_LEFT: [
        ("turn left", 3.0), ("rotate left", 3.0), ("left turn", 2.5),
        ("turn to left", 2.5), ("pivot left", 2.5), ("spin left", 2.5),
        ("counterclockwise", 2.0), ("anticlockwise", 2.0),
        ("counter clockwise", 2.5), ("ccw", 2.0), ("left", 1.5),
    ],
    TURN_RIGHT: [
        ("turn right", 3.0), ("rotate right", 3.0), ("right turn", 2.5),
        ("turn to right", 2.5), ("pivot right", 2.5), ("spin right", 2.5),
        ("clockwise", 2.0), ("cw", 2.0), ("right", 1.5),
    ],
    STOP: [
        ("stop", 3.0), ("halt", 3.0), ("freeze", 3.0), ("stop moving", 3.5),
        ("emergency stop", 4.0), ("stand still", 2.5), ("stay", 2.0),
        ("wait", 2.0), ("cancel", 2.0), ("enough", 1.5), ("whoa", 1.5),
    ],
    ROTATE: [
        ("rotate", 2.5), ("spin", 2.5), ("turn around", 3.0),
        ("spin around", 3.0), ("u turn", 3.0), ("uturn", 3.0),
        ("about face", 2.5), ("turn", 1.5), ("rotation", 2.0),
    ],
    MOVE_FOR_DURATION: [
        # Mostly resolved via the "duration + motion verb" rule; these help
        # when the phrasing is unusual.
        ("move for", 1.5), ("go for", 1.5), ("keep moving", 2.0),
        ("continue", 2.0), ("continue moving", 2.5), ("keep driving", 2.0),
    ],
    MOVE_TO_POSITION: [
        ("move to", 1.5), ("go to", 1.5), ("navigate to", 2.5),
        ("walk to", 2.0), ("head to", 2.0), ("travel to", 2.0),
        ("goto", 2.0),
    ],
    STATUS: [
        ("status", 3.0), ("report", 2.5), ("report status", 3.5),
        ("where are you", 3.5), ("your position", 2.5),
        ("current position", 2.5), ("your location", 2.5),
        ("coordinates", 2.0), ("position", 1.5), ("state", 1.5),
        ("how are you", 2.0), ("status report", 3.5),
    ],
    HELP: [
        ("help", 3.0), ("what can you do", 3.5), ("commands", 2.5),
        ("instructions", 2.5), ("how do i", 2.0), ("options", 1.5),
        ("assist", 1.5), ("guide", 1.5), ("manual", 2.0), ("help me", 3.0),
    ],
}

INTENT_INFO = {
    MOVE_FORWARD: {
        "description": "Move the robot one or more cells ahead.",
        "examples": ["move forward", "go ahead", "please move ahead",
                     "move forward 3 meters", "go forward 2"],
    },
    MOVE_BACKWARD: {
        "description": "Reverse the robot without turning.",
        "examples": ["move backward", "go back", "reverse",
                     "back up 2 meters"],
    },
    TURN_LEFT: {
        "description": "Rotate 90 degrees to the left (or a given angle).",
        "examples": ["turn left", "rotate left", "turn left 45 degrees",
                     "left"],
    },
    TURN_RIGHT: {
        "description": "Rotate 90 degrees to the right (or a given angle).",
        "examples": ["turn right", "rotate right", "turn 90 degrees right"],
    },
    STOP: {
        "description": "Stop all movement immediately.",
        "examples": ["stop", "halt", "freeze", "stop moving", "wait"],
    },
    ROTATE: {
        "description": "Rotate in place by an angle (default 90, "
                       "'turn around' = 180).",
        "examples": ["rotate 180 degrees", "turn around", "spin",
                     "rotate clockwise 90 degrees"],
    },
    MOVE_FOR_DURATION: {
        "description": "Keep moving until the given time elapses.",
        "examples": ["move forward for 5 seconds", "go back for 2 seconds",
                     "move for 3 seconds"],
    },
    MOVE_TO_POSITION: {
        "description": "Navigate to a grid cell, routing around obstacles.",
        "examples": ["move to position 4 7", "go to (3, 5)",
                     "move to x=2 y=5", "navigate to cell 8 0"],
    },
    STATUS: {
        "description": "Report current position, direction and state.",
        "examples": ["status", "where are you", "report",
                     "what is your position"],
    },
    HELP: {
        "description": "Show the list of supported commands.",
        "examples": ["help", "what can you do", "commands"],
    },
}

HELP_RESPONSE = (
    "I can move forward or backward, turn left or right, rotate by an angle, "
    "move for a duration, navigate to a position, report my status and stop. "
    "Try: 'move forward 3 meters', 'turn 90 degrees right' or "
    "'move to position 5 5'."
)

UNKNOWN_RESPONSE = (
    "I didn't understand that command. Say 'help' to see what I can do."
)
