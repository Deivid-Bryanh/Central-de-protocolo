import { db } from './supabase.js';

// ==========================================
// CONFIGURAÇÕES
// ==========================================

const $ = id => document.getElementById(id);

const msg = texto => {
    $('msg').textContent = texto;
};

const statuses = {
    validar: 'Validar',
    em_validacao: 'Em validação',
    correcao_pendente: 'Correção pendente',
    corrigido_em_validacao: 'Corrigido e em validação',
    concluido: 'Concluído'
};

const statusColors = {
    validar: '#64748b',
    em_validacao: '#2563eb',
    correcao_pendente: '#dc2626',
    corrigido_em_validacao: '#d97706',
    concluido: '#16a34a'
};

let user;
let admin = false;
let mode = 'active';
const currentPage = document.body.dataset.page || 'mine';

// ==========================================
// FUNÇÕES AUXILIARES
// ==========================================

function el(tag, text, parent) {

    const element = document.createElement(tag);

    element.textContent = text;

    if (parent) {
        parent.appendChild(element);
    }

    return element;
}

function btn(parent, text, action) {

    const button = el('button', text, parent);

    button.onclick = async () => {

        button.disabled = true;

        try {
            await action();
        } catch (error) {
            msg(error.message);
        } finally {
            button.disabled = false;
        }
    };

    return button;
}

function check(result) {

    if (result.error) {
        throw result.error;
    }

    return result.data;
}

function date(value) {

    return value
        ? new Date(value).toLocaleString('pt-BR')
        : 'Nunca';
}

async function update(table, id, values) {

    check(
        await db
            .from(table)
            .update(values)
            .eq('id', id)
            .select('id')
            .single()
    );

    await load();
}

// ==========================================
// AUTENTICAÇÃO E PERMISSÕES
// ==========================================

async function init() {

    try {

        const result = await db.auth.getUser();

        user = result.data.user;

        if (!user) {

            window.location.href = '../index.html';

            return;
        }

        const profile = check(
            await db
                .from('profiles')
                .select('*')
                .eq('id', user.id)
                .single()
        );

        if (!profile.approved) {

            await db.auth.signOut();

            window.location.href = '../index.html';

            return;
        }

        admin = profile.role === 'admin';

        $('identity').textContent =
            profile.email +
            ' · ' +
            (admin ? 'Administrador' : 'Colaborador');

        // Exibir funções administrativas somente ao ADM
        for (const id of ['trash', 'users', 'audit']) {
            $(id).hidden = !admin;
        }

        $('main').hidden = false;

        for (const [key, value] of Object.entries(statuses)) {

            const option = el(
                'option',
                value,
                $('filter')
            );

            option.value = key;
        }

        await load();

    } catch (error) {

        $('main').hidden = true;

        alert('Não foi possível verificar seu acesso.');

        console.error(error);
    }
}

// ==========================================
// CARREGAMENTO DOS PROTOCOLOS
// ==========================================

async function load() {

    try {

        const profile = check(
            await db
                .from('profiles')
                .select('approved, role')
                .eq('id', user.id)
                .single()
        );

        if (
            !profile.approved ||
            admin !== (profile.role === 'admin')
        ) {
            location.reload();
            return;
        }

        const root = $('results');

        root.replaceChildren();

        $('controls').hidden = mode !== 'active';
        $('open-modal').hidden = mode !== 'active' || currentPage !== 'mine';
        $('page-title').textContent = ({trash:'Lixeira',users:'Colaboradores',audit:'Auditoria'})[mode] || (currentPage === 'mine' ? 'Meus Protocolos' : 'Todos os Protocolos');
        $('page-description').hidden = mode !== 'active';
        document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('selected', b.id === mode));

        msg('');

        if (mode === 'users') {

            if (!admin) return;

            await loadUsers(root);

            return;
        }

        if (mode === 'audit') {

            if (!admin) return;

            await loadAudit(root);

            return;
        }

        if (mode === 'trash' && !admin) return;

        let query = db
            .from('protocols')
            .select('*')
            .order('updated_at', {
                ascending: false
            });

        if (mode === 'trash') {

            query = query.not(
                'deleted_at',
                'is',
                null
            );

        } else {

            query = query.is(
                'deleted_at',
                null
            );
        }

        if ($('filter').value && mode === 'active') {

            query = query.eq(
                'status',
                $('filter').value
            );
        }

        const search = $('search').value.trim();

        if (search && mode === 'active') {

            // Pesquisa por protocolo ou artigo, sem inserir
            // caracteres especiais na expressão do PostgREST.
            if (!/^\d+$/.test(search)) {
                msg('Informe somente números para pesquisar.');
                return;
            }

            query = query.or(
                `protocol_number.ilike.%${search}%,article_number.ilike.%${search}%`
            );
        }

 // Exibir somente os protocolos do usuário conectado
// quando estiver na página Meus Protocolos.

        if (currentPage === 'mine' && mode === 'active') {

            query = query.eq('owner_id', user.id);

        }

        const protocols = check(
            await query.limit(500)
        );

        el(
            'p',
            protocols.length + ' protocolos encontrados',
            root
        );

        for (const protocol of protocols) {

            renderProtocol(protocol, root);
        }

    } catch (error) {

        msg(error.message);
    }
}

// ==========================================
// EXIBIR PROTOCOLO
// ==========================================

function renderProtocol(protocol, root) {

    const card = el('article', '', root);
    const color = statusColors[protocol.status] || '#64748b';
    card.style.borderLeft = '5px solid ' + color;

    el(
        'h2',
        protocol.protocol_number,
        card
    );

    const statusLabel = el('p', statuses[protocol.status] || protocol.status, card);
    statusLabel.style.backgroundColor = color;
    statusLabel.style.color = '#ffffff';
    if (['validar', 'corrigido_em_validacao', 'concluido'].includes(protocol.status)) {
        statusLabel.style.color = '#111827';
        statusLabel.style.backgroundColor = ({validar:'#cbd5e1', corrigido_em_validacao:'#fbbf24', concluido:'#86efac'})[protocol.status];
    }
    statusLabel.style.fontWeight = '700';
    statusLabel.style.display = 'inline-block';
    statusLabel.style.padding = '6px 12px';
    statusLabel.style.borderRadius = '8px';

    el(
        'small',
        protocol.owner_id === user.id
            ? 'Responsável: Você'
            : 'Responsável: ' + protocol.owner_id,
        card
    );

    el(
        'p',
        'Última atualização: ' +
            date(protocol.updated_at),
        card
    );

    el(
        'p',
        'Última conferência: ' +
            date(protocol.last_checked_at),
        card
    );

    // ==========================================
    // ARTIGO UTILIZADO
    // ==========================================

    const articleInfo = el('div', '', card);
    articleInfo.className = 'article-info';

    el('span', 'ARTIGO UTILIZADO', articleInfo)
        .className = 'article-label';

    const articleValue = el(
        'span',
        protocol.article_number || 'Não informado',
        articleInfo
    );

    articleValue.className = 'article-number' +
        (protocol.article_number ? '' : ' empty');

    const articleActions = el('div', '', articleInfo);
    articleActions.className = 'article-actions';

    if (protocol.article_number) {
        btn(articleActions, 'Copiar artigo', async () => {
            await navigator.clipboard.writeText(protocol.article_number);
            msg('Número do artigo copiado.');
        });
    }

    if (mode === 'active' && (admin || protocol.owner_id === user.id)) {
        btn(articleActions, protocol.article_number ? 'Alterar artigo' : 'Adicionar artigo', async () => {
            const existing = articleInfo.querySelector('.article-edit');
            if (existing) {
                existing.remove();
                return;
            }

            const editor = el('div', '', articleInfo);
            editor.className = 'article-edit';

            const input = el('input', '', editor);
            input.type = 'text';
            input.inputMode = 'numeric';
            input.placeholder = 'Número do artigo';
            input.setAttribute('aria-label', 'Número do artigo');
            input.value = protocol.article_number || '';

            btn(editor, 'Salvar', async () => {
                const value = input.value.trim();
                if (value && !/^\d+$/.test(value)) {
                    msg('Informe somente números no artigo.');
                    return;
                }
                await update('protocols', protocol.id, {
                    article_number: value || null
                });
                msg('Artigo atualizado com sucesso.');
            });

            btn(editor, 'Cancelar', async () => editor.remove());
            input.focus();
        });
    }

    // Lixeira exclusiva do administrador
    if (mode === 'trash') {

        btn(card, 'Restaurar', async () => {

            await update(
                'protocols',
                protocol.id,
                {
                    deleted_at: null
                }
            );
        });

        return;
    }

    const canEdit =
        admin || protocol.owner_id === user.id;

    if (canEdit) {

        const select = el('select', '', card);

        for (const [key, value] of Object.entries(statuses)) {

            const option = el(
                'option',
                value,
                select
            );

            option.value = key;
        }

        select.value = protocol.status;
        function paintSelect() {
            select.style.border = '2px solid ' + (statusColors[select.value] || '#64748b');
        }
        select.addEventListener('change', paintSelect);
        paintSelect();

        btn(card, 'Salvar status', async () => {

            await update(
                'protocols',
                protocol.id,
                {
                    status: select.value
                }
            );
        });

        btn(card, 'Marcar como conferido', async () => {

            await update(
                'protocols',
                protocol.id,
                {
                    last_checked_at:
                        new Date().toISOString()
                }
            );
        });

        btn(card, 'Excluir protocolo', async () => {

            if (!confirm('Deseja excluir este protocolo?')) {
                return;
            }

            await update(
                'protocols',
                protocol.id,
                {
                    deleted_at:
                        new Date().toISOString()
                }
            );
        });
    }

    // Área de comentários
    const commentsArea = el(
        'section',
        '',
        card
    );

    commentsArea.hidden = true;

    btn(card, 'Comentários', async () => {

        commentsArea.hidden = !commentsArea.hidden;

        if (!commentsArea.hidden) {

            await loadComments(
                protocol,
                commentsArea
            );
        }
    });
}

// ==========================================
// CADASTRO INDIVIDUAL E EM LOTE
// ==========================================

const modal = $('create-modal');
for (const [key, label] of Object.entries(statuses)) {
    const option = el('option', label, $('initial-status'));
    option.value = key;
}
$('open-modal').onclick = () => {
    if (currentPage !== 'mine' || mode !== 'active' || !user) return;
    $('create-form').reset();
    $('modal-msg').textContent = '';
    modal.showModal();
};
for (const id of ['close-modal','cancel-modal']) $(id).onclick = () => modal.close();
$('create-form').onsubmit = async event => {
    event.preventDefault();
    if (currentPage !== 'mine' || mode !== 'active' || !user) return;
    const numbers = [...new Set($('numbers').value.split(/[\s,;]+/).filter(Boolean))];
    if (!numbers.length || numbers.some(n => !/^\d+$/.test(n))) {
        $('modal-msg').textContent = 'Informe números de protocolo válidos.'; return;
    }
    const article = $('article-number').value.trim();
    if (article && !/^\d+$/.test(article)) {
        $('modal-msg').textContent = 'Informe somente números no artigo.';
        return;
    }
    if (numbers.length > 500) {
        $('modal-msg').textContent = 'Cadastre até 500 protocolos por lote.';
        return;
    }
    $('add').disabled = true;
    $('close-modal').disabled = $('cancel-modal').disabled = true;
    try {
        const result = check(await db.rpc('create_protocol_batch', {
            p_numbers: numbers, p_status: $('initial-status').value,
            p_comment: $('initial-comment').value.trim(),
            p_article: article || null
        }));
        modal.close();
        await load();
        msg(result + ' protocolo(s) cadastrado(s). ' + (numbers.length-result) + ' duplicado(s) ignorado(s).');
    } catch(error) { $('modal-msg').textContent = error.message; }
    finally { $('add').disabled = $('close-modal').disabled = $('cancel-modal').disabled = false; }
};
modal.addEventListener('cancel', e => { if ($('add').disabled) e.preventDefault(); });

// ==========================================
// COMENTÁRIOS
// ==========================================

async function loadComments(protocol, area) {

    area.replaceChildren();

    el('h3', 'Observações e comentários', area);

    const comments = check(
        await db
            .from('comments')
            .select('*')
            .eq('protocol_id', protocol.id)
            .is('deleted_at', null)
            .order('created_at')
    );

    if (!comments.length) {

        el(
            'p',
            'Nenhum comentário registrado.',
            area
        );
    }

    for (const comment of comments) {

        const item = el('div', '', area);

        const content = el(
            'p',
            comment.content,
            item
        );

        content.style.whiteSpace = 'pre-wrap';

        el(
            'small',
            date(comment.created_at) +
                ' · ' +
                (
                    comment.author_id === user.id
                        ? 'Você'
                        : comment.author_id
                ),
            item
        );

        if (admin || comment.author_id === user.id) {

            btn(item, 'Editar', async () => {

                const text = prompt(
                    'Editar comentário:',
                    comment.content
                );

                if (!text?.trim()) return;

                check(
                    await db
                        .from('comments')
                        .update({
                            content: text.trim()
                        })
                        .eq('id', comment.id)
                        .select('id')
                        .single()
                );

                await loadComments(protocol, area);
            });

            btn(item, 'Excluir', async () => {

                if (!confirm('Excluir comentário?')) {
                    return;
                }

                check(
                    await db
                        .from('comments')
                        .update({
                            deleted_at:
                                new Date().toISOString()
                        })
                        .eq('id', comment.id)
                        .select('id')
                        .single()
                );

                await loadComments(protocol, area);
            });
        }

        el('hr', '', item);
    }

    // Somente responsável e administrador adicionam
    if (admin || protocol.owner_id === user.id) {

        const textarea = el(
            'textarea',
            '',
            area
        );

        textarea.placeholder =
            'Escreva uma observação sobre o protocolo...';

        el(
            'small',
            'Não informe CPF, telefone ou outros dados pessoais.',
            area
        );

        btn(area, 'Adicionar comentário', async () => {

            const content = textarea.value.trim();

            if (!content) return;

            check(
                await db
                    .from('comments')
                    .insert({
                        protocol_id: protocol.id,
                        author_id: user.id,
                        content
                    })
            );

            await loadComments(protocol, area);
        });
    }
}

// ==========================================
// GERENCIAMENTO DE USUÁRIOS
// ==========================================

async function loadUsers(root) {

    if (!admin) return;

    const users = check(
        await db
            .from('profiles')
            .select('*')
            .order('created_at')
    );

    for (const profile of users) {

        const card = el('article', '', root);

        el('h3', profile.email, card);

        el(
            'p',
            profile.role === 'admin'
                ? 'Administrador'
                : 'Colaborador',
            card
        );

        el(
            'p',
            profile.approved
                ? 'Acesso liberado'
                : 'Pendente ou bloqueado',
            card
        );

        if (profile.role === 'collaborator') {

            btn(
                card,
                profile.approved
                    ? 'Bloquear acesso'
                    : 'Liberar acesso',
                async () => {

                    await update(
                        'profiles',
                        profile.id,
                        {
                            approved: !profile.approved
                        }
                    );
                }
            );
        }
    }
}

// ==========================================
// AUDITORIA ADMINISTRATIVA
// ==========================================

async function loadAudit(root) {

    if (!admin) return;

    const logs = check(
        await db
            .from('audit_logs')
            .select('*')
            .order('created_at', {
                ascending: false
            })
            .limit(200)
    );

    for (const log of logs) {

        const card = el('article', '', root);

        el(
            'h3',
            log.action,
            card
        );

        el(
            'p',
            date(log.created_at),
            card
        );

        el(
            'p',
            'Responsável: ' +
                (log.user_id || 'Sistema'),
            card
        );

        const details = el(
            'pre',
            JSON.stringify(
                {
                    antes: log.old_data,
                    depois: log.new_data
                },
                null,
                2
            ),
            card
        );

        details.style.whiteSpace = 'pre-wrap';
        details.style.overflowWrap = 'anywhere';
    }
}

// ==========================================
// NAVEGAÇÃO
// ==========================================

for (const id of [
    'active',
    'trash',
    'users',
    'audit'
]) {

    $(id).onclick = () => {

        if (id !== 'active' && !admin) return;

        mode = id;

        load();
    };
}

$('refresh').onclick = load;

$('search').onchange = load;

$('filter').onchange = load;

// ==========================================
// TEMA CLARO E ESCURO
// ==========================================

document.body.classList.toggle(
    'dark',
    localStorage.getItem('theme') === 'dark'
);

$('theme').onclick = () => {

    document.body.classList.toggle('dark');

    localStorage.setItem(
        'theme',
        document.body.classList.contains('dark')
            ? 'dark'
            : 'light'
    );
};

// ==========================================
// ENCERRAR SESSÃO
// ==========================================

$('logout').onclick = async () => {

    await db.auth.signOut();

    window.location.href = '../index.html';
};

// ==========================================
// INICIALIZAÇÃO
// ==========================================

init();
