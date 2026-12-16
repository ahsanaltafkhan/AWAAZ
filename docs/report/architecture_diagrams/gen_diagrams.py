"""Generates the editable Draw.io diagrams for the report.

Run:  python gen_diagrams.py   (then export.ps1 renders PNG + SVG with draw.io desktop)
Each diagram is a list of nodes and edges; keep it in step with the implemented system.
"""
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).parent

# Palette follows docs/design/DESIGN_SYSTEM.md
S = {
    'client':  'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#111111;fontColor=#111111;',
    'core':    'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#111111;strokeColor=#111111;fontColor=#FFFFFF;',
    'ai':      'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#FF9500;strokeColor=#B86E00;fontColor=#111111;',
    'worker':  'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#FFE7C2;strokeColor=#B86E00;fontColor=#111111;',
    'infra':   'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#F2F3F5;strokeColor=#8A8F98;fontColor=#111111;',
    'db':      'shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;size=10;fillColor=#F2F3F5;strokeColor=#8A8F98;fontColor=#111111;',
    'topic':   'shape=process;whiteSpace=wrap;html=1;size=0.08;fillColor=#FFFFFF;strokeColor=#111111;fontColor=#111111;',
    'group':   'rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor=none;dashed=1;strokeColor=#8A8F98;verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;fontColor=#4B4F57;',
    'note':    'shape=note;whiteSpace=wrap;html=1;size=12;fillColor=#FFFFFF;strokeColor=#BFBFBF;fontColor=#4B4F57;align=left;spacingLeft=6;',
    'entity':  'swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=26;fillColor=#111111;fontColor=#FFFFFF;strokeColor=#111111;rounded=1;arcSize=8;html=1;',
    'field':   'text;strokeColor=none;fillColor=#FFFFFF;align=left;verticalAlign=middle;spacingLeft=6;html=1;fontColor=#111111;fontSize=11;',
    'actor':   'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;',
    'lifeline':'rounded=1;whiteSpace=wrap;html=1;fillColor=#111111;fontColor=#FFFFFF;strokeColor=#111111;fontSize=11;',
    'line':    'endArrow=none;dashed=1;html=1;strokeColor=#8A8F98;',
    'text':    'text;html=1;align=left;verticalAlign=middle;fontColor=#4B4F57;fontSize=11;',
}
E = {
    'solid': 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#111111;fontSize=10;labelBackgroundColor=#FFFFFF;',
    'curve': 'html=1;endArrow=block;endFill=1;strokeColor=#111111;fontSize=10;labelBackgroundColor=#FFFFFF;',
    'event': 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#B86E00;dashed=1;fontSize=10;fontColor=#B86E00;labelBackgroundColor=#FFFFFF;',
    'msg':   'html=1;endArrow=block;endFill=1;strokeColor=#111111;fontSize=10;labelBackgroundColor=#FFFFFF;align=center;verticalAlign=bottom;',
    'ret':   'html=1;endArrow=open;dashed=1;strokeColor=#4B4F57;fontSize=10;labelBackgroundColor=#FFFFFF;verticalAlign=bottom;',
    'evmsg': 'html=1;endArrow=block;endFill=1;dashed=1;strokeColor=#B86E00;fontColor=#B86E00;fontSize=10;labelBackgroundColor=#FFFFFF;verticalAlign=bottom;',
}


class Diagram:
    def __init__(self, name):
        self.name, self.cells, self.n = name, [], 0

    def _id(self):
        self.n += 1
        return f'c{self.n}'

    def node(self, label, x, y, w=160, h=56, style='client', parent='1', nid=None):
        nid = nid or self._id()
        self.cells.append(
            f'<mxCell id="{nid}" value="{escape(label, {chr(34): "&quot;"})}" style="{S.get(style, style)}" vertex="1" parent="{parent}">'
            f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')
        return nid

    def edge(self, src, tgt, label='', style='solid'):
        self.cells.append(
            f'<mxCell id="{self._id()}" value="{escape(label, {chr(34): "&quot;"})}" style="{E.get(style, style)}" edge="1" parent="1" source="{src}" target="{tgt}">'
            f'<mxGeometry relative="1" as="geometry"/></mxCell>')

    def line(self, x1, y1, x2, y2, label='', style='msg'):
        self.cells.append(
            f'<mxCell id="{self._id()}" value="{escape(label, {chr(34): "&quot;"})}" style="{E.get(style, S.get(style, style))}" edge="1" parent="1">'
            f'<mxGeometry relative="1" as="geometry"><mxPoint x="{x1}" y="{y1}" as="sourcePoint"/>'
            f'<mxPoint x="{x2}" y="{y2}" as="targetPoint"/></mxGeometry></mxCell>')

    def entity(self, title, fields, x, y, w=210):
        h = 30 + 20 * len(fields)
        eid = self.node(f'<b>{title}</b>', x, y, w, h, 'entity')
        for i, f in enumerate(fields):
            self.node(f, 0, 26 + 20 * i, w, 20, 'field', parent=eid)
        return eid

    def save(self):
        xml = ('<mxfile host="Awaaz gen_diagrams.py"><diagram name="' + self.name + '" id="' + self.name + '">'
               '<mxGraphModel grid="1" gridSize="10" page="0" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
               + ''.join(self.cells) + '</root></mxGraphModel></diagram></mxfile>')
        (OUT / f'{self.name}.drawio').write_text(xml, encoding='utf-8')
        print('wrote', self.name)


# 1. Component architecture ----------------------------------------------------
def component():
    g = Diagram('component_architecture')
    g.node('Clients', 20, 20, 230, 330, 'group')
    owner = g.node('<b>Owner web app</b><br>Next.js · voice-first<br>native script', 40, 60, 190, 70)
    cust = g.node('<b>Customer portal</b><br>Next.js', 40, 170, 190, 56)
    g.node('<i>Future: Flutter app</i><br>same REST + Socket.IO', 40, 260, 190, 56, 'note')
    g.node('Node.js modular monolith (Express 5, TypeScript)', 300, 20, 440, 470, 'group')
    api = g.node('<b>REST API</b> /api/v1 — auth · tenancy · validation · business modules · reports', 320, 60, 400, 64, 'core')
    sock = g.node('<b>Socket.IO</b> — tenant-scoped rooms (owner status, customer notifications)', 320, 150, 400, 50, 'core')
    wg = g.node('Workers (same codebase, separate processes)', 320, 230, 400, 240, 'group')
    g.node('executor-worker', 340, 270, 170, 40, 'worker')
    g.node('notification-worker', 340, 320, 170, 40, 'worker')
    g.node('audit-worker', 340, 370, 170, 40, 'worker')
    g.node('cache-invalidator', 530, 270, 170, 40, 'worker')
    pw = g.node('pipeline-worker', 530, 410, 170, 40, 'worker')
    mongo = g.node('<b>MongoDB</b><br>shared DB, tenantId key', 820, 20, 210, 80, 'db')
    redis = g.node('<b>Redis</b><br>dashboard cache · rate limits', 820, 130, 210, 80, 'db')
    kafka = g.node('<b>Apache Kafka</b> (KRaft)<br>5 topics incl. DLQ', 820, 250, 210, 80, 'infra')
    ai = g.node('<b>AI service</b> (Python FastAPI)<br>STT → translate → interpret<br>mode: real | mock', 820, 380, 210, 100, 'ai')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    g.edge(owner, api, 'HTTPS JSON / audio', E['solid'] + X(1, 0.3, 0, 0.4))
    g.edge(owner, sock, 'WebSocket', E['solid'] + X(1, 0.8, 0, 0.5))
    g.edge(cust, api, 'HTTPS JSON', E['solid'] + X(1, 0.5, 0, 0.8))
    g.edge(api, mongo, 'Mongoose + tenant plugin', E['solid'] + X(1, 0.2, 0, 0.5))
    g.edge(api, redis, 'cache-aside', E['solid'] + X(1, 0.6, 0, 0.5))
    g.edge(api, kafka, 'produce', E['solid'] + X(1, 0.9, 0, 0.25))
    g.edge(kafka, wg, 'consume (5 consumer groups)', E['event'] + X(0, 0.75, 1, 0.3))
    g.edge(pw, ai, 'HTTP /pipeline', E['solid'] + X(1, 0.5, 0, 0.6))
    g.save()


# 2. Frontend / backend structure ----------------------------------------------
def frontend_backend():
    g = Diagram('frontend_backend')
    g.node('apps/web (Next.js App Router)', 20, 20, 360, 420, 'group')
    y = 60
    for t in ['<b>Owner routes</b> /owner: home (mic, status, history, today), confirm sheet, records',
              '<b>Customer routes</b> /portal: invoices, payments, reminders, notifications',
              '<b>Auth routes</b> /login, /onboarding (language in own script, spoken name)',
              '<b>Design system</b> tokens · Card · StatTile · MicButton · ConfirmationSheet',
              '<b>Data layer</b> TanStack Query + typed API client + Socket.IO client',
              '<b>i18n</b> ur · pa(Shahmukhi) · ps · bal · sd · skr labels, RTL']:
        g.node(t, 40, y, 320, 54, 'client'); y += 62
    g.node('apps/api (Express 5)', 440, 20, 560, 420, 'group')
    g.node('<b>platform</b><br>config · logger(pino, requestId, phone mask) · errors · kafka · redis · socket · health · metrics', 460, 60, 520, 60, 'infra')
    g.node('<b>auth</b><br>OTP · JWT · RBAC', 460, 135, 160, 60, 'core')
    g.node('<b>tenancy</b><br>AsyncLocalStorage<br>Mongoose plugin', 640, 135, 160, 60, 'core')
    g.node('<b>actions</b><br>catalogue · Ajv · resolve · execute', 820, 135, 160, 60, 'core')
    mods = ['businesses', 'customers', 'suppliers', 'products', 'inventory', 'invoices', 'payments', 'purchases', 'expenses', 'reminders', 'reports', 'voice', 'notifications', 'audit', 'portal']
    for i, m in enumerate(mods):
        g.node(m, 460 + (i % 5) * 104, 215 + (i // 5) * 52, 96, 40, 'client')
    g.node('Each module: model.ts · service.ts · routes.ts · schema (zod)', 460, 380, 520, 40, 'note')
    g.save()


# 3. Voice pipeline (stages) ---------------------------------------------------
def voice_pipeline():
    g = Diagram('voice_pipeline')
    a = g.node('<b>Audio</b><br>webm/ogg ≤ 2 MB, ≤ 30 s', 20, 60, 150, 60, 'client')
    s1 = g.node('<b>a. Speech-to-text</b><br>owner language<br>+ confidence', 210, 60, 160, 60, 'ai')
    s2 = g.node('<b>b. Translate</b><br>→ English', 410, 60, 150, 60, 'ai')
    s3 = g.node('<b>c. Interpret</b><br>English → actions[] JSON', 600, 60, 180, 60, 'ai')
    s4 = g.node('<b>d. Validate</b><br>Ajv strict schema<br>(Node, catalogue)', 820, 60, 170, 60, 'core')
    r = g.node('<b>Resolve</b><br>names → ids<br>missing / ambiguous', 1030, 60, 160, 60, 'core')
    pend = g.node('<b>Pending actions</b><br>expire in 5 min<br>Confirm / Cancel', 1230, 60, 170, 60, 'core')
    for x, y in [(a, s1), (s1, s2), (s2, s3), (s3, s4), (s4, r), (r, pend)]:
        g.edge(x, y)
    low = g.node('low confidence → "please repeat"', 210, 170, 170, 44, 'note')
    uns = g.node('unknown action / unsupported →<br>"I cannot do this yet" + logged', 820, 170, 180, 54, 'note')
    clar = g.node('missing field → ask<br>2+ matches → choose or add', 1030, 170, 170, 54, 'note')
    q = g.node('read-only question → answered<br>from MongoDB (no confirm)', 1230, 170, 170, 54, 'note')
    g.edge(s1, low, '', 'event'); g.edge(s4, uns, '', 'event'); g.edge(r, clar, '', 'event'); g.edge(pend, q, '', 'event')
    g.node('Mock mode: text injected at stage b/c by the test endpoint; deterministic rule-based interpreter — no GPU or internet', 210, 270, 790, 36, 'note')
    g.save()


# 4. Voice command sequence ----------------------------------------------------
def voice_sequence():
    g = Diagram('voice_sequence')
    parts = ['Owner (browser)', 'API', 'Kafka', 'pipeline-worker', 'AI service', 'MongoDB', 'executor-worker', 'notification-worker', 'Customer (browser)']
    xs = [60 + i * 150 for i in range(len(parts))]
    top, bottom = 20, 900
    for name, x in zip(parts, xs):
        g.node(name, x - 65, top, 130, 40, 'lifeline')
        g.line(x, top + 40, x, bottom, '', 'line')
    X = dict(zip(parts, xs))
    steps = [
        ('Owner (browser)', 'API', 'POST /voice/commands (audio, JWT)', 'msg'),
        ('API', 'MongoDB', 'voiceCommands{received}', 'msg'),
        ('API', 'Kafka', 'voice.command.received (key=tenantId)', 'evmsg'),
        ('API', 'Owner (browser)', '202 Accepted · socket: understanding', 'ret'),
        ('Kafka', 'pipeline-worker', 'consume (group awaaz-pipeline)', 'evmsg'),
        ('pipeline-worker', 'AI service', 'POST /pipeline', 'msg'),
        ('AI service', 'pipeline-worker', 'transcript, English, actions[]', 'ret'),
        ('pipeline-worker', 'MongoDB', 'validate + resolve; pendingActions; delete audio', 'msg'),
        ('pipeline-worker', 'Kafka', 'command.interpreted', 'evmsg'),
        ('pipeline-worker', 'Owner (browser)', 'socket: ready_to_confirm', 'ret'),
        ('Owner (browser)', 'API', 'POST /voice/pending/:id/confirm', 'msg'),
        ('API', 'Kafka', 'command.confirmed', 'evmsg'),
        ('Kafka', 'executor-worker', 'consume (group awaaz-executor)', 'evmsg'),
        ('executor-worker', 'MongoDB', 're-validate, execute in transaction', 'msg'),
        ('executor-worker', 'Kafka', 'domain.events: invoice.created', 'evmsg'),
        ('executor-worker', 'Owner (browser)', 'socket: done', 'ret'),
        ('Kafka', 'notification-worker', 'consume (group awaaz-notify)', 'evmsg'),
        ('notification-worker', 'Customer (browser)', 'socket: notification.new', 'ret'),
    ]
    y = 90
    for a, b, label, st in steps:
        g.line(X[a], y, X[b], y, label, st)
        y += 44
    g.save()


# 5. Kafka event flow ----------------------------------------------------------
def kafka_flow():
    g = Diagram('kafka_event_flow')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    api = g.node('<b>API</b>', 20, 170, 120, 100, 'core')
    tg = g.node('Topics (key = tenantId)', 200, 10, 260, 400, 'group')
    t1 = g.node('voice.command.received', 225, 50, 210, 44, 'topic')
    t2 = g.node('command.interpreted', 225, 130, 210, 44, 'topic')
    t3 = g.node('command.confirmed', 225, 210, 210, 44, 'topic')
    t4 = g.node('domain.events<br><font style="font-size:10px">invoice.created · payment.recorded ·<br>stock.changed · reminder.sent · …</font>', 225, 290, 210, 70, 'topic')
    wg = g.node('Consumer groups', 540, 10, 240, 400, 'group')
    pw = g.node('pipeline-worker<br><i>awaaz-pipeline</i>', 565, 44, 190, 56, 'worker')
    ex = g.node('executor-worker<br><i>awaaz-executor</i>', 565, 204, 190, 56, 'worker')
    nw = g.node('notification-worker<br><i>awaaz-notify</i>', 565, 284, 190, 50, 'worker')
    cw = g.node('cache-invalidator<br><i>awaaz-cache</i>', 565, 345, 190, 50, 'worker')
    aw = g.node('audit-worker <i>awaaz-audit</i><br>consumes every topic → auditLogs', 225, 450, 210, 56, 'worker')
    dlq = g.node('awaaz.dlq', 860, 180, 180, 44, 'topic')
    g.edge(api, t1, 'produce', E['solid'] + X(1, 0.15, 0, 0.5))
    g.edge(api, t3, 'produce', E['solid'] + X(1, 0.6, 0, 0.5))
    g.edge(api, t4, 'REST changes', E['solid'] + X(1, 0.9, 0, 0.5))
    g.edge(t1, pw, 'consume', E['event'] + X(1, 0.5, 0, 0.5))
    g.edge(pw, t2, 'produce', E['solid'] + X(0.5, 1, 1, 0.5))
    g.edge(t3, ex, 'consume', E['event'] + X(1, 0.5, 0, 0.5))
    g.edge(ex, t4, 'produce', E['solid'] + X(0, 0.85, 1, 0.15))
    g.edge(t4, nw, '', E['event'] + X(1, 0.65, 0, 0.5))
    g.edge(t4, cw, '', E['event'] + X(1, 0.95, 0, 0.5))
    g.edge(tg, aw, 'all topics', E['event'] + X(0.5, 1, 0.5, 0))
    g.edge(wg, dlq, 'failed after 3 retries', E['event'] + X(1, 0.45, 0, 0.5))
    g.node('<b>Envelope</b> {eventId, type, tenantId, requestId,<br>occurredAt, version, payload}<br>'
           '<b>Key</b> = tenantId (ordering per business)<br>'
           '<b>Idempotency</b> processedEvents<br>unique(consumerGroup, eventId)', 820, 270, 260, 110, 'note')
    g.save()


# 6. Data model ----------------------------------------------------------------
def data_model():
    g = Diagram('data_model')
    ents = {
        'businesses': (['_id (= tenantId)', 'name, nameAudioTranscript', 'language', 'ownerUserId', 'invoiceSeq'], 20, 20),
        'users': (['_id', 'phone (unique)', 'role: owner | customer', 'tenantId (owners)'], 20, 170),
        'otpRecords': (['phone', 'codeHash', 'attempts', 'expiresAt (TTL)'], 20, 310),
        'refreshTokens': (['userId', 'tokenHash', 'expiresAt (TTL)', 'revokedAt'], 20, 440),
        'customers': (['tenantId', 'name, nameNormalized', 'phone', 'balanceDue'], 270, 20),
        'products': (['tenantId', 'name, nameNormalized', 'unit, price', 'stockQty'], 270, 200),
        'inventoryTransactions': (['tenantId', 'productId', 'type add|reduce|adjust', 'qty, reason, refId'], 270, 370),
        'invoices': (['tenantId', 'invoiceNumber (unique/tenant)', 'customerId, customerPhone', 'items[]{productId,name,qty,unitPrice}', 'subtotal, discount, total', 'paid, balance', 'status unpaid|partly_paid|paid', 'date'], 520, 20),
        'payments': (['tenantId', 'invoiceId, customerId', 'amount, method', 'receivedAt'], 520, 250),
        'reminders': (['tenantId', 'customerId', 'invoiceId?', 'message, sentAt'], 520, 400),
        'suppliers': (['tenantId', 'name', 'phone'], 770, 20),
        'purchases': (['tenantId', 'supplierId', 'items[]', 'total, date'], 770, 150),
        'expenses': (['tenantId', 'category', 'amount, note, date'], 1020, 430),
        'voiceCommands': (['tenantId', 'status', 'language', 'transcript, english', 'confidence, audioDeletedAt'], 770, 290),
        'pendingActions': (['tenantId', 'voiceCommandId', 'action (validated JSON)', 'state, expiresAt (TTL)'], 770, 470),
        'notifications': (['tenantId', 'recipientPhone', 'type, title, body', 'readAt'], 1020, 20),
        'auditLogs': (['tenantId', 'eventId, type', 'actor, requestId', 'at'], 1020, 160),
        'processedEvents': (['consumerGroup', 'eventId (unique pair)', 'processedAt (TTL)'], 1020, 290),
    }
    ids = {k: g.entity(k, f, x, y) for k, (f, x, y) in ents.items()}
    for a, b in [('businesses', 'users'), ('businesses', 'customers'), ('customers', 'invoices'), ('invoices', 'payments'),
                 ('products', 'inventoryTransactions'), ('suppliers', 'purchases'), ('voiceCommands', 'pendingActions'),
                 ]:
        g.edge(ids[a], ids[b], '1 : n', 'solid')
    g.edge(ids['customers'], ids['reminders'], '1 : n', E['solid'] + 'exitX=1;exitY=0.85;entryX=0;entryY=0.3;')
    g.save()


# 7. Multi-tenant auth ---------------------------------------------------------
def multitenant():
    g = Diagram('multitenant_auth')
    steps = [
        ('<b>1. OTP login</b><br>phone → 6-digit code (hashed, 5 min, 5 tries, rate-limited)', 'client'),
        ('<b>2. Token issued</b><br>JWT access {sub, role, tid} 15 min + rotating refresh', 'core'),
        ('<b>3. authenticate</b><br>verify signature, alg, iss, aud, exp', 'core'),
        ('<b>4. tenantContext</b><br>AsyncLocalStorage ← token.tid only<br>(client tenantId ignored)', 'core'),
        ('<b>5. Mongoose tenant plugin</b><br>adds {tenantId} to every query/save<br>no context → throw (fail closed)', 'core'),
        ('<b>6. MongoDB</b><br>compound indexes {tenantId, …}<br>unique per tenant', 'db'),
    ]
    prev = None
    for i, (t, st) in enumerate(steps):
        n = g.node(t, 20 + i * 200, 60, 180, 90, st)
        if prev:
            g.edge(prev, n)
        prev = n
    g.node('<b>Kafka</b>: key = tenantId; workers run runWithTenant(event.tenantId)', 220, 200, 380, 44, 'note')
    g.node('<b>Socket.IO</b>: server joins tenant:{tid}:owner / customer:{phoneHash} from the token; no client join', 620, 200, 400, 44, 'note')
    g.node('<b>Customer portal</b>: explicit customerScope helper reads only records whose customerPhone = token phone', 220, 260, 800, 40, 'note')
    g.save()


# 8. Deployment ----------------------------------------------------------------
def deployment():
    g = Diagram('deployment')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    br = g.node('Browser<br>(owner / customer)', 20, 130, 130, 60, 'client')
    g.node('Windows 11 host · Docker Desktop (Docker VMM engine, disk image on D:)', 190, 20, 860, 470, 'group')
    g.node('docker compose project "awaaz" · bridge network', 210, 60, 820, 410, 'group')
    web = g.node('<b>web</b><br>Next.js :3000', 240, 130, 150, 60, 'client')
    api = g.node('<b>api</b><br>Node 22 :4000', 440, 130, 150, 60, 'core')
    wk = g.node('<b>workers</b><br>Node 22 · 5 consumer groups', 840, 240, 190, 60, 'worker')
    ai = g.node('<b>ai</b><br>FastAPI :8000', 860, 130, 150, 60, 'ai')
    mg = g.node('<b>mongo</b> 8.0<br>rs0 · volume mongo-data', 260, 330, 170, 70, 'db')
    rd = g.node('<b>redis</b> 7.4', 460, 330, 140, 70, 'db')
    kf = g.node('<b>kafka</b> 3.9.1 KRaft<br>volume kafka-data', 640, 330, 190, 70, 'infra')
    g.edge(br, web, 'localhost:3000', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(web, api, 'REST / WS', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(api, mg, '', E['solid'] + X(0.25, 1, 0.5, 0))
    g.edge(api, rd, '', E['solid'] + X(0.6, 1, 0.5, 0))
    g.edge(api, kf, 'produce', E['solid'] + X(1, 0.5, 0.3, 0))
    g.edge(wk, kf, 'consume', E['event'] + X(0.4, 1, 1, 0.5))
    g.edge(wk, ai, 'HTTP', E['solid'] + X(0.5, 0, 0.5, 1))
    g.node('Workers also read/write MongoDB and Redis (same codebase as api) · ports bound to 127.0.0.1 · secrets from .env · healthchecks on every service', 240, 420, 770, 36, 'note')
    g.save()


if __name__ == '__main__':
    for f in (component, frontend_backend, voice_pipeline, voice_sequence, kafka_flow, data_model, multitenant, deployment):
        f()
