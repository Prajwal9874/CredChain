// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "./CredentialRegistry.sol";

// Binds the SHA-256 hash of a certificate document to an existing credential.
contract DocumentRegistry {
    CredentialRegistry public immutable credentials;
    struct Document { bytes32 sha256Hash; uint64 blockNumber; }
    mapping(bytes32 => Document) public documents;
    event DocumentAttached(bytes32 indexed digest, bytes32 indexed sha256Hash, address indexed issuer);
    constructor(CredentialRegistry registry) { credentials = registry; }
    function attachDocument(bytes32 digest, bytes32 sha256Hash) external {
        (, address issuer, ) = credentials.records(digest);
        require(issuer == msg.sender, "Only the issuing wallet can attach a document");
        require(credentials.hasRole(credentials.ISSUER_ROLE(), msg.sender), "Issuer access required");
        require(sha256Hash != bytes32(0) && documents[digest].sha256Hash == bytes32(0), "Invalid or duplicate document");
        documents[digest] = Document(sha256Hash, uint64(block.number));
        emit DocumentAttached(digest, sha256Hash, msg.sender);
    }
}
