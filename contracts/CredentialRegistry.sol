// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "@openzeppelin/contracts/access/AccessControl.sol";
import "./StudentRegistry.sol";

contract CredentialRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    StudentRegistry public immutable students;
    struct Record { address student; address issuer; uint64 issuedAt; }
    mapping(bytes32 => Record) public records;
    mapping(address => bytes32[]) private portfolios;
    event Issued(bytes32 indexed digest, address indexed student, address indexed issuer);
    constructor(StudentRegistry registry) {
        students = registry;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }
    function issue(address student, bytes32 digest) external onlyRole(ISSUER_ROLE) {
        require(students.enrolled(student), "Student is not enrolled");
        require(digest != bytes32(0) && records[digest].issuer == address(0), "Invalid or duplicate proof");
        records[digest] = Record(student, msg.sender, uint64(block.timestamp));
        portfolios[student].push(digest);
        emit Issued(digest, student, msg.sender);
    }
    function count(address student) external view returns (uint256) { return portfolios[student].length; }
    function at(address student, uint256 index) external view returns (bytes32) { return portfolios[student][index]; }
}
