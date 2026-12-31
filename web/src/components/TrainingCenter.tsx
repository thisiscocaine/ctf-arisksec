import { useMemo, useState } from 'react';
import {
  ArrowRight, BookOpen, CheckCircle2, ChevronDown, ChevronUp, CircleHelp,
  Cloud, Code2, Fingerprint, FlaskConical, LockKeyhole, RotateCcw, ShieldCheck
} from 'lucide-react';

type Lesson = {
  id: string;
  title: string;
  level: string;
  duration: string;
  objective: string;
  briefing: string[];
  task: string;
  evidence: string[];
  hint: string;
  question: string;
  choices: string[];
  answer: number;
  explanation: string;
  secureOutcome: string;
  opensWasm?: boolean;
};

type Track = {
  id: string;
  title: string;
  category: string;
  level: string;
  description: string;
  outcomes: string[];
  lessons: Lesson[];
};

const TRACKS: Track[] = [
  {
    id: 'web', title: 'Web Application Security', category: 'WEB / APPSEC', level: 'ADVANCED',
    description: 'Trace trust boundaries, authorization decisions and unsafe data flows in a deliberately local training scenario.',
    outcomes: ['Object-level authorization', 'Session and CSRF boundaries', 'Input-to-sink reasoning'],
    lessons: [
      { id: 'web-idor', title: 'Object ownership and BOLA', level: 'Advanced', duration: '25 min', objective: 'Prove that the server authorizes an object operation using the authenticated principal, not a client-supplied object identifier.', briefing: ['A fictional learning API exposes GET /training/invoices/{id}.', 'A user can change the invoice identifier in their own local fixture. The exercise is about authorization logic, not probing a real service.', 'A valid identity proves who the caller is; it does not prove that the caller owns the requested object.'], task: 'Write the authorization predicate for reading an invoice. Test the predicate against: owner matches; owner differs; invoice is missing; tenant differs.', evidence: ['A truth table for the four cases.', 'The server-side ownership/tenant predicate.', 'A regression test showing a foreign invoice is denied.'], hint: 'Use the identity loaded from the verified server session. Compare both tenant and owner association before returning the record.', question: 'Which check prevents a user from reading another user’s invoice?', choices: ['Hide invoice IDs in the UI', 'Authorize the invoice against the authenticated user and tenant on the server', 'Use a longer random invoice ID'], answer: 1, explanation: 'Unpredictable identifiers are defense-in-depth, not authorization. The server must enforce ownership on every object access.' , secureOutcome: 'Deny by default; resolve the invoice within the authorized tenant/user scope rather than finding it globally and trusting the supplied ID.' },
      { id: 'web-csrf', title: 'Session, Origin and CSRF', level: 'Advanced', duration: '20 min', objective: 'Identify how cookie-backed sessions, exact Origin validation and CSRF tokens work together.', briefing: ['The fictional site uses an HttpOnly session cookie.', 'A browser automatically attaches cookies to eligible requests; JavaScript cannot read an HttpOnly cookie.', 'SameSite is valuable but is not a replacement for server-side Origin and CSRF validation.'], task: 'Build a request decision table for: correct Origin + correct CSRF token; foreign Origin; missing token; stale/revoked session.', evidence: ['The expected HTTP result for each request.', 'A test that mutation requests reject foreign origins.', 'A note explaining why a GET endpoint must not mutate state.'], hint: 'Treat authentication, origin trust, CSRF proof and session freshness as separate checks. All must pass for a state-changing request.', question: 'What is the correct rule for a cookie-authenticated state-changing request?', choices: ['A valid cookie alone is enough', 'Accept any Origin when the request has JSON', 'Require an active session plus exact trusted Origin and a session-bound CSRF token'], answer: 2, explanation: 'The session identifies the user; Origin and CSRF checks protect the browser request from cross-site initiation.' , secureOutcome: 'Use Secure, HttpOnly, host-only cookies; narrow SameSite; exact Origin allowlisting; session-bound CSRF; and re-check revocation on the server.' }
    ]
  },
  {
    id: 'api', title: 'API & GraphQL Security', category: 'API / GRAPHQL', level: 'ADVANCED',
    description: 'Review resolver authorization, query cost, rate limits, object access and mutation atomicity.',
    outcomes: ['Resolver-level authorization', 'Depth/complexity and body limits', 'Race-safe state transitions'],
    lessons: [
      { id: 'api-resolver', title: 'Resolver authorization', level: 'Advanced', duration: '25 min', objective: 'Find authorization gaps where a UI hides a control but the API still accepts the operation.', briefing: ['A fictional GraphQL schema contains organizer-only event mutations.', 'The organizer UI is not a security boundary.', 'The API must authorize every privileged resolver using fresh server-side role state.'], task: 'Create a resolver matrix for competitor, organizer, disabled account and demoted organizer. Include both read and write fields.', evidence: ['A role-to-operation matrix.', 'Tests that invoke the mutation directly as a competitor.', 'A test proving group removal invalidates privileged access.'], hint: 'Do not rely only on a role stored in a browser, a GraphQL variable, or a long-lived token claim.', question: 'Where must privileged GraphQL authorization be enforced?', choices: ['Only in the React component', 'Inside the server-side resolver/service for every privileged operation', 'In the GraphQL operation name'], answer: 1, explanation: 'Clients can call the API directly. Authorization must be enforced at the server boundary, including nested resolver paths.', secureOutcome: 'Centralize authorization helpers, load live identity state where required, deny by default and test direct API calls.' },
      { id: 'api-cost', title: 'Query cost and abuse controls', level: 'Advanced', duration: '30 min', objective: 'Design limits that are effective across multiple API replicas.', briefing: ['GraphQL enables nested selection sets and aliases.', 'A request-size cap does not bound database work by itself.', 'Per-process memory counters are not global when the service runs multiple replicas.'], task: 'Set a policy for request bytes, query depth, complexity, page size, per-user request rate and database query time. Explain where each limit is enforced.', evidence: ['A limit table with enforcement point.', 'A test for an oversized/deep/high-cost query.', 'A note confirming shared rate counters are atomic across replicas.'], hint: 'The counter store must be shared and concurrency-safe. A database row lock or distributed limiter is preferable to an in-process hash for a multi-replica API.', question: 'Which approach provides a cross-replica rate limit?', choices: ['A JavaScript counter in each browser tab', 'A process-local in-memory cache on every API task', 'A shared atomic counter keyed by user/operation/window'], answer: 2, explanation: 'A shared atomic store applies a single budget across all service instances and concurrent requests.', secureOutcome: 'Bound bytes, depth, complexity and pagination; use shared atomic rate limiting; monitor DB saturation and reject expensive work early.' }
    ]
  },
  {
    id: 'cloud', title: 'Cloud & IAM Security', category: 'CLOUD / IAM', level: 'RESEARCH',
    description: 'Threat-model cloud identity, task roles, secret delivery, network paths and storage boundaries using synthetic policy evidence.',
    outcomes: ['Least-privilege IAM', 'Private network design', 'Secret and workload identity boundaries'],
    lessons: [
      { id: 'cloud-iam', title: 'Workload identity and least privilege', level: 'Research', duration: '30 min', objective: 'Separate deployment, runtime, migration and challenge-runner permissions.', briefing: ['A fictional service has an API task, a one-shot database bootstrap task and a challenge runner.', 'The API runtime must not inherit database master credentials.', 'A single broad role makes compromise of one component affect every component.'], task: 'Create a permission matrix for API runtime, database bootstrap and lab runner. Include allowed actions, resources and explicit denials.', evidence: ['A role-to-action matrix.', 'A list of secrets each workload may read.', 'A review of wildcard resource permissions.'], hint: 'Give the API DML access only; restrict schema DDL to the migration bootstrap; give the lab workload no access to application secrets or control-plane APIs.', question: 'Which component should receive the database master password?', choices: ['Every Rails API task', 'Only a short-lived, tightly-scoped bootstrap component when unavoidable', 'Every challenge container'], answer: 1, explanation: 'A short-lived bootstrap has a narrow purpose. The long-running application should use a separate, least-privileged database account.', secureOutcome: 'Use workload roles, exact resource ARNs, scoped DB principals, secret injection and explicit egress allowlists.' },
      { id: 'cloud-network', title: 'Network segmentation and egress', level: 'Research', duration: '25 min', objective: 'Map ingress and egress to demonstrate that a compromised lab cannot reach the platform control plane.', briefing: ['The public ALB should be the only internet-facing application entry.', 'The database should accept traffic only from the API security group.', 'A challenge runtime must not share unrestricted egress or credentials with the API.'], task: 'Draw the allowed flow graph for browser → ALB → API → database, plus an isolated challenge runtime. Mark every denied path.', evidence: ['A network flow diagram.', 'A list of security-group ingress and egress rules.', 'A test plan for denied access from the runner to the database and metadata endpoints.'], hint: 'Start with deny-all. Add only required edges. Treat DNS, metadata endpoints, private endpoints and logs as separate paths to review.', question: 'What is the safest default egress policy for an untrusted challenge workload?', choices: ['Internet access to any host', 'Access to the API database subnet', 'Deny all egress and add narrowly-scoped destinations only when necessary'], answer: 2, explanation: 'Default-deny egress reduces data exfiltration and lateral movement from a compromised challenge instance.', secureOutcome: 'Use isolated subnets/security groups, no public IP, no application credentials, no metadata route and deny-by-default egress.' }
    ]
  },
  {
    id: 'wasm', title: 'Reverse Engineering & WebAssembly', category: 'REVERSE / WASM', level: 'RESEARCH',
    description: 'Study module structure, imports, memory declarations and trust boundaries before using the bounded browser WASM lab.',
    outcomes: ['WASM sections and imports', 'Resource constraints', 'Host boundary analysis'],
    lessons: [
      { id: 'wasm-boundary', title: 'WASM imports and host boundary', level: 'Research', duration: '25 min', objective: 'Explain why a WebAssembly module with host imports has a different risk profile from a module with no imports.', briefing: ['WASM code executes within a host-provided runtime.', 'Imports are capabilities: functions, memory or other resources made available by the host.', 'A browser Worker improves separation from the UI thread but is not an OS-enforced hostile-code VM.'], task: 'Load a known-safe educational module into the WASM lab. Inspect its exports. Record the imports and memory limits from a trusted test fixture.', evidence: ['Module hash (SHA-256) and file size.', 'Export/import inventory.', 'Declared memory maximum and Worker timeout.'], hint: 'Review the module’s import section and memory section. Reject unknown host capabilities and unbounded resources.', question: 'Does moving code into a browser Worker create a hard OS sandbox?', choices: ['Yes, it guarantees hostile code cannot exhaust system resources', 'No, it is a useful browser boundary but not a hard OS resource/isolation boundary', 'Yes, provided the module is smaller than 1 MiB'], answer: 1, explanation: 'A Worker is not a microVM. Module byte limits and timeouts help but do not guarantee hard memory, CPU, process or network isolation.', secureOutcome: 'Use the browser lab only for bounded educational modules. Use a separately managed disposable microVM service for hostile code.' , opensWasm: true },
      { id: 'wasm-artifact', title: 'Artifact integrity and reproducibility', level: 'Research', duration: '20 min', objective: 'Make a reverse-engineering result reproducible and resistant to artifact substitution.', briefing: ['A filename is not a trustworthy identity for a binary.', 'A challenge artifact can be replaced while retaining the same filename.', 'Results must record the exact artifact digest and tool versions.'], task: 'For a local training artifact, calculate its SHA-256 digest, record its size and identify the exported functions. Do not upload proprietary or sensitive binaries.', evidence: ['SHA-256 digest.', 'Exact tool/runtime versions.', 'A concise finding with reproducible steps.'], hint: 'Hash the exact bytes before analysis and repeat the hash after analysis. A mismatch means the artifact changed.', question: 'What should identify the exact binary analyzed?', choices: ['Its filename only', 'Its display title and upload time', 'A cryptographic digest of the exact bytes plus relevant tool/runtime versions'], answer: 2, explanation: 'A digest lets another analyst verify the same bytes were examined; tool versions make the workflow reproducible.', secureOutcome: 'Use immutable artifact digests, verified provenance, size/type limits and repeatable analysis records.' }
    ]
  },
  {
    id: 'forensics', title: 'Digital Forensics', category: 'FORENSICS', level: 'ADVANCED',
    description: 'Practice evidence preservation, hashing, timeline construction and defensible conclusions with synthetic artifacts.',
    outcomes: ['Chain of custody', 'Hash verification', 'Timeline and evidence quality'],
    lessons: [
      { id: 'forensics-chain', title: 'Evidence integrity and chain of custody', level: 'Advanced', duration: '20 min', objective: 'Preserve and describe evidence so another analyst can independently verify it.', briefing: ['The scenario contains synthetic log and disk-image files created for this course.', 'Do not collect data from systems outside your authorization.', 'A timestamp without timezone and provenance can mislead an investigation.'], task: 'Design an evidence log containing artifact ID, source, collector, UTC collection time, SHA-256, storage location and every transfer.', evidence: ['A chain-of-custody template.', 'A before/after hash comparison.', 'A short statement describing what the evidence does and does not prove.'], hint: 'Record the original source, preserve a read-only master and perform analysis on a verified working copy.', question: 'What is the strongest way to detect an accidental change to a preserved artifact?', choices: ['Compare filenames', 'Compare a cryptographic hash of the exact bytes', 'Compare file icons'], answer: 1, explanation: 'A cryptographic digest provides a practical integrity check for the exact byte sequence.', secureOutcome: 'Preserve originals, hash at acquisition and transfer, use UTC timestamps, document custody and separate fact from inference.' }
    ]
  },
  {
    id: 'ai', title: 'AI Application Security', category: 'AI / AGENT SECURITY', level: 'RESEARCH',
    description: 'Assess indirect prompt injection and unsafe tool boundaries with non-production examples and explicit authorization checks.',
    outcomes: ['Untrusted content handling', 'Tool permission boundaries', 'Human approval and auditability'],
    lessons: [
      { id: 'ai-tools', title: 'Prompt injection and tool boundaries', level: 'Research', duration: '30 min', objective: 'Distinguish retrieved instructions from trusted policy and constrain agent tool permissions.', briefing: ['A fictional assistant summarizes untrusted documents and can call a read-only search tool.', 'A document may contain text attempting to override the system or trigger a tool action.', 'The content of a document is data, not authority to grant new permissions.'], task: 'Create a threat model for a retrieval assistant. Identify the untrusted input, trusted policy, tool allowlist, sensitive outputs and approval gate.', evidence: ['A trust-boundary diagram.', 'A tool permission matrix.', 'A regression case where malicious retrieved text cannot change tool arguments or permissions.'], hint: 'Enforce permission checks in the tool implementation, not only in the prompt. Use typed arguments, least privilege and approval for consequential actions.', question: 'Where should authorization for an agent tool be enforced?', choices: ['Only in retrieved text instructions', 'Only in the model prompt', 'In the tool/action boundary with independent permission checks'], answer: 2, explanation: 'Prompts can guide model behavior but cannot serve as the only authorization control. The tool must independently validate caller authority and arguments.', secureOutcome: 'Treat retrieved content as untrusted, isolate tool credentials, apply allowlists and validate every consequential action at the tool boundary.' }
    ]
  }
];

const STORAGE_KEY = 'ctf-arisksec:training-progress:v1';
const NOTES_STORAGE_KEY = 'ctf-arisksec:training-notes:v1';
const MAX_NOTE_CHARS = 4000;
function readProgress(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || '[]';
    if (raw.length > 2048) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? [...new Set(parsed.filter((value): value is string => typeof value === 'string' && TRACKS.some(track => track.lessons.some(lesson => lesson.id === value))))] : [];
  } catch { return []; }
}
function readNotes(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NOTES_STORAGE_KEY) || '{}';
    if (raw.length > 48_000) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const validIds = new Set(TRACKS.flatMap(track => track.lessons.map(lesson => lesson.id)));
    return Object.fromEntries(Object.entries(parsed).filter(([key, value]) => validIds.has(key) && typeof value === 'string').map(([key, value]) => [key, (value as string).slice(0, MAX_NOTE_CHARS)]));
  } catch { return {}; }
}

export default function TrainingCenter({ onOpenWasm }: { onOpenWasm: () => void }) {
  const [trackId, setTrackId] = useState(TRACKS[0].id);
  const [lessonId, setLessonId] = useState(TRACKS[0].lessons[0].id);
  const [completed, setCompleted] = useState<string[]>(readProgress);
  const [notes, setNotes] = useState<Record<string, string>>(readNotes);
  const [answer, setAnswer] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);
  const track = useMemo(() => TRACKS.find(item => item.id === trackId) || TRACKS[0], [trackId]);
  const lesson = useMemo(() => track.lessons.find(item => item.id === lessonId) || track.lessons[0], [track, lessonId]);
  const totalLessons = TRACKS.reduce((total, item) => total + item.lessons.length, 0);
  const progressPercent = Math.round((completed.length / totalLessons) * 100);

  function chooseTrack(next: Track) {
    setTrackId(next.id); setLessonId(next.lessons[0].id); setAnswer(null); setShowHint(false); setShowExplanation(false);
  }
  function chooseLesson(next: Lesson) {
    setLessonId(next.id); setAnswer(null); setShowHint(false); setShowExplanation(false);
  }
  function markComplete() {
    if (answer !== lesson.answer || completed.includes(lesson.id)) return;
    const next = [...completed, lesson.id];
    setCompleted(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
  }
  function resetProgress() {
    setCompleted([]);
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* Storage may be disabled. */ }
  }
  function updateNotes(value: string) {
    const next = { ...notes, [lesson.id]: value.slice(0, MAX_NOTE_CHARS) };
    setNotes(next);
    try { window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(next)); } catch { /* Storage may be disabled or full. */ }
  }

  return <div className="training-center">
    <header className="training-hero">
      <div className="training-hero-copy">
        <span className="eyebrow"><BookOpen size={13}/> HANDS-ON CYBERSECURITY TRAINING</span>
        <h1>Learn the <em>root cause</em>. Prove the fix.</h1>
        <p>Structured labs teach evidence collection, vulnerability reasoning, secure validation and remediation—not just flag submission.</p>
        <div className="training-hero-tags"><span><ShieldCheck size={14}/> Secure-by-design</span><span><FlaskConical size={14}/> Practical exercises</span><span><LockKeyhole size={14}/> Authorized scope only</span></div>
      </div>
      <div className="training-progress-card"><div className="training-progress-top"><span>LOCAL LEARNING PROGRESS</span><b>{completed.length}/{totalLessons}</b></div><div className="progress-line"><span style={{ width: `${progressPercent}%` }}/></div><strong>{progressPercent}% complete</strong><small>Saved on this device only. Not used for competition score or certificates.</small><button className="text-button" onClick={resetProgress}><RotateCcw size={13}/> Reset learning progress</button></div>
    </header>

    <div className="training-layout">
      <aside className="training-track-list panel">
        <div className="panel-head"><div><div className="eyebrow">LEARNING PATHWAYS</div><h2>Research tracks</h2></div><BookOpen className="green-icon"/></div>
        {TRACKS.map(item => {
          const done = item.lessons.filter(unit => completed.includes(unit.id)).length;
          const Icon = item.id === 'cloud' ? Cloud : item.id === 'wasm' ? Code2 : item.id === 'ai' ? Fingerprint : item.id === 'forensics' ? SearchIcon : item.id === 'api' ? NetworkIcon : ShieldCheck;
          return <button key={item.id} className={`training-track ${trackId === item.id ? 'selected' : ''}`} onClick={() => chooseTrack(item)}>
            <span className="training-track-icon"><Icon size={17}/></span><span className="training-track-copy"><b>{item.title}</b><small>{item.category} · {done}/{item.lessons.length} lessons</small></span><ArrowRight size={15}/>
          </button>;
        })}
        <div className="training-track-note"><ShieldCheck size={15}/><span>Only use targets and environments you own or are explicitly authorized to test.</span></div>
      </aside>

      <section className="training-content">
        <div className="training-track-header panel"><div><span className="eyebrow">{track.category} · {track.level}</span><h2>{track.title}</h2><p>{track.description}</p><div className="training-outcomes">{track.outcomes.map(item => <span key={item}><CheckCircle2 size={13}/>{item}</span>)}</div></div></div>
        <div className="training-lesson-tabs">{track.lessons.map((unit,index) => <button key={unit.id} className={`training-lesson-tab ${lesson.id === unit.id ? 'selected' : ''}`} onClick={() => chooseLesson(unit)}><span>{completed.includes(unit.id) ? <CheckCircle2 size={15}/> : `0${index + 1}`}</span><b>{unit.title}</b><small>{unit.duration}</small></button>)}</div>
        <article className="training-lesson panel">
          <div className="training-lesson-meta"><span className="eyebrow">PRACTICAL MODULE</span><span className="event-status pending">{lesson.level}</span><span className="training-duration">{lesson.duration}</span></div>
          <h2>{lesson.title}</h2><p className="training-objective"><b>Learning objective:</b> {lesson.objective}</p>
          <section className="training-step"><h3>01 · Briefing</h3><ul>{lesson.briefing.map(item => <li key={item}>{item}</li>)}</ul></section>
          <section className="training-step training-task"><h3>02 · Hands-on task</h3><p>{lesson.task}</p>{lesson.opensWasm&&<button className="secondary-button" onClick={onOpenWasm}><Code2 size={15}/> Open bounded WASM lab <ArrowRight size={14}/></button>}</section>
          <section className="training-step"><h3>03 · Evidence to record</h3><ul className="evidence-list">{lesson.evidence.map(item => <li key={item}><CheckCircle2 size={14}/>{item}</li>)}</ul></section>
          <section className="training-step training-workpad"><h3>04 · Research workpad</h3><p>Record your reasoning, test cases, and remediation evidence for this lesson. Notes stay in this browser profile and are not uploaded to CTF-arisksec.</p><label htmlFor="training-workpad">Analysis notes</label><textarea id="training-workpad" value={notes[lesson.id] || ''} onChange={event => updateNotes(event.target.value)} maxLength={MAX_NOTE_CHARS} rows={6} placeholder="Hypothesis → test case → observed result → root cause → remediation → regression test"/><small>{(notes[lesson.id] || '').length}/{MAX_NOTE_CHARS} characters · saved locally</small></section>
          <div className="training-hint-wrap"><button className="subtle-button" onClick={() => setShowHint(!showHint)}>{showHint ? <ChevronUp size={14}/> : <ChevronDown size={14}/>} {showHint ? 'Hide hint' : 'Reveal hint'}</button>{showHint&&<p className="training-hint">{lesson.hint}</p>}</div>
          <section className="training-quiz"><div className="eyebrow"><CircleHelp size={13}/> KNOWLEDGE CHECK</div><h3>{lesson.question}</h3><div className="training-options">{lesson.choices.map((choice,index)=><button key={choice} className={`training-option ${answer===index?'chosen':''} ${showExplanation&&index===lesson.answer?'correct':''}`} onClick={() => {setAnswer(index);setShowExplanation(false);}}><span>{String.fromCharCode(65+index)}</span>{choice}</button>)}</div>
            {showExplanation&&<div className={`training-explanation ${answer===lesson.answer?'pass':'retry'}`}><b>{answer===lesson.answer?'Correct reasoning':'Review the trust boundary'}</b><p>{lesson.explanation}</p></div>}
            <div className="training-quiz-actions"><button className="secondary-button" disabled={answer===null} onClick={() => setShowExplanation(true)}>Check answer</button><button className="primary-button" disabled={answer!==lesson.answer||completed.includes(lesson.id)} onClick={markComplete}>{completed.includes(lesson.id)?'Lesson completed': 'Mark lesson complete'} <ArrowRight size={15}/></button></div>
          </section>
          <div className="training-outcome"><ShieldCheck size={18}/><div><b>Secure design outcome</b><p>{lesson.secureOutcome}</p></div></div>
          {completed.includes(lesson.id)&&<div className="inline-alert success"><CheckCircle2 size={15}/> Learning checkpoint complete on this device.</div>}
        </article>
      </section>
    </div>
    <div className="training-boundary"><LockKeyhole size={17}/><div><b>Execution boundary</b><p>This release includes guided exercises and the bounded browser WASM tool. It does not provision Kali/Linux shells or execute arbitrary native binaries. A remote lab must be deployed as a separate isolated service with per-session disposable microVMs, deny-by-default networking, quotas, ephemeral credentials, output limits and verified teardown before that capability can safely be enabled.</p></div></div>
  </div>;
}

function SearchIcon({ size = 17 }: { size?: number }) { return <FlaskConical size={size}/>; }
function NetworkIcon({ size = 17 }: { size?: number }) { return <Code2 size={size}/>; }
