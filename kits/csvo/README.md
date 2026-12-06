# Chief Strategy & Value Officer kit

A strategy partner for every client engagement: the `csvo` agent and the `/csvo` command help find the problem worth solving, put an honest number on its value, challenge weak plans (Eric's included) and turn recommendations into roadmaps clients can carry out. It judges whether the work is the right work and what it is worth; other agents judge format, scope, records and code. Portable: no client, industry or stack is assumed.

## Pieces

| File | What |
|---|---|
| `../agents/agents/csvo.md` | The agent (Opus, read-only). One-shot modes: discover, diagnose, case, challenge, account, brief. Symlinked to `~/.claude/agents/`. |
| `skill/SKILL.md` | The `/csvo` command. Runs in the main session so Eric can argue back; hands heavy one-shot work to the agent; saves outputs. Symlinked to `~/.claude/skills/csvo`. |
| `principles.md` | The ten operating principles with a test each, evidence labels (Fact / Assumption / Estimate / Hypothesis), how to challenge. |
| `methodology.md` | Discover → Diagnose → Envision → Prioritize → Recommend → Execute → Measure: inputs, questions, outputs and the gate for each phase. |
| `discovery.md` | Question bank by area, "the request behind the request", root-cause tools, red flags. |
| `value-framework.md` | Value levers, the value hypothesis, opportunity scoring, follow-on opportunities without upselling. |
| `financial-standards.md` | ROI, TCO, NPV, payback, risk adjustment, sensitivity, capex/opex, nonprofit methods (staff time, volunteers, restricted funds, social return), common mistakes. |
| `technology-strategy.md` | Build / buy / configure, the AI test, integration and data, technical debt, governance, use-what-you-have-first. |
| `salesforce.md` | Salesforce platform assessment: clouds, NPSP vs Nonprofit Cloud, licensing and TCO, automation, data, Agentforce, technical debt, governance. |
| `executive-communication.md` | Answer first (pyramid, SCQA), one-page briefs, decision memos, writing for executive directors, boards and C-suites. |
| `collaboration.md` | Who owns what among the agents, kits and Eric; the hand-offs. |
| `templates/` | Executive summary, opportunity assessment, business case, roadmap, decision memo, discovery workshop, account value map. |

## Use

- `/csvo discover <client>`: before a first or discovery meeting. Hypotheses, questions, what to bring.
- `/csvo diagnose <client>`: after discovery. Root causes, constraints, ranked opportunities.
- `/csvo case <client> <opportunity>`: business case with labelled numbers and a sensitivity range.
- `/csvo challenge <doc, plan or idea>`: red-team it before it goes out (runs before the proposal-checker).
- `/csvo account <client>`: quarterly. Value delivered vs promised, what to measure next, follow-on opportunities.
- `/csvo brief <topic>`: an executive summary or decision memo.
- `/csvo` with no mode: a strategy conversation, using whatever kit files the question needs.

## Where outputs go

- Kit files hold frameworks only. This repo is public: no client names, numbers or personal data here, ever.
- Per client: `~/Projects/<Client>/notes/value-map.md` (from `templates/account-value-map.md`), created on first use. No personal data.
- Client-facing deliverables: a Google Doc in the client's Drive folder (plus a PDF when sent), never a Claude Doc.
- Follow-on opportunities and promised measurements: dated Salesforce Tasks; questions for the client: hub `question` items.

## Install on a new machine

```
ln -s ~/Projects/PositiveTribes/kits/agents/agents/csvo.md ~/.claude/agents/csvo.md
ln -s ~/Projects/PositiveTribes/kits/csvo/skill ~/.claude/skills/csvo
```

## Keeping it sharp

When it misses something (a client, Eric or a later number proved it wrong) or pushes on something that didn't matter, add a dated line to the agent's **Lessons**. When a lesson is true for every engagement, move it into the kit file it belongs to. Quarterly: compare value-map estimates with measured actuals across clients and tighten `financial-standards.md` where estimates ran consistently high or low.
