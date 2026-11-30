
import { db } from './supabase.js';

// Configurações e autenticação
const $ = id => document.getElementById(id);
const money = value => value.toLocaleString('pt-BR', {
    style: 'currency', currency: 'BRL'
});

document.body.classList.toggle('dark', localStorage.getItem('theme') === 'dark');
$('theme').onclick = () => {
    document.body.classList.toggle('dark');
    localStorage.setItem('theme', document.body.classList.contains('dark') ? 'dark' : 'light');
};
$('logout').onclick = async () => {
    await db.auth.signOut();
    location.href = '../index.html';
};

async function init() {
    try {
        const { data: { user }, error } = await db.auth.getUser();
        if (error || !user) throw new Error('Sessão inválida');
        const result = await db.from('profiles').select('email,approved,role').eq('id', user.id).single();
        if (result.error || !result.data?.approved) throw new Error('Acesso não autorizado');
        $('identity').textContent = result.data.email + ' · ' + (result.data.role === 'admin' ? 'Administrador' : 'Colaborador');
        $('main').hidden = false;
    } catch (error) {
        await db.auth.signOut();
        location.href = '../index.html';
    }
}

// Calculadora financeira: valores em centavos
let mode = 'discount';
let finalValue = null;
function parseBR(value) {
    const text = value.trim().replace(/^R\$\s*/, '');
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)) return NaN;
    return Number(text.replace(/\./g, '').replace(',', '.'));
}
function calculateFinance() {
    const amount = parseBR($('amount').value || '0');
    const rate = parseBR($('rate').value);
    const cents = Math.round(amount * 100);
    const rateUnits = Math.round(rate * 100);
    const product = cents * rateUnits;
    const valid = Number.isSafeInteger(product) && amount >= 0 && rate >= 0 && (mode !== 'discount' || rate <= 100);
    $('finance-error').textContent = valid ? '' : 'Informe valores válidos. O desconto deve estar entre 0 e 100%.';
    $('difference-label').textContent = mode === 'discount' ? 'Valor descontado' : 'Valor acrescentado';
    finalValue = null;
    if (!valid) {
        for (const id of ['base', 'difference', 'total']) $(id).textContent = '—';
    } else {
        const difference = Math.round(product / 10000);
        finalValue = (cents + (mode === 'discount' ? -difference : difference)) / 100;
        $('base').textContent = money(cents / 100);
        $('difference').textContent = money(difference / 100);
        $('total').textContent = money(finalValue);
    }
    $('copy-total').disabled = !valid;
}
function setMode(next) {
    mode = next;
    $('discount').setAttribute('aria-pressed', String(mode === 'discount'));
    $('increase').setAttribute('aria-pressed', String(mode === 'increase'));
    if (mode === 'increase') $('rate').value = '20';
    calculateFinance();
}
$('discount').onclick = () => setMode('discount');
$('increase').onclick = () => setMode('increase');
$('amount').oninput = $('rate').oninput = calculateFinance;
$('presets').onclick = event => {
    const rate = event.target.dataset.rate;
    if (rate) { $('rate').value = rate; calculateFinance(); }
};
$('clear-finance').onclick = () => {
    $('amount').value = '';
    $('rate').value = '20';
    calculateFinance();
};
async function copy(value, button) {
    try {
        await navigator.clipboard.writeText(value);
        const previous = button.textContent;
        button.textContent = 'Copiado!';
        setTimeout(() => { button.textContent = previous; }, 1000);
    } catch { alert('Não foi possível copiar. Selecione o resultado manualmente.'); }
}
$('copy-total').onclick = () => { if (finalValue !== null) copy(money(finalValue), $('copy-total')); };

// Calculadora convencional: parser matemático sem eval()
function evaluate(expression) {
    const source = expression.replace(/\s/g, '').replace(/,/g, '.').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    if (source.length > 500) throw new Error('Expressão muito longa');
    const tokens = source.match(/sqrt|(?:\d+(?:\.\d*)?|\.\d+)|[+*/^%()-]/g) || [];
    if (tokens.join('') !== source) throw new Error('Expressão inválida');
    let i = 0;
    function take(token) { if (tokens[i] === token) { i++; return true; } return false; }
    function atom() {
        let n;
        if (take('sqrt')) { if (!take('(')) throw Error(); n = Math.sqrt(sum()); if (!take(')')) throw Error(); }
        else if (take('(')) { n = sum(); if (!take(')')) throw Error(); }
        else { const t = tokens[i++]; if (!t || !/^(?:\d|\.)/.test(t)) throw Error(); n = Number(t); }
        while (take('%')) n /= 100;
        return n;
    }
    function power() { const n = atom(); return take('^') ? n ** unary() : n; }
    function unary() { if (take('-')) return -unary(); if (take('+')) return unary(); return power(); }
    function term() { let n = unary(); while (true) { if (take('*')) n *= unary(); else if (take('/')) n /= unary(); else return n; } }
    function sum() { let n = term(); while (true) { if (take('+')) n += term(); else if (take('-')) n -= term(); else return n; } }
    const result = sum();
    if (i !== tokens.length || !Number.isFinite(result)) throw Error('Resultado inválido');
    return result;
}
let lastAnswer = null;
function calculate() {
    try {
        lastAnswer = evaluate($('expression').value);
        $('answer').textContent = lastAnswer.toLocaleString('pt-BR', { maximumSignificantDigits: 15 });
    } catch {
        lastAnswer = null;
        $('answer').textContent = 'Conta inválida';
    }
}
$('keys').onclick = event => {
    const key = event.target.dataset.key;
    if (!key) return;
    const field = $('expression');
    if (key === '=') { calculate(); return; }
    if (key === 'AC') { field.value = ''; $('answer').textContent = '0'; lastAnswer = null; return; }
    if (key === 'DEL') field.value = field.value.slice(0, -1);
    else field.value += key;
    lastAnswer = null;
    $('answer').textContent = '—';
};
$('expression').oninput = () => { lastAnswer = null; $('answer').textContent = '—'; };
$('expression').onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); calculate(); } };
$('copy-answer').onclick = () => { if (lastAnswer !== null) copy($('answer').textContent, $('copy-answer')); };
calculateFinance();
init();
