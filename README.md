# 🤖 Intelligent Voice-Controlled Virtual Robot Using NLP

> [!NOTE]
> A software-only virtual robot. Speak or type a natural-language command, the NLP layer converts it into an intent, and a 2D robot executes it in an animated grid world with obstacles, status and history.

## 🚀 Live application

**https://voice-robot-o8rfk5bje-malikshanbasha06-7663.vercel.app**

## ✨ Highlights

| Capability | Where |
|---|---|
| Voice input (Web Speech API) + text fallback | `static/js/speech.js` |
| Rule-based NLP with 10 intents and parameter extraction | `nlp/engine.py`, `nlp/intents.py` |
| Deterministic command executor with queue | `static/js/executor.js` |
| 2D canvas world, obstacles and collision handling | `static/js/world.js`, `robot.js` |
| Optional LLM provider with silent fallback | `nlp/llm_provider.py` |
| Automated API and NLP tests | `tests/` |

## 🧱 Stack

Python 3.9+ · FastAPI · vanilla HTML/CSS/JS · Canvas 2D · pytest

## ▶️ Run locally

```powershell
cd voice-robot-nlp
python -m pip install -r requirements.txt
python app.py
# open http://127.0.0.1:8000
```

Windows users can double-click `start.bat`; macOS/Linux users can run `./start.sh`.

## 📁 Structure

- `app.py` — FastAPI server and REST endpoints
- `nlp/` — local rule engine, intent catalogue, number parsing, optional LLM
- `static/` — responsive UI and robot simulation
- `tests/` — API and engine test suites

---

Built by [MALIK1525](https://github.com/MALIK1525).
