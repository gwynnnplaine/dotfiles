---
name: vh-verify-concerns
disable-model-invocation: true
description: Check the current diff against my concerns in ~/.agents/concerns.md, one verdict per concern.
---

Hold the current work to my concerns before I see it in review.

## Steps

1. **Read `~/.agents/concerns.md` in full**, then the repo's own guides for the areas the diff touches. Done when you can name which concerns a repo guide overrides.

2. **Take the diff.** Default: everything on this branch since it left the default branch, plus uncommitted changes. If I named a PR, a commit range or paths, use that instead. Read each changed file whole where the diff alone hides the flow. Done when every changed file is accounted for.

3. **Give every numbered concern a verdict on this diff**: _holds_, _finding_, or _not touched_. A _holds_ or a _finding_ carries its evidence (file and line, or a quote from installed source); for "built the upstream way", that means reading the library's source or agent docs, not recalling them. Done when no concern is left without a verdict.

4. **Report** in the shape of the "When reviewing" section of `concerns.md`: the change at a glance, the verdict table, then each finding as the problem in a sentence or two and bad → good in a few lines of code.

5. **Act on the findings.** Split them into implementation (a guide, the linter or one module settles it) and design (an interface, behaviour, data shape or scope changes). Fix the implementation ones and re-run the scoped checks; put the design ones to me as plain-text questions with a code sketch per option. Done when every finding is either fixed with its check named, or waiting on my answer.
