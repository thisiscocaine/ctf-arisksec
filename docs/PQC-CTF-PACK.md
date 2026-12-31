# PQC and advanced research challenge pack

The Rails seed file (`api/db/seeds.rb`) creates a draft educational event with 12 synthetic challenges. It includes ML-KEM wrapper behavior, hybrid downgrade binding, ML-DSA-like serialization/canonicalization, compressed-signature parser consistency, bounded toy closest-vector work, synthetic timing traces, cross-layer certificate policy, DRBG state reuse, GraphQL object authorization, WASM import surfaces, synthetic IAM privilege graphs and forensics key rotation.

The tasks intentionally use fictional data and bounded toy exercises. They do not claim a break of production ML-KEM, ML-DSA, Falcon, a deployed DRBG or an actual cloud tenant.

## Preparing a public event

1. Deploy the Rails backend and run its database seed once through the container startup path.
2. Sign in with a Cognito account in the `platform-admins` group.
3. Use Organizer Studio to set unique high-entropy challenge flags. Only HMAC digests are stored.
4. Verify every required challenge has a configured flag.
5. Open registration and then launch the event only after staging tests.

No plaintext flags are shipped with the repository. All seeded events remain `draft` until an organizer configures flags and changes event status.

For genuinely hostile native binaries, pwn challenges, malware or network services, integrate a separate disposable microVM execution fleet with enforced CPU/memory/PID quotas, no network egress by default, per-instance credentials and verified destruction. The browser WASM lab is not that runner.
