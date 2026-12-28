// Extrai de um bundle do Synthea os recursos usados pela PoC (requisitos, seção 11).

const COM_ENCONTRO = new Set(["Observation", "Condition"]);

const inicio = (recurso) =>
  Date.parse(recurso.period?.start ?? recurso.effectiveDateTime ?? recurso.recordedDate ?? 0) || 0;

/** Mais recente primeiro; o id desempata, para a seleção ser sempre a mesma. */
const maisRecente = (a, b) => inicio(b) - inicio(a) || (a.id < b.id ? -1 : 1);

/**
 * Converte as referências do bundle. As que apontam para recursos carregados viram "Tipo/id". As
 * demais (médicos e instituições do Synthea) ficam só com identificador e nome, porque o recurso
 * não existe na PoC.
 */
function converterReferencias(valor, carregados) {
  if (Array.isArray(valor)) {
    return valor.map((item) => converterReferencias(item, carregados)).filter((item) => item !== undefined);
  }
  if (valor === null || typeof valor !== "object") return valor;
  if (typeof valor.reference === "string") {
    const { reference, ...resto } = valor;
    const destino = carregados.get(reference);
    if (destino) return { reference: destino, ...resto };
    const [, sistema, codigo] = /\?identifier=([^|]*)\|(.*)$/.exec(reference) ?? [];
    if (codigo) return { ...resto, identifier: { system: sistema, value: codigo } };
    return resto.display ? resto : undefined;
  }
  return Object.fromEntries(
    Object.entries(valor)
      .map(([chave, item]) => [chave, converterReferencias(item, carregados)])
      .filter(([, item]) => item !== undefined && !(Array.isArray(item) && item.length === 0)),
  );
}

/**
 * Devolve o paciente e até `limite` recursos clínicos, dos atendimentos mais recentes para os mais
 * antigos. Todo exame ou diagnóstico selecionado vem depois do atendimento a que pertence.
 */
export function selecionar(bundle, limite = Infinity) {
  const entradas = bundle.entry.map(({ fullUrl, resource }) => ({ fullUrl, resource }));
  const paciente = entradas.find(({ resource }) => resource.resourceType === "Patient");

  const porEncontro = new Map();
  for (const { resource } of entradas) {
    if (!COM_ENCONTRO.has(resource.resourceType)) continue;
    const encontro = resource.encounter?.reference;
    if (!porEncontro.has(encontro)) porEncontro.set(encontro, []);
    porEncontro.get(encontro).push(resource);
  }

  const encontros = entradas
    .filter(({ resource }) => resource.resourceType === "Encounter")
    .sort((a, b) => maisRecente(a.resource, b.resource));
  const escolhidos = [];
  for (const { fullUrl, resource } of encontros) {
    if (escolhidos.length >= limite) break;
    const clinicos = (porEncontro.get(fullUrl) ?? []).sort(maisRecente);
    escolhidos.push(...[resource, ...clinicos].slice(0, limite - escolhidos.length));
  }

  const carregados = new Map([[paciente.fullUrl, `Patient/${paciente.resource.id}`]]);
  for (const recurso of escolhidos) {
    if (recurso.resourceType === "Encounter") {
      carregados.set(`urn:uuid:${recurso.id}`, `Encounter/${recurso.id}`);
    }
  }
  return {
    paciente: converterReferencias(paciente.resource, carregados),
    recursos: escolhidos.map((recurso) => converterReferencias(recurso, carregados)),
  };
}
