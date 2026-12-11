Follow these rules on every task.

## 1. Skills

- Matt Pocock's skills only. Use only Matt Pocock's skills in this repo.
- Choosing a skill. If you are unsure which skill applies, run `/ask-matt`.
- Incremental delivery. Do not use `/implement-spec`. Work in small vertical tickets so each change stays reviewable.
- Ambiguity. If an edge case or requirement is unclear during implementation, list the options and trade-offs before writing code.

## 2. TDD and code standards

- Commit each TDD phase separately.
- Never put new failing tests and their passing implementation in the same commit.
- Never commit failing tests in a GREEN or REFACTOR commit.
- Test persistence, transaction, and concurrency rules against the real database. Do not mock it.

## 3. Git commits and pull requests

Keep commits small and frequent, with descriptive messages. Every commit that an AI tool helped with must end with exactly two empty lines, then the co-author trailer (using the tool that assisted, e.g. `OpenCode`, `Claude Code`, or `Codex`):

```text
<type>: <concise imperative summary>

<1 or 2 lines on what changed, why, and how AI assisted>


Co-authored-by: OpenCode <opencode-agent[bot]@users.noreply.github.com>
```

## Agent skills

### Issue tracker

Issues and specs for this repo live as GitHub issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage labels are used as-is (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
