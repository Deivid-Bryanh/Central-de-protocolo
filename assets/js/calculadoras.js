
/* ==========================================
   CENTRAL DE PROTOCOLOS
   MÓDULO DE CALCULADORAS — SPA
========================================== */

const initialized = new WeakSet();

export function initCalculators(root = document) {

    // Evita inicializações duplicadas
    const container = root.querySelector('.calc-grid');

    if (!container) {
        throw new Error('Componente de calculadoras não encontrado.');
    }

    if (initialized.has(container)) return;

    const $ = id => container.querySelector('#' + id);

    const money = value => value.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });


    /* ==========================================
       CALCULADORA FINANCEIRA
    ========================================== */

    let mode = 'discount';
    let finalValue = null;


    function parseBR(value) {

        const text = value
            .trim()
            .replace(/^R\$\s*/, '');

        if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)) {
            return NaN;
        }

        return Number(
            text
                .replace(/\./g, '')
                .replace(',', '.')
        );

    }


    function calculateFinance() {

        const amount = parseBR(
            $('amount').value || '0'
        );

        const rate = parseBR(
            $('rate').value
        );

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

        $('finance-error').textContent = valid
            ? ''
            : 'Informe valores válidos. O desconto deve estar entre 0 e 100%.';

        $('difference-label').textContent =
            mode === 'discount'
                ? 'Valor descontado'
                : 'Valor acrescentado';

        finalValue = null;

        if (!valid) {

            for (const id of ['base', 'difference', 'total']) {

                $(id).textContent = '—';

            }

        } else {

            const difference = Math.round(
                product / 10000
            );

            const totalCents =
                cents +
                (mode === 'discount'
                    ? -difference
                    : difference);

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

            $('base').textContent = money(
                cents / 100
            );

            $('difference').textContent = money(
                difference / 100
            );

            $('total').textContent = money(
                finalValue
            );

        }

        $('copy-total').disabled = !valid;

    }


    /* ==========================================
       MODOS DE CÁLCULO
    ========================================== */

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


    $('discount').onclick = () => {

        setMode('discount');

    };


    $('increase').onclick = () => {

        setMode('increase');

    };


    $('amount').oninput = calculateFinance;

    $('rate').oninput = calculateFinance;


    /* ==========================================
       PERCENTUAIS PREDEFINIDOS
    ========================================== */

    $('presets').onclick = event => {

        const button = event.target.closest(
            'button[data-rate]'
        );

        if (!button) return;

        $('rate').value = button.dataset.rate;

        calculateFinance();

    };


    /* ==========================================
       LIMPAR CALCULADORA FINANCEIRA
    ========================================== */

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

        button.disabled = true;

        try {

            await navigator.clipboard.writeText(value);

            button.textContent = 'Copiado!';

            await new Promise(resolve => {
                setTimeout(resolve, 1000);
            });

        } catch {

            alert(
                'Não foi possível copiar. Selecione o resultado manualmente.'
            );

        } finally {

            button.textContent = previous;

            button.disabled =
                button.id === 'copy-total'
                    ? finalValue === null
                    : lastAnswer === null;

        }

    }


    $('copy-total').onclick = () => {

        if (finalValue !== null) {

            copy(
                money(finalValue),
                $('copy-total')
            );

        }

    };


    /* ==========================================
       CALCULADORA CONVENCIONAL
       PARSER MATEMÁTICO SEM EVAL()
    ========================================== */

    function evaluate(expression) {

        const source = expression
            .replace(/\s/g, '')
            .replace(/,/g, '.')
            .replace(/×/g, '*')
            .replace(/÷/g, '/')
            .replace(/−/g, '-');

        if (source.length > 500) {

            throw new Error(
                'Expressão muito longa'
            );

        }

        const tokens = source.match(
            /sqrt|(?:\d+(?:\.\d*)?|\.\d+)|[+*/^%()-]/g
        ) || [];

        if (tokens.join('') !== source) {

            throw new Error(
                'Expressão inválida'
            );

        }

        let i = 0;


        function take(token) {

            if (tokens[i] === token) {

                i++;

                return true;

            }

            return false;

        }


        function atom() {

            let n;

            if (take('sqrt')) {

                if (!take('(')) throw Error();

                n = Math.sqrt(sum());

                if (!take(')')) throw Error();

            } else if (take('(')) {

                n = sum();

                if (!take(')')) throw Error();

            } else {

                const t = tokens[i++];

                if (!t || !/^(?:\d|\.)/.test(t)) {

                    throw Error();

                }

                n = Number(t);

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

            throw Error('Resultado inválido');

        }

        return result;

    }


    /* ==========================================
       PROCESSAMENTO DOS RESULTADOS
    ========================================== */

    let lastAnswer = null;


    function calculate() {

        try {

            lastAnswer = evaluate(
                $('expression').value
            );

            $('answer').textContent =
                lastAnswer.toLocaleString('pt-BR', {
                    maximumSignificantDigits: 15
                });

        } catch {

            lastAnswer = null;

            $('answer').textContent =
                'Conta inválida';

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
       COPIAR RESULTADO CONVENCIONAL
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
       INICIALIZAÇÃO DO COMPONENTE
    ========================================== */

    calculateFinance();

    $('copy-answer').disabled = true;

    initialized.add(container);

}
