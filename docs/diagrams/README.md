# Diagrams for `momo_shieldops_spec.md` (`v6.2`) & `knowledge_graph_ui_spec.md` (`v1.0`)

All 14 standalone SVGs embedded in `docs/momo_shieldops_spec.md` and `docs/knowledge_graph_ui_spec.md` are authored with `/diagram-design` as self-contained HTML files in `src/*.html` (editorial light palette, offline system-font mode) and verified + exported via:

```bash
SKILL="../../.agents/skills/diagram-design"
DIAGRAMS=(
  exploration-vs-verification
  pipeline
  p4-signal-convergence
  fleet-knowledge-graph
  kg-ui-drilldown
  kg-ui-lenses-dataflow
  containment-states
  engagement
  rollout-states
  p4-worker-swimlane
  entities
  incident-states
  architecture
  soc-war-room-chat
)
for f in "${DIAGRAMS[@]}"; do
  python3 "$SKILL/scripts/self_check.py" --offline "src/$f.html"
  python3 "$SKILL/scripts/verify_geometry.py" "src/$f.html"
  python3 "$SKILL/scripts/export_svg.py" "src/$f.html" "$f.svg" --system-fonts
done
```

Preview any SVG as PNG with `rsvg-convert -w 1280 <name>.svg -o /tmp/<name>.png`.

P3 (Shield Gateway, human-approved containment, staging canary) detailed sequence diagrams remain as Mermaid sources in `p3-shield.md`.
