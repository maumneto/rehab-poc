// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IResourceRegistry} from "./interfaces/IResourceRegistry.sol";

/// @title Implementação do registro de recursos
contract ResourceRegistry is IResourceRegistry {
    mapping(bytes32 resourceId => ResourceRecord) private _resources;
    mapping(address patient => bytes32[]) private _resourcesByPatient;

    /// @inheritdoc IResourceRegistry
    function registerResource(
        bytes32 resourceId,
        bytes32 resourceType,
        string calldata cid,
        bytes32 commitment
    ) external {
        if (bytes(cid).length == 0) revert EmptyCid();
        if (_resources[resourceId].patient != address(0)) revert ResourceAlreadyExists(resourceId);

        _resources[resourceId] = ResourceRecord({
            resourceId: resourceId,
            patient: msg.sender,
            resourceType: resourceType,
            cid: cid,
            commitment: commitment,
            version: 1,
            status: ResourceStatus.ACTIVE
        });
        _resourcesByPatient[msg.sender].push(resourceId);
    }

    /// @inheritdoc IResourceRegistry
    function updateResource(bytes32 resourceId, string calldata cid, bytes32 commitment) external {
        if (bytes(cid).length == 0) revert EmptyCid();
        ResourceRecord storage record = _ownedAndActive(resourceId);

        record.cid = cid;
        record.commitment = commitment;
        record.version += 1;
    }

    /// @inheritdoc IResourceRegistry
    function eraseResource(bytes32 resourceId) external {
        _ownedAndActive(resourceId).status = ResourceStatus.ERASED;
    }

    /// @inheritdoc IResourceRegistry
    function getResource(bytes32 resourceId) external view returns (ResourceRecord memory) {
        return _existing(resourceId);
    }

    /// @inheritdoc IResourceRegistry
    function getResources(address patient) external view returns (bytes32[] memory) {
        return _resourcesByPatient[patient];
    }

    function _existing(bytes32 resourceId) private view returns (ResourceRecord storage record) {
        record = _resources[resourceId];
        if (record.patient == address(0)) revert ResourceNotFound(resourceId);
    }

    function _ownedAndActive(bytes32 resourceId) private view returns (ResourceRecord storage record) {
        record = _existing(resourceId);
        if (record.patient != msg.sender) revert NotResourceOwner(resourceId, msg.sender);
        if (record.status == ResourceStatus.ERASED) revert ResourceIsErased(resourceId);
    }
}
