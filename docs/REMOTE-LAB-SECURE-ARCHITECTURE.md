# Remote hands-on lab — security architecture required before implementation

This document defines a future design boundary. It does **not** mean that remote terminal, Kali Linux or native-code execution is present in CTF-arisksec v2.1.

## Separation rule

The training website, identity/scoring API and execution fleet must be separate security domains. A lab compromise must not expose Cognito credentials, Rails session cookies, scoring APIs, RDS, AWS task roles, platform secrets, other learners' labs or host infrastructure.

## Request and execution flow

1. The authenticated website asks the control plane to create a named, short-lived lab from an administrator-approved immutable template.
2. The API authorizes the lab request against the user, course, limits and allowed challenge scope. It creates a one-use, short-lived, audience-bound launch token; it does not send long-lived app credentials.
3. An isolated lab orchestrator provisions one disposable microVM (Firecracker or a similarly strong boundary) in a separate account/VPC or equivalent isolated network. Each user/session receives a unique VM and network identity.
4. The learner connects through a browser terminal gateway. The gateway verifies the short-lived launch token and binds the connection to that one VM. It cannot reach the platform database or other lab sessions.
5. The lab has a fixed hard expiry. The orchestrator terminates it, destroys ephemeral disks/credentials, removes network state and records teardown verification.

## Mandatory isolation controls

- Use a disposable microVM boundary for hostile native, pwn, malware-analysis or network workloads. Do not treat a browser WASM worker, shared process, ordinary shared Docker host or a Kubernetes namespace alone as sufficient.
- Keep the execution fleet in a separate AWS account or strongly isolated VPC with no route to the platform VPC, RDS, Cognito administration endpoints or metadata/control-plane services.
- Default-deny ingress and egress. Open only exact challenge-required destinations and ports; no general internet egress by default. Do not permit lateral traffic between learners.
- Use a read-only base image, no privileged container mode, no host PID/network namespace, no host mounts, no Docker socket and no host credentials.
- Apply CPU, memory, process/PID, disk, I/O, network, file-size, output-size, session-count and wall-clock quotas outside the guest. Enforce the limit at the VM/hypervisor/orchestrator boundary.
- Inject no Rails, Cognito, database, AWS or signing secrets into the lab. Any challenge credential must be random, scoped to one lab, low privilege, short lived and revoked during teardown.
- Keep immutable template/image digests, signed launch requests, per-lab audit records and control-plane events. Do not trust guest-reported success or resource usage.
- Gate file upload/download by type, size, malware policy, storage isolation and short retention. Prevent user-supplied image/container templates from entering production without a separate review pipeline.
- Patch and rebuild host kernels, microVM runtime and base images. Monitor host integrity and isolate/replace a compromised host.
- Verify teardown independently, including VM process absence, disk/key destruction and network attachment removal. Alert when cleanup fails.

## Safety and product controls

- Challenge scope must be explicit and bounded. No third-party targets or public internet scanning by default.
- Provide clear lab-use rules, session timer, visible target address, reset/terminate button and data-retention notice.
- Rate-limit lab creation, concurrent sessions and expensive challenge classes. Add a kill switch for the entire fleet.
- Store learning notes locally unless the learner separately submits a selected evidence package. Server submissions must be size-limited, content-typed and treated as untrusted.
- Define incident response for VM escape suspicion: isolate host/network, stop new scheduling, preserve host telemetry, revoke ephemeral credentials, notify operators and investigate before resuming.

## Acceptance tests before launch

- Prove lab A cannot connect to lab B, the control plane, platform API, RDS, Cognito admin endpoint, AWS metadata or arbitrary internet destinations.
- Prove a lab cannot exceed configured CPU, memory, PID, disk, output and time budgets under load.
- Prove termination destroys ephemeral credentials and storage and that failed teardown blocks reuse of the host.
- Prove gateway tokens cannot be replayed, shared across users, used after expiry or redirected to an arbitrary VM.
- Run independent isolation/escape testing and obtain security sign-off before enabling the feature flag.
