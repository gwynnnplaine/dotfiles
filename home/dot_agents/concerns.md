# Concerns

What I look for in every diff, whether you are writing it or reviewing it. Each one is a question I ask again and again; answer it with evidence (file and line, or a quote from installed source). A repo's own guides outrank this file where they differ.

## Design

1. **Were alternatives weighed?** Name the real fork, then 2–3 options with their forces and a source, and a verdict. A known gap left "for later" is a finding: we do proper architecture, not fast.
2. **Root cause or symptom?** State the problem in one sentence. A fix that adds a condition, a guard or a wrapper around the fault is a symptom patch; the finding is the design that made the fault possible.
3. **Owner first, then shape, then mechanism.** GRASP → SOLID → GoF, in that order: who is the Information Expert for this rule? A rule with two owners, or a Strategy where a private function would do, is a finding.
4. **Pure core, imperative shell.** The decision is a pure function (a sum type in, a sum type out), exported and table-tested over values. The runtime spec tests the wiring; it does not replace the core's own test.
5. **One-way flow.** Draw it (`source ─► owner ─► sink`): read, decide once, write, confirm. A second decision hidden in an adapter, or a read → decide → write → read loop, is a finding.
6. **Thin adapters, narrow ports.** An adapter talks to its vendor and nothing else. A port is named after what its consumer needs and carries only the fields used. The package that owns a boundary decodes the foreign shape once; no vendor shape passes the edge, and a pure package learns nothing about its callers.
7. **Layers point inward.** `route/action → use case → domain (pure) → repository → driver`. The core imports no config, env or vendor.
8. **Built the upstream way.** How would the library's authors write this module? Read their source and agent docs and quote them. Hand-rolled retries, stores, route matching or class joining that a dependency already provides are findings.
9. **Declare, then interpret.** A rule written by hand in several places becomes one table the functions map over. Imperative loops and string checks over data that has a schema are findings.
10. **Data decides.** An optional prop, flag or mode parameter on a shared component or function: where does the data already carry that choice (the CMS field, the model)? An input both callers pass is required.
11. **Size and weight.** Report files, lines, methods per interface, and the share that is types. A god module or an 18-method port is a finding; so is a lasagna of 5-line classes.
12. **A read does not write.** A render, a query or a startup branch has no side effect. Fix it at the owner, not with a smarter hook.

## Tests

13. **Only for tests.** An export, constant, seam, optional parameter or env toggle that only a test uses is removed, not exported. Fakes attach through backing-service URLs (twelve-factor), and tests use the production graph.
14. **User behaviour, and only what matters.** Not every line needs a test. A test of imports, file layout, wiring, constants or framework internals is a lying test; delete it.
15. **No real time.** `sleep`, a timeout race and polling are hacks. Use `findBy`, a deferred gate, or the library's test clock.
16. **Named values.** `bodies[0]`, `posted === 1` and a bare `60_000` say nothing; name what is asserted.

## Hygiene

17. **Comments that excuse.** A comment explaining why ugly code is acceptable is a finding against the design. Ticket and Figma ids stay out of code.
18. **Derive, don't snapshot.** Generated or snapshot data stays out of the repo.
19. **One PR per scope.** Cleanup ships with the change that causes it; a stack is a few logically connected PRs.
20. **Off-the-shelf checks.** A mechanical concern goes to an existing tool (the linter's built-in rule, fallow, the type checker) before a custom rule or CI guard is written.

## When reviewing

- Open with the PR at a glance: what it is in one sentence, the problem, the chosen design in three words, the alternatives.
- Then a table: concern → verdict on this diff → evidence.
- Report every real finding, each about this diff and actionable, with a bad → good example.
- On a Next app, check waterfalls, streaming per slot, layout shift and bytes shipped before calling performance fine.
