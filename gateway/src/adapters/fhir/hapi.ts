import { unavailable, type FhirResource, type OperationOutcome } from "../../domain.ts";
import type { FhirPort } from "../../ports.ts";

const FAILURES = new Set(["error", "fatal"]);

export class HapiValidator implements FhirPort {
  constructor(private readonly url: string) {}

  async validate(resource: FhirResource) {
    const type = encodeURIComponent(resource.resourceType);
    try {
      const response = await fetch(`${this.url}/${type}/$validate`, {
        method: "POST",
        headers: { "content-type": "application/fhir+json", accept: "application/fhir+json" },
        body: JSON.stringify(resource),
        signal: AbortSignal.timeout(60_000),
      });
      // Conforme o erro, o HAPI responde 200 ou 4xx. O que vale é o OperationOutcome.
      const outcome = (await response.json()) as OperationOutcome;
      if (response.status >= 500 || outcome.resourceType !== "OperationOutcome") {
        throw new Error(`HTTP ${response.status}: ${JSON.stringify(outcome).slice(0, 500)}`);
      }
      const valid = response.ok && !outcome.issue.some((issue) => FAILURES.has(issue.severity));
      return { valid, outcome };
    } catch (error) {
      throw unavailable("validador FHIR", error);
    }
  }

  async ping() {
    try {
      const response = await fetch(`${this.url}/metadata`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      throw unavailable("validador FHIR", error);
    }
  }
}
