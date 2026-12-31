# Future isolated challenge runner (not deployed)

This directory contains a hardened Docker Compose example only. CTF-arisksec v2.0 does not deploy a production remote runner and the Rails API does not execute arbitrary uploaded code.

For genuinely hostile pwn, malware or network challenges, design a separate disposable Firecracker/microVM or equivalent isolated execution fleet. Enforce network egress denial by default, CPU/memory/PID quotas, read-only images, per-instance credentials, hard expiry, output limits and verified teardown. Keep it on a separate control plane from the identity and scoring API.

The browser WASM lab is educational only and is not a hard OS isolation boundary.
