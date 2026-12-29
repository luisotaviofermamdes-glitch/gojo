const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const call = (...a) => window.gojo.call(...a);

let settings = null;
let profiles = [];
let busy = false;

// ---------- status / progresso ----------
function setStatus(text, isError = false) {
  const el = $('#status');
  el.textContent = text;
  el.style.color = isError ? 'var(--danger)' : '';
}

window.gojo.onProgress((p) => {
  if (p.text) setStatus(p.text);
  const bar = $('#bar');
  if (p.total) { bar.hidden = false; bar.max = p.total; bar.value = p.current || 0; }
  if (p.done) bar.hidden = true;
  if (p.log) {
    const log = $('#log');
    log.hidden = false;
    log.textContent = (log.textContent + p.log).slice(-6000);
    log.scrollTop = log.scrollHeight;
  }
});

// Executa uma ação bloqueando o botão e mostrando erros
async function run(btn, fn) {
  if (busy) return;
  busy = true;
  if (btn) btn.disabled = true;
  try { return await fn(); }
  catch (e) { setStatus(e.message, true); }
  finally {
    busy = false;
    if (btn) btn.disabled = false;
    $('#bar').hidden = true;
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- abas e edição ----------
function showTab(name) {
  $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
}
$$('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function applyEdition(ed) {
  document.body.className = ed;
  $('#ed-java').classList.toggle('active', ed === 'java');
  $('#ed-bedrock').classList.toggle('active', ed === 'bedrock');
  $('#tabs').style.display = ed === 'java' ? '' : 'none';
  if (ed === 'bedrock') {
    $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-bedrock'));
    refreshBedrock();
  } else {
    showTab('play');
  }
}
async function setEdition(ed) {
  await call('settings:set', { edition: ed });
  settings.edition = ed;
  applyEdition(ed);
}
$('#ed-java').addEventListener('click', () => setEdition('java'));
$('#ed-bedrock').addEventListener('click', () => setEdition('bedrock'));

// ---------- conta ----------
function accountTypeLabel(type) {
  return type === 'offline' ? 'Offline account' : type === 'microsoft' ? 'Microsoft account' : type === 'elyby' ? 'Ely.by account' : type;
}
function closeAccountMenu() {
  const menu = $('#account-menu');
  menu.hidden = true;
  $('#account').setAttribute('aria-expanded', 'false');
}
async function removeSavedAccount(id, name, btn) {
  if (!confirm(`Queres mesmo remover a conta "${name}" deste launcher?`)) return;
  await run(btn, async () => {
    await call('auth:remove', id);
    await refreshAccount();
    setStatus('Conta removida: ' + name);
  });
}
async function refreshAccount() {
  const st = await call('auth:status');
  const bdAccount = $('#bd-account-status');
  if (bdAccount) bdAccount.textContent = st.active?.type === 'microsoft' ? 'Conta Gojo: ' + st.active.name : 'Nenhuma conta Microsoft selecionada no Gojo.';
  const active = st.active || { id: 'offline', type: 'offline', name: st.username || 'GojoPlayer' };
  const trigger = $('#account');
  $('#account-label').textContent = active.name || 'Conta';
  $('.account-avatar', trigger).textContent = String(active.name || 'G').slice(0, 1).toUpperCase();
  const menu = $('#account-menu');
  menu.innerHTML = '';
  const current = document.createElement('div');
  current.className = 'account-current';
  current.innerHTML = `<span class="account-row-avatar">${esc(String(active.name || 'G').slice(0,1))}</span><div class="account-row-info"><b>${esc(active.name)}</b><span>${esc(accountTypeLabel(active.type))}</span></div>`;
  if (active.id === 'microsoft') {
    const exit = document.createElement('button');
    exit.className = 'account-exit'; exit.title = 'Terminar sessão'; exit.textContent = '⇥';
    exit.addEventListener('click', () => run(exit, async () => {
      await call('auth:logout'); await refreshAccount(); closeAccountMenu(); setStatus('Sessão Microsoft terminada.');
    }));
    current.appendChild(exit);
  } else if (active.id !== 'offline') {
    const remove = document.createElement('button');
    remove.className = 'account-exit danger'; remove.title = 'Remover conta'; remove.textContent = '✕';
    remove.addEventListener('click', () => { closeAccountMenu(); removeSavedAccount(active.id, active.name, remove); });
    current.appendChild(remove);
  }
  menu.appendChild(current);
  const others = (st.accounts || []).filter(a => a.id !== active.id);
  if (others.length) {
    const heading = document.createElement('div');
    heading.className = 'account-menu-heading'; heading.textContent = 'Outras contas';
    menu.appendChild(heading);
  }
  for (const a of others) {
    const row = document.createElement('div'); row.className = 'account-other';
    row.innerHTML = `<span class="account-row-avatar">${esc(String(a.name || 'G').slice(0,1))}</span><div class="account-row-info"><b>${esc(a.name)}</b><span>${esc(accountTypeLabel(a.type))}</span></div><button class="account-switch" title="Mudar para esta conta">⇄</button>`;
    $('.account-switch', row).addEventListener('click', () => run($('.account-switch', row), async () => {
      await call('auth:select', a.id); await refreshAccount(); closeAccountMenu();
      setStatus('Conta selecionada: ' + a.name);
    }));
    if (a.id !== 'offline') {
      const remove = document.createElement('button');
      remove.className = 'account-exit danger'; remove.title = 'Remover conta'; remove.textContent = '✕';
      remove.addEventListener('click', () => removeSavedAccount(a.id, a.name, remove));
      row.appendChild(remove);
    }
    menu.appendChild(row);
  }
  const add = document.createElement('button');
  add.className = 'account-add'; add.innerHTML = '<span>＋</span>Adicionar conta';
  add.addEventListener('click', () => {
    closeAccountMenu(); showTab('settings');
    $('#account-settings').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  menu.appendChild(add);

  // A mesma lista também fica disponível em Configurações > Conta.
  const saved = $('#account-list');
  if (saved) {
    saved.innerHTML = '';
    for (const a of (st.accounts || [])) {
      const row = document.createElement('div');
      row.className = 'item';
      row.innerHTML = `<div class="info"><b>${esc(a.name)}</b><span>${esc(accountTypeLabel(a.type))}${a.id === active.id ? ' · Em uso' : ''}</span></div>`;
      if (a.id !== 'offline') {
        const remove = document.createElement('button');
        remove.className = 'danger'; remove.textContent = 'Remover conta';
        remove.addEventListener('click', () => removeSavedAccount(a.id, a.name, remove));
        row.appendChild(remove);
      }
      saved.appendChild(row);
    }
  }
}
$('#btn-themes').addEventListener('click', () => {
  showTab('settings');
  $('#theme-settings').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#st-theme').focus();
});
$('#account').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('#account-menu');
  menu.hidden = !menu.hidden;
  $('#account').setAttribute('aria-expanded', String(!menu.hidden));
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.account-wrap')) closeAccountMenu();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAccountMenu(); });


$('#btn-local-account').addEventListener('click', (e) => run(e.target, async () => {
  const username = $('#settings-offline-name').value.trim();
  const account = await call('auth:create-local', username);
  $('#settings-offline-name').value = '';
  await refreshAccount();
  setStatus('Conta Perfil Local criada e selecionada: ' + account.name);
}));

$('#btn-ms-login').addEventListener('click', (e) => run(e.target, async () => {
  setStatus('Abrindo login da Microsoft…');
  const r = await call('auth:login');
  await refreshAccount();
  setStatus(`Conectado como ${r.name}.`);
}));
$('#btn-ms-logout').addEventListener('click', (e) => run(e.target, async () => {
  await call('auth:logout');
  await refreshAccount();
  setStatus('Sessão Microsoft encerrada.');
}));

$('#btn-ely-login').addEventListener('click', (e) => run(e.target, async () => {
  const r = await call('auth:login-elyby', $('#ely-user').value.trim(), $('#ely-pass').value, $('#ely-code').value.trim());
  $('#ely-pass').value = ''; $('#ely-code').value = ''; await refreshAccount(); setStatus('Conta Ely.by ligada: '+r.name);
}));

// ---------- perfis ----------
function profileLabel(p) {
  return `${p.name} — ${p.mc}${p.loader && p.loader !== 'vanilla' ? ' · ' + p.loader : ''}`;
}
function fillProfileSelect(sel) {
  sel.innerHTML = profiles.length
    ? profiles.map((p) => `<option value="${esc(p.id)}">${esc(profileLabel(p))}</option>`).join('')
    : '<option value="">(crie um perfil primeiro)</option>';
  if (settings.lastProfile && profiles.some((p) => p.id === settings.lastProfile)) sel.value = settings.lastProfile;
}
async function refreshProfiles() {
  profiles = await call('profile:list');
  fillProfileSelect($('#play-profile'));
  fillProfileSelect($('#md-profile'));
  fillProfileSelect($('#hub-profile'));
  fillProfileSelect($('#upload-mod-profile'));
  fillProfileSelect($('#own-mod-profile'));
  fillProfileSelect($('#backup-profile'));
  fillServers();
  refreshBackupData().catch((e) => setStatus(e.message, true));
  const list = $('#profile-list');
  list.innerHTML = profiles.length ? '' : '<p class="hint">Nenhum perfil ainda.</p>';
  for (const p of profiles) {
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `<div class="info"><b>${esc(p.name)}</b><span>Minecraft ${esc(p.mc)} · ${esc(p.loader || 'vanilla')}${p.loaderVersion ? ' ' + esc(p.loaderVersion) : ''}</span></div>
      <button data-play>Jogar</button><button data-del class="danger">Remover</button>`;
    $('[data-play]', row).addEventListener('click', () => { $('#play-profile').value = p.id; showTab('play'); });
    $('[data-del]', row).addEventListener('click', () => run(null, async () => {
      await call('profile:delete', p.id);
      await refreshProfiles();
    }));
    list.appendChild(row);
  }
}

// lista todas as versões do loader para a versão do Minecraft escolhida (a primeira é a mais nova)
async function refreshLoaderVersions() {
  const sel = $('#np-loader-ver');
  const loader = $('#np-loader').value;
  const mc = $('#np-version').value;
  if (loader === 'vanilla' || !mc) {
    sel.innerHTML = '<option value="">(não se aplica)</option>';
    return;
  }
  sel.innerHTML = '<option value="">Carregando…</option>';
  try {
    const list = await call('loader:versions', mc, loader);
    sel.innerHTML = list.length
      ? list.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')
      : '<option value="">(nenhuma versão para esta combinação)</option>';
  } catch (e) {
    sel.innerHTML = '<option value="">(erro ao carregar)</option>';
    setStatus(e.message, true);
  }
}
$('#np-loader').addEventListener('change', refreshLoaderVersions);
$('#np-version').addEventListener('change', refreshLoaderVersions);

async function fillMinecraftVersions(select, type) {
  select.innerHTML = '<option value="">Carregando versões…</option>';
  try {
    const versions = await call('mc:versions', type);
    select.innerHTML = versions.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('') || '<option value="">(sem versões disponíveis)</option>';
    return versions;
  } catch (e) {
    select.innerHTML = '<option value="">(erro ao carregar versões)</option>';
    setStatus('Não foi possível carregar as versões do Minecraft: ' + e.message, true);
    return [];
  }
}
$('#np-version-type').addEventListener('change', async () => {
  await fillMinecraftVersions($('#np-version'), $('#np-version-type').value);
  await refreshLoaderVersions();
});
$('#np-create').addEventListener('click', (e) => run(e.target, async () => {
  const version = $('#np-loader-ver').value || null;
  const profile = await call('profile:create', {
    name: $('#np-name').value.trim() || 'Meu perfil',
    mc: $('#np-version').value,
    loader: $('#np-loader').value,
    version,
  });
  settings.lastProfile = profile.id;
  await refreshProfiles();
  setStatus(`Perfil "${profile.name}" pronto.`);
}));


// ---------- jogar ----------
$('#btn-play').addEventListener('click', (e) => run(e.target, async () => {
  const id = $('#play-profile').value;
  if (!id) throw new Error('Crie um perfil na aba Versões.');
  // Usa exatamente a conta ativa escolhida no menu superior.
  const account = await call('auth:status');
  const name = account.active?.name || 'conta selecionada';
  setStatus(`A preparar Minecraft com ${name}…`);
  await call('game:play', id, 'account');
}));

// ---------- pastas ----------
$$('[data-folder]').forEach((b) => b.addEventListener('click', () => run(b, async () => {
  await call('folder:open', b.dataset.folder, $('#play-profile').value);
})));

// ---------- Minecraft Launcher oficial ----------
async function refreshOfficial() {
  const r = await call('launcher:check');
  const el = $('#official-status');
  if (!r.supported) el.textContent = 'Verificação disponível apenas no Windows.';
  else el.textContent = r.installed
    ? 'Minecraft Launcher oficial encontrado neste computador.'
    : 'Minecraft Launcher oficial NÃO encontrado. Você pode baixá-lo no site oficial.';
}
$('#btn-official').addEventListener('click', () => call('launcher:download').catch((e) => setStatus(e.message, true)));

// ---------- skins oficiais do Minecraft Java ----------
$('#btn-upload-skin').addEventListener('click', (e) => run(e.target, async () => {
  const account = await call('auth:status');
  const result = await call('skin:upload', $('#skin-model').value);
  if (result && result.cancelled) return;
  if (result.provider === 'microsoft') {
    setStatus('Skin enviada para a conta Microsoft ' + result.name + '. Abre novamente o Minecraft para atualizar a aparência.');
  } else if (result.provider === 'elyby') {
    setStatus('A página oficial da Ely.by foi aberta. Envia a mesma skin nessa página e inicia o jogo com a conta Ely.by.');
  } else {
    setStatus('Skin guardada localmente para ' + result.name + '. Para aparecer no jogo, é necessário um mod de skins locais ou um servidor compatível.');
  }
}));

// ---------- adicionar mod local (.jar) ----------
$('#btn-upload-mod').addEventListener('click', (e) => run(e.target, async () => {
  const profileId = $('#upload-mod-profile').value;
  if (!profileId) throw new Error('Crie ou selecione um perfil primeiro.');
  const result = await call('mod:upload', profileId);
  if (result && result.cancelled) return;
  setStatus(`Mod ${result.name} adicionado ao perfil selecionado.`);
}));


async function renderOwnMods() {
  const box = $('#own-mod-list');
  const mods = await call('custom-mods:list');
  box.innerHTML = '';
  if (!mods.length) { box.innerHTML = '<p class="hint">Ainda não há mods próprios publicados.</p>'; return; }
  for (const mod of mods) {
    const card = document.createElement('article');
    card.className = 'card own-mod-card';
    card.innerHTML = `<div class="own-mod-icon">G</div><div class="own-mod-meta"><span class="own-mod-tag">MOD DO GOJO</span><h3>${esc(mod.name)} <small>v${esc(mod.version)}</small></h3><p>${esc(mod.description)}</p><span class="hint">Minecraft ${esc(mod.minecraft)} · ${esc(mod.loader)} · por ${esc(mod.author)}</span></div><button class="primary own-mod-install">Instalar</button>`;
    $('.own-mod-install', card).addEventListener('click', (ev) => run(ev.target, async () => {
      const profileId = $('#own-mod-profile').value;
      if (!profileId) throw new Error('Cria ou seleciona um perfil primeiro.');
      const result = await call('custom-mods:install', { modId: mod.id, profileId });
      setStatus(`${result.name} instalado em "${result.profile}".`);
    }));
    box.appendChild(card);
  }
} 

async function refreshInstalledMods() {
  const box = $('#installed-mod-list');
  if (!box) return;
  const profileId = $('#own-mod-profile').value;
  if (!profileId) {
    box.innerHTML = '<p class="hint">Cria ou seleciona um perfil para ver os mods.</p>';
    return;
  }
  box.innerHTML = '<p class="hint">A carregar os mods instalados…</p>';
  try {
    const mods = await call('mod:list', profileId);
    box.innerHTML = '';
    if (!mods.length) {
      box.innerHTML = '<p class="hint">Ainda não há ficheiros .jar neste perfil. Adiciona mods na aba Mods.</p>';
      return;
    }
    for (const mod of mods) {
      const row = document.createElement('div');
      row.className = 'item installed-mod-row';
      const size = mod.size < 1024 * 1024 ? (mod.size / 1024).toFixed(1) + ' KB' : (mod.size / 1024 / 1024).toFixed(2) + ' MB';
      row.innerHTML = `<div class="info"><b>${esc(mod.name)}</b><span>JAR · ${size}</span></div><button class="danger remove-installed-mod" type="button">Remover</button>`;
      row.querySelector(".remove-installed-mod").addEventListener("click", () => run(row.querySelector("button"), async () => {
        if (!confirm(`Remover ${mod.name} deste perfil?`)) return;
        await call("mod:remove", profileId, mod.name);
        setStatus(`${mod.name} removido.`);
        await refreshInstalledMods();
      }));
      box.appendChild(row);
    }
    setStatus(mods.length + ' mod(s) encontrado(s) neste perfil.');
  } catch (e) {
    box.innerHTML = '<p class="hint">Não foi possível carregar os mods.</p>';
    setStatus(e.message, true);
  }
}
$('#own-mod-profile').addEventListener('change', refreshInstalledMods);


// ---------- mods e packs ----------
$('#md-search').addEventListener('click', (e) => run(e.target, async () => {
  const type = $('#md-type').value;
  const profile = profiles.find((p) => p.id === $('#md-profile').value);
  setStatus('Buscando…');
  const hits = await call('modrinth:search', {
    query: $('#md-query').value.trim(), type,
    mc: type === 'modpack' ? null : profile && profile.mc,
    loader: profile && profile.loader,
  });
  const box = $('#md-results');
  box.innerHTML = hits.length ? '' : '<p class="hint">Nada encontrado.</p>';
  for (const h of hits) {
    const row = document.createElement('div');
    row.className = 'card item';
    row.innerHTML = `<img alt="" src="${esc(h.icon || '')}"><div class="info"><b>${esc(h.title)}</b><span>${esc(h.description)}</span></div><button class="primary">Instalar</button>`;
    $('button', row).addEventListener('click', (ev) => run(ev.target, async () => {
      await call('modrinth:install', { projectId: h.id, type, profileId: $('#md-profile').value });
      await refreshProfiles();
    }));
    box.appendChild(row);
  }
  setStatus(`${hits.length} resultado(s).`);
}));

// ---------- biblioteca global de mods (Modrinth) ----------
async function searchModLibrary(query) {
  const profile = profiles.find((p) => p.id === $('#hub-profile').value);
  if (!profile) throw new Error('Cria ou seleciona um perfil primeiro.');
  const box = $('#hub-results');
  box.innerHTML = '<p class="hint">A pesquisar mods compatíveis…</p>';
  const hits = await call('modrinth:search', {
    query: String(query ?? $('#hub-query').value).trim(),
    type: 'mod',
    mc: profile.mc,
    loader: profile.loader,
  });
  box.innerHTML = hits.length ? '' : '<p class="hint">Nenhum mod encontrado para este perfil e versão.</p>';
  for (const mod of hits) {
    const row = document.createElement('div');
    row.className = 'card item';
    row.innerHTML = `<img alt="" src="${esc(mod.icon || '')}"><div class="info"><b>${esc(mod.title)}</b><span>${esc(mod.description)} · por ${esc(mod.author || 'autor desconhecido')} · ${Number(mod.downloads || 0).toLocaleString('pt-PT')} downloads</span></div><button class="primary">Instalar</button>`;
    $('button', row).addEventListener('click', (ev) => run(ev.target, async () => {
      await call('modrinth:install', { projectId: mod.id, type: 'mod', profileId: profile.id });
      setStatus('Mod instalado: ' + mod.title);
    }));
    box.appendChild(row);
  }
  setStatus(`${hits.length} mods encontrados no Modrinth.`);
}
$('#hub-search').addEventListener('click', (e) => run(e.target, () => searchModLibrary()));
$('#hub-query').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') run($('#hub-search'), () => searchModLibrary());
});
$$('[data-hub-query]').forEach((b) => b.addEventListener('click', () => {
  $('#hub-query').value = b.dataset.hubQuery;
  run(b, () => searchModLibrary(b.dataset.hubQuery));
}));

// ---------- temas visuais ----------
const THEMES = ['gojo', 'midnight', 'crimson', 'emerald', 'light', 'cosmos'];
function applyTheme(theme) {
  const selected = THEMES.includes(theme) ? theme : 'gojo';
  document.body.dataset.theme = selected;
  const picker = $('#st-theme');
  if (picker) picker.value = selected;
}
$('#btn-theme-shortcut').addEventListener('click', () => {
  showTab('settings');
  $('#theme-settings').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#st-theme').focus();
});
$('#st-theme').addEventListener('change', async (e) => {
  const theme = e.target.value;
  applyTheme(theme);
  try {
    await call('settings:set', { theme });
    settings.theme = theme;
    setStatus('Tema aplicado e guardado.');
  } catch (err) {
    setStatus('Não foi possível guardar o tema: ' + err.message, true);
  }
});

// ---------- configurações: RAM / Java ----------
function bindRam() {
  const max = $('#st-ram-max'), min = $('#st-ram-min');
  const total = settings.totalRamMb;
  // Limita o heap a metade da RAM física e arredonda para o passo de 256 MB.
  const safeMax = Math.max(512, Math.floor((total * 0.5) / 256) * 256);
  max.min = Math.min(1024, safeMax);
  max.max = safeMax;
  max.value = Math.min(Number(settings.ramMax) || 2048, safeMax);
  min.min = Math.min(512, safeMax);
  min.max = safeMax;
  min.value = Math.min(Number(settings.ramMin) || 512, Number(max.value));
  const upd = () => {
    if (Number(min.value) > Number(max.value)) min.value = max.value;
    $('#ram-max-label').textContent = `${(max.value / 1024).toFixed(1)} GB`;
    $('#ram-min-label').textContent = `${(min.value / 1024).toFixed(1)} GB`;
    $('#ram-hint').textContent = `Seu PC tem ${(total / 1024).toFixed(1)} GB. O Gojo reserva pelo menos metade para o Windows e outros programas.`;
  };
  const save = () => call('settings:set', { ramMax: Number(max.value), ramMin: Number(min.value) })
    .then(() => setStatus('Memória salva.')).catch((e) => setStatus(e.message, true));
  max.addEventListener('input', upd); min.addEventListener('input', upd);
  max.addEventListener('change', save); min.addEventListener('change', save);
  upd();
  $('#btn-low-spec').addEventListener('click', () => run($('#btn-low-spec'), async () => {
    const recommendedMax = Math.min(safeMax, 1536);
    max.value = recommendedMax;
    min.value = Math.min(512, recommendedMax);
    upd();
    await call('settings:set', { ramMax: Number(max.value), ramMin: Number(min.value) });
    settings.ramMax = Number(max.value); settings.ramMin = Number(min.value);
    setStatus('Otimização de memória aplicada.');
  }));
}
$('#st-java').addEventListener('change', (e) => call('settings:set', { javaPref: e.target.value })
  .then(() => setStatus('Versão do Java salva.')).catch((err) => setStatus(err.message, true)));
$('#java-detect').addEventListener('click', (e) => run(e.target, async () => {
  const list = await call('java:list');
  $('#java-list').textContent = list.length ? list.map((j) => `Java ${j.major}  ${j.path}`).join('\n') : 'Nenhum Java encontrado.';
}));
$$('[data-java]').forEach((b) => b.addEventListener('click', () => run(b, async () => {
  await call('java:install', b.dataset.java);
  setStatus(`Java ${b.dataset.java} instalado.`);
})));

// ---------- Bedrock ----------
$('#bd-server-add').addEventListener('click', () => call('bedrock:server', $('#bd-server-host').value, Number($('#bd-server-port').value)).catch(e => setStatus(e.message, true)));
$('#bd-ms-login').addEventListener('click', () => $('#btn-ms-login').click());
$('#bd-ms-logout').addEventListener('click', e => run(e.target, async () => { await call('auth:logout'); await refreshAccount(); }));
$('#bd-preview-store').addEventListener('click', () => call('bedrock:preview').catch((e) => setStatus(e.message, true)));
let bdVersions = {};
function updateBedrockPlay() {
  const selected = bdVersions[$('#bd-version').value];
  $('#bd-main-launch').disabled = !selected?.installed;
}
$('#bd-version').addEventListener('change', updateBedrockPlay);
$('#bd-refresh').addEventListener('click', () => refreshBedrock().catch(e => setStatus(e.message, true)));
async function refreshBedrock() {
  const [r, preview] = await Promise.all([call('bedrock:status'), call('bedrock:preview-status')]);
  bdVersions = { stable: r, preview };
  $('#bd-version').options[0].textContent = 'Bedrock estável — ' + (r.version || 'não instalado');
  $('#bd-version').options[1].textContent = 'Bedrock Preview — ' + (preview.version || 'não instalado');
  $('#bd-preview-status').textContent = preview.installed ? 'Preview instalado: ' + preview.version : 'Preview não instalado.';
  const msg = !r.supported ? 'O Minecraft Bedrock para PC só está disponível no Windows.'
    : r.installed ? `Bedrock instalado (versão ${r.version}).` : 'Bedrock não está instalado.';
  $('#bedrock-status').textContent = msg;
  $('#bd-main-status').textContent = msg;
  $('#bd-launch').disabled = !r.installed;
  updateBedrockPlay();
  for (const id of ['#bd-install', '#bd-main-install']) $(id).disabled = !r.supported;
}
for (const id of ['#bd-install', '#bd-main-install']) $(id).addEventListener('click', () => call('bedrock:install').catch((e) => setStatus(e.message, true)));
$('#bd-launch').addEventListener('click', () => call('bedrock:launch').catch(e => setStatus(e.message, true)));
$('#bd-main-launch').addEventListener('click', () => call($('#bd-version').value === 'preview' ? 'bedrock:preview-launch' : 'bedrock:launch').catch(e => setStatus(e.message, true)));

// ---------- pacote de mods recomendado ----------
$('#btn-mods-pack').addEventListener('click', (e) => run(e.target, async () => {
  const mc = $('#np-version').value;
  if (!mc) throw new Error('As versões ainda não carregaram. Verifique a internet.');
  const r = await call('mods:recommended', mc);
  settings.lastProfile = r.profile.id;
  await refreshProfiles();
  $('#play-profile').value = r.profile.id;
  setStatus(r.failed.length
    ? `Perfil "${r.profile.name}" criado. Sem versão para: ${r.failed.join(', ')}.`
    : `Perfil "${r.profile.name}" criado com os mods.`);
}));

// ---------- catálogo de mods ----------
const CATALOG = [
  { cat: 'Desempenho', items: [
    ['sodium', 'Sodium', 'Renderização muito mais rápida (mais FPS).'],
    ['lithium', 'Lithium', 'Otimiza o jogo sem mudar o comportamento.'],
    ['ferrite-core', 'FerriteCore', 'Reduz o uso de memória.'],
    ['entityculling', 'Entity Culling', 'Não renderiza entidades escondidas.'],
    ['immediatelyfast', 'ImmediatelyFast', 'Acelera a renderização de HUD e desenhos.'],
  ]},
  { cat: 'Visual', items: [
    ['iris', 'Iris Shaders', 'Carrega shaders (funciona com Sodium).'],
    ['continuity', 'Continuity', 'Texturas conectadas em vidro e estantes.'],
  ]},
  { cat: 'Utilidades', items: [
    ['modmenu', 'Mod Menu', 'Lista e configura os mods instalados.'],
    ['xaeros-minimap', "Xaero's Minimap", 'Minimapa e mapa do mundo.'],
    ['roughly-enough-items', 'REI', 'Consulta de receitas e itens.'],
    ['appleskin', 'AppleSkin', 'Mostra a fome e a saturação de cada comida.'],
  ]},
];

function renderCatalog() {
  const box = $('#catalog');
  box.innerHTML = '';
  for (const group of CATALOG) {
    const h = document.createElement('h3');
    h.textContent = group.cat;
    h.style.marginTop = '12px';
    box.appendChild(h);
    for (const [slug, name, desc] of group.items) {
      const row = document.createElement('div');
      row.className = 'item';
      row.innerHTML = `<div class="info"><b>${esc(name)}</b><span>${esc(desc)}</span></div><button class="primary">Instalar</button>`;
      $('button', row).addEventListener('click', (ev) => run(ev.target, async () => {
        const profile = profiles.find((p) => p.id === $('#md-profile').value);
        if (!profile) throw new Error('Crie um perfil antes de instalar mods.');
        if (profile.loader !== 'fabric') throw new Error('Este catálogo é para perfis Fabric. Crie um perfil Fabric.');
        setStatus(`Instalando ${name}…`);
        await call('modrinth:install', { projectId: slug, type: 'mod', profileId: profile.id });
        setStatus(`${name} instalado em "${profile.name}".`);
      }));
      box.appendChild(row);
    }
  }
}

// ---------- servidores ----------
function fillServers() {
  const p = profiles.find((x) => x.id === $('#play-profile').value);
  const list = (p && p.servers) || [];
  $('#srv-select').innerHTML = list.length
    ? list.map((s, i) => `<option value="${i}">${esc(s.name)} — ${esc(s.address)}</option>`).join('')
    : '<option value="">(nenhum servidor salvo)</option>';
}
$('#play-profile').addEventListener('change', fillServers);

$('#btn-srv-join').addEventListener('click', (e) => run(e.target, async () => {
  const p = profiles.find((x) => x.id === $('#play-profile').value);
  const s = p && (p.servers || [])[Number($('#srv-select').value)];
  if (!s) throw new Error('Salve um servidor primeiro.');
  setStatus(`Entrando em ${s.name}…`);
  // A entrada em servidores também usa o Perfil Local, sem login automático.
  await call('game:play', p.id, 'account', s.address);
}));

$('#btn-srv-add').addEventListener('click', (e) => run(e.target, async () => {
  const p = profiles.find((x) => x.id === $('#play-profile').value);
  if (!p) throw new Error('Crie um perfil primeiro.');
  await call('server:add', p.id, $('#srv-name').value.trim(), $('#srv-addr').value);
  $('#srv-name').value = '';
  $('#srv-addr').value = '';
  await refreshProfiles();
  setStatus('Servidor salvo.');
}));

$('#btn-srv-remove').addEventListener('click', (e) => run(e.target, async () => {
  const p = profiles.find((x) => x.id === $('#play-profile').value);
  const i = $('#srv-select').value;
  if (!p || i === '') return;
  await call('server:remove', p.id, Number(i));
  await refreshProfiles();
  setStatus('Servidor removido.');
}));

// ---------- versões populares e atalhos do menu ----------
function renderTopVersions(list) {
  const box = $('#top-versions');
  box.innerHTML = '';
  for (const v of list.slice(0, 5)) {
    const b = document.createElement('button');
    b.className = 'vcard';
    b.innerHTML = `<span class="cube"></span><b>${esc(v)}</b><small>Release</small>`;
    b.addEventListener('click', () => {
      $('#np-version').value = v;
      refreshLoaderVersions();
      showTab('profiles');
    });
    box.appendChild(b);
  }
}

// Itens do menu que abrem uma seção específica
$$('[data-md]').forEach((b) => b.addEventListener('click', () => { $('#md-type').value = b.dataset.md; }));

$$('[data-scroll]').forEach((b) => b.addEventListener('click', () => {
  setTimeout(() => $('#' + b.dataset.scroll).scrollIntoView({ behavior: 'smooth' }), 60);
}));

// ---------- monitor e cópias de segurança ----------
async function refreshPerformance() {
  try {
    const s = await call('system:stats');
    $('#stat-cpu').textContent = s.cpuPercent + '%';
    $('#stat-ram').textContent = (s.ramUsedMb / 1024).toFixed(1) + ' / ' + (s.ramTotalMb / 1024).toFixed(1) + ' GB';
    $('#stat-ram-detail').textContent = Math.round((s.ramUsedMb / s.ramTotalMb) * 100) + '% da memória do sistema';
    $('#stat-app-ram').textContent = s.appRamMb + ' MB';
  } catch (e) {
    $('#stat-cpu').textContent = '—';
  }
}

async function refreshBackupData() {
  const profileId = $('#backup-profile').value;
  const worlds = $('#backup-world');
  const list = $('#backup-list');
  if (!profileId) {
    worlds.innerHTML = '<option value="">(cria um perfil primeiro)</option>';
    list.innerHTML = '<p class="hint">Cria um perfil para gerir as cópias.</p>';
    return;
  }
  const [names, backups] = await Promise.all([
    call('backup:worlds', profileId),
    call('backup:list', profileId),
  ]);
  worlds.innerHTML = names.length
    ? names.map((name) => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('')
    : '<option value="">(nenhum mundo encontrado)</option>';
  const restoreSelect = $('#backup-restore-select');
  restoreSelect.innerHTML = backups.length
    ? backups.map((backup) => '<option value="' + esc(backup.name) + '">' + esc(backup.name) + ' (' + (backup.size / 1024 / 1024).toFixed(1) + ' MB)</option>').join('')
    : '<option value="">(nenhuma cópia disponível)</option>';
  list.innerHTML = backups.length ? '' : '<p class="hint">Ainda não existem cópias deste perfil.</p>';
  for (const backup of backups) {
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = '<div class="info"><b>' + esc(backup.name) + '</b><span>' + (backup.size / 1024 / 1024).toFixed(1) + ' MB</span></div>';
    list.appendChild(row);
  }
}
$('#backup-profile').addEventListener('change', () => refreshBackupData().catch((e) => setStatus(e.message, true)));
$('#btn-backup-refresh').addEventListener('click', () => run($('#btn-backup-refresh'), refreshBackupData));
$('#btn-backup-create').addEventListener('click', () => run($('#btn-backup-create'), async () => {
  const profileId = $('#backup-profile').value;
  const world = $('#backup-world').value;
  if (!profileId || !world) throw new Error('Seleciona um perfil e um mundo.');
  const result = await call('backup:create', profileId, world);
  await refreshBackupData();
  setStatus('Cópia de segurança criada: ' + result.name);
}));
$('#btn-backup-open').addEventListener('click', () => run($('#btn-backup-open'), async () => {
  const err = await call('backup:open');
  if (err) throw new Error(err);
}));

$('#btn-backup-restore').addEventListener('click', () => run($('#btn-backup-restore'), async () => {
  const profileId = $('#backup-profile').value;
  const backupName = $('#backup-restore-select').value;
  if (!profileId || !backupName) throw new Error('Seleciona um perfil e uma cópia.');
  if (!confirm('Restaurar "' + backupName + '"? O mundo atual será substituído. O Gojo criará uma cópia de segurança automática antes da substituição. Fecha o Minecraft antes de continuar.')) return;
  const result = await call('backup:restore', profileId, backupName);
  await refreshBackupData();
  setStatus('Mundo restaurado: ' + result.world + '. Foi criada uma cópia do estado anterior.');
}));


// ---------- início ----------
(async function init() {
  try {
    settings = await call('settings:get');
    applyTheme(settings.theme || 'gojo');
    $('#st-java').value = settings.javaPref;
    $('#data-dir').textContent = `Configurações e dados em: ${settings.dataDir}`;
    bindRam();
    refreshPerformance();
    setInterval(refreshPerformance, 2500);
    applyEdition(settings.edition);
    const localName = $('#settings-offline-name');
    if (localName) localName.value = settings.offlineUsername || 'GojoPlayer';
    await refreshAccount();
    await refreshProfiles();
    renderCatalog();
    await renderOwnMods();
    await refreshInstalledMods();
    refreshOfficial();
    refreshBedrock();
    const versions = await fillMinecraftVersions($('#np-version'), 'release');
    refreshLoaderVersions();
    renderTopVersions(versions);
  } catch (e) {
    setStatus(e.message, true);
  }
})();
