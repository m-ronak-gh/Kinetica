/* latex.js — toLatex preprocessor + KaTeX integration */
'use strict';

function toLatex(expr) {
    if (!expr) return '';
    let s = expr.trim();

    // Greek letters
    s = s.replace(/\btheta\b/g, '\\theta');
    s = s.replace(/\balpha\b/g, '\\alpha');
    s = s.replace(/\bbeta\b/g, '\\beta');
    s = s.replace(/\bgamma\b/g, '\\gamma');
    s = s.replace(/\blambda\b/g, '\\lambda');
    s = s.replace(/\bphi\b/g, '\\phi');
    s = s.replace(/\bpsi\b/g, '\\psi');
    s = s.replace(/\bomega\b/g, '\\omega');
    s = s.replace(/\bPI\b/g, '\\pi');
    s = s.replace(/\bpi\b/g, '\\pi');

    // Trig / math functions
    ['sin','cos','tan','cot','sec','csc','asin','acos','atan','sinh','cosh','tanh',
     'exp','log','ln','arg','Re','Im'].forEach(fn => {
        s = s.replace(new RegExp(`\\b${fn}\\b`, 'g'), `\\${fn}`);
    });
    s = s.replace(/\\Re/g, '\\operatorname{Re}');
    s = s.replace(/\\Im/g, '\\operatorname{Im}');
    s = s.replace(/\bsqrt\(/g, '\\sqrt{').replace(/\babs\(/g, '\\left|').replace(/\bceil\(/g, '\\lceil ').replace(/\bfloor\(/g, '\\lfloor ');

    // Powers: x^2 → x^{2}, x^(n+1) → x^{n+1}
    s = s.replace(/\^(\([^)]+\))/g, (_, g) => `^{${g.slice(1,-1)}}`);
    s = s.replace(/\^([a-zA-Z0-9.]+)/g, (_, g) => `^{${g}}`);

    // Simple fractions a/b where a and b are simple tokens
    s = s.replace(/([a-zA-Z0-9]+)\s*\/\s*([a-zA-Z0-9]+)/g, '\\frac{$1}{$2}');

    // Implicit multiplication: 2x → 2x (leave as is, KaTeX handles)

    // Operators
    s = s.replace(/\*/g, '\\cdot ');
    s = s.replace(/<=/g, '\\leq ');
    s = s.replace(/>=/g, '\\geq ');
    s = s.replace(/!=/g, '\\neq ');

    return s;
}

function renderLatex(expr, domNode) {
    const latex = toLatex(expr);
    try {
        katex.render(latex, domNode, {
            throwOnError: false,
            displayMode: false,
            output: 'html',
        });
    } catch (_) {
        domNode.textContent = expr;
    }
}