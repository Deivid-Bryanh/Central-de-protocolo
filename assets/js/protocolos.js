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
            const target = button.closest('.protocol-details')?.querySelector('.detail-message');
            if (target) target.textContent = error.message;
            else msg(error.message);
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

// Janela criada pelo JavaScript, compartilhada pelas duas páginas.
const details = document.createElement('dialog');
details.className = 'protocol-details';
details.setAttribute('aria-labelledby', 'details-title');
document.body.appendChild(details);

const visualStyle = document.createElement('style');
visualStyle.textContent = `
#results:has(.protocol-card) {grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));align-items:start}
#results .protocol-card {display:block;text-align:left;width:100%;background:var(--surface);color:var(--text);border:1px solid var(--line);border-top:4px solid var(--status);border-radius:12px;padding:16px;overflow-wrap:anywhere;transition:transform .15s,background .15s}
.protocol-card:hover {transform:translateY(-2px);background:var(--hover)!important}
.protocol-card strong,.protocol-card small,.protocol-card span {display:block}
.protocol-card strong {font-size:21px;margin:5px 0 8px}
.protocol-card .card-date {border-top:1px solid var(--line);padding-top:10px;margin-top:12px;font-size:11px}
.protocol-details {width:min(660px,calc(100% - 24px))}
.protocol-details .detail-fields {display:grid;grid-template-columns:1fr 1fr;gap:12px}
.protocol-details .detail-comments {border-top:1px solid var(--line);margin-top:20px;padding-top:12px}
.protocol-details .detail-comments > div {background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:12px;margin:10px 0;overflow-wrap:anywhere}
.protocol-details .detail-comments hr {display:none}
.protocol-details .detail-comments button {margin:6px 6px 0 0}
.protocol-details .detail-message {white-space:pre-wrap;overflow-wrap:anywhere}
.protocol-details .danger {background:transparent;color:#dc2626;border-color:#dc2626}
body.dark .protocol-details .danger {color:#fca5a5;border-color:#fca5a5}
@media(max-width:520px){.protocol-details .detail-fields{grid-template-columns:1fr}}
`;
document.head.appendChild(visualStyle);

function renderProtocol(protocol, root) {
    const card = el('button', '', root);
    card.type = 'button';
    card.className = 'protocol-card';
    card.style.setProperty('--status', statusColors[protocol.status] || '#64748b');
    card.setAttribute('aria-label', `Abrir protocolo ${protocol.protocol_number}, ${statuses[protocol.status] || protocol.status}`);
    card.title = statuses[protocol.status] || protocol.status;
    el('small', 'PROTOCOLO', card);
    el('strong', protocol.protocol_number, card);
    el('span', 'Artigo: ' + (protocol.article_number || 'Não informado'), card);
    el('small', 'Atualizado: ' + date(protocol.updated_at), card).className = 'card-date';
    card.onclick = () => openProtocol(protocol);
}

async function openProtocol(protocol) {
    details.replaceChildren();
    const heading = el('div', '', details);
    heading.className = 'heading';
    const title = el('div', '', heading);
    el('small', 'DETALHES DO PROTOCOLO', title);
    el('h2', protocol.protocol_number, title).id = 'details-title';
    btn(heading, 'Fechar ×', async () => details.close()).className = 'secondary';
    el('small', 'Última atualização: ' + date(protocol.updated_at), details);
    const feedback = el('p', '', details);
    feedback.className = 'detail-message';
    feedback.setAttribute('role', 'status');
    const canEdit = mode === 'active' && (admin || protocol.owner_id === user.id);
    const fields = el('div', '', details);
    fields.className = 'detail-fields';
    const articleField = el('div', '', fields);
    el('label', 'Número do artigo', articleField).htmlFor = 'detail-article';
    const article = el('input', '', articleField);
    article.id = 'detail-article';
    article.type = 'text';
    article.inputMode = 'numeric';
    article.value = protocol.article_number || '';
    article.readOnly = !canEdit;
    article.placeholder = 'Não informado';
    const statusField = el('div', '', fields);
    el('label', 'Status', statusField).htmlFor = 'detail-status';
    const status = el('select', '', statusField);
    status.id = 'detail-status';
    for (const [key, label] of Object.entries(statuses)) el('option', label, status).value = key;
    status.value = protocol.status;
    status.disabled = !canEdit;
    const paint = () => status.style.borderColor = statusColors[status.value] || '#64748b';
    status.onchange = paint;
    paint();
    const action = (parent, label, fn) => btn(parent, label, async () => {
        try { feedback.textContent = ''; await fn(); }
        catch (error) { feedback.textContent = error.message || String(error); }
    });
    if (mode === 'trash') {
        action(details, 'Restaurar protocolo', async () => {
            await update('protocols', protocol.id, {deleted_at:null});
            details.close();
        });
        details.showModal();
        return;
    }
    if (!canEdit) el('small', 'Consulta: somente o responsável ou administrador pode alterar este protocolo.', details);
    const area = el('section', '', details);
    area.className = 'detail-comments';
    const actions = el('div', '', details);
    actions.className = 'actions';
    if (canEdit) {
        action(actions, 'Excluir protocolo', async () => {
            if (!confirm('Enviar este protocolo para a lixeira?')) return;
            await update('protocols', protocol.id, {deleted_at:new Date().toISOString()});
            details.close();
        }).className = 'danger';
        action(actions, 'Salvar modificações', async () => {
            const value = article.value.trim();
            if (value && !/^\d+$/.test(value)) throw new Error('Informe somente números no artigo.');
            const changes = {};
            if ((value || null) !== (protocol.article_number || null)) changes.article_number = value || null;
            if (status.value !== protocol.status) changes.status = status.value;
            if (!Object.keys(changes).length) {feedback.textContent = 'Nenhuma modificação para salvar.';return;}
            await update('protocols', protocol.id, changes);
            details.close();
            msg('Modificações salvas.');
        });
    }
    details.showModal();
    try { await loadComments(protocol, area); }
    catch(error) { feedback.textContent = error.message || String(error); }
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

    const comments = [];
    for (let offset = 0; ; offset += 500) {
        const page = check(await db.from('comments').select('*').eq('protocol_id', protocol.id).is('deleted_at', null).order('created_at').order('id').range(offset, offset + 499));
        comments.push(...page);
        if (page.length < 500) break;
    }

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
