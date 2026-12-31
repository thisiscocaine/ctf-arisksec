event = CtfEvent.find_or_create_by!(slug: 'ctf-arisksec-pqc-01') do |row|
  row.title = 'CTF-arisksec — PQC & Modern Cryptography Sprint'
  row.summary = 'Research-grade synthetic exercises in post-quantum protocol design, encoding boundaries and implementation assurance.'
  row.status = 'draft'
  row.team_mode = false
end

challenge_pack = [
  ['implicit-rejection-mirage','Implicit Rejection Mirage','PQC','INSANE',1800,'Analyze a synthetic KEM wrapper and distinguish a protocol-level failure signal from an implementation-safe implicit-rejection path. The supplied vectors are educational fixtures, not a real KEM attack.'],
  ['downgrade-at-the-boundary','Downgrade at the Boundary','PQC','HARD',1100,'Review a synthetic hybrid key-exchange transcript. Identify the policy binding omitted between negotiated groups and the authenticated transcript.'],
  ['canonicalization-faultline','Canonicalization Faultline','PQC','HARD',1000,'Find a serialization ambiguity across two encoders in a synthetic signed message format. Construct the canonical representation accepted by the verifier.'],
  ['compressed-signature-split','Compressed Signature Split','PQC','INSANE',1700,'Audit a made-up compressed signature container. Detect a parser disagreement and produce an evidence-backed consistency proof.'],
  ['closest-vector-glass-house','Closest Vector: Glass House','PQC','RESEARCH',2200,'Solve a bounded educational closest-vector instance with public synthetic lattice parameters. The instance is intentionally small and does not represent a production lattice scheme.'],
  ['the-quiet-branch','The Quiet Branch','PQC','RESEARCH',2400,'Analyze a synthetic decapsulation state machine and identify a hidden branch in the wrapper logic using supplied trace artifacts.'],
  ['chain-of-two-worlds','Chain of Two Worlds','PQC','HARD',1300,'Validate a certificate chain that binds classical and post-quantum public-key metadata. Find the cross-layer trust-policy inconsistency.'],
  ['entropy-afterimage','Entropy Afterimage','PQC','INSANE',1900,'Inspect a synthetic DRBG initialization trace and reconstruct the deterministic state-reuse issue from the provided non-secret evidence.'],
  ['graphql-object-boundary','GraphQL Object Boundary','WEB','HARD',900,'Review a mock GraphQL schema and policy matrix. Identify the missing object-level authorization check without attacking a live service.'],
  ['wasm-import-surface','WASM Import Surface','REVERSE','HARD',950,'Inspect a constrained WebAssembly module and map its import/export boundary. Identify the capability that violates the stated sandbox policy.'],
  ['cloud-role-chain','Cloud Role Chain','CLOUD','INSANE',1500,'Analyze a synthetic IAM policy graph and trace an unintended privilege path. All ARNs and identities are fictional.'],
  ['forensic-key-rotation','Forensic Key Rotation','FORENSICS','HARD',850,'Reconstruct a key-rotation timeline from synthetic audit events and identify the stale-key acceptance window.']
]
challenge_pack.each do |slug,title,category,difficulty,points,description|
  challenge = Challenge.find_or_create_by!(slug: slug) do |row|
    row.title = title
    row.category = category
    row.difficulty = difficulty
    row.points = points
    row.description = description
    row.active = true
    row.requires_isolated_runner = false
    row.flag_hmac = nil # organizer sets the flag through the protected studio; plaintext is never seeded
  end
  EventChallenge.find_or_create_by!(event: event, challenge: challenge) { |link| link.required = true }
end

puts "Seeded #{challenge_pack.length} synthetic challenge records for #{event.slug}. Event remains DRAFT until an administrator sets flags and opens registration."
