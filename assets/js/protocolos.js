import { db } from './supabase.js';
import { initCalculators } from './calculadoras.js';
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
let currentPage = document.body.dataset.page || 'mine';
const PAGE_SIZE = 30;
let page = 0, requestId = 0;
const cache = new Map();
const CACHE_TTL = 15000;
const columns = 'id,protocol_number,article_number,owner_id,status,updated_at,deleted_at';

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

    cache.clear();
    await load(true);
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

async function load(force = false) {
    const token = ++requestId;
    const root = $('results');
    const active = mode === 'active';
    const calculators = mode === 'calculators';
    $('protocol-view').hidden = calculators;
    $('calculator-view').hidden = !calculators;
    $('controls').hidden = !active;
    $('open-modal').hidden = !active || currentPage !== 'mine';
    $('pagination').hidden = true;
    $('page-title').textContent = ({trash:'Lixeira',users:'Colaboradores',audit:'Auditoria',calculators:'Calculadoras'})[mode] || (currentPage === 'mine' ? 'Meus Protocolos' : 'Todos os Protocolos');
    $('page-description').hidden = !active;
    $('page-description').textContent = currentPage === 'mine' ? 'Organize e acompanhe seus atendimentos.' : 'Consulte os protocolos da equipe.';
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('selected', b.id === (active ? (currentPage === 'mine' ? 'active' : 'all') : mode)));
    $('loading').hidden = true;
    root.setAttribute('aria-busy','false');
    msg('');
    root.replaceChildren();
    if (calculators) {

    const host = $('calculator-content');

    $('page-description').hidden = false;

    $('page-description').textContent =
        'Realize cálculos financeiros e operações do dia a dia.';

    try {

        if (!host.querySelector('.calc-grid')) {

            const response = await fetch(
                './calculadoras.html'
            );

            if (!response.ok) {
                throw new Error(
                    'Não foi possível carregar as calculadoras.'
                );
            }

            const html = await response.text();

            if (token !== requestId) return;

            host.innerHTML = html;

        }

        initCalculators(host);

    } catch (error) {

        if (token === requestId) {
            host.textContent = error.message;
        }

    }

    return;

}
    if (!active && !admin) return;
    const search = active ? $('search').value.trim() : '';
    const filter = active ? $('filter').value : '';
    if (search && !/^\d+$/.test(search)) { msg('Informe somente números para pesquisar.'); return; }
    const key = JSON.stringify([currentPage,mode,page,search,filter]);
    const render = data => {
        root.replaceChildren();
        const count = el('p', `${data.count} protocolos encontrados`,root);
        count.style.gridColumn = '1 / -1';
        for (const protocol of data.rows) renderProtocol(protocol,root);
        $('pagination').hidden = false;
        $('page-info').textContent = `Página ${page+1} de ${Math.max(1,Math.ceil(data.count/PAGE_SIZE))}`;
        $('previous-page').disabled = page === 0;
        $('next-page').disabled = (page+1)*PAGE_SIZE >= data.count;
    };
    try {
        const cached = cache.get(key);
        if (!force && active && cached && Date.now()-cached.time < CACHE_TTL) {
            render(cached.data);
            return;
        }
        $('loading').hidden = false;
        root.setAttribute('aria-busy','true');
        // Verificação de acesso em paralelo à consulta; RLS permanece obrigatória.
        const profilePromise = db.from('profiles').select('approved,role').eq('id',user.id).single();
        if (mode === 'users' || mode === 'audit') {
            const profile = check(await profilePromise);
            if (token !== requestId) return;
            if (!profile.approved || admin !== (profile.role === 'admin')) { cache.clear(); location.reload(); return; }
            const detached = document.createElement('div');
            if (mode === 'users') await loadUsers(detached); else await loadAudit(detached);
            if (token === requestId) root.replaceChildren(...detached.childNodes);
            return;
        }
        let query = db.from('protocols').select(columns,{count:'exact'}).order('updated_at',{ascending:false}).order('id');
        query = mode === 'trash' ? query.not('deleted_at','is',null) : query.is('deleted_at',null);
        if (filter) query = query.eq('status',filter);
        if (search) query = query.or(`protocol_number.ilike.%${search}%,article_number.ilike.%${search}%`);
        if (active && currentPage === 'mine') query = query.eq('owner_id',user.id);
        const [profileResult,result] = await Promise.all([profilePromise,query.range(page*PAGE_SIZE,(page+1)*PAGE_SIZE-1)]);
        if (token !== requestId) return;
        const profile = check(profileResult);
        if (!profile.approved || admin !== (profile.role === 'admin')) { cache.clear(); location.reload(); return; }
        const rows = check(result);
        const count = result.count ?? rows.length;
        if (page > 0 && page*PAGE_SIZE >= count) { page = Math.max(0,Math.ceil(count/PAGE_SIZE)-1); return load(true); }
        const data = {rows,count};
        if (active) { if(cache.size >= 20) cache.delete(cache.keys().next().value); cache.set(key,{time:Date.now(),data}); }
        render(data);
    } catch(error) {
        if (token === requestId) msg(error.message || String(error));
    } finally {
        if (token === requestId) { $('loading').hidden = true; root.setAttribute('aria-busy','false'); }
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
    card.onclick = async () => {
        card.disabled = true;
        try {
            const fresh = check(await db.from('protocols').select(columns).eq('id',protocol.id).single());
            if (!fresh || (mode === 'active' && fresh.deleted_at)) throw new Error('Protocolo indisponível. Atualize a listagem.');
            if (card.isConnected) await openProtocol(fresh);
        } catch(error) { msg(error.message || String(error)); }
        finally { card.disabled = false; }
    };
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
        cache.clear();
        page = 0;
        await load(true);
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

                cache.clear();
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

                cache.clear();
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

            cache.clear();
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

function navigate(view) {
    if (['trash','users','audit'].includes(view) && !admin) return;
    if (details.open) details.close();
    if (view === 'mine' || view === 'all') { currentPage = view; mode = 'active'; }
    else mode = view;
    page = 0;
    $('search').value = '';
    $('filter').value = '';
    load();
}
for (const button of document.querySelectorAll('nav [data-view]')) {
    button.onclick = () => navigate(button.dataset.view);
}
$('refresh').onclick = () => { cache.clear(); load(true); };
let searchTimer;
$('search').oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { if (mode === 'active') { page = 0; load(); } },300);
};
$('filter').onchange = () => { page = 0; load(); };
$('previous-page').onclick = () => { if(page > 0) { page--; load(); } };
$('next-page').onclick = () => { page++; load(); };
// Limpa dados em memória quando a sessão termina ou muda de usuário.
db.auth.onAuthStateChange((event,session) => {
    if (event === 'SIGNED_OUT' || (user && session?.user?.id !== user.id)) {
        cache.clear(); ++requestId;
        $('results').replaceChildren(); $('main').hidden = true;
        if (details.open) details.close();
        location.href = '../index.html';
    }
});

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

    cache.clear();
    await db.auth.signOut();

    window.location.href = '../index.html';
};

// ==========================================
// INICIALIZAÇÃO
// ==========================================

init();
