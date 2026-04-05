/* grapher.js — Kinetica canvas rendering engine */
'use strict';

const CURVE_COLORS = [
    '#e8e8e8', '#aaaaaa', '#777777', '#cccccc',
    '#999999', '#555555', '#dddddd', '#888888'
];

class Grapher {
    constructor(canvas, viewport) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.viewport = Object.assign({ xMin: -10, xMax: 10, yMin: -10, yMax: 10 }, viewport);
        this.expressions = [];
        this.sliderValues = {};
        this._dragging = false;
        this._lastMouse = null;
        this._resizeObserver = null;
        this._setupResize();
    }

    _setupResize() {
        const resize = () => {
            const wrap = this.canvas.parentElement;
            if (!wrap) return;
            const newW = wrap.clientWidth;
            const newH = wrap.clientHeight;
            if (newW === 0 || newH === 0) return;

            // Keep world-units-per-pixel constant on the X axis;
            // adjust Y range so units are square on screen.
            const { xMin, xMax } = this.viewport;
            const unitsPerPxX = (xMax - xMin) / newW;
            const halfYWorld   = (newH * unitsPerPxX) / 2;
            const yCentre      = (this.viewport.yMin + this.viewport.yMax) / 2;

            this.canvas.width  = newW;
            this.canvas.height = newH;

            // Only adjust y if the canvas already had a size (not first paint)
            if (this.canvas.width > 0) {
                this.viewport.yMin = yCentre - halfYWorld;
                this.viewport.yMax = yCentre + halfYWorld;
            }

            this.render();
        };
        this._resizeObserver = new ResizeObserver(resize);
        if (this.canvas.parentElement) {
            this._resizeObserver.observe(this.canvas.parentElement);
        }
        resize();
    }

    destroy() {
        if (this._resizeObserver) this._resizeObserver.disconnect();
    }

    addExpression(expr) { this.expressions.push(expr); }
    setExpressions(exprs) { this.expressions = exprs; }
    setSliderValues(vals) { this.sliderValues = vals; }
    getViewport() { return { ...this.viewport }; }
    setViewport(vp) {
        this.viewport = { ...this.viewport, ...vp };
        // Re-correct y range for square units after an explicit viewport set
        this._squareViewport();
    }

    // Ensure y range matches x units-per-pixel so grid cells are square
    _squareViewport() {
        const W = this.canvas.width;
        const H = this.canvas.height;
        if (!W || !H) return;
        const { xMin, xMax } = this.viewport;
        const unitsPerPxX = (xMax - xMin) / W;
        const halfYWorld  = (H * unitsPerPxX) / 2;
        const yCentre     = (this.viewport.yMin + this.viewport.yMax) / 2;
        this.viewport.yMin = yCentre - halfYWorld;
        this.viewport.yMax = yCentre + halfYWorld;
    }

    // World → canvas
    wx(x) {
        const { xMin, xMax } = this.viewport;
        return (x - xMin) / (xMax - xMin) * this.canvas.width;
    }
    wy(y) {
        const { yMin, yMax } = this.viewport;
        return (1 - (y - yMin) / (yMax - yMin)) * this.canvas.height;
    }
    // Canvas → world
    cxToW(px) {
        const { xMin, xMax } = this.viewport;
        return xMin + (px / this.canvas.width) * (xMax - xMin);
    }
    cyToW(py) {
        const { yMin, yMax } = this.viewport;
        return yMax - (py / this.canvas.height) * (yMax - yMin);
    }

    render() {
        const ctx = this.ctx;
        const w = this.canvas.width;
        const h = this.canvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#080808';
        ctx.fillRect(0, 0, w, h);
        this._drawGrid();
        this._drawAxes();
        this.expressions.forEach((e, i) => {
            if (e.visible === false) return;
            const color = e.color || CURVE_COLORS[i % CURVE_COLORS.length];
            try { this._drawExpression(e.expr, color, e.id); } catch (_) {}
        });
    }

    _drawGrid() {
        const ctx = this.ctx;
        const { xMin, xMax, yMin, yMax } = this.viewport;
        const W = this.canvas.width;
        const H = this.canvas.height;

        // Since _squareViewport keeps units-per-px equal on both axes,
        // a single step value produces square grid cells.
        const unitsPerPx = (xMax - xMin) / W;
        const step = this._niceStep(unitsPerPx * 80); // aim ~80px between lines

        ctx.strokeStyle = '#1a1a1a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = Math.ceil(xMin / step) * step; x <= xMax + step * 0.01; x += step) {
            const px = this.wx(x);
            ctx.moveTo(px, 0); ctx.lineTo(px, H);
        }
        for (let y = Math.ceil(yMin / step) * step; y <= yMax + step * 0.01; y += step) {
            const py = this.wy(y);
            ctx.moveTo(0, py); ctx.lineTo(W, py);
        }
        ctx.stroke();

        // Labels
        ctx.fillStyle = '#444';
        ctx.font = '10px JetBrains Mono, monospace';
        const ox = this.wx(0);
        const oy = this.wy(0);

        ctx.textAlign = 'center';
        for (let x = Math.ceil(xMin / step) * step; x <= xMax + step * 0.01; x += step) {
            if (Math.abs(x) < step * 0.1) continue;
            const px = this.wx(x);
            const ly = Math.min(Math.max(oy + 12, 12), H - 4);
            ctx.fillText(this._fmtNum(x), px, ly);
        }
        ctx.textAlign = 'right';
        for (let y = Math.ceil(yMin / step) * step; y <= yMax + step * 0.01; y += step) {
            if (Math.abs(y) < step * 0.1) continue;
            const py = this.wy(y);
            const lx = Math.min(Math.max(ox - 4, 4), W - 4);
            ctx.fillText(this._fmtNum(y), lx, py + 4);
        }
    }

    _drawAxes() {
        const ctx = this.ctx;
        ctx.strokeStyle = '#2e2e2e';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const ox = this.wx(0);
        const oy = this.wy(0);
        ctx.moveTo(ox, 0); ctx.lineTo(ox, this.canvas.height);
        ctx.moveTo(0, oy); ctx.lineTo(this.canvas.width, oy);
        ctx.stroke();
    }

    _niceStep(rough) {
        const pow = Math.pow(10, Math.floor(Math.log10(rough)));
        const frac = rough / pow;
        if (frac < 1.5) return pow;
        if (frac < 3.5) return 2 * pow;
        if (frac < 7.5) return 5 * pow;
        return 10 * pow;
    }

    _fmtNum(n) {
        if (Math.abs(n) >= 1000 || (Math.abs(n) < 0.01 && n !== 0)) return n.toExponential(1);
        return parseFloat(n.toPrecision(4)).toString();
    }

    _scope(extraVars) {
        return Object.assign({ PI: Math.PI, E: Math.E, pi: Math.PI, e: Math.E }, this.sliderValues, extraVars || {});
    }

    _drawExpression(expr, color, id) {
        if (!expr || !expr.trim()) return;
        expr = expr.trim();

        // Point: (a, b)
        const pointMatch = expr.match(/^\(\s*([^,]+),\s*([^)]+)\s*\)$/);
        if (pointMatch) {
            const ax = this._safeEval(pointMatch[1], this._scope());
            const ay = this._safeEval(pointMatch[2], this._scope());
            if (ax !== null && ay !== null && isFinite(ax) && isFinite(ay)) {
                this._drawPoint(ax, ay, color);
            }
            return;
        }

        // Polar: r = f(θ)
        const polarMatch = expr.match(/^r\s*=\s*(.+)$/);
        if (polarMatch) {
            this._drawPolar(polarMatch[1], color);
            return;
        }

        // Parametric: x = f(t), y = g(t)
        const paramMatch = expr.match(/^x\s*=\s*(.+?),\s*y\s*=\s*(.+)$/i);
        if (paramMatch) {
            this._drawParametric(paramMatch[1], paramMatch[2], color);
            return;
        }

        const eqMatch = expr.match(/^(.+?)\s*([<>]=?|=)\s*(.+)$/);
        if (eqMatch) {
            const lhs = eqMatch[1];
            const op  = eqMatch[2];
            const rhs = eqMatch[3];

            // Complex / z = ...
            if (expr.includes('z') || expr.match(/\bi\b/)) {
                this._drawComplex(expr, color);
                return;
            }

            const yExplicit = lhs.trim() === 'y';
            const xExplicit = lhs.trim() === 'x';

            if (yExplicit && op === '=') { this._drawExplicit('y', rhs, color); return; }
            if (xExplicit && op === '=') { this._drawExplicit('x', rhs, color); return; }

            if (yExplicit && (op === '>' || op === '>=' || op === '<' || op === '<=')) {
                this._drawInequality(rhs, op, color);
                return;
            }

            this._drawImplicit(lhs, rhs, op, color);
            return;
        }

        this._drawExplicit('y', expr, color);
    }

    _drawExplicit(axis, rhs, color) {
        const ctx = this.ctx;
        const { xMin, xMax, yMin, yMax } = this.viewport;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();

        if (axis === 'y') {
            const steps = this.canvas.width;
            let started = false;
            for (let i = 0; i <= steps; i++) {
                const x = xMin + (i / steps) * (xMax - xMin);
                const y = this._safeEval(rhs, this._scope({ x }));
                if (y === null || !isFinite(y)) { started = false; continue; }
                const px = this.wx(x), py = this.wy(y);
                if (!started) { ctx.moveTo(px, py); started = true; }
                else ctx.lineTo(px, py);
            }
        } else {
            const steps = this.canvas.height;
            let started = false;
            for (let i = 0; i <= steps; i++) {
                const y = yMax - (i / steps) * (yMax - yMin);
                const x = this._safeEval(rhs, this._scope({ y }));
                if (x === null || !isFinite(x)) { started = false; continue; }
                const px = this.wx(x), py = this.wy(y);
                if (!started) { ctx.moveTo(px, py); started = true; }
                else ctx.lineTo(px, py);
            }
        }
        ctx.stroke();
    }

    _drawParametric(xExpr, yExpr, color) {
        const ctx = this.ctx;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const steps = 1000;
        let started = false;
        for (let i = 0; i <= steps; i++) {
            const t = -2 * Math.PI + (i / steps) * 4 * Math.PI;
            const x = this._safeEval(xExpr, this._scope({ t }));
            const y = this._safeEval(yExpr, this._scope({ t }));
            if (x === null || y === null || !isFinite(x) || !isFinite(y)) { started = false; continue; }
            const px = this.wx(x), py = this.wy(y);
            if (!started) { ctx.moveTo(px, py); started = true; }
            else ctx.lineTo(px, py);
        }
        ctx.stroke();
    }

    _drawPolar(rExpr, color) {
        const ctx = this.ctx;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let started = false;
        for (let theta = 0; theta <= 4 * Math.PI; theta += 0.005) {
            const r = this._safeEval(rExpr, this._scope({ theta, t: theta }));
            if (r === null || !isFinite(r)) { started = false; continue; }
            const x = r * Math.cos(theta);
            const y = r * Math.sin(theta);
            const px = this.wx(x), py = this.wy(y);
            if (!started) { ctx.moveTo(px, py); started = true; }
            else ctx.lineTo(px, py);
        }
        ctx.stroke();
    }

    _drawImplicit(lhs, rhs, op, color) {
        const ctx = this.ctx;
        const { xMin, xMax, yMin, yMax } = this.viewport;
        const res = 300;
        const dx = (xMax - xMin) / res;
        const dy = (yMax - yMin) / res;

        const grid = [];
        for (let j = 0; j <= res; j++) {
            grid[j] = [];
            for (let i = 0; i <= res; i++) {
                const x = xMin + i * dx;
                const y = yMax - j * dy;
                const lv = this._safeEval(lhs, this._scope({ x, y }));
                const rv = this._safeEval(rhs, this._scope({ x, y }));
                grid[j][i] = (lv !== null && rv !== null) ? lv - rv : NaN;
            }
        }

        if (op === '=' || op === '>=' || op === '<=') {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let j = 0; j < res; j++) {
                for (let i = 0; i < res; i++) {
                    const v00 = grid[j][i], v10 = grid[j][i+1];
                    const v01 = grid[j+1][i];
                    if ([v00,v10,v01,grid[j+1][i+1]].some(isNaN)) continue;
                    if ((v00 >= 0) !== (v10 >= 0)) {
                        const t = v00 / (v00 - v10);
                        const px = this.wx(xMin + (i+t)*dx);
                        const py1 = this.wy(yMax - j*dy), py2 = this.wy(yMax - (j+1)*dy);
                        ctx.moveTo(px, py1); ctx.lineTo(px, py2);
                    }
                    if ((v00 >= 0) !== (v01 >= 0)) {
                        const t = v00 / (v00 - v01);
                        const py = this.wy(yMax - (j+t)*dy);
                        const px1 = this.wx(xMin + i*dx), px2 = this.wx(xMin + (i+1)*dx);
                        ctx.moveTo(px1, py); ctx.lineTo(px2, py);
                    }
                }
            }
            ctx.stroke();
        }

        if (op === '>' || op === '>=' || op === '<' || op === '<=') {
            for (let j = 0; j < res; j++) {
                for (let i = 0; i < res; i++) {
                    const v = grid[j][i];
                    if (isNaN(v)) continue;
                    const cond = (op === '>' || op === '>=') ? v > 0 : v < 0;
                    if (!cond) continue;
                    const px1 = Math.round(this.wx(xMin + i*dx));
                    const px2 = Math.round(this.wx(xMin + (i+1)*dx));
                    const py1 = Math.round(this.wy(yMax - j*dy));
                    const py2 = Math.round(this.wy(yMax - (j+1)*dy));
                    ctx.fillStyle = 'rgba(200,200,200,0.06)';
                    ctx.fillRect(px1, py2, px2-px1, py1-py2);
                }
            }
        }
    }

    _drawInequality(rhs, op, color) {
        const ctx = this.ctx;
        const { xMin, xMax, yMin, yMax } = this.viewport;
        const steps = 200;
        for (let i = 0; i < steps; i++) {
            const x = xMin + (i / steps) * (xMax - xMin);
            const yVal = this._safeEval(rhs, this._scope({ x }));
            if (yVal === null || !isFinite(yVal)) continue;
            const py   = this.wy(yVal);
            const pTop = this.wy(yMax), pBot = this.wy(yMin);
            const pxW  = this.wx(xMin + ((i + 1) / steps) * (xMax - xMin)) - this.wx(x);
            ctx.fillStyle = 'rgba(200,200,200,0.06)';
            if (op === '>' || op === '>=') ctx.fillRect(this.wx(x), pTop, pxW, py - pTop);
            else ctx.fillRect(this.wx(x), py, pxW, pBot - py);
        }
        this._drawExplicit('y', rhs, color);
    }

    _drawPoint(ax, ay, color) {
        const ctx = this.ctx;
        const px = this.wx(ax), py = this.wy(ay);
        ctx.fillStyle = color;
        ctx.strokeStyle = '#080808';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = '11px JetBrains Mono, monospace';
        ctx.fillText(`(${this._fmtNum(ax)}, ${this._fmtNum(ay)})`, px + 8, py - 8);
    }

    _drawComplex(expr, color) {
        const zEq = expr.match(/^z\s*=\s*(.+)$/);
        if (zEq) {
            const abMatch = zEq[1].match(/^([\d.eE+\-]+)\s*([+\-])\s*([\d.eE+\-]*)i$/);
            if (abMatch) {
                const re   = parseFloat(abMatch[1]);
                const sign = abMatch[2] === '-' ? -1 : 1;
                const im   = sign * (abMatch[3] ? parseFloat(abMatch[3]) : 1);
                this._drawPoint(re, im, color);
                return;
            }
        }
        const modMatch = expr.match(/^\|z\|\s*=\s*([\d.]+)$/);
        if (modMatch) {
            const r = parseFloat(modMatch[1]);
            this._drawImplicit('x^2 + y^2', `${r*r}`, '=', color);
        }
    }

    _safeEval(expr, scope) {
        try {
            let e = expr.replace(/\bPI\b/g, 'pi').replace(/\^/g, '^');
            const result = math.evaluate(e, scope);
            if (typeof result === 'number') return result;
            if (result && typeof result.re === 'number') return result.re;
            return null;
        } catch (_) { return null; }
    }

    bindInteraction() {
        const canvas = this.canvas;

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const factor = e.deltaY > 0 ? 1.15 : 0.87;
            const mx = this.cxToW(e.offsetX);
            const my = this.cyToW(e.offsetY);
            const { xMin, xMax, yMin, yMax } = this.viewport;
            this.viewport = {
                xMin: mx + (xMin - mx) * factor,
                xMax: mx + (xMax - mx) * factor,
                yMin: my + (yMin - my) * factor,
                yMax: my + (yMax - my) * factor,
            };
            this.render();
        }, { passive: false });

        canvas.addEventListener('mousedown', (e) => {
            this._dragging = true;
            this._lastMouse = { x: e.clientX, y: e.clientY };
            canvas.style.cursor = 'grabbing';
        });
        canvas.addEventListener('mousemove', (e) => {
            const wx = this.cxToW(e.offsetX);
            const wy = this.cyToW(e.offsetY);
            const coordsEl = document.getElementById('coords-display');
            if (coordsEl) coordsEl.textContent = `x: ${wx.toFixed(3)}, y: ${wy.toFixed(3)}`;
            if (!this._dragging) return;
            const dx = (e.clientX - this._lastMouse.x) / this.canvas.width  * (this.viewport.xMax - this.viewport.xMin);
            const dy = (e.clientY - this._lastMouse.y) / this.canvas.height * (this.viewport.yMax - this.viewport.yMin);
            this._lastMouse = { x: e.clientX, y: e.clientY };
            this.viewport.xMin -= dx; this.viewport.xMax -= dx;
            this.viewport.yMin += dy; this.viewport.yMax += dy;
            this.render();
        });
        canvas.addEventListener('mouseup',    () => { this._dragging = false; canvas.style.cursor = 'crosshair'; });
        canvas.addEventListener('mouseleave', () => { this._dragging = false; canvas.style.cursor = 'crosshair'; });
        canvas.addEventListener('dblclick',   () => {
            // Reset x range, let _squareViewport correct y
            this.viewport = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
            this._squareViewport();
            this.render();
        });
        canvas.style.cursor = 'crosshair';
    }

    fitView() {
        const { xMin, xMax } = this.viewport;
        let yMin = Infinity, yMax = -Infinity;
        this.expressions.forEach(e => {
            if (!e.expr || e.visible === false) return;
            const m = e.expr.match(/^y\s*=\s*(.+)$/);
            if (!m) return;
            for (let i = 0; i <= 200; i++) {
                const x = xMin + (i / 200) * (xMax - xMin);
                const y = this._safeEval(m[1], this._scope({ x }));
                if (y !== null && isFinite(y)) { yMin = Math.min(yMin, y); yMax = Math.max(yMax, y); }
            }
        });
        if (isFinite(yMin) && isFinite(yMax) && yMax > yMin) {
            const pad = (yMax - yMin) * 0.15;
            const yCentre = (yMin + yMax) / 2;
            // Set x range to preserve square units given new y span
            const W = this.canvas.width, H = this.canvas.height;
            const ySpan = (yMax - yMin) + pad * 2;
            const xSpan = ySpan * (W / H);
            const xCentre = (this.viewport.xMin + this.viewport.xMax) / 2;
            this.viewport = {
                xMin: xCentre - xSpan / 2,
                xMax: xCentre + xSpan / 2,
                yMin: yCentre - ySpan / 2,
                yMax: yCentre + ySpan / 2,
            };
            this.render();
        }
    }
}