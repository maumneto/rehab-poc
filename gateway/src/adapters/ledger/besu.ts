import {
  Contract,
  JsonRpcProvider,
  Wallet,
  ZeroHash,
  id as keccakId,
  isCallException,
  type TransactionReceipt,
} from "ethers";
import {
  AppError,
  RESOURCE_TYPES,
  unavailable,
  type Action,
  type AuditEntry,
  type AuditTarget,
  type Decision,
} from "../../domain.ts";
import type { LedgerPort } from "../../ports.ts";
import { NonceQueue } from "./nonces.ts";

const CONSENT_ABI = [
  "event ConsentGranted(bytes32 indexed policyId, address indexed patient, address indexed grantee)",
  "function grantConsent(address grantee, bytes32[] resourceTypes, uint64 validFrom, uint64 validUntil) returns (bytes32)",
  "function revokeConsent(bytes32 policyId)",
  "function checkAccess(address patient, address grantee, bytes32 resourceType) view returns (bool)",
  "function getPolicies(address patient) view returns (bytes32[])",
  "function getPolicy(bytes32 policyId) view returns (tuple(bytes32 policyId, address patient, address grantee, bytes32[] resourceTypes, uint64 validFrom, uint64 validUntil, uint8 status, uint64 createdAt, uint64 revokedAt))",
  "error InvalidValidity()",
  "error PolicyNotFound(bytes32 policyId)",
  "error NotPolicyOwner(bytes32 policyId, address caller)",
  "error PolicyAlreadyRevoked(bytes32 policyId)",
];
const AUDIT_ABI = [
  "function logAccess(address requester, address patient, bytes32 resourceId, uint8 action, uint8 decision)",
  "function getEvents(address patient, uint256 offset, uint256 limit) view returns (tuple(address requester, address patient, bytes32 resourceId, uint8 action, uint8 decision, uint64 timestamp)[])",
  "error NotAuthorizedGateway(address caller)",
];
const REGISTRY_ABI = [
  "function registerResource(bytes32 resourceId, bytes32 resourceType, string cid, bytes32 commitment)",
  "function updateResource(bytes32 resourceId, string cid, bytes32 commitment)",
  "function eraseResource(bytes32 resourceId)",
  "function getResource(bytes32 resourceId) view returns (tuple(bytes32 resourceId, address patient, bytes32 resourceType, string cid, bytes32 commitment, uint32 version, uint8 status))",
  "function getResources(address patient) view returns (bytes32[])",
  "error ResourceAlreadyExists(bytes32 resourceId)",
  "error ResourceNotFound(bytes32 resourceId)",
  "error ResourceIsErased(bytes32 resourceId)",
  "error NotResourceOwner(bytes32 resourceId, address caller)",
];

// Erros dos contratos que têm significado para o cliente da API.
const REVERTS: Record<string, [status: number, code: string, message: string]> = {
  InvalidValidity: [422, "invalid", "validUntil é anterior a validFrom"],
  PolicyNotFound: [404, "not-found", "política inexistente"],
  NotPolicyOwner: [403, "forbidden", "apenas o titular revoga a política"],
  PolicyAlreadyRevoked: [409, "conflict", "a política já foi revogada"],
  ResourceAlreadyExists: [409, "duplicate", "o recurso já existe"],
  ResourceIsErased: [410, "deleted", "o recurso foi eliminado a pedido do titular"],
  NotResourceOwner: [403, "forbidden", "apenas o titular corrige ou elimina o recurso"],
};

const ACTIONS: Action[] = ["READ", "GRANT", "REVOKE", "WRITE", "ERASE"];
const DECISIONS: Decision[] = ["PERMIT", "DENY"];
const TYPE_NAMES = new Map<string, string>(RESOURCE_TYPES.map((type) => [keccakId(type), type]));
const typeName = (hash: string) => TYPE_NAMES.get(hash) ?? hash;

function targetHash(target: AuditTarget): string {
  if (target === null) return ZeroHash;
  return "resource" in target ? keccakId(target.resource) : target.policyId;
}

export interface BesuOptions {
  url: string;
  chainId: number;
  contracts: { ConsentContract: string; AuditContract: string; ResourceRegistry: string };
  gatewayKey: string;
  /** Chaves das contas custodiadas, por endereço. */
  userKeys: Map<string, string>;
  /** Quanto esperar pela inclusão de uma transação. */
  receiptTimeoutMs?: number;
}

export class BesuLedger implements LedgerPort {
  private readonly provider: JsonRpcProvider;
  private readonly consent: Contract;
  private readonly audit: Contract;
  private readonly registry: Contract;
  private readonly gateway: Wallet;
  private readonly users: Map<string, Wallet>;
  private readonly types = new Map<string, string>();
  private readonly nonces: NonceQueue;

  private readonly receiptTimeoutMs: number;
  private readonly chainId: number;

  constructor(options: BesuOptions) {
    this.chainId = options.chainId;
    this.receiptTimeoutMs = options.receiptTimeoutMs ?? 30_000;
    this.provider = new JsonRpcProvider(options.url, options.chainId, {
      staticNetwork: true,
      // Desliga o cache do ethers: toda decisão de acesso precisa vir do contrato (DA5).
      cacheTimeout: -1,
      pollingInterval: 100,
      // Agrupa só o que é pedido no mesmo instante, sem esperar 10 ms por mais.
      batchStallTime: 0,
    });
    this.nonces = new NonceQueue((address) => this.provider.getTransactionCount(address, "pending"));
    const { ConsentContract, AuditContract, ResourceRegistry } = options.contracts;
    this.consent = new Contract(ConsentContract, CONSENT_ABI, this.provider);
    this.audit = new Contract(AuditContract, AUDIT_ABI, this.provider);
    this.registry = new Contract(ResourceRegistry, REGISTRY_ABI, this.provider);
    this.gateway = new Wallet(options.gatewayKey, this.provider);
    this.users = new Map(
      [...options.userKeys].map(([address, key]) => [address, new Wallet(key, this.provider)]),
    );
  }

  async grantConsent(patient: string, policy: Parameters<LedgerPort["grantConsent"]>[1]) {
    const receipt = await this.send(this.user(patient), this.consent, "grantConsent", [
      policy.grantee,
      policy.resourceTypes.map((type) => keccakId(type)),
      policy.validFrom,
      policy.validUntil,
    ]);
    const event = receipt.logs
      .map((log) => this.consent.interface.parseLog(log))
      .find((log) => log?.name === "ConsentGranted");
    return { ...summary(receipt), policyId: event!.args.policyId as string };
  }

  async revokeConsent(patient: string, policyId: string) {
    return summary(await this.send(this.user(patient), this.consent, "revokeConsent", [policyId]));
  }

  checkAccess(patient: string, requester: string, resourceType: string): Promise<boolean> {
    return this.call(this.consent, "checkAccess", [patient, requester, keccakId(resourceType)]);
  }

  async listPolicies(patient: string) {
    const ids: string[] = await this.call(this.consent, "getPolicies", [patient]);
    return Promise.all(
      [...ids].map(async (id) => {
        const policy = await this.call(this.consent, "getPolicy", [id]);
        return {
          policyId: policy.policyId as string,
          grantee: policy.grantee as string,
          resourceTypes: [...policy.resourceTypes].map(typeName),
          validFrom: Number(policy.validFrom),
          validUntil: Number(policy.validUntil),
          status: policy.status === 0n ? ("ACTIVE" as const) : ("REVOKED" as const),
          createdAt: Number(policy.createdAt),
          revokedAt: Number(policy.revokedAt),
        };
      }),
    );
  }

  async registerResource(patient: string, record: Parameters<LedgerPort["registerResource"]>[1]) {
    return summary(
      await this.send(this.user(patient), this.registry, "registerResource", [
        keccakId(record.resource),
        keccakId(record.resourceType),
        record.cid,
        record.commitment,
      ]),
    );
  }

  async updateResource(patient: string, record: Parameters<LedgerPort["updateResource"]>[1]) {
    return summary(
      await this.send(this.user(patient), this.registry, "updateResource", [
        keccakId(record.resource),
        record.cid,
        record.commitment,
      ]),
    );
  }

  async eraseResource(patient: string, resource: string) {
    return summary(
      await this.send(this.user(patient), this.registry, "eraseResource", [keccakId(resource)]),
    );
  }

  async getResource(resource: string) {
    return this.record(keccakId(resource));
  }

  async listResources(patient: string) {
    const ids: string[] = await this.call(this.registry, "getResources", [patient]);
    const records = await Promise.all([...ids].map((id) => this.record(id)));
    return records.filter((record) => record !== null);
  }

  async logAccess(entry: AuditEntry) {
    return summary(
      await this.send(this.gateway, this.audit, "logAccess", [
        entry.requester,
        entry.patient,
        targetHash(entry.target),
        ACTIONS.indexOf(entry.action),
        DECISIONS.indexOf(entry.decision),
      ]),
    );
  }

  async listEvents(patient: string, offset: number, limit: number) {
    const events = await this.call(this.audit, "getEvents", [patient, offset, limit]);
    return Promise.all([...events].map(async (event) => ({
      requester: event.requester as string,
      patient: event.patient as string,
      targetHash: event.resourceId as string,
      resourceType: await this.typeOf(event.resourceId),
      action: ACTIONS[Number(event.action)]!,
      decision: DECISIONS[Number(event.decision)]!,
      timestamp: Number(event.timestamp),
    })));
  }

  /** Confirma que o nó responde e que os contratos existem na rede. */
  async ping() {
    for (const contract of [this.consent, this.audit, this.registry]) {
      let code: string;
      try {
        code = await this.provider.getCode(contract.target);
      } catch (error) {
        throw unavailable("rede Besu", error);
      }
      if (code === "0x") {
        throw unavailable(`contrato em ${String(contract.target)} (rode npm run contratos:implantar)`);
      }
    }
  }

  close() {
    this.provider.destroy();
  }

  /** O tipo de um recurso registrado não muda, então pode ser guardado. */
  private async typeOf(id: string): Promise<string | null> {
    if (id === ZeroHash) return null;
    const known = this.types.get(id);
    if (known) return known;
    const type = (await this.record(id))?.resourceType ?? null;
    if (type) this.types.set(id, type);
    return type;
  }

  private async record(id: string) {
    const record = await this.call(this.registry, "getResource", [id], ["ResourceNotFound"]);
    if (record === null) return null;
    return {
      patient: record.patient as string,
      resourceType: typeName(record.resourceType),
      cid: record.cid as string,
      commitment: record.commitment as string,
      version: Number(record.version),
      status: record.status === 0n ? ("ACTIVE" as const) : ("ERASED" as const),
    };
  }

  private user(address: string): Wallet {
    const wallet = this.users.get(address);
    if (!wallet) throw new Error(`conta sem chave custodiada: ${address}`);
    return wallet;
  }

  /** Consulta. Devolve null para os erros de contrato em `absent`. */
  private async call(contract: Contract, method: string, args: unknown[], absent: string[] = []) {
    try {
      return await contract.getFunction(method).staticCall(...args);
    } catch (error) {
      if (absent.includes(revertName(contract, error))) return null;
      throw translate(contract, error);
    }
  }

  /**
   * Espera o recibo de uma transação já enviada. Substitui o wait() do ethers 6, que consulta o nó sem
   * tratar o erro: se o nó caísse nessa hora, a rejeição solta encerrava o gateway. Uma falha de rede
   * não desiste antes do prazo, porque a transação pode ter sido incluída.
   */
  private async receiptOf(hash: string): Promise<TransactionReceipt> {
    const deadline = Date.now() + this.receiptTimeoutMs;
    for (;;) {
      let failure: unknown;
      const receipt = await this.provider.getTransactionReceipt(hash).catch((error: unknown) => {
        failure = error;
        return null;
      });
      if (receipt?.status === 0) throw new Error(`transação revertida: ${hash}`);
      if (receipt) return receipt;
      if (Date.now() >= deadline) throw new Error(`sem recibo no prazo: ${hash}`, { cause: failure });
      await this.nextBlock();
    }
  }

  /** O próximo bloco ou, se o nó não responde, um segundo. */
  private nextBlock(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        void this.provider.off("block", done);
        resolve();
      };
      const timer = setTimeout(done, 1000);
      void this.provider.once("block", done);
    });
  }

  /** Envia uma transação e espera a finalidade, que no QBFT ocorre com a inclusão no bloco. */
  private async send(
    signer: Wallet,
    contract: Contract,
    method: string,
    args: unknown[],
  ): Promise<TransactionReceipt> {
    const fn = (contract.connect(signer) as Contract).getFunction(method);
    try {
      // Reverte aqui, sem gastar um bloco, se o contrato recusar a operação.
      const gas = await fn.estimateGas(...args);
      const data = contract.interface.encodeFunctionData(method, args);
      // Assinada aqui, e não pelo fn.send() do ethers, que faz cinco consultas ao nó por transação e
      // limitava o gateway a cerca de 20 por segundo.
      const hash = await this.nonces.send(signer.address, async (nonce) => {
        const signed = await signer.signTransaction({
          type: 0,
          chainId: this.chainId,
          to: contract.target as string,
          data,
          nonce,
          // Folga para o caso de outra transação mudar o estado entre a estimativa e a execução.
          gasLimit: gas * 2n,
          gasPrice: 0n,
        });
        return (await this.provider.send("eth_sendRawTransaction", [signed])) as string;
      });
      try {
        return await this.receiptOf(hash);
      } catch (error) {
        this.nonces.forget(signer.address);
        throw error;
      }
    } catch (error) {
      throw translate(contract, error);
    }
  }
}

function summary(receipt: TransactionReceipt) {
  return { txHash: receipt.hash, blockNumber: receipt.blockNumber };
}

/** Nome do erro com que o contrato reverteu. O ethers não o decodifica em estimateGas. */
function revertName(contract: Contract, error: unknown): string {
  if (!isCallException(error) || !error.data) return "";
  return contract.interface.parseError(error.data)?.name ?? "";
}

function translate(contract: Contract, error: unknown): Error {
  const known = REVERTS[revertName(contract, error)];
  return known ? new AppError(...known) : unavailable("rede Besu", error);
}
