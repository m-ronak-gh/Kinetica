"""
ai.py — Kinetica AI features via HuggingFace Inference API
Rate limits: explain 20/hr, hint 10/hr (3 per assignment), complete 30/hr per user
"""
import json
import os
import time
import urllib.request
import urllib.error
from collections import defaultdict
from flask import Blueprint, request, jsonify, session
from db import get_db
from auth import login_required

ai_bp = Blueprint('ai', __name__)

# ── Config ──────────────────────────────────────────────────────────────────
HF_API_KEY = os.environ.get('HF_API_KEY', '')
HF_MODEL   = os.environ.get('HF_MODEL', 'mistralai/Mistral-7B-Instruct-v0.3')
HF_API_URL = f"https://api-inference.huggingface.co/models/{HF_MODEL}/v1/chat/completions"

# ── In-memory rate limiter { (user_id, action): [timestamps] } ──────────────
_rate_store: dict = defaultdict(list)
RATE_LIMITS = {
    'explain':  {'max': 20, 'window': 3600},
    'hint':     {'max': 10, 'window': 3600},
    'complete': {'max': 30, 'window': 3600},
}

def _check_rate(user_id: int, action: str):
    """Returns (allowed: bool, retry_after: int)."""
    cfg = RATE_LIMITS[action]
    now = time.time()
    key = (user_id, action)
    _rate_store[key] = [t for t in _rate_store[key] if now - t < cfg['window']]
    if len(_rate_store[key]) >= cfg['max']:
        retry_after = int(cfg['window'] - (now - _rate_store[key][0])) + 1
        return False, retry_after
    _rate_store[key].append(now)
    return True, 0

# ── HuggingFace chat helper ─────────────────────────────────────────────────
def hf_chat(system_prompt: str, user_message: str, max_tokens: int = 256) -> str:
    if not HF_API_KEY:
        raise RuntimeError("HF_API_KEY environment variable not set")
    payload = json.dumps({
        "model": HF_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user",   "content": user_message},
        ],
        "max_tokens": max_tokens,
        "temperature": 0.4,
        "stream": False,
    }).encode()
    req = urllib.request.Request(
        HF_API_URL,
        data=payload,
        headers={"Authorization": f"Bearer {HF_API_KEY}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read())
        return data["choices"][0]["message"]["content"].strip()

def ai_available() -> bool:
    return bool(HF_API_KEY)

# ── Routes ───────────────────────────────────────────────────────────────────

@ai_bp.route('/ai/status')
def status():
    return jsonify({'available': ai_available(), 'provider': 'huggingface', 'model': HF_MODEL})


@ai_bp.route('/ai/explain', methods=['POST'])
@login_required
def explain():
    uid = session['user_id']
    allowed, retry = _check_rate(uid, 'explain')
    if not allowed:
        return jsonify({'explanation': f'Rate limit reached. Try again in {retry}s.'}), 429
    data = request.get_json(silent=True) or {}
    expr = str(data.get('expr', ''))[:500].strip()
    if not expr:
        return jsonify({'error': 'No expression provided'}), 400
    system_prompt = (
        "You are a helpful math teacher. Explain the given mathematical expression "
        "clearly and concisely in 2-3 sentences. Mention key features like shape, "
        "intercepts, asymptotes, or special values where relevant. "
        "Plain English only, no LaTeX."
    )
    try:
        explanation = hf_chat(system_prompt, expr, max_tokens=200)
        return jsonify({'explanation': explanation})
    except Exception as e:
        return jsonify({'explanation': f'AI unavailable: {type(e).__name__}.'})


@ai_bp.route('/ai/hint', methods=['POST'])
@login_required
def hint():
    uid = session['user_id']
    allowed, retry = _check_rate(uid, 'hint')
    if not allowed:
        return jsonify({'error': f'Rate limit reached. Try again in {retry}s.'}), 429
    data = request.get_json(silent=True) or {}
    assignment_id = data.get('assignment_id')
    expressions = data.get('expressions', [])
    if not assignment_id:
        return jsonify({'error': 'Missing assignment_id'}), 400
    conn = get_db()
    assignment = conn.execute("SELECT * FROM assignments WHERE id=?", (assignment_id,)).fetchone()
    if not assignment:
        conn.close()
        return jsonify({'error': 'Assignment not found'}), 404
    sub = conn.execute(
        "SELECT * FROM submissions WHERE assignment_id=? AND student_id=?",
        (assignment_id, uid)
    ).fetchone()
    hints_used = sub['hints_used'] if sub else 0
    if hints_used >= 3:
        conn.close()
        return jsonify({'hint': None, 'limit_reached': True, 'hints_used': 3})
    if sub:
        conn.execute("UPDATE submissions SET hints_used=hints_used+1 WHERE id=?", (sub['id'],))
    else:
        conn.execute(
            "INSERT INTO submissions (assignment_id, student_id, expressions, hints_used) VALUES (?,?,?,?)",
            (assignment_id, uid, '[]', 1)
        )
    conn.commit()
    conn.close()
    system_prompt = (
        "You are a Socratic math tutor. Given an assignment goal and a student's "
        "current graph expressions, give ONE short hint (1-2 sentences) that nudges them "
        "in the right direction without revealing the answer. Be encouraging. Plain text only."
    )
    user_message = (
        f"Assignment: {assignment['description']}\n"
        f"Student's expressions: {', '.join(str(e) for e in expressions) or 'none yet'}\n"
        "Give one Socratic hint."
    )
    try:
        hint_text = hf_chat(system_prompt, user_message, max_tokens=120)
        new_count = hints_used + 1
        return jsonify({'hint': hint_text, 'hints_used': new_count, 'limit_reached': new_count >= 3})
    except Exception as e:
        return jsonify({'hint': f'AI unavailable: {type(e).__name__}.'})


@ai_bp.route('/ai/complete', methods=['POST'])
@login_required
def complete():
    uid = session['user_id']
    allowed, retry = _check_rate(uid, 'complete')
    if not allowed:
        return jsonify({'suggestions': []}), 429
    data = request.get_json(silent=True) or {}
    partial = str(data.get('partial', ''))[:500].strip()
    if not partial:
        return jsonify({'suggestions': []})
    system_prompt = (
        "You are a math expression autocomplete engine. "
        "Given a partial math expression, return ONLY a valid JSON array of exactly 3 string completions. "
        "No explanation, no markdown, no code fences. "
        'Example output: ["y = sin(x)", "y = sin(2x)", "y = sin(x + PI/2)"]'
    )
    try:
        result = hf_chat(system_prompt, partial, max_tokens=120)
        result = result.strip()
        if result.startswith('```'):
            result = result.split('\n', 1)[-1].rsplit('```', 1)[0].strip()
        suggestions = json.loads(result)
        if isinstance(suggestions, list):
            return jsonify({'suggestions': [str(s) for s in suggestions[:3]]})
        return jsonify({'suggestions': []})
    except Exception:
        return jsonify({'suggestions': []})