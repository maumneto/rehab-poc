import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { AppError, unavailable } from "../../domain.ts";
import type { AuthPort } from "../../ports.ts";

export class OidcAuth implements AuthPort {
  private readonly jwks;

  constructor(
    private readonly issuer: string,
    private readonly audience: string,
    /** Endereço das chaves, quando o gateway alcança o provedor por outro nome (contêiner). */
    jwksUrl = `${issuer}/protocol/openid-connect/certs`,
  ) {
    this.jwks = createRemoteJWKSet(new URL(jwksUrl));
  }

  async authenticate(token: string): Promise<string> {
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ["RS256"],
        requiredClaims: ["sub", "exp"],
      });
      return payload.sub!;
    } catch (error) {
      // JOSEError genérico e JWKSTimeout indicam falha ao buscar as chaves, não token inválido.
      const fetchFailed =
        !(error instanceof errors.JOSEError) ||
        error instanceof errors.JWKSTimeout ||
        error.code === "ERR_JOSE_GENERIC";
      if (fetchFailed) throw unavailable("provedor de identidade", error);
      throw new AppError(401, "login", "token inválido ou expirado");
    }
  }
}
