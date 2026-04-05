# Kinetica — Math Graph Simulator

A browser-based mathematical graphing application built with **Flask + Jinja2 + SQLite**. Students plug in equations and see live graphs. Teachers assign work. Admins manage the platform.

Monochrome aesthetic — clean, minimal, sharp.

<img width="1333" height="933" alt="image" src="https://github.com/user-attachments/assets/b2a585fb-9595-4f7f-8c3e-8461bc19be2c" />


---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.11 + Flask |
| Templating | Jinja2 |
| Database | SQLite (via `sqlite3` stdlib) |
| Rendering | HTML5 Canvas API (vanilla JS) |
| LaTeX Rendering | KaTeX (CDN) — client-side, lightweight |
| Styling | Custom CSS — monochrome theme |
| Auth | Flask sessions + Werkzeug password hashing |
| Math Parsing | Math.js (CDN) — client-side |
| AI Features | Ollama (local LLM server, optional) |

No DSL. No React. No TypeScript. No ORM.

---

## Features

### Graphing (Desmos-style)
- Enter equations like `y = sin(x)`, `y = x^2`, `x^2 + y^2 = 25`
- Live canvas rendering on each keystroke
- Multiple expressions per project, each auto-assigned a greyscale stroke
- Zoom and pan controls (scroll, drag, double-click reset)
- "Fit" button to auto-scale viewport to all visible curves
- Toggle individual expressions on/off

### Supported Expression Types

| Type | Example | Notes |
|---|---|---|
| Explicit function | `y = sin(x)`, `y = x^2 - 3` | Standard Cartesian |
| Parametric | `x = cos(t), y = sin(t)` | t-range auto-sampled |
| Implicit | `x^2 + y^2 = 25` | Marching squares contour |
| Inequality | `y > x^2` | Filled region + boundary line |
| **Point** | `(3, 4)` or `(a, b)` | Plots a single dot |
| **Polar** | `r = cos(2θ)` or `r = 1 + sin(θ)` | Converted to Cartesian for rendering |
| **Complex / Imaginary** | `z = a + bi` | Plots on Argand plane; supports `Re(z)`, `Im(z)`, `|z|` |

### Variable Sliders (Desmos-style)
When an expression contains a free variable (e.g. `y = mx + b`), Kinetica automatically detects `m` and `b` as slider variables and renders a slider row beneath the expression with:
- Adjustable range (default −10 to 10, editable)
- Step size control
- **Play/Animate button** — auto-increments the variable over time, simulating motion on the canvas in real-time
- Pause/Stop controls
- Loop mode toggle (ping-pong or one-shot)

Sliders can also be added manually via the `+` slider button on any expression row. Multiple sliders animate independently. This enables visualizing function families, exploring slope/intercept relationships, or animating parametric curves.

### LaTeX Equation Display
Expressions are rendered as real math notation using **KaTeX** (lightweight, no server round-trip):
- Each expression row shows the KaTeX-rendered equation above the raw input box
- Raw input remains editable; KaTeX preview updates live
- KaTeX is loaded from CDN — ~180 KB, renders in <5ms client-side
- Supported: fractions (`\frac`), exponents, Greek letters, roots, trig
- Fallback: if KaTeX fails to parse, the raw string is shown — no crash

KaTeX is chosen over MathJax for speed and simplicity. The expression parser handles common Desmos-style shorthands (e.g. `x^2` → `x²`, `sqrt(x)` → `√x`) via a lightweight text-to-LaTeX preprocessor before passing to KaTeX.

### Supported Math Functions
`sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`, `tanh`, `sqrt`, `abs`, `log`, `log10`, `exp`, `floor`, `ceil`, `round`, `min`, `max`, `pow`, `Re`, `Im`, `arg`, `conj`

Constants: `PI`, `E`, `i` (imaginary unit)

---

## User Roles & Auth

Three distinct roles, each with a dedicated registration flow and visual badge.

### Student
- Self-register at `/register` with role = student (default)
- Personal dashboard with own projects
- View and submit assignments set by teachers
- Cannot access admin panel

### Teacher
- Register at `/register/teacher` (requires an invite code set by admin — prevents abuse)
- Full graphing capabilities (same as student)
- Create, edit, and delete **Assignments**
- Enable/disable assignments per class or globally
- View student submissions and mark them
- Cannot manage other teachers or site settings

### Admin
- Single admin seeded on first run (or promoted by existing admin)
- All teacher capabilities
- User management: view, promote/demote, delete any user
- Set teacher invite codes
- View site-wide activity log
- Access `/admin` panel

### Registration & Login Flow
- `/login` — username/password, role shown in nav badge after login
- `/register` — student self-registration
- `/register/teacher` — teacher registration with invite code field
- Passwords hashed with Werkzeug PBKDF2-SHA256
- Session via Flask signed cookies
- `@login_required`, `@teacher_required`, `@admin_required` decorators on all protected routes

---

## Assignments System

Replaces the old "challenges" concept entirely. Assignments are created by teachers, pushed to students, and submitted via the graph IDE.

### Teacher Side
- Navigate to `/assignments` from teacher nav
- Click **New Assignment** → fill title, description, starter expressions (optional), due date
- Toggle assignment **Active/Inactive** — only active assignments appear to students
- View all submissions per assignment: student name, submission time, graph snapshot, teacher notes field
- Mark submissions (simple free-text feedback, no numeric grade unless wanted)
- **Manual addition**: teacher can also add built-in template assignments from a preset library (e.g. "Explore y = mx + b", "Graph a circle", "Plot complex roots")

### Student Side
- Dashboard shows an **Assignments** tab alongside My Graphs
- Active assignments show title, description, due date, and status (Not Started / In Progress / Submitted)
- Click **Start** → opens a special graph IDE locked to that assignment's starter expressions (student can add more)
- Click **Submit** → saves current graph state as submission; cannot re-submit after deadline (configurable)
- Submitted assignments are marked with a checkmark

### Database Tables (additions)
```sql
CREATE TABLE IF NOT EXISTS assignments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title        TEXT    NOT NULL,
    description  TEXT,
    starter_expr TEXT    NOT NULL DEFAULT '[]',   -- JSON array
    is_active    INTEGER NOT NULL DEFAULT 1,       -- 0 = inactive
    due_date     TEXT,                             -- ISO date string
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS submissions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    student_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expressions   TEXT    NOT NULL DEFAULT '[]',   -- JSON, student's final graph
    viewport      TEXT    NOT NULL DEFAULT '{}',
    feedback      TEXT,
    submitted_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (assignment_id, student_id)
);
```

---

## Variable Sliders — Technical Design

### Detection
When the user types `y = mx + b`, the parser tokenizes the expression, identifies `x` as the independent variable (reserved), and classifies `m` and `b` as free parameters → slider candidates.

```
Expression: y = m*x^2 + b
Reserved vars: x, y, t, r, θ
Free vars detected: m, b
→ Auto-generate sliders for m and b
```

### Slider State
Each slider stores:
```json
{
  "varName": "m",
  "value": 1.0,
  "min": -10,
  "max": 10,
  "step": 0.1,
  "playing": false,
  "loopMode": "pingpong"
}
```

### Animation Loop
The play button starts a `requestAnimationFrame` loop:
```javascript
function animateSlider(slider) {
  slider.value += slider.step * slider.direction;
  if (slider.value >= slider.max || slider.value <= slider.min) {
    if (slider.loopMode === 'pingpong') slider.direction *= -1;
    else { slider.playing = false; return; }
  }
  updateExprWithSliders();
  grapher.render();
  if (slider.playing) requestAnimationFrame(() => animateSlider(slider));
}
```

Multiple sliders animate in the same rAF loop. Speed is controlled by `step` size.

---

## LaTeX Preview — Technical Design

### Pipeline
```
User types: y = x^2 + sin(x)
      ↓
toLatex(expr):  y = x^{2} + \sin(x)
      ↓
KaTeX.render(latexStr, domNode)
      ↓
Rendered equation shown above input row
```

### toLatex Preprocessor (vanilla JS, ~60 lines)
A lightweight regex-based converter handles the most common cases:
- `x^2` → `x^{2}`, `x^(n+1)` → `x^{n+1}`
- `sqrt(x)` → `\sqrt{x}`
- `sin`, `cos`, `tan`, etc. → `\sin`, `\cos`, `\tan`
- `PI` → `\pi`, `theta` → `\theta`, `alpha` → `\alpha`
- `a/b` (simple fractions) → `\frac{a}{b}` where unambiguous
- `*` operator → implicit multiplication (omitted in display)
- `abs(x)` → `|x|`

KaTeX is loaded from CDN (`katex.min.js` + `katex.min.css`, ~180 KB total). If the KaTeX parse throws, the raw string is shown as fallback — no error state visible to user.

---

## AI Features (Ollama — Local LLM)

Three optional AI features powered by **Ollama**, a local LLM runtime that runs models entirely on your machine — no API key, no rate limits, no data leaving the server.

### Why Ollama
Ollama exposes a simple REST API at `http://localhost:11434` that is compatible with the OpenAI chat completions format. Flask calls it via plain `requests` — no special SDK needed. Because everything runs locally, there are no rate limits, no cost, and no privacy concerns about student data being sent to a third-party service.

### Setup

**Install Ollama** (one-time, on the server or dev machine):
```bash
# Linux / macOS
curl -fsSL https://ollama.com/install.sh | sh

# Pull a model (choose one based on your hardware)
ollama pull llama3.2        # 2 GB  — fast, good for most features
ollama pull mistral         # 4 GB  — better reasoning, recommended
ollama pull qwen2.5         # 4 GB  — strong at math specifically
```

Ollama starts automatically as a background service after install. Confirm it's running:
```bash
curl http://localhost:11434/api/tags   # lists available models
```

**Configure Kinetica** via environment variables:
```
OLLAMA_URL=http://localhost:11434     # default, change if Ollama is on a different host
OLLAMA_MODEL=mistral                  # which pulled model to use
```

If `OLLAMA_URL` is unreachable at startup, AI features are hidden from the UI entirely — the rest of the app works normally.

### Ollama API Call Pattern (used in `ai.py`)

```python
import requests, os

OLLAMA_URL   = os.environ.get('OLLAMA_URL', 'http://localhost:11434')
OLLAMA_MODEL = os.environ.get('OLLAMA_MODEL', 'mistral')

def ollama_chat(system_prompt: str, user_message: str) -> str:
    """Send a chat request to Ollama and return the response text."""
    resp = requests.post(
        f"{OLLAMA_URL}/api/chat",
        json={
            "model": OLLAMA_MODEL,
            "stream": False,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user",   "content": user_message}
            ]
        },
        timeout=30
    )
    resp.raise_for_status()
    return resp.json()["message"]["content"].strip()
```

All three AI routes call this helper. Errors (Ollama not running, model not pulled) are caught and return a user-friendly message — never a 500.

---

### 1. Equation Explainer

**Model**: any pulled Ollama model (default: `mistral`)
**Trigger**: "Explain" button (✦ icon) on each expression row in the IDE
**What it does**: Sends the expression to the model with a math-teacher system prompt, returns a plain-English explanation rendered in a slide-out panel beneath the expression row.

**System prompt**:
```
You are a helpful math teacher. Explain the given mathematical expression
clearly and concisely in 2-3 sentences. Mention key features like shape,
intercepts, asymptotes, or special values where relevant.
```

**Example**:
- Input: `y = x^2 - 4`
- Output: "This is a upward-opening parabola with vertex at (0, −4). It crosses the x-axis at x = ±2 (roots of x²−4 = 0) and the y-axis at (0, −4). As x → ±∞, y grows without bound."

**Flask route**: `POST /ai/explain` → `{expr: "y = x^2 - 4"}` → returns `{explanation: "..."}`.

---

### 2. Socratic Hint Generator

**Model**: any pulled Ollama model (default: `mistral`)
**Trigger**: "Get Hint" button on the assignment graph IDE (students only, not visible to teachers)
**What it does**: Given the assignment goal and the student's current expressions, generates a one-sentence Socratic nudge — pointing the student toward the right idea without giving the answer.

**System prompt**:
```
You are a Socratic math tutor. Given an assignment goal and a student's
current graph expressions, give ONE short hint that nudges them in the
right direction without revealing the answer. Ask a guiding question or
point out what's missing. Be encouraging.
```

**User message assembled by Flask**:
```
Assignment: {{ assignment.description }}
Student's current expressions: {{ student_exprs | join(', ') }}
Give one Socratic hint.
```

**Rate limiting**: 3 hints per student per assignment, tracked in the `submissions` table (`hints_used INTEGER DEFAULT 0`). After 3, the button is disabled with message "Hint limit reached."

**Flask route**: `POST /ai/hint` → `{assignment_id, expressions[]}` → returns `{hint: "..."}`.

---

### 3. Smart Expression Autocomplete

**Model**: any pulled Ollama model (default: `mistral` or `qwen2.5` for better math)
**Trigger**: `Tab` keypress or a small `⌥` button while typing in the expression input
**What it does**: Given a partial expression, suggests 3 likely completions as clickable chips that appear below the input field.

**System prompt**:
```
You are a math expression autocomplete engine. Given a partial math expression,
return ONLY a JSON array of exactly 3 string completions. No explanation.
Example input: "y = sin("
Example output: ["y = sin(x)", "y = sin(2x)", "y = sin(x + PI/2)"]
```

**User message**: just the raw partial expression string, trimmed.

**Flask route**: `POST /ai/complete` → `{partial: "y = sin("}` → parses the JSON array from the model response → returns `{suggestions: ["...", "...", "..."]}`.

**Client-side**: debounced 400ms after Tab press. Chips appear inline below the input; clicking one fills the input and triggers a render.

**Fallback**: if JSON parsing of the model response fails (model returned prose instead of JSON), the route returns an empty suggestions list — no UI error shown.

---

### Recommended Models by Use Case[use gemma3:4b for all this as default for now]

| Feature | Recommended Model | RAM Required |
|---|---|---|
| Equation Explainer | `mistral` or `llama3.2` | 4 GB / 2 GB |
| Socratic Hints | `mistral` | 4 GB |
| Autocomplete | `qwen2.5` or `llama3.2` | 4 GB / 2 GB |
| Low-memory fallback | `llama3.2:1b` | 1 GB |

All three features work with the same model — set `OLLAMA_MODEL=mistral` and all three will use it. You can override per-feature in `ai.py` if you want a lighter model for autocomplete and a heavier one for explanations.

### Streaming (Optional Enhancement)
Ollama supports `"stream": true` which sends token-by-token via Server-Sent Events. For the Equation Explainer, streaming can be enabled so the explanation text appears word-by-word in the panel (better UX for longer responses). The Hint and Autocomplete features should remain non-streaming since they need the full response to parse.

---

## Project Structure

```
kinetica/
├── app.py                       # Flask app factory, Jinja filters
├── db.py                        # SQLite init + seed + log_action
├── auth.py                      # Auth blueprint (login, register, decorators)
├── projects.py                  # Project CRUD blueprint
├── assignments.py               # Assignment + submission blueprint
├── admin.py                     # Admin panel blueprint
├── ai.py                        # Ollama AI routes (optional, graceful fallback)
├── schema.sql                   # Full DB schema
├── kinetica.db                  # Auto-created SQLite DB
│
├── templates/
│   ├── base.html                # Nav, layout, KaTeX/Math.js script tags
│   ├── auth/
│   │   ├── login.html
│   │   ├── register.html        # Student registration
│   │   └── register_teacher.html # Teacher registration (invite code)
│   ├── dashboard/
│   │   ├── index.html           # My Graphs + Assignments tabs
│   │   └── project.html         # Graph IDE (sliders, LaTeX, AI buttons)
│   ├── assignments/
│   │   ├── list.html            # Teacher: all assignments
│   │   ├── new.html             # Teacher: create assignment
│   │   ├── edit.html            # Teacher: edit assignment
│   │   ├── submissions.html     # Teacher: view submissions for assignment
│   │   └── work.html            # Student: assignment graph IDE
│   └── admin/
│       ├── index.html           # Stats overview
│       ├── users.html           # User management
│       ├── projects.html        # All projects
│       └── log.html             # Activity log
│
├── static/
│   ├── css/
│   │   └── style.css            # Monochrome design system
│   └── js/
│       ├── grapher.js           # Canvas engine (explicit, implicit, polar, complex, points)
│       ├── sliders.js           # Slider detection, animation loop
│       ├── latex.js             # toLatex preprocessor + KaTeX integration
│       └── ui.js                # Expression list, save/load, AI calls
│
└── requirements.txt
```

---

## Full Database Schema

```sql
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    email         TEXT    NOT NULL UNIQUE,
    password      TEXT    NOT NULL,
    role          TEXT    NOT NULL DEFAULT 'student',  -- 'student' | 'teacher' | 'admin'
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS teacher_invite_codes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT    NOT NULL UNIQUE,
    used_by    INTEGER REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS projects (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT    NOT NULL DEFAULT 'Untitled',
    expressions TEXT    NOT NULL DEFAULT '[]',
    sliders     TEXT    NOT NULL DEFAULT '{}',          -- JSON slider state
    viewport    TEXT    NOT NULL DEFAULT '{"xMin":-10,"xMax":10,"yMin":-10,"yMax":10}',
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS assignments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title        TEXT    NOT NULL,
    description  TEXT,
    starter_expr TEXT    NOT NULL DEFAULT '[]',
    is_active    INTEGER NOT NULL DEFAULT 1,
    due_date     TEXT,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS submissions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    student_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expressions   TEXT    NOT NULL DEFAULT '[]',
    viewport      TEXT    NOT NULL DEFAULT '{}',
    feedback      TEXT,
    submitted_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (assignment_id, student_id)
);

CREATE TABLE IF NOT EXISTS activity_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action     TEXT    NOT NULL,
    detail     TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

---

## Routes

### Auth (`auth.py`)

| Method | Route | Description |
|---|---|---|
| GET/POST | `/login` | Login page |
| GET/POST | `/register` | Student registration |
| GET/POST | `/register/teacher` | Teacher registration (invite code required) |
| GET | `/logout` | Clear session |

### Projects (`projects.py`)

| Method | Route | Description |
|---|---|---|
| GET | `/dashboard` | My Graphs + Assignments tabs |
| GET | `/project/new` | Create blank project |
| GET | `/project/<id>` | Open graph IDE |
| POST | `/project/<id>/save` | Save expressions, sliders, viewport |
| POST | `/project/<id>/delete` | Delete project |

### Assignments (`assignments.py`)

| Method | Route | Description |
|---|---|---|
| GET | `/assignments` | Teacher: list all assignments |
| GET/POST | `/assignments/new` | Teacher: create assignment |
| GET/POST | `/assignments/<id>/edit` | Teacher: edit assignment |
| POST | `/assignments/<id>/toggle` | Teacher: activate/deactivate |
| POST | `/assignments/<id>/delete` | Teacher: delete |
| GET | `/assignments/<id>/submissions` | Teacher: view all student submissions |
| POST | `/assignments/<id>/submissions/<sid>/feedback` | Teacher: add feedback |
| GET | `/assignments/<id>/work` | Student: open assignment IDE |
| POST | `/assignments/<id>/submit` | Student: submit graph |

### Admin (`admin.py`)

| Method | Route | Description |
|---|---|---|
| GET | `/admin` | Stats overview |
| GET | `/admin/users` | All users |
| POST | `/admin/users/<id>/role` | Change user role |
| POST | `/admin/users/<id>/delete` | Delete user |
| GET/POST | `/admin/invite` | Manage teacher invite codes |
| GET | `/admin/projects` | All projects |
| GET | `/admin/log` | Activity log |

### AI (`ai.py`) — optional

| Method | Route | Description |
|---|---|---|
| POST | `/ai/explain` | Explain an expression (LLM) |
| POST | `/ai/hint` | Assignment hint for student |
| POST | `/ai/complete` | Autocomplete partial expression |

---

## Design System — Monochrome Theme

### Palette
```css
:root {
    --bg:        #080808;
    --surface:   #0f0f0f;
    --surface2:  #161616;
    --border:    #222222;
    --border2:   #333333;
    --muted:     #505050;
    --muted2:    #6a6a6a;
    --text:      #d8d8d8;
    --text-dim:  #999999;
    --accent:    #f0f0f0;
    --white:     #ffffff;
    --danger:    #c0392b;
    --danger-dim:#7a2520;

    --font-mono: 'JetBrains Mono', monospace;
    --font-ui:   'Space Grotesk', system-ui, sans-serif;
}
```

### Key UI Patterns
- Graph canvas: `#080808` background, axis lines `#2e2e2e`, grid `#1a1a1a`
- Curves: greyscale auto-assigned, white → mid-grey. Polar and complex curves get the same palette
- Expression rows: LaTeX preview on top (KaTeX), raw input below, slider rows appear inline
- Slider track: thin single-pixel line, thumb is a small filled circle; play button is ▶/⏸ icon
- Role badge on nav: outlined rectangle with role text in monospace uppercase
- Assignment status pill: `NOT STARTED` / `IN PROGRESS` / `SUBMITTED` — monochrome filled

---

## Graph Engine Extensions

### Polar Coordinate Mode
Detected when expression matches `r = f(θ)` or `r = f(theta)`.

```javascript
// Render polar: sample θ from 0 to 4π, convert to (x, y)
for (let theta = 0; theta <= 4 * Math.PI; theta += 0.005) {
  const r = math.evaluate(rhs, { theta, PI: Math.PI });
  const x = r * Math.cos(theta);
  const y = r * Math.sin(theta);
  // map to canvas and draw
}
```

### Point Plotting
Detected when expression matches `(a, b)` literal or `point(a, b)`.

```javascript
// Draw a dot at world coords (a, b)
ctx.beginPath();
ctx.arc(wx(a), wy(b), 4, 0, 2 * Math.PI);
ctx.fill();
```

Points can use slider variables too: `(t, sin(t))` with a `t` slider plots a moving point.

### Complex / Argand Plane Mode
Detected when expression contains `i`, `Re(`, `Im(`, or `z =`.

The canvas renders as an **Argand plane** (x = real axis, y = imaginary axis). Supported forms:
- `z = a + bi` → plots point `(a, b)` on Argand plane
- `|z| = r` → plots circle of radius r (implicit)
- Loci: `Re(z) = c`, `Im(z) = c` → vertical/horizontal lines
- Sets: `|z - (a+bi)| = r` → circle centered at (a,b)

Slider variables work naturally: `z = cos(t) + i*sin(t)` with animated `t` traces the unit circle.

---

## Getting Started

### Requirements
```
Flask>=3.0
Werkzeug>=3.0
requests>=2.31   # for Ollama AI calls (optional, uses stdlib urllib as fallback)
```

### Installation
```bash
git clone <repo>
cd kinetica
pip install -r requirements.txt
python app.py
```

Open `http://localhost:5000`

### Environment Variables
```
SECRET_KEY=your-secret-key
DATABASE_PATH=/path/to/kinetica.db
OLLAMA_URL=http://localhost:11434    # Optional — enables AI features (default if Ollama installed)
OLLAMA_MODEL=gemma3:4b                 # Which Ollama model to use (must be pulled first)
TEACHER_INVITE_CODE=mycode123        # Initial teacher invite code (seeded on first run)
```

### Seed Data (auto on first run)
- Admin: `admin` / `admin123`
- Teacher: `teacher` / `teacher123`
- Student: `student` / `student123`
- Teacher invite code: `KINTEACH2025` (changeable in admin panel)

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Enter` (in expression input) | Confirm expression / add next |
| `Tab` (in expression input) | Trigger AI autocomplete |
| `Ctrl+S` | Save project |
| `Space` | Play/pause all animated sliders |
| Mouse wheel | Zoom in/out |
| Click + drag | Pan |
| Double-click canvas | Reset viewport |

---

## Security

- Passwords hashed with Werkzeug PBKDF2-SHA256
- Sessions via Flask signed cookies
- Route guards: `@login_required`, `@teacher_required`, `@admin_required`
- Teacher registration requires invite code (prevents open signup abuse)
- Math expressions evaluated entirely client-side — no server-side eval
- AI route input sanitized and length-capped (max 500 chars) before Ollama call
- Ollama runs locally — no student data leaves the server

---

## Features

- **Export as PNG** — download canvas as image
- **Assignment due-date enforcement** — auto-close submissions
- **Class groups** — teacher assigns to a specific group
- **Full complex mapping** — visualize `w = f(z)` as domain coloring

---
