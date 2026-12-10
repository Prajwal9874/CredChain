// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "@openzeppelin/contracts/access/AccessControl.sol";

contract StudentRegistry is AccessControl {
    mapping(address => bool) public enrolled;
    event EnrollmentChanged(address indexed student, bool active);
    constructor() { _grantRole(DEFAULT_ADMIN_ROLE, msg.sender); }
    function setEnrollment(address student, bool active) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(student != address(0), "Invalid wallet");
        enrolled[student] = active;
        emit EnrollmentChanged(student, active);
    }
}
