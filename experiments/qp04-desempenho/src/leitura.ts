// Prepara, em cada gateway, os recursos que o médico vai ler, e monta os pedidos do k6.
import { readFileSync } from "node:fs";
import path from "node:path";

const RECURSOS = 50;
const EMISSOR = process.env.OIDC_ISSUER ?? "https://127.0.0.1:8443/realms/rehab";

export class Leitura {
  private readonly contas: Record<string, { senha: string; referencia: string }>;
  private ids: string[] = [];

  constructor(private readonly gateway: string, gerados: string) {
    this.contas = JSON.parse(readFileSync(path.join(gerados, "contas.json"), "utf8"));
  }

  private async token(usuario: string): Promise<string> {
    const resposta = await fetch(`${EMISSOR}/protocol/openid-connect/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "password", client_id: "rehab-cli", username: usuario, password: this.contas[usuario]!.senha,
      }),
    });
    const { access_token } = (await resposta.json()) as { access_token?: string };
    if (!access_token) throw new Error(`login de ${usuario} falhou: HTTP ${resposta.status}`);
    return access_token;
  }

  /** Cria as observações e a política do médico. */
  async preparar() {
    const token = await this.token("paciente");
    const enviar = async (rota: string, corpo: unknown) => {
      const resposta = await fetch(`${this.gateway}${rota}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(180_000),
      });
      if (resposta.status !== 201) throw new Error(`${rota}: HTTP ${resposta.status} ${(await resposta.text()).slice(0, 300)}`);
      return (await resposta.json()) as any;
    };
    await enviar("/consents", { grantee: this.contas.medicoA!.referencia, resourceTypes: ["Observation"] });
    const criadas = await Promise.all(
      Array.from({ length: RECURSOS }, (_, i) =>
        enviar("/fhir/Observation", {
          resourceType: "Observation",
          status: "final",
          category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "vital-signs" }] }],
          code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
          subject: { reference: this.contas.paciente!.referencia },
          effectiveDateTime: "2026-12-01T10:00:00Z",
          valueQuantity: { value: 60 + (i % 40), unit: "/min", system: "http://unitsofmeasure.org", code: "/min" },
        }),
      ),
    );
    this.ids = criadas.map((r) => r.id);
  }

  /** Um token novo a cada execução, que dura menos que a validade dele. */
  async pedidos() {
    const authorization = `Bearer ${await this.token("medicoA")}`;
    return this.ids.map((id) => ({ url: `${this.gateway}/fhir/Observation/${id}`, headers: { authorization } }));
  }
}
