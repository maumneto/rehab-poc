// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @title Registro de recursos da REHAB
/// @notice Liga cada recurso clínico ao seu CID, ao compromisso de integridade e ao titular (DA4, RF6).
/// @dev Nenhum dado clínico nem identificador legível deve ser enviado a este contrato.
interface IResourceRegistry {
    enum ResourceStatus {
        ACTIVE,
        ERASED
    }

    struct ResourceRecord {
        bytes32 resourceId; // hash do id lógico FHIR
        address patient;
        bytes32 resourceType;
        string cid; // CID do conteúdo cifrado
        bytes32 commitment; // HMAC-SHA256 do conteúdo cifrado
        uint32 version;
        ResourceStatus status;
    }

    error EmptyCid();
    error ResourceAlreadyExists(bytes32 resourceId);
    error ResourceNotFound(bytes32 resourceId);
    error ResourceIsErased(bytes32 resourceId);
    error NotResourceOwner(bytes32 resourceId, address caller);

    /// @notice Registra um recurso cujo titular é quem envia a transação.
    function registerResource(
        bytes32 resourceId,
        bytes32 resourceType,
        string calldata cid,
        bytes32 commitment
    ) external;

    /// @notice Correção: aponta para a nova versão do conteúdo. Apenas o titular.
    function updateResource(bytes32 resourceId, string calldata cid, bytes32 commitment) external;

    /// @notice Eliminação: marca o recurso como ERASED, sem volta. Apenas o titular.
    function eraseResource(bytes32 resourceId) external;

    /// @notice Registro de um recurso, inclusive se já eliminado.
    function getResource(bytes32 resourceId) external view returns (ResourceRecord memory);

    /// @notice Identificadores de todos os recursos do paciente, inclusive os eliminados (ADR 012).
    function getResources(address patient) external view returns (bytes32[] memory);
}
