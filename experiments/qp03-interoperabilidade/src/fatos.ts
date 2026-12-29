// Os registros sintéticos em uma forma neutra, de onde cada sistema tira os seus dados iniciais.
// Não participa da troca nem da medição: a referência é o que o sistema de origem guardou.

export type Tipo = "paciente" | "atendimento" | "exame" | "diagnostico";
export const TIPOS: Tipo[] = ["paciente", "atendimento", "exame", "diagnostico"];

/** Código de uma terminologia padrão (SNOMED CT ou LOINC). */
export interface Conceito {
  terminologia: string;
  codigo: string;
  texto: string;
}

export type Valor =
  | { numero: number; unidade: string }
  | { conceito: Conceito }
  | { texto: string };

export interface Fatos {
  paciente: {
    id: string;
    nome: string;
    sobrenome: string;
    sexo: "male" | "female";
    nascimento: string;
    estadoCivil: string;
    telefone: string;
    logradouro: string;
    cidade: string;
    estado: string;
    cep: string;
    idioma: string;
  };
  atendimento: {
    id: string;
    paciente: string;
    classe: string;
    tipo: Conceito;
    inicio: string;
    fim: string;
    motivo?: Conceito;
    profissional: string;
    registro: string;
    instituicao: string;
  };
  exame: {
    id: string;
    paciente: string;
    atendimento: string;
    categoria: string;
    codigo: Conceito;
    data: string;
    liberacao: string;
    valor?: Valor;
    componentes: { codigo: Conceito; valor: Valor }[];
  };
  diagnostico: {
    id: string;
    paciente: string;
    atendimento: string;
    ativo: boolean;
    codigo: Conceito;
    inicio: string;
    fim?: string;
    registro: string;
  };
}

/** Fatos de um paciente. */
export interface Prontuario {
  paciente: Fatos["paciente"];
  atendimento: Fatos["atendimento"][];
  exame: Fatos["exame"][];
  diagnostico: Fatos["diagnostico"][];
}

// Os recursos do Synthea têm formato conhecido e fixo (mesmo SHA-256), daí o "any".
const conceito = (codeable: any): Conceito => {
  const { system, code, display } = codeable.coding[0];
  return { terminologia: system, codigo: code, texto: display };
};
const instante = (data: string) => new Date(data).toISOString();
const idDe = (referencia: any): string => referencia.reference.split("/")[1];

function valorDe(origem: any): Valor | undefined {
  if (origem.valueQuantity) return { numero: origem.valueQuantity.value, unidade: origem.valueQuantity.unit };
  if (origem.valueCodeableConcept) return { conceito: conceito(origem.valueCodeableConcept) };
  if (origem.valueString !== undefined) return { texto: origem.valueString };
  return undefined;
}

export function extrairFatos({ paciente: p, recursos }: { paciente: any; recursos: any[] }): Prontuario {
  const nome = p.name.find((n: any) => n.use === "official");
  const endereco = p.address[0];
  const doTipo = (tipo: string) => recursos.filter((r) => r.resourceType === tipo);
  return {
    paciente: {
      id: p.id,
      nome: nome.given.join(" "),
      sobrenome: nome.family,
      sexo: p.gender,
      nascimento: p.birthDate,
      estadoCivil: p.maritalStatus.coding[0].code,
      telefone: p.telecom[0].value,
      logradouro: endereco.line.join(", "),
      cidade: endereco.city,
      estado: endereco.state,
      cep: endereco.postalCode,
      idioma: p.communication[0].language.coding[0].code,
    },
    atendimento: doTipo("Encounter").map((r) => ({
      id: r.id,
      paciente: p.id,
      classe: r.class.code,
      tipo: conceito(r.type[0]),
      inicio: instante(r.period.start),
      fim: instante(r.period.end),
      motivo: r.reasonCode && conceito(r.reasonCode[0]),
      profissional: r.participant[0].individual.display,
      registro: r.participant[0].individual.identifier.value,
      instituicao: r.serviceProvider.display,
    })),
    exame: doTipo("Observation").map((r) => ({
      id: r.id,
      paciente: p.id,
      atendimento: idDe(r.encounter),
      categoria: r.category[0].coding[0].code,
      codigo: conceito(r.code),
      data: instante(r.effectiveDateTime),
      liberacao: instante(r.issued),
      valor: valorDe(r),
      componentes: (r.component ?? []).map((c: any) => ({ codigo: conceito(c.code), valor: valorDe(c)! })),
    })),
    diagnostico: doTipo("Condition").map((r) => ({
      id: r.id,
      paciente: p.id,
      atendimento: idDe(r.encounter),
      ativo: r.clinicalStatus.coding[0].code === "active",
      codigo: conceito(r.code),
      inicio: instante(r.onsetDateTime),
      fim: r.abatementDateTime && instante(r.abatementDateTime),
      registro: instante(r.recordedDate),
    })),
  };
}
