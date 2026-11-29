import { db } from './supabase.js';

const $ = id => document.getElementById(id);

const msg = texto => {
    $('msg').textContent = texto;
};

let recovery = false;

// Recuperação de senha
db.auth.onAuthStateChange(event => {
    if (event === 'PASSWORD_RECOVERY') {
        recovery = true;

        $('newpass').hidden = false;

        msg(
            'Digite a nova senha e clique em Salvar nova senha.'
        );
    }
});

// Verificar autorização do usuário
async function enter() {

    const {
        data: { user }
    } = await db.auth.getUser();

    if (!user) return;

    const { data, error } = await db
        .from('profiles')
        .select('approved, role')
        .eq('id', user.id)
        .single();

    if (error || !data?.approved) {

        await db.auth.signOut();

        msg(
            'Sua conta está pendente de aprovação ou bloqueada.'
        );

        return;
    }

    window.location.href = 'pages/protocolos.html';
}

// Login
$('form').onsubmit = async event => {

    event.preventDefault();

    if (recovery) return;

    const email = $('email').value.trim();
    const password = $('password').value;

    msg('Verificando acesso...');

    const { error } = await db.auth.signInWithPassword({
        email,
        password
    });

    if (error) {
        msg('E-mail ou senha incorretos.');
        return;
    }

    await enter();
};

// Criar conta
$('signup').onclick = async () => {

    if (!$('form').reportValidity()) return;

    const email = $('email').value.trim();
    const password = $('password').value;

    const { error } = await db.auth.signUp({
        email,
        password,
        options: {
            emailRedirectTo:
                location.href.split('#')[0].split('?')[0]
        }
    });

    if (error) {
        msg(error.message);
        return;
    }

    await db.auth.signOut();

    msg(
        'Cadastro solicitado! Confirme seu e-mail e aguarde a aprovação do administrador.'
    );
};

// Solicitar recuperação de senha
$('reset').onclick = async () => {

    if (!$('email').reportValidity()) return;

    const { error } = await db.auth.resetPasswordForEmail(
        $('email').value.trim(),
        {
            redirectTo:
                location.href.split('#')[0].split('?')[0]
        }
    );

    if (error) {
        msg(error.message);
        return;
    }

    msg('Confira sua caixa de e-mail.');
};

// Salvar nova senha
$('newpass').onclick = async () => {

    if (!recovery) return;

    const password = $('password').value;

    if (password.length < 6) {
        msg('A senha deve possuir pelo menos 6 caracteres.');
        return;
    }

    const { error } = await db.auth.updateUser({
        password
    });

    if (error) {
        msg(error.message);
        return;
    }

    await db.auth.signOut();

    window.location.href = 'index.html';
};
