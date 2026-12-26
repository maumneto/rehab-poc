// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IAuditContract} from "./interfaces/IAuditContract.sol";

/// @title Implementação do contrato de auditoria
contract AuditContract is IAuditContract {
    mapping(address account => bool) private _gateways;
    mapping(address patient => AuditEvent[]) private _events;

    /// @param gateways Contas dos gateways do consórcio. A lista não pode ser alterada depois.
    constructor(address[] memory gateways) {
        if (gateways.length == 0) revert NoGateways();
        for (uint256 i = 0; i < gateways.length; ++i) {
            if (gateways[i] == address(0)) revert InvalidGateway();
            _gateways[gateways[i]] = true;
        }
    }

    /// @inheritdoc IAuditContract
    function logAccess(
        address requester,
        address patient,
        bytes32 resourceId,
        uint8 action,
        uint8 decision
    ) external {
        if (!_gateways[msg.sender]) revert NotAuthorizedGateway(msg.sender);
        if (action > uint8(type(Action).max)) revert InvalidAction(action);
        if (decision > uint8(type(Decision).max)) revert InvalidDecision(decision);

        uint64 timestamp = uint64(block.timestamp);
        _events[patient].push(
            AuditEvent({
                requester: requester,
                patient: patient,
                resourceId: resourceId,
                action: Action(action),
                decision: Decision(decision),
                timestamp: timestamp
            })
        );

        emit AccessLogged(requester, patient, resourceId, action, decision, timestamp);
    }

    /// @inheritdoc IAuditContract
    function getEvents(
        address patient,
        uint256 offset,
        uint256 limit
    ) external view returns (AuditEvent[] memory page) {
        AuditEvent[] storage all = _events[patient];
        uint256 total = all.length;
        if (offset >= total) return page;

        uint256 available = total - offset;
        uint256 size = limit < available ? limit : available;
        page = new AuditEvent[](size);
        for (uint256 i = 0; i < size; ++i) {
            page[i] = all[offset + i];
        }
    }
}
