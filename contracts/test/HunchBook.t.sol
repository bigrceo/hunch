// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/HunchBook.sol";

contract HunchBookTest is Test {
    HunchBook b;
    address keeper = address(0xBEE5);
    address treasury = address(0x7EA);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address carol = address(0xCA201);
    uint64 lock;
    uint64 close;

    function setUp() public {
        b = new HunchBook(keeper, treasury);
        lock = uint64(block.timestamp + 50 minutes);
        close = uint64(block.timestamp + 1 hours);
        vm.prank(keeper);
        b.list("BTC", 90_000e8, lock, close);
        vm.deal(alice, 100 ether); vm.deal(bob, 100 ether); vm.deal(carol, 100 ether);
    }

    function test_yesWinsSplitsLosingPool() public {
        vm.prank(alice); b.stake{value: 3 ether}(0, true);
        vm.prank(carol); b.stake{value: 1 ether}(0, true);
        vm.prank(bob); b.stake{value: 2 ether}(0, false);
        vm.warp(close);
        vm.prank(keeper); b.settle(0, 90_001e8);
        // losing pool 2, fee 0.04, net 1.96 split 3:1
        assertEq(b.payout(0, alice), 3 ether + 1.47 ether);
        assertEq(b.payout(0, carol), 1 ether + 0.49 ether);
        assertEq(b.payout(0, bob), 0);
        assertEq(treasury.balance, 0.04 ether);
        uint256 before = alice.balance;
        vm.prank(alice); b.claim(0);
        assertEq(alice.balance - before, 4.47 ether);
        vm.prank(carol); b.claim(0);
        assertEq(address(b).balance, 0);
    }

    function test_equalIsNo() public {
        vm.prank(alice); b.stake{value: 1 ether}(0, true);
        vm.prank(bob); b.stake{value: 1 ether}(0, false);
        vm.warp(close);
        vm.prank(keeper); b.settle(0, 90_000e8);
        (,,,,,,, HunchBook.State s) = b.markets(0);
        assertEq(uint8(s), uint8(HunchBook.State.No));
        assertGt(b.payout(0, bob), 1 ether);
    }

    function test_oneSidedVoidsAndRefunds() public {
        vm.prank(alice); b.stake{value: 1 ether}(0, true);
        vm.warp(close);
        vm.prank(keeper); b.settle(0, 80_000e8);
        assertEq(b.payout(0, alice), 1 ether);
        assertEq(treasury.balance, 0);
    }

    function test_lockAndTiming() public {
        vm.warp(lock);
        vm.prank(alice); vm.expectRevert(HunchBook.Locked.selector); b.stake{value: 1 ether}(0, true);
        vm.prank(keeper); vm.expectRevert(HunchBook.TooEarly.selector); b.settle(0, 1);
    }

    function test_onlyKeeperSettles() public {
        vm.warp(close);
        vm.prank(alice); vm.expectRevert(HunchBook.NotKeeper.selector); b.settle(0, 1e8);
    }

    function test_noDoubleClaim() public {
        vm.prank(alice); b.stake{value: 1 ether}(0, true);
        vm.prank(bob); b.stake{value: 1 ether}(0, false);
        vm.warp(close); vm.prank(keeper); b.settle(0, 95_000e8);
        vm.prank(alice); b.claim(0);
        vm.prank(alice); vm.expectRevert(HunchBook.Nothing.selector); b.claim(0);
    }

    function test_staleVoidAfterGrace() public {
        vm.prank(alice); b.stake{value: 1 ether}(0, true);
        vm.warp(close + 1 hours);
        vm.prank(bob); vm.expectRevert(HunchBook.TooEarly.selector); b.voidStale(0);
        vm.warp(close + 24 hours);
        vm.prank(bob); b.voidStale(0);
        vm.prank(alice); b.claim(0);
        assertEq(alice.balance, 100 ether);
    }

    function test_roundListedOnce() public {
        bytes32[] memory a = new bytes32[](1); a[0] = "ETH";
        uint128[] memory k = new uint128[](1); k[0] = 3_000e8;
        vm.prank(keeper); b.listMany("hourly:1", a, k, lock, close);
        assertEq(b.count(), 2);
        vm.prank(keeper); vm.expectRevert(HunchBook.BadMarket.selector); b.listMany("hourly:1", a, k, lock, close);
    }

    function test_claimMany() public {
        vm.prank(keeper); b.list("ETH", 3_000e8, lock, close);
        vm.prank(alice); b.stake{value: 1 ether}(0, true);
        vm.prank(bob); b.stake{value: 1 ether}(0, false);
        vm.prank(alice); b.stake{value: 1 ether}(1, false);
        vm.prank(bob); b.stake{value: 1 ether}(1, true);
        vm.warp(close);
        uint256[] memory ids = new uint256[](2); ids[0] = 0; ids[1] = 1;
        uint128[] memory px = new uint128[](2); px[0] = 91_000e8; px[1] = 2_900e8;
        vm.prank(keeper); b.settleMany(ids, px);
        vm.prank(alice); b.claimMany(ids);
        assertEq(alice.balance, 100 ether - 2 ether + 2 * 1.98 ether);
    }
}
