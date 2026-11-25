"""Spec v6.1 §6.1 — Overall architecture (hand-placed layout).

Regenerate:  python3 src/architecture.py > architecture.svg
"""

from html import escape

W, H = 1300, 870
FONT = "Noto Sans, DejaVu Sans, sans-serif"

PALETTE = {
    "det":   ("#f1f3f5", "#495057", "#212529"),
    "inc":   ("#e9ecef", "#212529", "#212529"),
    "ai":    ("#e5dbff", "#6741d9", "#2b1a66"),
    "red":   ("#ffe3e3", "#c92a2a", "#5c0f0f"),
    "blue":  ("#dbe4ff", "#364fc7", "#1b2a6b"),
    "human": ("#fff3bf", "#e67700", "#5c3c00"),
    "env":   ("#fff4e6", "#d9480f", "#5c2a00"),
    "ext":   ("#ffffff", "#868e96", "#343a40"),
}

out: list[str] = []


def group(x, y, w, h, title, stroke="#ced4da", fill="none", title_color="#495057", dash=False, size=11, sw=1.2):
    d = ' stroke-dasharray="6 4"' if dash else ""
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')
    out.append(f'<text x="{x + 14}" y="{y + 18}" font-size="{size}" font-weight="700" fill="{title_color}">{title}</text>')


def node(x, y, w, h, title, sub=None, kind="det", bold=False):
    fill, stroke, text = PALETTE[kind]
    d = ' stroke-dasharray="5 3"' if kind == "ext" else ""
    sw = 2.2 if bold else 1.4
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')
    cx = x + w / 2
    if sub:
        out.append(f'<text x="{cx}" y="{y + h / 2 - 3}" text-anchor="middle" font-size="12.5" font-weight="700" fill="{text}">{escape(title)}</text>')
        out.append(f'<text x="{cx}" y="{y + h / 2 + 12}" text-anchor="middle" font-size="9.5" fill="{text}">{escape(sub)}</text>')
    else:
        out.append(f'<text x="{cx}" y="{y + h / 2 + 4.5}" text-anchor="middle" font-size="12.5" font-weight="700" fill="{text}">{escape(title)}</text>')


def wire(points, color="#495057", label=None, lx=None, ly=None, dash=False, both=False, width=1.4, anchor="start", head=True):
    pts = " ".join(f"{px},{py}" for px, py in points)
    marker = f"url(#a-{color[1:]})"
    d = ' stroke-dasharray="5 4"' if dash else ""
    start = f' marker-start="{marker}"' if both else ""
    end = f' marker-end="{marker}"' if head else ""
    out.append(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="{width}"{d}{start}{end} stroke-linejoin="round"/>')
    if label:
        out.append(f'<text x="{lx}" y="{ly}" text-anchor="{anchor}" font-size="10" fill="{color}" '
                   f'paint-order="stroke" stroke="white" stroke-width="4">{escape(label)}</text>')


COLORS = ["#495057", "#d9480f", "#6741d9", "#e67700", "#2b8a3e", "#868e96"]

# ── groups ──────────────────────────────────────────────────────────────
group(280, 118, 400, 100, "Biên runtime · staging", stroke="#ffc9a8", title_color="#d9480f")
group(20, 250, 1060, 465, "AntFlow Control Plane · Fastify", stroke="#495057", fill="#fbfbfc", title_color="#212529", size=13, sw=1.6)
group(40, 280, 520, 110, "Tiếp nhận")
group(600, 280, 460, 305, "Phản ứng")
group(40, 605, 1020, 95, "Kernel tất định")
group(20, 745, 1060, 105, "8 Digital Workers cố định · Vercel AI SDK · Bedrock", stroke="#b197fc", fill="#f8f5ff", title_color="#2b1a66")

# ── external ────────────────────────────────────────────────────────────
node(60, 20, 180, 56, "OSV · GHSA · NVD", "nguồn CVE uy tín", "ext")
node(300, 20, 180, 56, "Người dùng app", None, "ext")
node(845, 20, 195, 56, "Slack · Teams · Jira", "GitHub Issues · in-app", "ext")
node(1110, 20, 170, 56, "GitHub", "Draft PR · branch protection", "ext")

# ── runtime edge ────────────────────────────────────────────────────────
node(305, 145, 170, 58, "Shield Gateway", ":4330 · cùng process", "env", bold=True)
node(505, 145, 155, 58, "Target app", "stable + candidate", "env")

# ── humans ──────────────────────────────────────────────────────────────
node(1110, 380, 170, 58, "Con người", "duyệt chặn · review · merge", "human", bold=True)
node(1110, 630, 170, 58, "Frontend", "Incident Command · SOC", "human")

# ── control plane ───────────────────────────────────────────────────────
node(60, 315, 180, 52, "CVE Watchdog", "scheduler · egress allowlist")
node(300, 315, 180, 52, "Monitoring", "rules · heuristics · hunt")
node(150, 425, 280, 62, "Incident Orchestrator", "state machines", "inc", bold=True)

node(615, 315, 205, 52, "Containment Service", "chờ người duyệt · ≤ 7 ngày")
node(840, 315, 205, 52, "Notification Outbox", "+ adapters")
node(615, 410, 205, 52, "Engagement Loop", "Red ↔ Blue · ≤ 3 vòng")
node(840, 410, 205, 52, "Trust Gate", "G1–G7 · Frozen Oracle")
node(840, 505, 170, 52, "GitHub Publisher", "Draft PR · không merge")
node(615, 505, 205, 52, "Rollout Controller", "canary staging · rollback")

node(60, 632, 200, 52, "Security Graphify", "+ dependency_reachability")
node(300, 632, 230, 52, "IAM Kernel", "SecretRedactor · PathContainment", bold=True)
node(570, 632, 150, 52, "SQLite · Drizzle")
node(860, 632, 150, 52, "SSE", "runtime_events")

# ── workers & sandbox ───────────────────────────────────────────────────
for i, (name, kind) in enumerate([("Recon", "ai"), ("Threat Intel", "ai"), ("Triage & Hunt", "ai"),
                                  ("Red Team", "red"), ("Blue Team", "blue"), ("Gatekeeper", "ai"),
                                  ("Containment", "ai"), ("Arbiter", "ai")]):
    node(40 + i * 128, 782, 120, 48, name, None, kind)
node(1110, 775, 170, 62, "Docker Sandbox", "--network=none · 1 worktree", "env", bold=True)

# ── wires ───────────────────────────────────────────────────────────────
G, O, P, Y, GR, X = COLORS
wire([(150, 76), (150, 315)])
wire([(390, 76), (390, 145)])
wire([(475, 174), (505, 174)], O)
wire([(390, 203), (390, 315)], O, "traffic_events", 396, 270)
wire([(200, 367), (200, 425)])
wire([(380, 367), (380, 425)])
wire([(430, 456), (600, 456)], G, "điều phối", 470, 450)
wire([(820, 436), (840, 436)])
wire([(942, 462), (942, 505)], GR, "pass", 948, 488)
wire([(717, 462), (717, 505)], G)
wire([(1010, 531), (1095, 531), (1095, 48), (1110, 48)], G, "Draft PR ↑ · merged ↓", 1088, 300, both=True, anchor="end")
wire([(942, 315), (942, 76)], G, "thông báo", 948, 240)
wire([(660, 315), (660, 232), (440, 232), (440, 203)], O, "rules · weight", 590, 228, anchor="end")
wire([(290, 487), (290, 595), (950, 595), (950, 632)])
wire([(645, 595), (645, 632)])
wire([(1010, 658), (1110, 658)], G, "SSE", 1040, 652)
wire([(1195, 380), (1195, 76)], Y, "review · merge", 1189, 230, anchor="end", width=1.8)
wire([(1195, 438), (1195, 630)], Y)
wire([(300, 658), (260, 658)])
wire([(415, 745), (415, 684)], P, "tool calls — đường duy nhất", 407, 738, width=2.2, anchor="end")
wire([(480, 684), (480, 728), (1095, 728), (1095, 805), (1110, 805)], O, "chạy PoC · test · biến thể", 760, 723, anchor="middle")
wire([(1030, 462), (1030, 728)], O, head=False)
wire([(150, 470), (32, 470), (32, 806), (45, 806)], P, "giao việc", 40, 560, dash=True)

markers = "".join(
    f'<marker id="a-{c[1:]}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
    f'<path d="M0,0 L10,5 L0,10 z" fill="{c}"/></marker>'
    for c in COLORS
)

print(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}">')
print(f"<defs>{markers}</defs>")
print(f'<rect width="{W}" height="{H}" fill="white"/>')
print("\n".join(out))
print("</svg>")
