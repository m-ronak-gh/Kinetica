/* ui.js — Expression list UI, save/load, AI integration */
'use strict';

let grapher;
let sliderMgr;
let expressions = []; // [{id, expr, visible, color}]
let aiAvailable = false;

async function initIDE(data) {
    // Check AI availability
    try {
        const r = await fetch('/ai/status');
        const d = await r.json();
        aiAvailable = d.available;
    } catch (_) { aiAvailable = false; }

    // Init grapher
    const canvas = document.getElementById('main-canvas');
    grapher = new Grapher(canvas, data.viewport);
    grapher.bindInteraction();

    // Init slider manager
    sliderMgr = new SliderManager(() => {
        grapher.setSliderValues(sliderMgr.getValues());
        grapher.render();
    });

    // Load expressions
    expressions = (data.expressions || []).map((e, i) => ({
        id: e.id || String(i + 1),
        expr: e.expr || '',
        visible: e.visible !== false,
        color: e.color || CURVE_COLORS[i % CURVE_COLORS.length],
    }));
    if (expressions.length === 0) {
        expressions.push({ id: genId(), expr: '', visible: true, color: CURVE_COLORS[0] });
    }

    // Load sliders
    if (data.sliders && Object.keys(data.sliders).length > 0) {
        sliderMgr.load(data.sliders);
    }

    renderExprList();
    syncAndRender();

    // Buttons
    document.getElementById('btn-fit')?.addEventListener('click', () => grapher.fitView());
    document.getElementById('btn-zoom-in')?.addEventListener('click', () => zoom(0.8));
    document.getElementById('btn-zoom-out')?.addEventListener('click', () => zoom(1.25));
    document.getElementById('btn-reset-view')?.addEventListener('click', () => {
        grapher.setViewport({ xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
        grapher.render();
    });
    document.getElementById('btn-add-expr')?.addEventListener('click', addExpression);
    document.getElementById('btn-export')?.addEventListener('click', exportPNG);

    if (data.mode === 'project') {
        document.getElementById('btn-save')?.addEventListener('click', saveProject);
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === 's') { e.preventDefault(); saveProject(); }
        });
    }
    if (data.mode === 'assignment') {
        document.getElementById('btn-submit')?.addEventListener('click', submitAssignment);
        document.getElementById('btn-hint')?.addEventListener('click', getHint);
    }

    // Space to pause/play all
    document.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
            e.preventDefault();
            sliderMgr.pauseAll();
        }
    });
}

function genId() {
    return Math.random().toString(36).slice(2, 8);
}

function zoom(factor) {
    const vp = grapher.getViewport();
    const cx = (vp.xMin + vp.xMax) / 2;
    const cy = (vp.yMin + vp.yMax) / 2;
    const hw = (vp.xMax - vp.xMin) / 2 * factor;
    const hh = (vp.yMax - vp.yMin) / 2 * factor;
    grapher.setViewport({ xMin: cx - hw, xMax: cx + hw, yMin: cy - hh, yMax: cy + hh });
    grapher.render();
}

function addExpression() {
    const newExpr = { id: genId(), expr: '', visible: true, color: CURVE_COLORS[expressions.length % CURVE_COLORS.length] };
    expressions.push(newExpr);
    renderExprList();
    // Focus last input
    const inputs = document.querySelectorAll('.expr-input');
    if (inputs.length) inputs[inputs.length - 1].focus();
}

function renderExprList() {
    const list = document.getElementById('expr-list');
    if (!list) return;
    list.innerHTML = '';
    expressions.forEach((e, i) => {
        const row = document.createElement('div');
        row.className = 'expr-row' + (e.visible ? '' : ' expr-hidden');
        row.dataset.id = e.id;
        row.innerHTML = `
            <div class="expr-latex" data-id="${e.id}"></div>
            <div class="expr-input-row">
                <div class="expr-color-dot" style="background:${e.color}" data-id="${e.id}" title="Toggle"></div>
                <input type="text" class="expr-input" value="${escHtml(e.expr)}" placeholder="y = sin(x)" data-id="${e.id}">
                <div class="expr-btns">
                    ${aiAvailable ? `<button class="expr-btn-ai" data-id="${e.id}" title="Explain">✦</button>` : ''}
                    <button class="expr-btn-del" data-id="${e.id}" title="Remove">×</button>
                </div>
            </div>
            <div class="expr-sliders" data-id="${e.id}"></div>
            <div class="expr-explain" data-id="${e.id}" style="display:none"></div>
            <div class="expr-autocomplete" data-id="${e.id}"></div>
        `;
        list.appendChild(row);

        // Render LaTeX preview
        const latexEl = row.querySelector('.expr-latex');
        if (e.expr) renderLatex(e.expr, latexEl);
        else latexEl.innerHTML = '';

        // Bind input
        const input = row.querySelector('.expr-input');
        input.addEventListener('input', () => onExprInput(e.id, input.value));
        input.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); addExpression(); }
            if (ev.key === 'Tab') { ev.preventDefault(); triggerAutocomplete(e.id, input.value); }
        });
        input.addEventListener('blur', () => {
            // Clear autocomplete on blur (delayed to allow click)
            setTimeout(() => {
                const ac = row.querySelector('.expr-autocomplete');
                if (ac) ac.innerHTML = '';
            }, 200);
        });

        // Color dot / visibility toggle
        row.querySelector('.expr-color-dot').addEventListener('click', () => {
            const idx = expressions.findIndex(ex => ex.id === e.id);
            if (idx >= 0) {
                expressions[idx].visible = !expressions[idx].visible;
                renderExprList();
                syncAndRender();
            }
        });

        // Delete
        row.querySelector('.expr-btn-del').addEventListener('click', () => {
            expressions = expressions.filter(ex => ex.id !== e.id);
            if (expressions.length === 0) addExpression();
            else { renderExprList(); syncAndRender(); }
        });

        // AI explain
        const aiBtn = row.querySelector('.expr-btn-ai');
        if (aiBtn) aiBtn.addEventListener('click', () => explainExpr(e.id, e.expr));

        // Render sliders
        const freeVars = detectFreeVars(e.expr);
        sliderMgr.syncVars(freeVars);
        const slidersEl = row.querySelector('.expr-sliders');
        freeVars.forEach(v => sliderMgr.buildSliderUI(v, slidersEl));
    });
}

function onExprInput(id, value) {
    const idx = expressions.findIndex(e => e.id === id);
    if (idx < 0) return;
    expressions[idx].expr = value;
    // Update latex preview
    const latexEl = document.querySelector(`.expr-latex[data-id="${id}"]`);
    if (latexEl) { if (value) renderLatex(value, latexEl); else latexEl.innerHTML = ''; }
    // Update sliders
    const freeVars = detectFreeVars(value);
    sliderMgr.syncVars(freeVars);
    const slidersEl = document.querySelector(`.expr-sliders[data-id="${id}"]`);
    if (slidersEl) {
        slidersEl.innerHTML = '';
        freeVars.forEach(v => sliderMgr.buildSliderUI(v, slidersEl));
    }
    syncAndRender();
}

function syncAndRender() {
    const exprs = expressions.map((e, i) => ({
        ...e,
        color: e.color || CURVE_COLORS[i % CURVE_COLORS.length],
    }));
    grapher.setExpressions(exprs);
    grapher.setSliderValues(sliderMgr.getValues());
    grapher.render();
}

async function saveProject() {
    const titleEl = document.getElementById('project-title');
    const title = titleEl ? titleEl.value.trim() || 'Untitled' : 'Untitled';
    const statusEl = document.getElementById('save-status');
    if (statusEl) { statusEl.textContent = 'Saving…'; statusEl.className = 'save-status saving'; }
    try {
        const resp = await fetch(`/project/${window.PROJECT_DATA?.id || PROJECT_DATA.id}/save`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title,
                expressions,
                sliders: sliderMgr.serialize(),
                viewport: grapher.getViewport(),
            }),
        });
        const data = await resp.json();
        if (statusEl) { statusEl.textContent = data.ok ? 'Saved ✓' : 'Error'; statusEl.className = 'save-status ' + (data.ok ? 'saved' : 'error'); }
        setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 2000);
    } catch (_) {
        if (statusEl) { statusEl.textContent = 'Save failed'; statusEl.className = 'save-status error'; }
    }
}

async function submitAssignment() {
    const statusEl = document.getElementById('save-status');
    if (statusEl) { statusEl.textContent = 'Submitting…'; statusEl.className = 'save-status saving'; }
    try {
        const resp = await fetch(`/assignments/${PROJECT_DATA.assignmentId}/submit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expressions, viewport: grapher.getViewport() }),
        });
        const data = await resp.json();
        if (statusEl) { statusEl.textContent = data.ok ? 'Submitted ✓' : 'Error'; statusEl.className = 'save-status ' + (data.ok ? 'saved' : 'error'); }
    } catch (_) {
        if (statusEl) { statusEl.textContent = 'Submit failed'; statusEl.className = 'save-status error'; }
    }
}

async function getHint() {
    const panel = document.getElementById('hint-panel');
    const textEl = document.getElementById('hint-text');
    const remEl = document.getElementById('hint-remaining');
    if (!panel) return;
    panel.style.display = 'block';
    textEl.textContent = 'Getting hint…';
    try {
        const resp = await fetch('/ai/hint', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                assignment_id: PROJECT_DATA.assignmentId,
                expressions: expressions.map(e => e.expr).filter(Boolean),
            }),
        });
        const data = await resp.json();
        if (data.limit_reached && !data.hint) {
            textEl.textContent = 'Hint limit reached (3/3).';
            document.getElementById('btn-hint').disabled = true;
        } else {
            textEl.textContent = data.hint;
            if (remEl) remEl.textContent = `${data.hints_used}/3 hints used`;
        }
    } catch (_) {
        textEl.textContent = 'AI unavailable.';
    }
}

async function explainExpr(id, expr) {
    const explainEl = document.querySelector(`.expr-explain[data-id="${id}"]`);
    if (!explainEl) return;
    explainEl.style.display = 'block';
    explainEl.innerHTML = '<span class="explain-loading">✦ Thinking…</span>';
    try {
        const resp = await fetch('/ai/explain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expr }),
        });
        const data = await resp.json();
        explainEl.innerHTML = `<span class="explain-label">✦</span> <span class="explain-text">${escHtml(data.explanation || 'No explanation.')}</span>`;
    } catch (_) {
        explainEl.textContent = 'AI unavailable.';
    }
}

let autocompleteTimeout;
async function triggerAutocomplete(id, partial) {
    clearTimeout(autocompleteTimeout);
    autocompleteTimeout = setTimeout(async () => {
        if (!partial.trim()) return;
        try {
            const resp = await fetch('/ai/complete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ partial }),
            });
            const data = await resp.json();
            const ac = document.querySelector(`.expr-autocomplete[data-id="${id}"]`);
            if (!ac) return;
            ac.innerHTML = '';
            (data.suggestions || []).forEach(s => {
                const chip = document.createElement('button');
                chip.className = 'autocomplete-chip';
                chip.textContent = s;
                chip.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    const idx = expressions.findIndex(ex => ex.id === id);
                    if (idx >= 0) {
                        expressions[idx].expr = s;
                        renderExprList();
                        syncAndRender();
                        // Focus the input
                        const input = document.querySelector(`.expr-input[data-id="${id}"]`);
                        if (input) { input.value = s; input.focus(); }
                    }
                    ac.innerHTML = '';
                });
                ac.appendChild(chip);
            });
        } catch (_) {}
    }, 400);
}

function exportPNG() {
    const link = document.createElement('a');
    link.download = 'kinetica-graph.png';
    link.href = document.getElementById('main-canvas').toDataURL();
    link.click();
}

function escHtml(s) {
    if (!s) return '';
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}