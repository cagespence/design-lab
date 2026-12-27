# Extras: only when they earn their place

None of these run by default. Use one when the owner asks, or when the reason beside it is true, and say so in `log.md`.

| Extra | When | How |
|---|---|---|
| All lenses drawn at once | The owner wants a wall of concepts to browse | `jobs.mjs generate-F0`, then `pipeline.mjs post-build F0` |
| Critics | The owner asks for a second opinion | `pack.mjs`, `jobs.mjs critic <reviewDir>`. Their points go to the owner as points, never as scores |
| Persona walks, interrogation | The product is risky to get wrong (money, health, access) | `jobs.mjs walks harden --by-persona`, `walks-summary.mjs`, `jobs.mjs interrogate harden`, `jobs.mjs reproduce harden`, before step 5 of the check |
| Reality check | `lab.json` `product_repo` is set and the design must fit it | Add the repo to `guard.read_allow`, `jobs.mjs reality-check <id> --from harden`, run, then **remove it again**. Accidental mismatches are fixed; bets are kept and written in the handoff; hard blockers go to the owner as two versions |
| Visual directions gate | No design system, and the look is the point of the project | `jobs.mjs visual-directions <id>`, `gate.mjs build gate-look stages/visual --stage visual` |
| Polish takes, rivals | The owner asks for a last push on the look | `jobs.mjs port`, `rivals.mjs`, `jobs.mjs polish-parallel <id> --rivals` |
| Paid checks (Jev) | The owner turned `decisions.enabled` on | They run inside `craft.mjs` outside live rounds |
