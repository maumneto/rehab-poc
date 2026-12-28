// Casos CT-01 a CT-17 (requisitos, seção 12).
import assert from "node:assert/strict";
import { ZeroHash, id as keccakId } from "ethers";
import {
  api,
  chaveExiste,
  contas,
  conteudoNoIpfs,
  errosDeConformidade,
  esperarPares,
  esperarStatus,
  nosComConteudo,
  pares,
  registroNaCadeia,
  servico,
  transacaoDireta,
  type Usuario,
} from "./ambiente.ts";

export interface Caso {
  id: string;
  requisito: string;
  cenario: string;
  esperado: string;
  /** Executa o caso e devolve o resultado observado. Lança erro se algo divergir. */
  executar(): Promise<string>;
}

const paciente = contas.paciente.referencia;

const recursos = {
  Observation: {
    resourceType: "Observation",
    status: "final",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/observation-category",
            code: "vital-signs",
          },
        ],
      },
    ],
    code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
    subject: { reference: paciente },
    effectiveDateTime: "2026-12-01T10:00:00Z",
    valueQuantity: {
      value: 72,
      unit: "beats/minute",
      system: "http://unitsofmeasure.org",
      code: "/min",
    },
  },
  Condition: {
    resourceType: "Condition",
    clinicalStatus: {
      coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-clinical", code: "active" }],
    },
    code: { text: "Hipertensão (dado sintético)" },
    subject: { reference: paciente },
  },
};
type Tipo = keyof typeof recursos;

async function enviar(tipo: Tipo, usuario: Usuario = "paciente"): Promise<string> {
  const resposta = await api(usuario, "POST", `/fhir/${tipo}`, recursos[tipo]);
  esperarStatus(resposta, 201, `envio de ${tipo}`);
  return `${tipo}/${resposta.corpo.id}`;
}

async function conceder(medico: Usuario, tipos: Tipo[], validade = {}): Promise<string> {
  const resposta = await api("paciente", "POST", "/consents", {
    grantee: contas[medico].referencia,
    resourceTypes: tipos,
    ...validade,
  });
  esperarStatus(resposta, 201, "concessão");
  return resposta.corpo.policyId;
}

/** Cada caso parte de um paciente sem políticas ativas. */
async function revogarTudo() {
  const resposta = await api("paciente", "GET", "/consents");
  esperarStatus(resposta, 200, "listagem de políticas");
  for (const politica of resposta.corpo) {
    if (politica.status !== "ACTIVE") continue;
    esperarStatus(await api("paciente", "DELETE", `/consents/${politica.policyId}`), 200, "revogação");
  }
}

const ler = (usuario: Usuario, recurso: string) => api(usuario, "GET", `/fhir/${recurso}`);

async function lerNegado(usuario: Usuario, recurso: string) {
  const resposta = await ler(usuario, recurso);
  esperarStatus(resposta, 403, "leitura");
  assert.equal(resposta.corpo.resourceType, "OperationOutcome", "a negação não deve conter o recurso");
}

async function eventos() {
  const todos: Record<string, string>[] = [];
  for (;;) {
    const resposta = await api("paciente", "GET", `/audit?limit=500&offset=${todos.length}`);
    esperarStatus(resposta, 200, "consulta da auditoria");
    todos.push(...resposta.corpo);
    if (resposta.corpo.length < 500) return todos;
  }
}

export const casos: Caso[] = [
  {
    id: "CT-01",
    requisito: "RF1",
    cenario: "Paciente concede Observation ao Médico A; Médico A lê uma Observation",
    esperado: "200 e recurso FHIR válido",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("medicoA", ["Observation"]);
      const resposta = await ler("medicoA", recurso);
      esperarStatus(resposta, 200, "leitura");
      assert.deepEqual(resposta.corpo.valueQuantity, recursos.Observation.valueQuantity);
      assert.deepEqual(await errosDeConformidade(resposta.corpo), []);
      return "200; conteúdo igual ao enviado e conforme ao FHIR R4";
    },
  },
  {
    id: "CT-02",
    requisito: "RF1",
    cenario: "Mesma política; Médico A lê uma Condition",
    esperado: "403 (tipo fora do escopo)",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Condition");
      await conceder("medicoA", ["Observation"]);
      await lerNegado("medicoA", recurso);
      return "403";
    },
  },
  {
    id: "CT-03",
    requisito: "RF1",
    cenario: "Médico B, sem política, lê uma Observation",
    esperado: "403",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("medicoA", ["Observation"]);
      await lerNegado("medicoB", recurso);
      return "403";
    },
  },
  {
    id: "CT-04",
    requisito: "RF1",
    cenario: "Política expirada (validUntil no passado)",
    esperado: "403",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("medicoA", ["Observation"], {
        validFrom: "2026-01-01T00:00:00Z",
        validUntil: "2026-01-02T00:00:00Z",
      });
      await lerNegado("medicoA", recurso);
      return "403";
    },
  },
  {
    id: "CT-05",
    requisito: "RF2",
    cenario: "Paciente revoga; Médico A tenta ler após a finalidade do bloco",
    esperado: "403",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      const politica = await conceder("medicoA", ["Observation"]);
      esperarStatus(await ler("medicoA", recurso), 200, "leitura antes da revogação");
      esperarStatus(await api("paciente", "DELETE", `/consents/${politica}`), 200, "revogação");
      await lerNegado("medicoA", recurso);
      return "200 antes da revogação; 403 depois";
    },
  },
  {
    id: "CT-06",
    requisito: "RF2",
    cenario: "Terceiro (não titular) tenta revogar",
    esperado: "Transação revertida",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      const politica = await conceder("medicoA", ["Observation"]);
      const resultado = await transacaoDireta("medicoB", "ConsentContract", "revokeConsent", [politica]);
      assert.equal(resultado, "revertida");
      esperarStatus(await api("medicoB", "DELETE", `/consents/${politica}`), 403, "revogação via gateway");
      esperarStatus(await ler("medicoA", recurso), 200, "leitura com a política intacta");
      return "Transação revertida; 403 pelo gateway; política continua ativa";
    },
  },
  {
    id: "CT-07",
    requisito: "RF3",
    cenario: "Após uma leitura permitida e uma negada, paciente consulta /audit",
    esperado: "Eventos PERMIT e DENY com solicitante, recurso e instante",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("medicoA", ["Observation"]);
      const antes = (await eventos()).length;
      const inicio = Date.now();
      esperarStatus(await ler("medicoA", recurso), 200, "leitura do Médico A");
      await lerNegado("medicoB", recurso);

      const novos = (await eventos()).slice(antes);
      const semInstante = novos.map(({ timestamp: _, ...evento }) => evento);
      const leitura = { target: keccakId(recurso), resourceType: "Observation", action: "READ" };
      assert.deepEqual(semInstante, [
        { requester: contas.medicoA.referencia, ...leitura, decision: "PERMIT" },
        { requester: contas.medicoB.referencia, ...leitura, decision: "DENY" },
      ]);
      for (const { timestamp } of novos) {
        const diferenca = Math.abs(Date.parse(timestamp!) - inicio);
        assert.ok(diferenca < 60_000, `instante inesperado: ${timestamp}`);
      }
      return "Um PERMIT do Médico A e um DENY do Médico B, com recurso e instante";
    },
  },
  {
    id: "CT-08",
    requisito: "RF3",
    cenario: "Conta não autorizada chama logAccess",
    esperado: "Transação revertida",
    async executar() {
      const antes = (await eventos()).length;
      const resultado = await transacaoDireta("medicoA", "AuditContract", "logAccess", [
        contas.medicoA.address,
        contas.paciente.address,
        ZeroHash,
        0,
        0,
      ]);
      assert.equal(resultado, "revertida");
      assert.equal((await eventos()).length, antes);
      return "Transação revertida; nenhum evento criado";
    },
  },
  {
    id: "CT-09",
    requisito: "RF4",
    cenario: "Envio de Observation válida",
    esperado: "201 e recurso validado",
    async executar() {
      await enviar("Observation");
      await enviar("Observation", "sistemaExterno");
      return "201 para o paciente e para o sistema externo";
    },
  },
  {
    id: "CT-10",
    requisito: "RF4",
    cenario: "Envio de recurso inválido",
    esperado: "422 e OperationOutcome",
    async executar() {
      const { status: _, ...semStatus } = recursos.Observation;
      const resposta = await api("paciente", "POST", "/fhir/Observation", semStatus);
      esperarStatus(resposta, 422, "envio sem o campo obrigatório status");
      assert.equal(resposta.corpo.resourceType, "OperationOutcome");
      assert.match(JSON.stringify(resposta.corpo), /Observation\.status/);
      return "422 e OperationOutcome apontando Observation.status";
    },
  },
  {
    id: "CT-11",
    requisito: "RF4",
    cenario: "Sistema externo lê um recurso autorizado e o valida",
    esperado: "Conforme ao FHIR R4",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("sistemaExterno", ["Observation"]);
      const resposta = await ler("sistemaExterno", recurso);
      esperarStatus(resposta, 200, "leitura");
      assert.deepEqual(await errosDeConformidade(resposta.corpo), []);
      return "200; nenhum erro no validador HAPI";
    },
  },
  {
    id: "CT-12",
    requisito: "RF5",
    cenario: "Estado do gateway desatualizado: a política é revogada direto no contrato, sem ele saber",
    esperado: "Acesso negado, porque a decisão é só do contrato",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      const politica = await conceder("medicoA", ["Observation"]);
      esperarStatus(await ler("medicoA", recurso), 200, "leitura com a política ativa");
      const resultado = await transacaoDireta("paciente", "ConsentContract", "revokeConsent", [politica]);
      assert.equal(resultado, "aceita");
      await lerNegado("medicoA", recurso);
      return "200 com a política ativa; 403 logo após a revogação feita fora do gateway";
    },
  },
  {
    id: "CT-13",
    requisito: "RF6",
    cenario: "Paciente elimina um recurso; médico com política tenta ler",
    esperado: "410; conteúdo ausente no IPFS; chave destruída",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("medicoA", ["Observation"]);
      esperarStatus(await ler("medicoA", recurso), 200, "leitura antes da eliminação");
      const { cid, compromisso } = await registroNaCadeia(recurso);
      assert.equal(await nosComConteudo(cid), 1, "o conteúdo deveria existir antes da eliminação");
      assert.equal(await chaveExiste(compromisso), true, "a chave deveria existir antes da eliminação");

      esperarStatus(await api("medicoA", "DELETE", `/fhir/${recurso}`), 403, "eliminação pelo médico");
      esperarStatus(await api("paciente", "DELETE", `/fhir/${recurso}`), 204, "eliminação pelo titular");
      esperarStatus(await ler("medicoA", recurso), 410, "leitura após a eliminação");
      assert.equal((await registroNaCadeia(recurso)).eliminado, true);
      assert.equal(await nosComConteudo(cid), 0, "o conteúdo continua no IPFS");
      assert.equal(await chaveExiste(compromisso), false, "a chave continua no cofre");
      return "410; conteúdo ausente nos dois nós IPFS; chave ausente no cofre; ERASED na cadeia";
    },
  },
  {
    id: "CT-14",
    requisito: "RF6",
    cenario: "Paciente corrige um recurso",
    esperado: "Nova versão legível; versão antiga irrecuperável",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      await conceder("medicoA", ["Observation"]);
      const antiga = await registroNaCadeia(recurso);

      const valueQuantity = { ...recursos.Observation.valueQuantity, value: 81 };
      const corrigido = { ...recursos.Observation, id: recurso.split("/")[1], valueQuantity };
      esperarStatus(await api("paciente", "PUT", `/fhir/${recurso}`, corrigido), 200, "correção");

      const resposta = await ler("medicoA", recurso);
      esperarStatus(resposta, 200, "leitura da nova versão");
      assert.equal(resposta.corpo.valueQuantity.value, 81);
      assert.equal(resposta.corpo.meta.versionId, "2");
      assert.equal((await registroNaCadeia(recurso)).versao, 2);
      assert.equal(await nosComConteudo(antiga.cid), 0, "a versão antiga continua no IPFS");
      assert.equal(await chaveExiste(antiga.compromisso), false, "a chave antiga continua no cofre");
      return "Versão 2 legível; conteúdo e chave da versão 1 ausentes";
    },
  },
  {
    id: "CT-15",
    requisito: "RNF2",
    cenario: "Conteúdo no IPFS adulterado",
    esperado: "409; entrega interrompida",
    async executar() {
      await revogarTudo();
      const recurso = await enviar("Observation");
      esperarStatus(await ler("paciente", recurso), 200, "leitura antes da adulteração");
      const { cid, compromisso } = await registroNaCadeia(recurso);

      // Troca um caractere do conteúdo cifrado no disco do nó, sem mudar o CID.
      servico(
        "sh",
        "ipfs-node-1",
        `f=$(grep -rl '${compromisso}' /data/ipfs/blocks) && sed -i 's/"ciphertext":"./"ciphertext":"#/' "$f"`,
      );
      assert.match(await conteudoNoIpfs(cid), /"ciphertext":"#/, "a adulteração não teve efeito");

      const antes = (await eventos()).length;
      const resposta = await ler("paciente", recurso);
      esperarStatus(resposta, 409, "leitura do conteúdo adulterado");
      assert.equal(resposta.corpo.resourceType, "OperationOutcome");
      assert.equal((await eventos()).length, antes, "não deveria haver registro de entrega");
      // Sem isto, o recurso adulterado faria toda busca deste paciente responder 409.
      esperarStatus(await api("paciente", "DELETE", `/fhir/${recurso}`), 204, "limpeza");
      return "200 antes; 409 depois de alterar um caractere no disco do nó IPFS";
    },
  },
  {
    id: "CT-16",
    requisito: "RNF1",
    cenario: "Leitura direta do CID no IPFS sem chave",
    esperado: "Conteúdo ilegível",
    async executar() {
      const recurso = await enviar("Observation");
      const { cid } = await registroNaCadeia(recurso);
      const conteudo = await conteudoNoIpfs(cid);
      const envelope = JSON.parse(conteudo);
      assert.deepEqual(Object.keys(envelope).sort(), ["alg", "ciphertext", "iv", "keyId", "tag"]);
      const bytes = Buffer.from(envelope.ciphertext, "base64");
      for (const termo of ["Observation", paciente, "8867-4", "Heart rate", "beats/minute"]) {
        assert.ok(!conteudo.includes(termo) && !bytes.includes(termo), `"${termo}" aparece em claro`);
      }
      return "Só o envelope AES-256-GCM; nenhum termo clínico em claro";
    },
  },
  {
    id: "CT-17",
    requisito: "Disponib.",
    cenario: "1 dos validadores desligado",
    esperado: "Fluxos CT-01 e CT-05 continuam",
    async executar() {
      const completos = await pares();
      servico("stop", `besu-validator-${completos + 1}`);
      try {
        await esperarPares(completos - 1, 60);
        for (const id of ["CT-01", "CT-05"]) await casos.find((caso) => caso.id === id)!.executar();
      } finally {
        servico("start", `besu-validator-${completos + 1}`);
      }
      await esperarPares(completos, 180);
      return `CT-01 e CT-05 passam com ${completos} de ${completos + 1} validadores; o nó voltou à rede`;
    },
  },
];
