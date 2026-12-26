// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IConsentContract} from "./interfaces/IConsentContract.sol";

/// @title Implementação do contrato de consentimento
contract ConsentContract is IConsentContract {
    mapping(bytes32 policyId => Policy) private _policies;
    mapping(address patient => bytes32[]) private _policiesByPatient;
    // Índice por par: o custo de checkAccess não cresce com as políticas dadas a outros destinatários.
    mapping(address patient => mapping(address grantee => bytes32[])) private _policiesByPair;

    /// @inheritdoc IConsentContract
    function grantConsent(
        address grantee,
        bytes32[] calldata resourceTypes,
        uint64 validFrom,
        uint64 validUntil
    ) external returns (bytes32 policyId) {
        if (grantee == address(0)) revert InvalidGrantee();
        if (resourceTypes.length == 0) revert EmptyResourceTypes();
        if (validUntil != 0 && validUntil < validFrom) revert InvalidValidity();

        // Políticas nunca são apagadas, então o total do paciente serve de nonce.
        uint256 nonce = _policiesByPatient[msg.sender].length;
        policyId = keccak256(abi.encode(msg.sender, grantee, nonce));

        _policies[policyId] = Policy({
            policyId: policyId,
            patient: msg.sender,
            grantee: grantee,
            resourceTypes: resourceTypes,
            validFrom: validFrom,
            validUntil: validUntil,
            status: PolicyStatus.ACTIVE,
            createdAt: uint64(block.timestamp),
            revokedAt: 0
        });
        _policiesByPatient[msg.sender].push(policyId);
        _policiesByPair[msg.sender][grantee].push(policyId);

        emit ConsentGranted(policyId, msg.sender, grantee);
    }

    /// @inheritdoc IConsentContract
    function revokeConsent(bytes32 policyId) external {
        Policy storage policy = _existing(policyId);
        if (policy.patient != msg.sender) revert NotPolicyOwner(policyId, msg.sender);
        if (policy.status == PolicyStatus.REVOKED) revert PolicyAlreadyRevoked(policyId);

        policy.status = PolicyStatus.REVOKED;
        policy.revokedAt = uint64(block.timestamp);

        emit ConsentRevoked(policyId, msg.sender);
    }

    /// @inheritdoc IConsentContract
    function checkAccess(address patient, address grantee, bytes32 resourceType) external view returns (bool) {
        if (patient == grantee) return true;

        bytes32[] storage ids = _policiesByPair[patient][grantee];
        uint256 total = ids.length;
        for (uint256 i = 0; i < total; ++i) {
            Policy storage policy = _policies[ids[i]];
            if (_inForce(policy) && _covers(policy, resourceType)) return true;
        }
        return false;
    }

    /// @inheritdoc IConsentContract
    function getPolicies(address patient) external view returns (bytes32[] memory) {
        return _policiesByPatient[patient];
    }

    /// @inheritdoc IConsentContract
    function getPolicy(bytes32 policyId) external view returns (Policy memory) {
        return _existing(policyId);
    }

    function _existing(bytes32 policyId) private view returns (Policy storage policy) {
        policy = _policies[policyId];
        if (policy.patient == address(0)) revert PolicyNotFound(policyId);
    }

    function _inForce(Policy storage policy) private view returns (bool) {
        return
            policy.status == PolicyStatus.ACTIVE &&
            policy.validFrom <= block.timestamp &&
            (policy.validUntil == 0 || block.timestamp <= policy.validUntil);
    }

    function _covers(Policy storage policy, bytes32 resourceType) private view returns (bool) {
        uint256 total = policy.resourceTypes.length;
        for (uint256 i = 0; i < total; ++i) {
            if (policy.resourceTypes[i] == resourceType) return true;
        }
        return false;
    }
}
