// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @title Contrato de auditoria da REHAB
/// @notice Registra cada acesso aos dados do paciente, permitido ou negado (RF3).
interface IAuditContract {
    enum Action {
        READ,
        GRANT,
        REVOKE,
        WRITE,
        ERASE
    }

    enum Decision {
        PERMIT,
        DENY
    }

    struct AuditEvent {
        address requester;
        address patient;
        bytes32 resourceId;
        Action action;
        Decision decision;
        uint64 timestamp;
    }

    event AccessLogged(
        address indexed requester,
        address indexed patient,
        bytes32 resourceId,
        uint8 action,
        uint8 decision,
        uint64 timestamp
    );

    error InvalidGateway();
    error NoGateways();
    error NotAuthorizedGateway(address caller);
    error InvalidAction(uint8 action);
    error InvalidDecision(uint8 decision);

    /// @notice Registra um evento. Apenas gateways autorizados na implantação (ADR 008).
    function logAccess(
        address requester,
        address patient,
        bytes32 resourceId,
        uint8 action,
        uint8 decision
    ) external;

    /// @notice Página de eventos do paciente, em ordem cronológica. Além do fim, devolve lista vazia.
    function getEvents(address patient, uint256 offset, uint256 limit) external view returns (AuditEvent[] memory);
}
