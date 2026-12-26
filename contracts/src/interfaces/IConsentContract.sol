// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @title Contrato de consentimento da REHAB
/// @notice Guarda as políticas de acesso definidas pelo paciente e decide cada requisição (RF1, RF2, RF5).
interface IConsentContract {
    enum PolicyStatus {
        ACTIVE,
        REVOKED
    }

    struct Policy {
        bytes32 policyId;
        address patient;
        address grantee;
        bytes32[] resourceTypes; // ex.: keccak256("Observation")
        uint64 validFrom;
        uint64 validUntil; // 0 = sem expiração (ADR 005)
        PolicyStatus status;
        uint64 createdAt;
        uint64 revokedAt;
    }

    event ConsentGranted(bytes32 indexed policyId, address indexed patient, address indexed grantee);
    event ConsentRevoked(bytes32 indexed policyId, address indexed patient);

    error InvalidGrantee();
    error EmptyResourceTypes();
    error InvalidValidity();
    error PolicyNotFound(bytes32 policyId);
    error NotPolicyOwner(bytes32 policyId, address caller);
    error PolicyAlreadyRevoked(bytes32 policyId);

    /// @notice Concede acesso aos dados de quem envia a transação.
    function grantConsent(
        address grantee,
        bytes32[] calldata resourceTypes,
        uint64 validFrom,
        uint64 validUntil
    ) external returns (bytes32 policyId);

    /// @notice Revoga uma política. Apenas o titular; a política e a auditoria são preservadas.
    function revokeConsent(bytes32 policyId) external;

    /// @notice Decide se `grantee` pode acessar recursos do tipo `resourceType` de `patient` neste instante.
    /// O titular sempre acessa os próprios dados (ADR 012).
    function checkAccess(address patient, address grantee, bytes32 resourceType) external view returns (bool);

    /// @notice Identificadores de todas as políticas do paciente, inclusive as revogadas.
    function getPolicies(address patient) external view returns (bytes32[] memory);

    /// @notice Dados de uma política (ADR 008).
    function getPolicy(bytes32 policyId) external view returns (Policy memory);
}
