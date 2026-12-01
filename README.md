# spinal-model-analysis
Describe and register the models necessary for the whole analysis stack

## Architecture

To get a deeper understanding of how the Analysis module works, refer to the following schematics:
- **Analytic Global Architecture**: [View Schematic](docs/schematics/Analytic_global_architecture.pdf)
- **Analytic Input documentation**: [View Schematic](docs/schematics/Analytic_input_architecture.pdf)
- **Analytic Config Documentation**: [View Schematic](docs/schematics/Analytic_config_architecture.pdf)
- **Analytic Organ Workflow**: [View Schematic](docs/schematics/Analytic_organ_workflow.pdf)
- **Analytic Execution**: [View Schematic](docs/schematics/Analytic_exec.pdf)

## API Documentation
https://spinalcom.github.io/spinal-model-analysis/

## Assistant skill

`.claude/skills/spinal-analysis-workflow` teaches an AI assistant (Claude) to write analytics for this
module and load them into the builder. Claude Code uses it when working in this repository.

For someone who only has the builder — for example Claude in Chrome's side panel next to the BOS —
share `dist/skill/spinal-analysis-workflow.zip`, made by `npm run build`: add it to the Claude account's
skills (an organisation admin can share it with every member). Share it again after each release: it
describes the blocks of the version it was built from, and the builder's canvas shows, bottom left, the
version a BOS runs (« Module d'analyse … »). Bump the version in `package.json` when blocks change, so the
two can be compared.
