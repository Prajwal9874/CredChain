// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "./CredentialRegistry.sol";

// Permanently marks an existing credential as revoked.
// Reasons are codes, not text, because everything stored here is public.
// 1 Issued in error, 2 Superseded by a new credential, 3 Withdrawn by the institution, 4 Fraud or misconduct.
contract RevocationRegistry {
    CredentialRegistry public immutable credentials;
    struct Revocation { uint64 revokedAt; uint8 reason; address revokedBy; }
    mapping(bytes32 => Revocation) public revocations;
    event Revoked(bytes32 indexed digest, address indexed revokedBy, uint8 reason);
    constructor(CredentialRegistry registry) { credentials = registry; }
    function revoke(bytes32 digest, uint8 reason) external {
        (, address issuer, ) = credentials.records(digest);
        require(issuer != address(0), "Unknown credential");
        bool administrator = credentials.hasRole(credentials.DEFAULT_ADMIN_ROLE(), msg.sender);
        bool issuingWallet = issuer == msg.sender && credentials.hasRole(credentials.ISSUER_ROLE(), msg.sender);
        require(administrator || issuingWallet, "Only the issuer or an administrator can revoke");
        require(reason >= 1 && reason <= 4, "Invalid reason");
        require(revocations[digest].revokedAt == 0, "Already revoked");
        revocations[digest] = Revocation(uint64(block.timestamp), reason, msg.sender);
        emit Revoked(digest, msg.sender, reason);
    }
}
