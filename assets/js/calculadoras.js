
/* ==========================================
   CENTRAL DE PROTOCOLOS
   CALCULADORAS — PADRÃO BRASILEIRO
   Compatível com SPA
========================================== */

const initialized = new WeakSet();

export function initCalculators(root = document) {

    const container = root.querySelector('.calc-grid');

    if (!container) {
        throw new Error('Calculadoras não encontradas.');
    }

    if (initialized.has(container)) return;

    const $ = id => container.querySelector('#' + id);

    const money = value => value.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });


    /* ==========================================
       VALORES MONETÁRIOS BRASILEIROS
    ========================================== */

    function parseBR(value) {

        const text = String(value)
            .trim()
            .replace(/^R\$\s*/, '');

        const pattern =
            /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/;

        if (!pattern.test(text)) return NaN;

        return Number(
            text.replace(/\./g, '').replace(',', '.')
        );
    }


    /* ==========================================
       CALCULADORA FINANCEIRA
    ========================================== */

    let mode = 'discount';
    let finalValue = null;

    function calculateFinance() {

        const amount = parseBR($('amount').value || '0');
        const rate = parseBR($('rate').value);

        const cents = Math.round(amount * 100);
        const rateUnits = Math.round(rate * 100);
        const product = cents * rateUnits;

        const valid =
            Number.isSafeInteger(cents) &&
            Number.isSafeInteger(rateUnits) &&
            Number.isSafeInteger(product) &&
            amount >= 0 &&
            rate >= 0 &&
            (mode !== 'discount' || rate <= 100);

        $('difference-label').textContent =
            mode === 'discount'
                ? 'Valor descontado'
                : 'Valor acrescentado';

        $('finance-error').textContent = valid
            ? ''
            : 'Informe valores válidos. O desconto deve estar entre 0 e 100%.';

        finalValue = null;

        if (!valid) {

            for (const id of ['base', 'difference', 'total']) {
                $(id).textContent = '—';
            }

            $('copy-total').disabled = true;
            return;
        }

        const difference = Math.round(product / 10000);

        const totalCents = cents +
            (mode === 'discount' ? -difference : difference);

        if (!Number.isSafeInteger(totalCents)) {

            $('finance-error').textContent =
                'Valor acima do limite suportado.';

            for (const id of ['base', 'difference', 'total']) {
                $(id).textContent = '—';
            }

            $('copy-total').disabled = true;
            return;
        }

        finalValue = totalCents / 100;

        $('base').textContent = money(cents / 100);
        $('difference').textContent = money(difference / 100);
        $('total').textContent = money(finalValue);

        $('copy-total').disabled = false;
    }

    function setMode(next) {

        mode = next;

        $('discount').setAttribute(
            'aria-pressed',
            String(mode === 'discount')
        );

        $('increase').setAttribute(
            'aria-pressed',
            String(mode === 'increase')
        );

        if (mode === 'increase') {
            $('rate').value = '20';
        }

        calculateFinance();
    }

    $('discount').onclick = () => setMode('discount');
    $('increase').onclick = () => setMode('increase');

    $('amount').oninput = calculateFinance;
    $('rate').oninput = calculateFinance;

    $('presets').onclick = event => {

        const button = event.target.closest(
            'button[data-rate]'
        );

        if (!button) return;

        $('rate').value = button.dataset.rate;
        calculateFinance();
    };

    $('clear-finance').onclick = () => {

        $('amount').value = '';
        $('rate').value = '20';

        calculateFinance();
    };


    /* ==========================================
       COPIAR RESULTADOS
    ========================================== */

    async function copy(value, button) {

        const previous = button.textContent;

        try {

            await navigator.clipboard.writeText(value);

            button.textContent = 'Copiado!';

            setTimeout(() => {
                button.textContent = previous;
            }, 1000);

        } catch {

            alert(
                'Não foi possível copiar. Selecione o resultado manualmente.'
            );
        }
    }

    $('copy-total').onclick = () => {

        if (finalValue !== null) {
            copy(money(finalValue), $('copy-total'));
        }
    };


    /* ==========================================
       INTERPRETADOR MATEMÁTICO BRASILEIRO
       
       Exemplos:
       4.390       -> 4390
       31,90       -> 31.90
       4.390,50    -> 4390.50
       200*10%     -> 20
       sqrt(81)    -> 9
       
       Não utiliza eval()
    ========================================== */

    function evaluate(expression) {

        const source = String(expression)
            .replace(/\s/g, '')
            .replace(/×/g, '*')
            .replace(/÷/g, '/')
            .replace(/−/g, '-');

        if (!source) {
            throw new Error('Digite uma expressão.');
        }

        if (source.length > 500) {
            throw new Error('Expressão muito longa.');
        }

        /*
         * Um número pode ser:
         *
         * 1234
         * 1.234
         * 1.234.567
         * 1234,56
         * 1.234,56
         * ,5
         *
         * O ponto só é aceito como separador
         * de milhares, nunca como decimal.
         */

        const numberPattern =
            /(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?|,\d+)/;

        const tokenPattern = new RegExp(
            'sqrt|' +
            numberPattern.source +
            '|[+*/^%()-]',
            'g'
        );

        const tokens = source.match(tokenPattern) || [];

        if (tokens.join('') !== source) {
            throw new Error('Expressão inválida.');
        }

        let i = 0;

        function take(token) {

            if (tokens[i] === token) {
                i++;
                return true;
            }

            return false;
        }

        function readNumber(token) {

            if (!token) {
                throw new Error('Número esperado.');
            }

            const number = Number(
                token.replace(/\./g, '').replace(',', '.')
            );

            if (!Number.isFinite(number)) {
                throw new Error('Número inválido.');
            }

            return number;
        }

        function atom() {

            let n;

            if (take('sqrt')) {

                if (!take('(')) {
                    throw new Error('Use sqrt(...).');
                }

                n = Math.sqrt(sum());

                if (!take(')')) {
                    throw new Error('Parêntese não fechado.');
                }

            } else if (take('(')) {

                n = sum();

                if (!take(')')) {
                    throw new Error('Parêntese não fechado.');
                }

            } else {

                const token = tokens[i];

                if (
                    !token ||
                    !/^(?:\d|,)/.test(token)
                ) {
                    throw new Error('Número esperado.');
                }

                i++;

                n = readNumber(token);
            }

            while (take('%')) {
                n /= 100;
            }

            return n;
        }

        function power() {

            const n = atom();

            return take('^')
                ? n ** unary()
                : n;
        }

        function unary() {

            if (take('-')) return -unary();
            if (take('+')) return unary();

            return power();
        }

        function term() {

            let n = unary();

            while (true) {

                if (take('*')) {
                    n *= unary();
                } else if (take('/')) {
                    n /= unary();
                } else {
                    return n;
                }
            }
        }

        function sum() {

            let n = term();

            while (true) {

                if (take('+')) {
                    n += term();
                } else if (take('-')) {
                    n -= term();
                } else {
                    return n;
                }
            }
        }

        const result = sum();

        if (
            i !== tokens.length ||
            !Number.isFinite(result)
        ) {
            throw new Error('Resultado inválido.');
        }

        return result;
    }


    /* ==========================================
       RESULTADO CONVENCIONAL
    ========================================== */

    let lastAnswer = null;

    function formatResult(value) {

        return value.toLocaleString('pt-BR', {
            maximumSignificantDigits: 15
        });
    }

    function calculate() {

        try {

            lastAnswer = evaluate(
                $('expression').value
            );

            $('answer').textContent =
                formatResult(lastAnswer);

        } catch {

            lastAnswer = null;
            $('answer').textContent = 'Conta inválida';
        }

        $('copy-answer').disabled =
            lastAnswer === null;
    }


    /* ==========================================
       TECLADO VIRTUAL
    ========================================== */

    $('keys').onclick = event => {

        const button = event.target.closest(
            'button[data-key]'
        );

        if (!button) return;

        const key = button.dataset.key;
        const field = $('expression');

        if (key === '=') {
            calculate();
            return;
        }

        if (key === 'AC') {

            field.value = '';
            $('answer').textContent = '0';

            lastAnswer = null;
            $('copy-answer').disabled = true;

            return;
        }

        if (key === 'DEL') {

            field.value = field.value.slice(0, -1);

        } else {

            field.value += key;
        }

        lastAnswer = null;

        $('answer').textContent = '—';
        $('copy-answer').disabled = true;
    };


    /* ==========================================
       TECLADO FÍSICO
    ========================================== */

    $('expression').oninput = () => {

        lastAnswer = null;

        $('answer').textContent = '—';
        $('copy-answer').disabled = true;
    };

    $('expression').onkeydown = event => {

        if (event.key === 'Enter') {

            event.preventDefault();
            calculate();
        }
    };


    /* ==========================================
       COPIAR RESULTADO
    ========================================== */

    $('copy-answer').onclick = () => {

        if (lastAnswer !== null) {

            copy(
                $('answer').textContent,
                $('copy-answer')
            );
        }
    };


    /* ==========================================
       INICIALIZAÇÃO
    ========================================== */

    calculateFinance();

    $('copy-answer').disabled = true;

    initialized.add(container);
}
