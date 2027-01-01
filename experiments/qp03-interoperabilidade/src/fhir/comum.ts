// Endereços das terminologias e pequenos auxiliares dos adaptadores FHIR.
import { constante, constanteSe, copia, converte, type Regra } from "../regras.ts";

export const SISTEMA_ID = "urn:rehab:qp03:registro";
const HL7 = "http://terminology.hl7.org/CodeSystem";
export const CLASSE = `${HL7}/v3-ActCode`;
export const CATEGORIA = `${HL7}/observation-category`;
export const CLINICO = `${HL7}/condition-clinical`;
export const CONFIRMACAO = `${HL7}/condition-ver-status`;
export const CIVIL = `${HL7}/v3-MaritalStatus`;
export const UCUM = "http://unitsofmeasure.org";
export const BCP47 = "urn:ietf:bcp:47";

// O formato FHIR é lido como JSON comum; quem garante a forma é o validador.
export type Fhir = any;
export type RecursosFhir = { paciente: Fhir; atendimento: Fhir; exame: Fhir; diagnostico: Fhir };

export const pacienteDe = (r: Fhir): string | undefined => r.subject?.reference?.split("/")[1];
export const codificado = (codeable: Fhir) => {
  const c = codeable?.coding?.[0];
  return c && { terminologia: c.system as string, codigo: c.code as string };
};
export const milesimos = (data?: string) => (data === undefined ? undefined : new Date(data).toISOString());

/** Tipo do recurso e identificador do registro no sistema de origem. */
export const identificacao = <O>(resourceType: string, id: (o: O) => string): Regra<O>[] => [
  constante("resourceType", resourceType),
  constante("identifier[0].system", SISTEMA_ID),
  copia("identifier[0].value", id),
];
/** Paciente por referência; atendimento pelo identificador, porque o id na REHAB é outro. */
export const vinculos = <O>(paciente: (o: O) => string, atendimento?: (o: O) => string | undefined): Regra<O>[] => [
  converte("subject.reference", (o) => `Patient/${paciente(o)}`),
  ...(atendimento
    ? [
        constanteSe<O>("encounter.identifier.system", SISTEMA_ID, atendimento),
        copia<O>("encounter.identifier.value", atendimento),
      ]
    : []),
];
