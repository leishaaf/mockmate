"""Generates the MockMate presentation diagrams as 1600x900 SVGs (16:9 slides).

Run:  python3 docs/diagrams/make_diagrams.py
Then export PNGs with headless Chrome (see render.sh).
"""
from pathlib import Path
from html import escape

OUT = Path(__file__).parent
W, H = 1600, 900
FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif"

# Category palette: fill, stroke, title ink, body ink
K = {
    "edge":  ("#FFF4EA", "#F38020", "#8A3E00", "#9A5A2A"),  # Cloudflare
    "aws":   ("#EEF0FF", "#5562D6", "#252B7A", "#4A5196"),  # AWS compute, API, identity
    "data":  ("#E7F6F2", "#1F9E89", "#0B5246", "#2E6F64"),  # AWS data and storage
    "ext":   ("#F2F3F5", "#8A93A3", "#303846", "#5B6576"),  # external services, user
    "obs":   ("#F5EEFA", "#9157B8", "#4E2470", "#6E4A8A"),  # observability
    "bad":   ("#FDECEC", "#D64545", "#8E1F1F", "#A03A3A"),  # blocked traffic
    "good":  ("#E9F6EC", "#2E9B4F", "#145A2A", "#2F6B40"),
}
INK, SUB, LINE = "#1B2230", "#5B6576", "#5B6576"


class Svg:
    def __init__(self, title, subtitle):
        self.parts = []
        self.markers = set()
        self.title, self.subtitle = title, subtitle

    def add(self, s):
        self.parts.append(s)

    def marker(self, color):
        mid = "m" + color.strip("#")
        self.markers.add((mid, color))
        return mid

    def text(self, x, y, s, size=15, color=SUB, weight=400, anchor="middle", halo=False, italic=False):
        extra = ' stroke="#FFFFFF" stroke-width="5" paint-order="stroke" stroke-linejoin="round"' if halo else ""
        st = ' font-style="italic"' if italic else ""
        self.add(
            f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" '
            f'text-anchor="{anchor}" dominant-baseline="central"{extra}{st}>{escape(s)}</text>'
        )

    def box(self, x, y, w, h, kind, title, lines=(), tsize=19, lsize=15, rx=10, align="middle", dash=False):
        fill, stroke, tink, link = K[kind]
        d = ' stroke-dasharray="6 5"' if dash else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="1.6"{d}/>')
        n = 1 + len(lines)
        gap = lsize + 7
        block = tsize + 4 + (n - 1) * gap
        cy = y + h / 2 - block / 2 + tsize / 2
        tx = x + w / 2 if align == "middle" else x + 18
        self.text(tx, cy, title, tsize, tink, 600, align if align == "middle" else "start")
        for i, ln in enumerate(lines):
            self.text(tx, cy + tsize / 2 + 6 + gap * i + lsize / 2, ln, lsize, link, 400, align if align == "middle" else "start")

    def arrow(self, pts, color=LINE, dash=False, width=2, head=True):
        d = "M" + " L".join(f"{a} {b}" for a, b in pts)
        da = ' stroke-dasharray="7 6"' if dash else ""
        me = f' marker-end="url(#{self.marker(color)})"' if head else ""
        self.add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"{da}{me}/>')

    def header(self):
        self.text(48, 46, self.title, 30, INK, 700, "start")
        self.text(48, 80, self.subtitle, 17, SUB, 400, "start")

    def save(self, name):
        defs = "".join(
            f'<marker id="{mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
            f'<path d="M1 1 L9 5 L1 9 Z" fill="{c}"/></marker>'
            for mid, c in sorted(self.markers)
        )
        body = "\n".join(self.parts)
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
            f'font-family="{FONT}"><defs>{defs}</defs>'
            f'<rect width="{W}" height="{H}" fill="#FFFFFF"/>\n{body}\n'
            f'<text x="{W-40}" y="{H-22}" font-size="13" fill="#9AA1AD" text-anchor="end">MockMate · leishaaf.live</text></svg>'
        )
        (OUT / f"{name}.svg").write_text(svg)


def legend(s, x, y, items):
    s.text(x, y, "Legend", 15, INK, 600, "start")
    for i, (kind, label) in enumerate(items):
        fill, stroke, _, _ = K[kind]
        yy = y + 30 + i * 30
        s.add(f'<rect x="{x}" y="{yy-10}" width="22" height="20" rx="4" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>')
        s.text(x + 34, yy, label, 15, SUB, 400, "start")


# ---------------------------------------------------------------- 1. Architecture overview
def architecture():
    s = Svg("MockMate architecture", "Every request enters through Cloudflare. Compute and data run serverless on AWS in us-east-2 (Ohio).")
    s.header()

    # AWS account container
    s.add('<rect x="620" y="104" width="770" height="752" rx="16" fill="none" stroke="#232F3E" stroke-width="1.6" stroke-dasharray="8 6"/>')
    s.text(1372, 130, "AWS account · us-east-2 (Ohio)", 15, "#232F3E", 600, "end")

    # User
    s.box(40, 380, 210, 110, "ext", "User", ["Browser · React SPA", "Mic → text in browser"])

    # Cloudflare edge
    s.add(f'<rect x="300" y="232" width="268" height="500" rx="14" fill="{K["edge"][0]}" stroke="{K["edge"][1]}" stroke-width="1.8"/>')
    s.text(434, 262, "Cloudflare edge", 20, K["edge"][2], 700)
    feats = [
        ("DNS", "custom domain, proxied"),
        ("TLS 1.2+", "HTTPS only (301 redirect)"),
        ("Global CDN", "caches site assets"),
        ("DDoS protection", "Layers 3/4 and 7"),
        ("WAF rate limit", "20 requests / 10 s per IP"),
        ("Turnstile", "human check on start"),
    ]
    for i, (t, l) in enumerate(feats):
        y = 290 + i * 72
        s.add(f'<rect x="316" y="{y}" width="236" height="60" rx="8" fill="#FFFFFF" stroke="{K["edge"][1]}" stroke-width="1"/>')
        s.text(434, y + 20, t, 16, K["edge"][2], 600)
        s.text(434, y + 41, l, 13.5, K["edge"][3])

    # AWS boxes
    s.box(660, 130, 240, 96, "aws", "Amazon Cognito", ["User pool · hosted login", "Email/password · Google"])
    s.box(660, 280, 240, 96, "data", "S3 static website", ["leishaaf.live bucket", "Reads only from Cloudflare"])
    s.box(660, 430, 240, 96, "aws", "API Gateway (REST)", ["api.leishaaf.live", "Cognito authorizer · throttle"])
    s.box(1000, 280, 240, 96, "data", "Secrets Manager", ["Gemini key · Turnstile secret", "DB password (rotated)"])
    s.box(1000, 430, 240, 96, "aws", "AWS Lambda", ["Node.js · TypeScript", "1 function · 10 REST routes"])
    s.box(660, 590, 220, 96, "data", "Aurora PostgreSQL", ["Serverless v2 · 0–1 ACU", "Data API · not public"])
    s.box(900, 590, 220, 96, "data", "S3 resumes bucket", ["Private · encrypted", "Presigned upload · 30 days"])
    s.box(1140, 590, 220, 96, "aws", "Amazon Polly", ["Text to speech (MP3)", "Interviewer voice"])
    s.box(660, 730, 700, 96, "obs", "CloudWatch · X-Ray · SNS",
          ["EMF custom metrics · dashboard · request traces", "2 alarms → email · 30-day logs · runbook"])
    s.box(1420, 430, 160, 96, "ext", "Google Gemini", ["LLM API", "Questions · scoring"], tsize=17)

    # Arrows
    s.arrow([(250, 435), (296, 435)])
    s.text(273, 417, "HTTPS", 13, SUB)
    s.arrow([(145, 380), (145, 178), (656, 178)])
    s.text(400, 162, "Sign in (hosted login, OAuth)", 14, SUB)
    s.arrow([(568, 328), (656, 328)])
    s.arrow([(568, 478), (656, 478)])
    s.arrow([(900, 478), (996, 478)])
    s.arrow([(1120, 430), (1120, 380)])
    s.arrow([(1240, 478), (1416, 478)])
    s.add(f'<path d="M1120 526 L1120 560 M770 560 L1250 560" fill="none" stroke="{LINE}" stroke-width="2"/>')
    for x in (770, 1010, 1250):
        s.arrow([(x, 560), (x, 586)])

    legend(s, 40, 560, [("edge", "Cloudflare edge"), ("aws", "AWS compute, API, identity"),
                        ("data", "AWS data and storage"), ("ext", "User and external AI"), ("obs", "Observability")])
    s.save("01-architecture")


# ---------------------------------------------------------------- sequence diagram helper
def sequence(name, title, subtitle, lanes, steps, start_y=196, step=55):
    s = Svg(title, subtitle)
    s.header()
    n = len(lanes)
    x0, x1 = 120, W - 120
    xs = [x0 + i * (x1 - x0) / (n - 1) for i in range(n)]
    bw = min(190, (x1 - x0) / (n - 1) - 16)
    bottom = start_y + step * (len(steps) - 1) + 40
    for x, (label, kind, sub) in zip(xs, lanes):
        s.add(f'<line x1="{x}" y1="160" x2="{x}" y2="{bottom}" stroke="#C3C8D1" stroke-width="1.4" stroke-dasharray="5 6"/>')
        s.box(x - bw / 2, 104, bw, 56, kind, label, [sub] if sub else [], tsize=16, lsize=12.5, rx=8)
    for i, st in enumerate(steps):
        y = start_y + i * step
        a, b, label = st["from"], st["to"], st["label"]
        color = K[st.get("kind", "aws")][1] if st.get("kind") else "#3C4656"
        num_x = xs[a]
        if a == b:  # self message
            x = xs[a]
            s.add(f'<path d="M{x} {y-12} L{x+46} {y-12} L{x+46} {y+12} L{x+8} {y+12}" fill="none" stroke="{color}" stroke-width="2" marker-end="url(#{s.marker(color)})"/>')
            s.text(x + 58, y, label, 15, INK, 500, "start", halo=True)
        else:
            s.arrow([(xs[a] + (6 if b > a else -6), y), (xs[b] + (-8 if b > a else 8), y)], color, dash=st.get("dash", False))
            mid = (xs[a] + xs[b]) / 2
            s.text(mid, y - 15, label, 15, INK, 500, halo=True)
            for v in st.get("via", []):
                s.add(f'<circle cx="{xs[v]}" cy="{y}" r="6" fill="#FFFFFF" stroke="{color}" stroke-width="2"/>')
            for v, note in st.get("notes", {}).items():
                s.text(xs[v], y + 17, note, 12.5, K["edge"][2] if lanes[v][1] == "edge" else K["aws"][2], 500, halo=True)
        # step number
        s.add(f'<circle cx="{58}" cy="{y}" r="13" fill="{INK}"/>')
        s.text(58, y + 1, str(i + 1), 13, "#FFFFFF", 700)
    s.save(name)


def flow_start():
    lanes = [("Browser", "ext", "React SPA"), ("Cloudflare", "edge", "edge"), ("API Gateway", "aws", "REST"),
             ("Lambda", "aws", "backend"), ("S3 resumes", "data", "private"), ("Aurora", "data", "PostgreSQL"),
             ("Turnstile", "edge", "siteverify"), ("Gemini", "ext", "LLM API")]
    E = {1: "rate limit · DDoS", 2: "JWT verified"}
    steps = [
        dict(**{"from": 0, "to": 3}, label="POST /resumes/upload-url", via=[1, 2], notes=E),
        dict(**{"from": 3, "to": 0}, label="presigned PUT URL (expires in 5 min)", dash=True),
        dict(**{"from": 0, "to": 4}, label="PUT resume.pdf straight to S3 (skips Lambda)", kind="data"),
        dict(**{"from": 0, "to": 3}, label="POST /resumes { key }", via=[1, 2]),
        dict(**{"from": 3, "to": 4}, label="read PDF, extract text"),
        dict(**{"from": 3, "to": 5}, label="save resume text (Data API)", kind="data"),
        dict(**{"from": 0, "to": 3}, label="POST /interviews + Turnstile token", via=[1, 2]),
        dict(**{"from": 3, "to": 6}, label="verify token (server side)", kind="edge"),
        dict(**{"from": 3, "to": 7}, label="write 5 questions for this resume + job"),
        dict(**{"from": 7, "to": 3}, label="JSON checked against schema · fallback bank if it fails", dash=True),
        dict(**{"from": 3, "to": 5}, label="save interview + questions", kind="data"),
        dict(**{"from": 3, "to": 0}, label="201 Created · interview id", dash=True),
    ]
    sequence("02-flow-start-interview", "Data flow: starting an interview",
             "Resume upload, bot check and question generation. Circles mark the Cloudflare and API Gateway checks on the way in.",
             lanes, steps)


def flow_answer():
    s = Svg("Data flow: answering a question",
            "What happens each time you answer. Steps 1 to 8, left to right, then back to you.")
    s.header()

    def step(x, y, w, h, kind, n, title, lines):
        s.box(x, y, w, h, kind, title, lines, tsize=24, lsize=18, rx=12)
        s.add(f'<circle cx="{x+30}" cy="{y+30}" r="19" fill="{INK}"/>')
        s.text(x + 30, y + 31, str(n), 18, "#FFFFFF", 700)

    BW, BH = 340, 150
    xs = [40, 440, 840, 1220]
    step(xs[0], 160, BW, BH, "ext", 1, "You speak", ["Browser turns your voice", "into text (Web Speech API)"])
    step(xs[1], 160, BW, BH, "edge", 2, "Cloudflare", ["HTTPS · DDoS protection", "rate limit (20 per 10 s)"])
    step(xs[2], 160, BW, BH, "aws", 3, "API Gateway", ["Cognito login check (JWT)", "throttle 10 requests/s"])
    step(xs[3], 160, BW, BH, "aws", 4, "Lambda", ["Runs the answer route", "and coordinates steps 5–7"])
    for a, b in ((0, 1), (1, 2), (2, 3)):
        s.arrow([(xs[a] + BW, 235), (xs[b] - 6, 235)], width=3)

    y2 = 470
    step(xs[1], y2, BW, BH, "data", 5, "Aurora", ["Saves your answer,", "then the scores and tips"])
    step(xs[2], y2, BW, BH, "ext", 6, "Gemini", ["Scores 1–10 with tips", "and decides on a follow-up"])
    step(xs[3], y2, BW, BH, "aws", 7, "Polly", ["Reads the next question", "aloud (MP3 voice)"])
    lx = xs[3] + BW / 2
    s.add(f'<path d="M{lx} {160+BH} L{lx} 400 M{xs[1]+BW/2} 400 L{lx} 400" fill="none" stroke="{LINE}" stroke-width="3"/>')
    for x in (xs[1] + BW / 2, xs[2] + BW / 2, lx):
        s.arrow([(x, 400), (x, y2 - 6)], width=3)

    # Return path
    G = K["good"][1]
    bx = xs[0] + BW / 2
    s.arrow([(lx, y2 + BH), (lx, 690), (bx, 690), (bx, 160 + BH + 8)], G, width=3.5)
    s.add(f'<circle cx="{(bx+lx)/2 - 330}" cy="690" r="19" fill="{G}"/>')
    s.text((bx + lx) / 2 - 330, 691, "8", 18, "#FFFFFF", 700)
    s.text((bx + lx) / 2 - 300, 728, "Back to you: feedback, the next question and its voice. The browser plays it.",
           19, K["good"][2], 600, "start")

    # Follow-up note
    s.add(f'<rect x="40" y="770" width="1520" height="76" rx="12" fill="{K["obs"][0]}" stroke="{K["obs"][1]}" stroke-width="1.4"/>')
    s.text(64, 796, "Adaptive", 18, K["obs"][2], 700, "start")
    s.text(64, 823, "If your answer is vague, Gemini writes one follow-up question and it becomes your next question.",
           17, K["obs"][3], 400, "start")
    s.text(1536, 809, "If Gemini fails: backup scoring, the interview continues", 15, K["obs"][3], 500, "end")
    s.save("03-flow-answer")


# ---------------------------------------------------------------- 4. Security topology
def security():
    s = Svg("Network and security topology", "Four trust zones. Real traffic (green) must pass the edge. Every way around it is closed (red).")
    s.header()
    zones = [(40, 300, "Internet"), (340, 380, "Cloudflare edge"), (744, 380, "AWS · public endpoints"),
             (1148, 412, "AWS · private resources")]
    zfill = {"Internet": "#FAFAFB", "Cloudflare edge": "#FFF9F3", "AWS · public endpoints": "#F6F7FF",
             "AWS · private resources": "#F1FAF7"}
    for x, w, label in zones:
        s.add(f'<rect x="{x}" y="118" width="{w}" height="590" rx="14" fill="{zfill[label]}" stroke="#C9CED8" stroke-width="1.4"/>')
        s.text(x + 18, 140, label.upper(), 13, "#6B7280", 700, "start")

    G, R = K["good"][1], K["bad"][1]

    # Internet
    s.box(60, 170, 260, 130, "good", "Real user", ["Signed in with Cognito", "Normal request rate"])
    s.box(60, 500, 260, 130, "bad", "Bot or attacker", ["Floods, scraping,", "trying to skip the edge"])

    # Cloudflare stack
    items = [("TLS 1.2+ · HTTPS only", "http:// gets a 301 to https://"),
             ("DDoS mitigation", "Layer 3/4 floods absorbed"),
             ("HTTP DDoS rules", "Layer 7 floods filtered"),
             ("WAF rate limit", "> 20 req / 10 s per IP → 429"),
             ("Turnstile", "proves a human before AI work")]
    for i, (t, l) in enumerate(items):
        y = 222 + i * 94
        s.box(360, y, 340, 78, "edge", t, [l], tsize=17, lsize=14, rx=8)

    # Public endpoints
    s.box(764, 166, 340, 84, "aws", "Cognito hosted login", ["HTTPS · OAuth code flow + PKCE"], tsize=17, lsize=14)
    s.box(764, 300, 340, 150, "aws", "API Gateway custom domain",
          ["api.leishaaf.live · TLS 1.2 policy", "No valid JWT → 401", "Throttle 10 rps, burst 20",
           "Default execute-api URL disabled"], tsize=17, lsize=14)
    s.box(764, 500, 340, 110, "data", "S3 static website",
          ["Bucket policy: Cloudflare IPs only", "Public ACLs blocked"], tsize=17, lsize=14)

    # Private
    s.box(1168, 166, 372, 100, "aws", "Lambda execution role",
          ["Least privilege: 1 cluster, 2 secrets,", "resumes/* objects, Polly"], tsize=17, lsize=14)
    s.box(1210, 316, 330, 96, "data", "Aurora PostgreSQL",
          ["Not publicly accessible · encrypted", "7-day backups · deletion protection"], tsize=17, lsize=14)
    s.box(1210, 440, 330, 96, "data", "S3 resumes bucket",
          ["All public access blocked", "Encrypted · own folder per user"], tsize=17, lsize=14)
    s.box(1210, 564, 330, 96, "data", "Secrets Manager",
          ["No secrets in code or frontend", "DB password auto-rotated"], tsize=17, lsize=14)
    s.add(f'<path d="M1188 266 L1188 612" fill="none" stroke="{G}" stroke-width="2.4"/>')
    for y in (364, 488, 612):
        s.arrow([(1188, y), (1206, y)], G, width=2.4)

    # Legit path
    s.arrow([(320, 206), (760, 206)], G, width=2.6)
    s.text(540, 190, "sign in", 13.5, K["good"][2], 600, halo=True)
    s.arrow([(320, 262), (356, 262)], G, width=2.6)
    s.arrow([(700, 375), (760, 375)], G, width=2.6)
    s.arrow([(700, 555), (760, 555)], G, width=2.6)
    s.arrow([(1104, 375), (1134, 375), (1134, 216), (1164, 216)], G, width=2.6)

    # Attack into edge
    s.arrow([(320, 565), (356, 565)], R, width=2.6, dash=True)

    # Bypass strip
    s.add(f'<rect x="40" y="736" width="1520" height="126" rx="14" fill="{K["bad"][0]}" stroke="{R}" stroke-width="1.4"/>')
    s.text(60, 760, "WAYS AROUND THE EDGE · ALL CLOSED", 13, K["bad"][2], 700, "start")
    pills = [("Direct S3 website URL", "403 · bucket policy"),
             ("Default execute-api URL", "403 · endpoint disabled"),
             ("API call without login", "401 · Cognito authorizer"),
             ("21st request in 10 s", "429 · WAF rate limit"),
             ("Database on the internet", "none · not public")]
    pw = 286
    for i, (t, r) in enumerate(pills):
        x = 60 + i * (pw + 10)
        s.add(f'<rect x="{x}" y="778" width="{pw}" height="70" rx="10" fill="#FFFFFF" stroke="{R}" stroke-width="1.2"/>')
        s.text(x + pw / 2, 800, t, 15.5, K["bad"][2], 600)
        s.text(x + pw / 2, 826, r, 14, K["bad"][3])
    s.arrow([(190, 630), (190, 732)], R, width=2.6, dash=True)
    s.save("04-security-topology")


# ---------------------------------------------------------------- 5. Data model (ER)
def er():
    s = Svg("Data model (Aurora PostgreSQL)", "7 tables. Deleting a user or interview cascades to its questions, answers and feedback.")
    s.header()
    TW, HH, RH = 400, 42, 29

    def table(x, y, name, rows, kind="data", note=None):
        fill, stroke, tink, link = K[kind]
        h = HH + RH * len(rows) + 8
        s.add(f'<rect x="{x}" y="{y}" width="{TW}" height="{h}" rx="10" fill="#FFFFFF" stroke="{stroke}" stroke-width="1.6"/>')
        s.add(f'<path d="M{x} {y+HH} L{x} {y+10} Q{x} {y} {x+10} {y} L{x+TW-10} {y} Q{x+TW} {y} {x+TW} {y+10} L{x+TW} {y+HH} Z" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>')
        s.text(x + 16, y + HH / 2, name, 18, tink, 700, "start")
        if note:
            s.text(x + TW - 14, y + HH / 2, note, 13, link, 500, "end")
        for i, (col, typ, key) in enumerate(rows):
            yy = y + HH + 4 + RH * i + RH / 2
            if i % 2:
                s.add(f'<rect x="{x+1}" y="{yy-RH/2}" width="{TW-2}" height="{RH}" fill="#F7F8FA"/>')
            if key:
                c = {"PK": "#B7791F", "FK": "#2563EB", "UQ": "#7C3AED"}[key.split()[0]]
                s.add(f'<rect x="{x+12}" y="{yy-10}" width="{len(key)*8+14}" height="20" rx="5" fill="{c}" opacity="0.14"/>')
                s.text(x + 19, yy, key, 12, c, 700, "start")
            s.text(x + 92, yy, col, 15, INK, 500, "start")
            s.text(x + TW - 16, yy, typ, 13.5, SUB, 400, "end")
        return h

    table(50, 110, "users", [("id", "uuid", "PK"), ("cognito_sub", "text · unique", "UQ"), ("email", "text", ""),
                             ("name", "text", ""), ("created_at", "timestamptz", "")])
    table(50, 380, "resumes", [("id", "uuid", "PK"), ("user_id", "→ users", "FK"), ("s3_key", "text", ""),
                               ("file_name", "text", ""), ("extracted_text", "text", ""), ("created_at", "timestamptz", "")])
    table(50, 690, "fallback_questions", [("id", "serial", "PK"), ("category", "text", ""), ("text", "text", "")],
          kind="ext", note="backup bank")
    table(600, 110, "interviews", [("id", "uuid", "PK"), ("user_id", "→ users", "FK"), ("resume_id", "→ resumes", "FK"),
                                   ("company, role", "text", ""), ("job_posting", "text", ""),
                                   ("status", "in_progress | completed", ""), ("overall_score", "numeric(3,1)", ""),
                                   ("summary", "text", ""), ("created_at, completed_at", "timestamptz", "")])
    table(600, 520, "feedback", [("id", "uuid", "PK"), ("answer_id", "→ answers · unique", "FK"),
                                 ("score", "int 1–10", ""), ("structure, relevance", "int 1–10", ""),
                                 ("specificity", "int 1–10", ""), ("strengths, improvements", "text", ""),
                                 ("sample_answer", "text", "")])
    table(1150, 110, "questions", [("id", "uuid", "PK"), ("interview_id", "→ interviews", "FK"),
                                   ("parent_question_id", "→ questions", "FK"), ("position", "int", ""),
                                   ("category", "intro | behavioral | …", ""), ("text", "text", ""),
                                   ("is_followup", "boolean", ""), ("source", "ai | fallback", "")], note="↻ follow-ups point to parent")
    table(1150, 520, "answers", [("id", "uuid", "PK"), ("question_id", "→ questions · unique", "FK"),
                                 ("transcript", "text", ""), ("duration_seconds", "int", ""), ("created_at", "timestamptz", "")])

    def rel(pts, a, b, lx, ly, anchor="middle"):
        s.arrow(pts, "#3C4656", width=2)
        s.text(lx, ly, f"{a} : {b}", 14, INK, 700, anchor, halo=True)

    rel([(250, 300), (250, 376)], "1", "N", 268, 338, "start")
    rel([(450, 170), (596, 170)], "1", "N", 523, 152)
    rel([(450, 430), (525, 430), (525, 300), (596, 300)], "1", "N", 540, 365, "start")
    rel([(1000, 170), (1146, 170)], "1", "N", 1073, 152)
    rel([(1350, 394), (1350, 516)], "1", "1", 1368, 455, "start")
    rel([(1150, 640), (1004, 640)], "1", "1", 1077, 622)
    # follow-up self reference on questions
    s.add('<path d="M1550 205 L1578 205 L1578 263 L1556 263" fill="none" stroke="#3C4656" stroke-width="2" '
          f'marker-end="url(#{s.marker("#3C4656")})"/>')
    s.save("05-data-model")


# ---------------------------------------------------------------- 0. Title / logo
def title():
    # Matches the site header: "MockMate" in indigo-700, semibold
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="{FONT}">'
        f'<rect width="{W}" height="{H}" fill="#FFFFFF"/>'
        f'<text x="{W/2}" y="{H/2}" font-size="170" font-weight="600" letter-spacing="-3" text-anchor="middle" '
        f'dominant-baseline="central" fill="#4338CA">MockMate</text>'
        f'</svg>'
    )
    (OUT / "00-title.svg").write_text(svg)


if __name__ == "__main__":
    title()
    architecture()
    flow_start()
    flow_answer()
    security()
    er()
    print("SVGs written to", OUT)
