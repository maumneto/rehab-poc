// Página do paciente e do médico. Todo dado vindo da API entra como texto, nunca como HTML.

const TIPOS = {
  Observation: { plural: "exames", um: "um exame" },
  Condition: { plural: "diagnósticos", um: "um diagnóstico" },
  Encounter: { plural: "atendimentos", um: "um atendimento" },
  Patient: { plural: "dados cadastrais", um: "os dados cadastrais" },
};
const POR_PAGINA = 20;
const RETORNO = `${location.origin}/app/`;

// ---------------------------------------------------------------- elementos

/** Cria um elemento: el("p", { class: "x", onclick: f }, "texto", outroElemento). */
function el(nome, atributos = {}, ...filhos) {
  const elemento = document.createElement(nome);
  for (const [chave, valor] of Object.entries(atributos)) {
    if (chave.startsWith("on")) elemento.addEventListener(chave.slice(2), valor);
    else if (valor === true) elemento.setAttribute(chave, "");
    else if (valor !== false && valor !== undefined) elemento.setAttribute(chave, valor);
  }
  elemento.append(...filhos.filter((filho) => filho !== null && filho !== undefined));
  return elemento;
}
const $ = (id) => document.getElementById(id);

let relogio;
function avisar(texto, erro = false) {
  clearTimeout(relogio);
  $("aviso").textContent = texto;
  $("aviso").className = erro ? "erro" : "";
  relogio = setTimeout(() => ($("aviso").textContent = ""), erro ? 12_000 : 6_000);
}

/** Executa uma ação de botão: mostra a espera, impede o clique duplo e relata o erro. */
async function comEspera(botao, texto, acao) {
  const original = botao.textContent;
  botao.disabled = true;
  botao.textContent = texto;
  try {
    await acao();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
    botao.textContent = original;
  }
}

const data = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
const instante = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "medium" });
const enumerar = (itens) => new Intl.ListFormat("pt-BR").format(itens);

// ------------------------------------------------------ login (OIDC com PKCE)

const { issuer, clientId } = await (await fetch("/app/config.json")).json();
const oidc = (rota) => `${issuer}/protocol/openid-connect/${rota}`;
const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const aleatorio = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

// Só na memória: recarregar a página pede uma sessão nova ao Keycloak.
let sessao = null;

async function entrar() {
  const verificador = aleatorio();
  const estado = aleatorio();
  sessionStorage.setItem("login", JSON.stringify({ verificador, estado }));
  const resumo = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificador));
  location.assign(
    `${oidc("auth")}?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: RETORNO,
      response_type: "code",
      scope: "openid",
      state: estado,
      code_challenge: base64url(new Uint8Array(resumo)),
      code_challenge_method: "S256",
    })}`,
  );
}

function sair() {
  const { id_token } = sessao;
  sessao = null;
  location.assign(
    `${oidc("logout")}?${new URLSearchParams({ id_token_hint: id_token, post_logout_redirect_uri: RETORNO })}`,
  );
}

async function trocarPorToken(parametros) {
  const resposta = await fetch(oidc("token"), {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, ...parametros }),
  });
  if (!resposta.ok) throw new Error("A sessão terminou. Entre novamente.");
  const corpo = await resposta.json();
  sessao = { ...corpo, renovarEm: Date.now() + corpo.expires_in * 500 };
}

/** Conclui o login se a página foi aberta pelo retorno do Keycloak. */
async function concluirLogin() {
  const parametros = new URLSearchParams(location.search);
  const pedido = JSON.parse(sessionStorage.getItem("login") ?? "null");
  sessionStorage.removeItem("login");
  if (!parametros.has("state")) return;
  history.replaceState(null, "", RETORNO);
  if (!pedido || parametros.get("state") !== pedido.estado || !parametros.has("code")) {
    throw new Error("O login não foi concluído. Tente de novo.");
  }
  await trocarPorToken({
    grant_type: "authorization_code",
    code: parametros.get("code"),
    redirect_uri: RETORNO,
    code_verifier: pedido.verificador,
  });
}

// ---------------------------------------------------------------------- API

const MENSAGENS = {
  403: "O paciente não autorizou este acesso. A tentativa ficou registrada no histórico dele.",
  409: "O conteúdo armazenado foi alterado e não será exibido.",
  410: "Este registro foi eliminado pelo paciente.",
};

async function api(metodo, rota, corpo) {
  if (Date.now() >= sessao.renovarEm) {
    await trocarPorToken({ grant_type: "refresh_token", refresh_token: sessao.refresh_token });
  }
  const resposta = await fetch(rota, {
    method: metodo,
    headers: {
      authorization: `Bearer ${sessao.access_token}`,
      ...(corpo ? { "content-type": "application/json" } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await resposta.text();
  const dados = texto ? JSON.parse(texto) : null;
  if (resposta.ok) return dados;
  const detalhe = dados?.message ?? dados?.issue?.[0]?.diagnostics ?? `erro ${resposta.status}`;
  throw new Error((metodo === "GET" && MENSAGENS[resposta.status]) || `Não deu certo: ${detalhe}.`);
}

const nomes = new Map();
const nomeDe = (referencia) => nomes.get(referencia) ?? referencia;

async function carregarNomes() {
  for (const tipo of ["Practitioner", "RelatedPerson"]) {
    const { entry } = await api("GET", `/fhir/${tipo}`);
    for (const { resource } of entry) nomes.set(`${tipo}/${resource.id}`, resource.name[0].text);
  }
}

// ----------------------------------------------------------- recursos FHIR

const textoDe = (conceito) => conceito?.text ?? conceito?.coding?.[0]?.display ?? conceito?.coding?.[0]?.code;

function valorDe({ valueQuantity, valueCodeableConcept, valueString, component }) {
  if (valueQuantity) {
    const numero = Number(valueQuantity.value).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    return `${numero} ${valueQuantity.unit ?? ""}`.trim();
  }
  if (valueCodeableConcept) return textoDe(valueCodeableConcept);
  if (component) return component.map((parte) => `${textoDe(parte.code)}: ${valorDe(parte)}`).join("; ");
  return valueString ?? "";
}

/** Título, valor e data de um recurso, em termos que uma pessoa entende. */
function resumir(recurso) {
  switch (recurso.resourceType) {
    case "Observation":
      return { titulo: textoDe(recurso.code), valor: valorDe(recurso), quando: recurso.effectiveDateTime };
    case "Condition":
      return { titulo: textoDe(recurso.code), valor: "", quando: recurso.onsetDateTime };
    case "Encounter":
      return { titulo: textoDe(recurso.type?.[0]) ?? "Atendimento", valor: "", quando: recurso.period?.start };
    default: {
      const nome = recurso.name?.[0];
      const completo = nome?.text ?? [...(nome?.given ?? []), nome?.family].filter(Boolean).join(" ");
      return { titulo: completo || "Dados cadastrais", valor: "", quando: recurso.birthDate };
    }
  }
}

function linhaDoRecurso(recurso, acao) {
  const { titulo, valor, quando } = resumir(recurso);
  return el(
    "li",
    {},
    el("span", { class: "principal-texto" }, titulo ?? recurso.resourceType, quando && el("span", { class: "detalhe" }, data(quando))),
    valor && el("span", { class: "valor" }, valor),
    acao,
  );
}

/** Lista com botão para continuar. Cada leitura fica registrada no histórico do paciente. */
function listagem(paciente, tipo, criarAcao = () => null) {
  const lista = el("ul", { class: "lista" });
  const contagem = el("p", { class: "explica" });
  const mais = el("button", { type: "button", hidden: true }, "Mostrar mais");
  let deslocamento = 0;

  async function proxima() {
    const parametros = new URLSearchParams({ patient: paciente, _count: POR_PAGINA, _offset: deslocamento });
    const pagina = await api("GET", `/fhir/${tipo}?${parametros}`);
    deslocamento += pagina.entry.length;
    lista.append(
      ...pagina.entry.map(({ resource }) => {
        const linha = linhaDoRecurso(resource, criarAcao(resource, () => linha.remove()));
        return linha;
      }),
    );
    contagem.textContent = pagina.total === 0 ? `Não há ${TIPOS[tipo].plural}.` : `${deslocamento} de ${pagina.total} ${TIPOS[tipo].plural}.`;
    mais.hidden = deslocamento >= pagina.total;
  }
  mais.addEventListener("click", () => comEspera(mais, "Buscando…", proxima));
  return { elemento: el("section", {}, contagem, lista, mais), proxima };
}

// ----------------------------------------------------------- telas: paciente

async function telaPermissoes() {
  const politicas = (await api("GET", "/consents")).reverse();
  const hoje = new Date().toLocaleDateString("sv-SE");

  const quem = el("select", { "aria-label": "Quem recebe o acesso", name: "quem" },
    ...[...nomes].map(([referencia, nome]) => el("option", { value: referencia }, nome)));
  const oque = el("fieldset", {}, el("legend", {}, "O que pode ser lido"),
    ...Object.entries(TIPOS).map(([tipo, { plural }]) =>
      el("label", { class: "opcao" }, el("input", { type: "checkbox", name: "tipo", value: tipo }), el("span", {}, plural))));
  const ate = el("input", { type: "date", "aria-label": "Último dia do acesso", min: hoje });
  const permitir = el("button", { class: "principal" }, "Permitir acesso");
  const prazo = el("p", {}, "Sem data, o acesso vale até você revogar.");
  ate.addEventListener("input", () => {
    prazo.textContent = ate.value ? "O acesso termina no fim desse dia." : "Sem data, o acesso vale até você revogar.";
  });

  const formulario = el("form", {
    class: "frase",
    onsubmit: (evento) => {
      evento.preventDefault();
      const tipos = [...oque.querySelectorAll("input:checked")].map((opcao) => opcao.value);
      if (tipos.length === 0) return avisar("Escolha ao menos um tipo de dado.", true);
      comEspera(permitir, "Registrando na blockchain…", async () => {
        const fim = ate.value ? { validUntil: new Date(`${ate.value}T23:59:59`).toISOString() } : {};
        await api("POST", "/consents", { grantee: quem.value, resourceTypes: tipos, ...fim });
        avisar(`Acesso permitido a ${nomeDe(quem.value)}.`);
        await abrir(telaPermissoes);
      });
    },
  }, "Permito que ", quem, " leia meus ", oque, " até ", ate, ".", el("div", { class: "acao" }, permitir, prazo));

  const vigente = (p) => p.status === "ACTIVE" && (!p.validUntil || Date.parse(p.validUntil) >= Date.now());
  const frase = (p) => {
    const tipos = enumerar(p.resourceTypes.map((tipo) => TIPOS[tipo]?.plural ?? tipo));
    return `${nomeDe(p.grantee)} ${vigente(p) ? "pode" : "podia"} ler seus ${tipos}`;
  };
  const ativas = politicas.filter(vigente).map((p) => {
    const revogar = el("button", { class: "perigo", type: "button" }, "Revogar");
    revogar.addEventListener("click", () =>
      comEspera(revogar, "Revogando…", async () => {
        await api("DELETE", `/consents/${p.policyId}`);
        avisar(`Acesso de ${nomeDe(p.grantee)} revogado.`);
        await abrir(telaPermissoes);
      }));
    return el("li", {}, el("span", { class: "principal-texto" }, `${frase(p)}.`,
      el("span", { class: "detalhe" }, p.validUntil ? `Até ${data(p.validUntil)}` : "Até você revogar")), revogar);
  });
  const encerradas = politicas.filter((p) => !vigente(p)).map((p) =>
    el("li", { class: "encerrada" }, el("span", { class: "principal-texto" }, `${frase(p)}.`,
      el("span", { class: "detalhe" }, p.revokedAt ? `Revogado em ${instante(p.revokedAt)}` : `Terminou em ${data(p.validUntil)}`))));

  return [
    el("h1", {}, "Quem pode ver meus dados"),
    formulario,
    el("section", {}, el("h2", {}, "Acessos em vigor"),
      ativas.length ? el("ul", { class: "lista" }, ...ativas) : el("p", { class: "explica" }, "Ninguém tem acesso aos seus dados agora.")),
    encerradas.length ? el("section", {}, el("h2", {}, "Acessos encerrados"), el("ul", { class: "lista" }, ...encerradas)) : null,
  ];
}

async function telaHistorico() {
  const eventos = [];
  for (let pagina; !pagina || pagina.length === 500; ) {
    pagina = await api("GET", `/audit?limit=500&offset=${eventos.length}`);
    eventos.push(...pagina);
  }
  const eu = usuario.reference;
  const frase = ({ requester, action, decision, resourceType }) => {
    const proprio = requester === eu;
    const quem = proprio ? "Você" : nomeDe(requester);
    const que = TIPOS[resourceType]?.um ?? "seus dados";
    const verbos = { READ: "ler", WRITE: "gravar", ERASE: "eliminar" };
    if (decision === "DENY") return `${quem} tentou ${verbos[action]} ${que} e foi negado.`;
    return {
      READ: `${quem} leu ${que}.`,
      WRITE: `${quem} gravou ${que}.`,
      ERASE: `${quem} eliminou ${que}.`,
      GRANT: `${quem} permitiu um acesso.`,
      REVOKE: `${quem} revogou um acesso.`,
    }[action];
  };
  const lista = el("ol", { class: "lista" });
  const mais = el("button", { type: "button" }, "Mostrar mais");
  const recentes = eventos.reverse();
  const mostrar = () => {
    lista.append(...recentes.splice(0, 50).map((evento) =>
      el("li", { class: evento.decision === "DENY" ? "negado" : "" },
        el("span", { class: "principal-texto" }, frase(evento), el("span", { class: "detalhe" }, instante(evento.timestamp))))));
    mais.hidden = recentes.length === 0;
  };
  mais.addEventListener("click", mostrar);
  mostrar();
  return [
    el("div", {}, el("h1", {}, "Histórico de acessos"),
      el("p", { class: "explica" }, "Cada linha está gravada na blockchain e não pode ser apagada, nem as tentativas negadas.")),
    lista, mais,
  ];
}

async function telaMeusDados() {
  const area = el("div");
  const botoes = Object.entries(TIPOS).map(([tipo, { plural }]) => {
    const botao = el("button", { type: "button" }, `Ver ${plural}`);
    botao.addEventListener("click", () => comEspera(botao, "Buscando…", async () => {
      const { elemento, proxima } = listagem(usuario.reference, tipo, criarEliminacao);
      await proxima();
      area.replaceChildren(elemento);
    }));
    return botao;
  });
  return [
    el("div", {}, el("h1", {}, "Meus dados"),
      el("p", { class: "explica" }, "Suas próprias leituras também entram no histórico.")),
    el("div", { class: "acao" }, ...botoes), area,
  ];
}

/** Eliminação em dois passos: não há como desfazer. */
function criarEliminacao(recurso, aoEliminar) {
  const botao = el("button", { class: "perigo", type: "button" }, "Eliminar");
  botao.addEventListener("click", () => {
    const confirmar = el("button", { class: "perigo", type: "button" }, "Eliminar para sempre");
    const manter = el("button", { type: "button" }, "Manter");
    const pergunta = el("span", { class: "acao" }, confirmar, manter);
    manter.addEventListener("click", () => { pergunta.replaceWith(botao); botao.focus(); });
    confirmar.addEventListener("click", () => comEspera(confirmar, "Eliminando…", async () => {
      await api("DELETE", `/fhir/${recurso.resourceType}/${recurso.id}`);
      avisar("Registro eliminado. Ninguém mais consegue lê-lo.");
      aoEliminar();
    }));
    botao.replaceWith(pergunta);
    manter.focus();
  });
  return botao;
}

// ------------------------------------------------- tela: médico e cuidador

async function telaConsulta() {
  const paciente = el("input", { required: true, autocomplete: "off", spellcheck: "false" });
  const tipo = el("select", {}, ...Object.entries(TIPOS).map(([valor, { plural }]) => el("option", { value: valor }, plural)));
  const consultar = el("button", { class: "principal" }, "Consultar");
  const area = el("div");
  const formulario = el("form", {
    class: "busca",
    onsubmit: (evento) => {
      evento.preventDefault();
      area.replaceChildren();
      comEspera(consultar, "Consultando…", async () => {
        const { elemento, proxima } = listagem(paciente.value.trim(), tipo.value);
        await proxima();
        area.replaceChildren(elemento);
      });
    },
  }, el("label", {}, "Código do paciente", paciente), el("label", {}, "O que consultar", tipo), consultar);
  return [
    el("div", {}, el("h1", {}, "Consultar um paciente"),
      el("p", { class: "explica" }, "O paciente informa o código dele, que aparece no topo da página após o login. Toda consulta, mesmo negada, fica no histórico dele.")),
    formulario, area,
  ];
}

// --------------------------------------------------------------- navegação

const TELAS = {
  paciente: [["Quem pode ver", telaPermissoes], ["Histórico", telaHistorico], ["Meus dados", telaMeusDados]],
  medico: [["Consultar", telaConsulta]],
  cuidador: [["Consultar", telaConsulta]],
  sistema: [["Consultar", telaConsulta]],
};
let usuario = null;

async function abrir(tela) {
  for (const botao of document.querySelectorAll("nav button")) {
    if (botao.tela === tela) botao.setAttribute("aria-current", "page");
    else botao.removeAttribute("aria-current");
  }
  try {
    const partes = await tela();
    $("conteudo").replaceChildren(...partes.filter(Boolean));
  } catch (erro) {
    $("conteudo").replaceChildren(el("p", {}, erro.message));
  }
}

function montarTopo() {
  document.body.className = usuario.role;
  const abas = TELAS[usuario.role].map(([nome, tela]) => {
    const botao = el("button", { type: "button", onclick: () => abrir(tela).then(() => $("conteudo").focus()) }, nome);
    botao.tela = tela;
    return botao;
  });
  const codigo = usuario.role === "paciente" ? el("span", {}, "Seu código: ", el("code", {}, usuario.reference.split("/")[1])) : null;
  $("topo").replaceChildren(
    el("div", { class: "faixa" }, el("strong", {}, "REHAB"), codigo, el("span", { class: "quem" }, usuario.name),
      el("button", { class: "sair", type: "button", onclick: sair }, "Sair")),
    abas.length > 1 ? el("nav", { "aria-label": "Seções" }, ...abas) : el("span"),
  );
}

function telaEntrada(erro) {
  $("topo").replaceChildren(el("div", { class: "faixa" }, el("strong", {}, "REHAB")));
  $("conteudo").replaceChildren(
    el("div", {}, el("h1", {}, "Seus dados de saúde, com a sua permissão"),
      el("p", { class: "explica" }, "O paciente decide quem lê cada tipo de dado, por quanto tempo, e vê todo acesso que aconteceu.")),
    el("button", { class: "principal", type: "button", onclick: entrar }, "Entrar"),
    el("p", { class: "explica" }, "Prova de conceito: todos os pacientes são fictícios."),
  );
  if (erro) avisar(erro.message, true);
}

try {
  await concluirLogin();
  if (sessao) {
    usuario = await api("GET", "/me");
    await carregarNomes();
    montarTopo();
    await abrir(TELAS[usuario.role][0][1]);
  } else {
    telaEntrada();
  }
} catch (erro) {
  sessao = null;
  telaEntrada(erro);
}
