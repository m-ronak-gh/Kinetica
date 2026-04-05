/* sliders.js — Variable slider detection and animation */
'use strict';

const RESERVED_VARS = new Set(['x', 'y', 't', 'r', 'theta', 'z', 'i', 'e', 'pi', 'PI', 'E']);

function detectFreeVars(expr) {
    if (!expr) return [];
    // Tokenize: find bare lowercase single-letter or multi-letter variables
    // that aren't reserved and aren't function names
    const MATH_FN = new Set(['sin','cos','tan','asin','acos','atan','sinh','cosh','tanh',
        'sqrt','abs','log','log10','exp','floor','ceil','round','min','max','pow',
        'Re','Im','arg','conj','mod','sign']);
    const vars = new Set();
    const tokens = expr.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
    tokens.forEach(tok => {
        if (!RESERVED_VARS.has(tok) && !MATH_FN.has(tok) && !/^[A-Z]/.test(tok)) {
            vars.add(tok);
        }
    });
    // Remove LHS variables (y, x in y=... or x=...)
    const lhsMatch = expr.match(/^([a-zA-Z]+)\s*=/);
    if (lhsMatch) vars.delete(lhsMatch[1]);
    return Array.from(vars);
}

class SliderManager {
    constructor(onUpdate) {
        this.sliders = {}; // varName → slider state
        this.onUpdate = onUpdate; // called whenever slider values change
        this._rafHandles = {};
    }

    // Get current values as {varName: value}
    getValues() {
        const vals = {};
        Object.values(this.sliders).forEach(s => { vals[s.varName] = s.value; });
        return vals;
    }

    // Ensure sliders exist for the given var names
    syncVars(varNames) {
        const existing = new Set(Object.keys(this.sliders));
        varNames.forEach(v => {
            if (!existing.has(v)) {
                this.sliders[v] = {
                    varName: v,
                    value: 1.0,
                    min: -10,
                    max: 10,
                    step: 0.1,
                    playing: false,
                    direction: 1,
                    loopMode: 'pingpong',
                };
            }
        });
    }

    buildSliderUI(varName, container) {
        const s = this.sliders[varName];
        if (!s) return;
        const row = document.createElement('div');
        row.className = 'slider-row';
        row.dataset.var = varName;
        row.innerHTML = `
            <div class="slider-header">
                <span class="slider-var">${varName}</span>
                <button class="slider-play-btn" title="Play/Pause">▶</button>
                <button class="slider-stop-btn" title="Stop">■</button>
                <span class="slider-value-display">${s.value.toFixed(2)}</span>
            </div>
            <div class="slider-track-row">
                <input type="number" class="slider-min" value="${s.min}" step="1" title="Min">
                <input type="range" class="slider-track" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.value}">
                <input type="number" class="slider-max" value="${s.max}" step="1" title="Max">
            </div>
            <div class="slider-settings-row">
                <label class="slider-setting">step
                    <input type="number" class="slider-step" value="${s.step}" min="0.001" step="0.01">
                </label>
                <label class="slider-setting">loop
                    <select class="slider-loop">
                        <option value="pingpong" ${s.loopMode==='pingpong'?'selected':''}>↔</option>
                        <option value="oneshot" ${s.loopMode==='oneshot'?'selected':''}>→</option>
                    </select>
                </label>
            </div>
        `;
        const track = row.querySelector('.slider-track');
        const valDisplay = row.querySelector('.slider-value-display');
        const playBtn = row.querySelector('.slider-play-btn');
        const stopBtn = row.querySelector('.slider-stop-btn');

        track.addEventListener('input', () => {
            s.value = parseFloat(track.value);
            valDisplay.textContent = s.value.toFixed(2);
            this.onUpdate();
        });
        row.querySelector('.slider-min').addEventListener('change', (e) => {
            s.min = parseFloat(e.target.value);
            track.min = s.min;
        });
        row.querySelector('.slider-max').addEventListener('change', (e) => {
            s.max = parseFloat(e.target.value);
            track.max = s.max;
        });
        row.querySelector('.slider-step').addEventListener('change', (e) => {
            s.step = parseFloat(e.target.value);
            track.step = s.step;
        });
        row.querySelector('.slider-loop').addEventListener('change', (e) => {
            s.loopMode = e.target.value;
        });
        playBtn.addEventListener('click', () => {
            if (s.playing) {
                s.playing = false;
                playBtn.textContent = '▶';
            } else {
                s.playing = true;
                playBtn.textContent = '⏸';
                this._animate(varName, track, valDisplay, playBtn);
            }
        });
        stopBtn.addEventListener('click', () => {
            s.playing = false;
            s.value = s.min;
            s.direction = 1;
            track.value = s.value;
            valDisplay.textContent = s.value.toFixed(2);
            playBtn.textContent = '▶';
            this.onUpdate();
        });
        container.appendChild(row);
    }

    _animate(varName, track, valDisplay, playBtn) {
        const s = this.sliders[varName];
        if (!s || !s.playing) return;

        s.value += s.step * s.direction;
        if (s.value >= s.max) {
            if (s.loopMode === 'pingpong') { s.direction = -1; s.value = s.max; }
            else { s.playing = false; playBtn.textContent = '▶'; s.value = s.max; }
        }
        if (s.value <= s.min) {
            if (s.loopMode === 'pingpong') { s.direction = 1; s.value = s.min; }
            else { s.playing = false; playBtn.textContent = '▶'; s.value = s.min; }
        }
        track.value = s.value;
        valDisplay.textContent = s.value.toFixed(2);
        this.onUpdate();
        if (s.playing) requestAnimationFrame(() => this._animate(varName, track, valDisplay, playBtn));
    }

    pauseAll() {
        Object.values(this.sliders).forEach(s => { s.playing = false; });
    }

    serialize() {
        return JSON.parse(JSON.stringify(this.sliders));
    }

    load(data) {
        if (data) this.sliders = data;
    }
}