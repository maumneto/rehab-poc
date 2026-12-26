// Certificados TLS para desenvolvimento: uma autoridade local e um certificado para os serviços.
// A chave da autoridade é descartada, então nenhum outro certificado pode ser emitido com ela.
"use strict";

const { webcrypto } = require("node:crypto");
require("reflect-metadata"); // exigido por @peculiar/x509
const x509 = require("@peculiar/x509");

const ALGORITMO = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const DIAS = 825;
const NOMES = ["localhost", "gateway", "keycloak", "openbao", "hapi-fhir"];

const novoPar = () => webcrypto.subtle.generateKey(ALGORITMO, true, ["sign", "verify"]);

async function gerarCertificados() {
  x509.cryptoProvider.set(webcrypto);
  const notBefore = new Date(Date.now() - 60 * 60 * 1000);
  const comum = {
    notBefore,
    notAfter: new Date(notBefore.getTime() + DIAS * 24 * 60 * 60 * 1000),
    signingAlgorithm: ALGORITMO,
  };

  const parCa = await novoPar();
  const ca = await x509.X509CertificateGenerator.createSelfSigned({
    ...comum,
    name: "CN=REHAB PoC - autoridade local",
    keys: parCa,
    extensions: [
      new x509.BasicConstraintsExtension(true, 0, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
      await x509.SubjectKeyIdentifierExtension.create(parCa.publicKey),
    ],
  });

  const par = await novoPar();
  const servidor = await x509.X509CertificateGenerator.create({
    ...comum,
    subject: "CN=localhost",
    issuer: ca.subject,
    publicKey: par.publicKey,
    signingKey: parCa.privateKey,
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),
      new x509.SubjectAlternativeNameExtension([
        ...NOMES.map((value) => ({ type: "dns", value })),
        { type: "ip", value: "127.0.0.1" },
      ]),
      await x509.AuthorityKeyIdentifierExtension.create(parCa.publicKey),
      await x509.SubjectKeyIdentifierExtension.create(par.publicKey),
    ],
  });

  const pkcs8 = await webcrypto.subtle.exportKey("pkcs8", par.privateKey);
  return {
    "ca.crt": `${ca.toString("pem")}\n`,
    "servidor.crt": `${servidor.toString("pem")}\n`,
    "servidor.key": `${x509.PemConverter.encode(pkcs8, "PRIVATE KEY")}\n`,
  };
}

module.exports = { gerarCertificados };
