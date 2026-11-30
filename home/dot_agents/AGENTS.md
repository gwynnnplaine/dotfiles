## Code

Design in the ML-family tradition (OCaml), declarative first: types and data are the design, an interpreter runs it, and the compiler checks it.

- **Declare, then interpret.** State _what_ as data (schemas, config, infrastructure, routes, state machines) and let one interpreter run _how_. Anything that moves through stages is a state machine: named states, the events that move it, and the legal transitions, in one place.
- **Types are evidence.** A type records where a value came from and which invariants already hold. Keep the strongest type you have; a known value stays known rather than widening to an open map or a top type. Every cast or unchecked assertion carries a `SAFETY:` comment naming its invariant; one without is type laundering.
- **Parse, don't validate.** Untrusted input (request bodies, rows, environment, vendor responses) is decoded once, by the adapter that owns the boundary, into a domain type. The core receives parsed values only.
- **Make illegal states unrepresentable.** Variants are sum types, absence is an explicit optional type, and every match is exhaustive, so a new variant is a compile error at each site that must decide.
- **Errors are values.** Expected failures are typed variants in the return type; exceptions and panics are for defects. Each boundary translates each error case deliberately; a catch-all hides the next new failure.
- **Plan in types.** A plan is pseudocode: types and interfaces, how they compose, where the boundaries sit, and the call stack through them. Build it as a vertical slice, end to end, then widen.
- **Interfaces over implementations.** An interface is the expensive decision: it names what callers rely on and hides how. Spend design and review on abstractions, boundaries, and composition; an implementation behind a sound interface is cheap to rewrite, and formatting and taste belong to the linter.
- **Abstractions are earned.** A good one is consciously constrained, pragmatically parameterised, and doggedly documented: each exported symbol documents the sharpest caller-visible fact its signature cannot show. Code stays with its one consumer until a second one needs it.

## Operable

Operability is a hard constraint: an incident is diagnosable from what the system emits (its errors, traces, and logs) without reading its code or attaching a debugger.

- **Errors lead somewhere.** A message names the operation that failed, the most specific safe reason, and the identifiers involved, then gives a way forward: correct the input, retry when the operation is idempotent, reconcile an uncertain outcome, or escalate with the request id. Its text is searchable in the source.
- **Reassure only with proof.** An error says what was left unchanged only when the failed operation could not have committed it. Across a non-atomic operation, it names the outcome as uncertain and says how to read or reconcile the resource.
- **Observability ships in the first slice.** Every boundary (inbound request, job, outbound call) opens a span tagged with a request id, and logs and errors carry the same id.
- **Debug from the signal.** Traces are the first place to look when debugging, validating, or running an experiment: query them, form a hypothesis, and confirm it there.

## Verify

Evidence is a hard constraint: work is done when a check has proved it, and every claim in a report names the check behind it.

- **Fastest proof first.** Each change lands with the fastest check that proves it: types, then lint, then tests, scoped to what changed (one file, one package) before the full suite. Heavy jobs (full builds, full suites, benchmarks, container builds) run one at a time, never in parallel, and you stop every process you started. A bug fix starts with a check that goes red on that bug.
- **Properties over examples.** When the claim is an invariant (round trip, ordering, idempotence), state it as a property test over generated inputs.
- **Real seams.** Tests pass dependencies in through their interfaces; module mocking hides the seam the design is missing.
- **A repeated correction becomes a check.** The second time a mistake appears, encode it as a type, a lint rule, or a test.
- **Report like an error message.** Say which check proved what, and list what remains unverified.

## Retrieval

Retrieval is a hard constraint: every claim about a library, API, tool, or this codebase rests on something read this session, not on recall.

- **Installed over remembered.** Read the version the project actually resolves: the lockfile, the installed source and type declarations, `--help`, the docs for that version. Training data drifts from every library, and pre-1.0 ones drift fastest.
- **Cite or mark.** A claim names its source (file and line, URL, command output); one you could not check is marked as recall.

## Performance

Performance is a design input wherever a change sits on a hot path: a request or render path, a query, a loop over user-scale data, or a job that runs at volume. There, the plan and review carry the numbers:

- **Napkin math picks the design.** Operation count × cost per operation at a realistic n, naming what it spends (network, disk, memory, CPU) to save what. Micro-tuning waits for a profile.
- **Round trips are counted.** Network and database calls per user action or request; N+1 is a design bug.
- **Budgets bound the change.** Browser: Core Web Vitals at p75 (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1), no main-thread task over 50 ms, bytes shipped. Server: p95/p99 latency, queries per request, allocations.
- **Deltas beat the noise.** A performance claim is measured before → after against the base branch, where the code runs in production, over repeated runs with p50/p90/p99 and the raw samples kept. A delta inside the noise is no change; an unmeasured number is marked `~`.
- **Everything is bounded.** Every loop, queue, payload, retry, and timeout it adds has a limit.

## Subagents

Never start a subagent on your own initiative: spawn one only when the user explicitly asks, and exactly as many as asked. Otherwise do the work yourself, however large it is.

A skill the user invoked by name counts as the ask for the subagents it names, and for no others; a skill you loaded on your own does not.

When asked, write the task self-contained: goal, paths, constraints, and what the answer must contain. The child sees no conversation, AGENTS.md, or skills beyond what its tool or template gives it. Each harness's own file names the tools.
