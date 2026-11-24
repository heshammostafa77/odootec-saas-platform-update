#!/usr/bin/env python3
"""OCI versus DigitalOcean monthly cost for one cluster, N projects + N SaaS + N demos.

Sizing uses the HMLAB Kubernetes requests (docs/cloud/oci-estimate-2026-11.md, section 1),
the same method as docs/digitalocean-estimates/. Prices are list prices in USD:
OCI from Oracle's price list API (lastUpdated 2026-11-02), DigitalOcean from its pages
(2026-11-17, as in the DigitalOcean estimates).

    python3 scripts/cost/cloud_estimate.py            # print the tables
    python3 scripts/cost/cloud_estimate.py --pdf OUT  # also write the PDF (needs reportlab)
"""
import argparse
import math

SIZES = (5, 10, 20, 30, 40, 50)
UNITS = ("project", "saas", "demo")
LABEL = {"project": "Portal project", "saas": "SaaS client", "demo": "Demo instance"}
TITLE = {"project": "portal project", "saas": "SaaS client", "demo": "demo instance"}

# Requested CPU, memory (GiB) and volumes per unit; HMLAB requests, 2026-11-24.
SHARED = {"cpu": 2.40 + 0.35, "mem": 7.0 + 0.8}  # platform + demos portal/engine
UNIT = {
    #           cpu    mem    prod vols  other vols  DO GiB
    "project": (2.05, 4.25, 2, 2, 8),
    "saas": (1.30, 2.625, 2, 0, 4),
    "demo": (0.80, 1.625, 0, 1, 2),
}
SHARED_VOLS = {"balanced": 6, "lower": 3}  # platform DB x2, Store DB x2, demos DBs x2; SFTP, monitoring, portal
SHARED_DO_GIB = 75 + 4


def requests(n):
    cpu = SHARED["cpu"] + n * sum(UNIT[u][0] for u in UNITS)
    mem = SHARED["mem"] + n * sum(UNIT[u][1] for u in UNITS)
    return cpu, mem


def backups(n):
    """GiB in the main bucket and the off-site copy (DigitalOcean estimate model plus demos)."""
    return 30 + 30 * n + 3 * n, 30 + 20 * n + 2 * n


def allocate(n, node_bill, own, total):
    """Node bill by average CPU/memory share, plus own volumes; shared costs pro rata."""
    cpu, mem = requests(n)
    direct = {u: node_bill * 0.5 * (UNIT[u][0] / cpu + UNIT[u][1] / mem) + own[u] for u in UNITS}
    factor = total / sum(direct[u] * n for u in UNITS)
    return {u: direct[u] * factor for u in UNITS}


# ---------------------------------------------------------------- OCI
H = 744
E6_OCPU, E6_GB = 0.03, 0.002
A1_OCPU, A1_GB, A1_FREE = 0.01, 0.0015, 3000 * 0.01 + 18000 * 0.0015
BV, VPU = 0.0255, 0.0017
BALANCED = BV + 10 * VPU
OBJ, IA = 0.0255, 0.01
OKE_ENHANCED = 0.10 * H
OCI_NODE = (4,)  # OCPU per node (8 vCPU)


def oci(n, arch="x86"):
    cpu, mem = requests(n)
    vcpu = OCI_NODE[0] * 2
    nodes = max(3, math.ceil(cpu / (vcpu * 0.95)))
    # Flex shapes take any memory size: the smallest even GB that holds the requests.
    gb = max(16, 2 * math.ceil(mem / (nodes * 0.85) / 2))
    if arch == "x86":
        node_bill = nodes * (OCI_NODE[0] * E6_OCPU + gb * E6_GB) * H
        model = f"{nodes} x VM.Standard.E6.Flex, 4 OCPU (8 vCPU) / {gb} GB"
    else:
        node_bill = max(0.0, nodes * (8 * A1_OCPU + gb * A1_GB) * H - A1_FREE)
        model = f"{nodes} x VM.Standard.A1.Flex, 8 OCPU / {gb} GB"
    bal = SHARED_VOLS["balanced"] + n * sum(UNIT[u][2] for u in UNITS)
    low = SHARED_VOLS["lower"] + n * sum(UNIT[u][3] for u in UNITS)
    main, copy = backups(n)
    lines = [
        ("Worker nodes", model, node_bill),
        ("OKE Enhanced control plane", "$0.10 per cluster-hour", OKE_ENHANCED),
        ("Database volumes, Balanced", f"{bal} x 50 GB minimum x $0.0425", bal * 50 * BALANCED),
        ("Staging and demo volumes, Lower Cost", f"{low} x 50 GB x $0.0255", low * 50 * BV),
        ("Node boot volumes", f"{nodes} x 50 GB x $0.0425", nodes * 50 * BALANCED),
        ("Always Free block storage", "-200 GB x $0.0255", -200 * BV),
        ("Object Storage, backups (Jeddah)", f"{main} GB Standard, first 10 GB free", (main - 10) * OBJ),
        ("Object Storage, copy (Riyadh)", f"{copy} GB Infrequent Access", copy * IA),
        ("Container Registry (OCIR)", "50 GB images at Object Storage rate", 50 * OBJ),
        ("Load balancing", "2 Network Load Balancers", 0.0),
        ("Outbound transfer", "inside the free 10 TB", 0.0),
    ]
    total = sum(x[2] for x in lines)
    own = {u: UNIT[u][2] * 50 * BALANCED + UNIT[u][3] * 50 * BV for u in UNITS}
    return {"nodes": nodes, "model": model, "lines": lines, "total": total,
            "unit": allocate(n, node_bill, own, total), "cpu": cpu, "mem": mem,
            "util": (cpu / (nodes * vcpu * 0.95), mem / (nodes * gb * 0.85)), "gb": gb}


# ---------------------------------------------------------------- DigitalOcean
DO_NODE_PRICE, DO_USABLE_GIB = 96.0, 12.8  # s-8vcpu-16gb; 80 % of 16 GB usable, as in the DO estimates


def spaces(gib):
    return 5 + max(0, gib - 250) * 0.02


def do(n):
    cpu, mem = requests(n)
    nodes = max(3, math.ceil(mem / DO_USABLE_GIB), math.ceil(cpu / 8))
    gib = SHARED_DO_GIB + n * sum(UNIT[u][4] for u in UNITS)
    vols = 9 + n * sum(UNIT[u][2] + UNIT[u][3] for u in UNITS)
    main, copy = backups(n)
    node_bill = nodes * DO_NODE_PRICE
    model = f"{nodes} x s-8vcpu-16gb (8 vCPU / 16 GB)"
    lines = [
        ("Worker nodes", f"{model} at $96", node_bill),
        ("DOKS HA control plane", "fixed", 40.0),
        ("Container Registry Professional", "fixed", 20.0),
        ("Block Storage volumes", f"{gib} GiB in {vols} volumes x $0.10", gib * 0.10),
        ("Load balancer", "one regional load balancer", 12.0),
        ("Spaces, main region", f"{main} GiB: $5 covers 250 GiB, then $0.02", spaces(main)),
        ("Spaces, second region", f"{copy} GiB: $5 covers 250 GiB, then $0.02", spaces(copy)),
        ("Outbound transfer", "inside the free allowance", 0.0),
    ]
    total = sum(x[2] for x in lines)
    own = {u: UNIT[u][4] * 0.10 for u in UNITS}
    return {"nodes": nodes, "model": model, "lines": lines, "total": total,
            "unit": allocate(n, node_bill, own, total), "cpu": cpu, "mem": mem,
            "util": (cpu / (nodes * 8), mem / (nodes * DO_USABLE_GIB)), "vols": vols}


def money(x):
    return f"-${-x:,.2f}" if x < 0 else f"${x:,.2f}"


def print_tables():
    for n in SIZES:
        o, d, a = oci(n), do(n), oci(n, "a1")
        print(f"{n}+{n}+{n}: OCI {money(o['total'])} [{o['model']}] | DO {money(d['total'])} "
              f"[{d['model']}] | OCI A1 {money(a['total'])}")
        for u in UNITS:
            print(f"   {LABEL[u]:15} OCI {money(o['unit'][u]):>9}  DO {money(d['unit'][u]):>9}  A1 {money(a['unit'][u]):>9}")


def write_pdf(path):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate,
                                    Spacer, Table, TableStyle)

    ss = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=ss["BodyText"], fontSize=9, leading=12)
    small = ParagraphStyle("small", parent=body, fontSize=8, leading=10, textColor=colors.HexColor("#444444"))
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=16, leading=20, alignment=0, spaceAfter=4)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=12, leading=15, spaceBefore=8, spaceAfter=4)
    cell = ParagraphStyle("cell", parent=body, fontSize=8, leading=10)
    OCI_C, DO_C = colors.HexColor("#C74634"), colors.HexColor("#0069FF")

    def table(rows, widths, head_color=colors.HexColor("#333333"), bold_last=False, right_from=1):
        data = [rows[0]] + [[Paragraph(c, cell) if isinstance(c, str) and len(c) > 28 else c for c in r] for r in rows[1:]]
        t = Table(data, colWidths=widths, repeatRows=1)
        st = [
            ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8),
            ("FONT", (0, 1), (-1, -1), "Helvetica", 8),
            ("BACKGROUND", (0, 0), (-1, 0), head_color),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("ALIGN", (right_from, 0), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F3F3F3")]),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB")),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]
        if bold_last:
            st.append(("FONT", (0, -1), (-1, -1), "Helvetica-Bold", 8))
        t.setStyle(TableStyle(st))
        return t

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(colors.HexColor("#666666"))
        canvas.drawString(15 * mm, 10 * mm, "OdooTec - OCI and DigitalOcean cost comparison, one cluster, November 2026")
        canvas.drawRightString(195 * mm, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    R = {n: (oci(n), do(n), oci(n, "a1")) for n in SIZES}
    s = []
    s.append(Paragraph("Oracle OCI and DigitalOcean: cost per project, SaaS client and demo", h1))
    s.append(Paragraph(
        "One Kubernetes cluster carrying <b>N portal projects + N SaaS clients + N demo instances</b>, "
        "for N = 5, 10, 20, 30, 40 and 50. List prices in USD before VAT (mo = per month, yr = per year, "
        "DO = DigitalOcean): OCI from Oracle's price list API (updated 2026-11-02), DigitalOcean from its "
        "pages on 2026-11-17. Both are sized on the Kubernetes requests of the HMLAB configuration, measured on 2026-11-24.", body))
    s.append(Spacer(1, 4))

    s.append(Paragraph("1. Selected model and monthly total", h2))
    rows = [["Size", "Oracle OCI model", "OCI / month", "DigitalOcean model", "DO / month", "OCI vs DO"]]
    for n in SIZES:
        o, d, _ = R[n]
        rows.append([f"{n} + {n} + {n}", o["model"] + " + OKE Enhanced", money(o["total"]),
                     d["model"] + " + DOKS HA", money(d["total"]), f"{(o['total'] / d['total'] - 1) * 100:+.0f} %"])
    t = table(rows, [20 * mm, 58 * mm, 22 * mm, 46 * mm, 22 * mm, 16 * mm], right_from=2)
    t.setStyle(TableStyle([("ALIGN", (3, 0), (3, -1), "LEFT")]))
    s.append(t)
    s.append(Spacer(1, 3))
    s.append(Paragraph(
        "OCI: VM.Standard.E6.Flex (x86, E5.Flex is the same price), one OKE Enhanced cluster in Jeddah "
        "(me-jeddah-1) with backups copied to Riyadh (me-riyadh-1), so data stays in Saudi Arabia. "
        "DigitalOcean: s-8vcpu-16gb droplets on DOKS with the HA control plane; it has no Gulf region "
        "(region not yet chosen in the DigitalOcean plan). The DigitalOcean column adds the demos to the "
        "repository's DigitalOcean estimates, which priced projects and SaaS only (10 + 10: $679.10; "
        "50 + 50: $2,878.70).", small))

    for u in UNITS:
        if u == "demo":
            s.append(PageBreak())
        s.append(Paragraph(f"{2 + UNITS.index(u)}. Cost per {TITLE[u]}", h2))
        rows = [["Size", "OCI x86 / mo", "OCI x86 / yr", "OCI A1 / mo", "OCI A1 / yr", "DO / mo", "DO / yr"]]
        for n in SIZES:
            o, d, a = R[n]
            rows.append([f"{n} + {n} + {n}", money(o["unit"][u]), money(o["unit"][u] * 12),
                         money(a["unit"][u]), money(a["unit"][u] * 12),
                         money(d["unit"][u]), money(d["unit"][u] * 12)])
        t = table(rows, [22 * mm] + [26 * mm] * 6)
        t.setStyle(TableStyle([("BACKGROUND", (3, 1), (4, -1), colors.HexColor("#FBEDEA"))]))
        s.append(t)

    s.append(Paragraph(
        "<b>What a unit is.</b> Portal project: Production Odoo with a PostgreSQL primary and standby, two "
        "Staging copies and branch build checks (2.05 CPU / 4.25 GiB requested). SaaS client: Production "
        "with PostgreSQL HA (1.30 CPU / 2.625 GiB). Demo instance: Odoo with one PostgreSQL, no standby "
        "(0.80 CPU / 1.625 GiB). Shared costs (platform, control plane, registry, backups, load balancer) "
        "are spread over the units in proportion to their own cost, so N projects + N SaaS + N demos add "
        "up exactly to the monthly total. OCI ARM A1 (shaded) uses VM.Standard.A1.Flex nodes with the "
        "A1 free allowance; it needs arm64 builds of OdooTec's images first (section 8).", small))

    s.append(Paragraph("5. Requested capacity and node fill", h2))
    rows = [["Size", "CPU requested", "Memory requested", "OCI nodes", "OCI CPU / memory fill",
             "DO nodes", "DO CPU / memory fill"]]
    for n in SIZES:
        o, d, _ = R[n]
        rows.append([f"{n} + {n} + {n}", f"{o['cpu']:.2f} vCPU", f"{o['mem']:.1f} GiB", str(o["nodes"]),
                     f"{o['util'][0] * 100:.0f} % / {o['util'][1] * 100:.0f} %", str(d["nodes"]),
                     f"{d['util'][0] * 100:.0f} % / {d['util'][1] * 100:.0f} %"])
    s.append(table(rows, [22 * mm, 24 * mm, 26 * mm, 18 * mm, 32 * mm, 18 * mm, 32 * mm]))
    s.append(Paragraph(
        "OCI usable per node: 95 % of 8 vCPU and 85 % of the memory, which is sized to the requests; CPU sets the node count. DigitalOcean usable per "
        "node: 12.8 GiB of 16 GB, as in its estimates; memory is the limit. Actual HMLAB use is far lower "
        "than requests (7-day peak 2.6 cores and 15 GiB), so right-sizing requests lowers both bills.", small))

    for title, idx, color in (("6. Oracle OCI bill, line by line", 0, OCI_C), ("7. DigitalOcean bill, line by line", 1, DO_C)):
        if idx == 1:
            s.append(PageBreak())
        s.append(Paragraph(title, h2))
        items = [ln[0] for ln in R[10][idx]["lines"]]
        rows = [["Item"] + [f"{n}+{n}+{n}" for n in SIZES]]
        for i, name in enumerate(items):
            rows.append([name] + [money(R[n][idx]["lines"][i][2]) for n in SIZES])
        rows.append(["Total per month"] + [money(R[n][idx]["total"]) for n in SIZES])
        rows.append(["Total per year"] + [money(R[n][idx]["total"] * 12) for n in SIZES])
        t = table(rows, [58 * mm] + [20 * mm] * len(SIZES), head_color=color)
        t.setStyle(TableStyle([("FONT", (0, -2), (-1, -1), "Helvetica-Bold", 8)]))
        s.append(t)

    s.append(Paragraph(
        "OCI volumes: every block volume is at least 50 GB, so each 2 GiB PVC is billed as 50 GB. Production "
        "databases use Balanced (10 VPU, $0.0425 per GB-month); Staging and demos use Lower Cost ($0.0255). "
        "Network Load Balancers are free; outbound transfer is free up to 10 TB a month. "
        "DigitalOcean volumes are 2 GiB at $0.10 per GiB-month.", small))

    s.append(Paragraph("8. Option: OCI on ARM (A1 Flex)", h2))
    rows = [["Size", "Model", "Per month", "Project", "SaaS client", "Demo"]]
    for n in SIZES:
        a = R[n][2]
        rows.append([f"{n} + {n} + {n}", a["model"], money(a["total"]), money(a["unit"]["project"]),
                     money(a["unit"]["saas"]), money(a["unit"]["demo"])])
    s.append(table(rows, [22 * mm, 60 * mm, 24 * mm, 22 * mm, 24 * mm, 22 * mm], head_color=OCI_C, right_from=2))
    s.append(Paragraph(
        "About 30 % below OCI x86, including the A1 free allowance (3,000 OCPU-hours and 18,000 GB-hours a "
        "month, home region only). Not recommended yet: OdooTec's own images are published for linux/amd64 "
        "only and need arm64 builds and multi-arch digests first.", small))

    s.append(Paragraph("9. Assumptions", h2))
    for a in (
        "Pay-as-you-go list prices; OCI uses 744 hours a month. No Universal Credits or reserved discounts, "
        "no Saudi VAT (15 %), no support plan beyond what is included.",
        "Same unit footprints for both clouds, from the HMLAB requests; Production databases with a standby "
        "on another worker; two Staging copies per project; demos without a standby.",
        "Backups: main bucket 30 GiB + 30 GiB per project/SaaS pair + 3 GiB per demo; off-site copy "
        "30 GiB + 20 GiB per pair + 2 GiB per demo (the DigitalOcean estimates' model, plus demos).",
        "Outbound transfer under both free allowances (HMLAB upper bound about 1.7 TB a month).",
        "Not priced on either cloud: CI runners, DNS, Odoo Enterprise licences, VPN or bastion.",
        "Volumes per node at 50 + 50 + 50: about 11 on DigitalOcean (limit 15 per DOKS node) and 13 on OCI (limit 32).",
        "Paper estimate only: no Oracle or DigitalOcean resources were created. Confirm OKE and the shapes "
        "in Jeddah and Riyadh before ordering.",
    ):
        s.append(Paragraph("- " + a, body))

    s.append(Paragraph("10. Sources", h2))
    for src in (
        "Oracle price list API, USD, lastUpdated 2026-11-02: apexapps.oracle.com/pls/apex/cetools/api/v1/products/",
        "Oracle Kubernetes Engine pricing: oracle.com/cloud/cloud-native/kubernetes-engine/pricing",
        "Oracle Flexible Network Load Balancer (no charge): oracle.com/cloud/networking/flexible-network-load-balancer/",
        "Oracle Container Registry (no separate charge): oracle.com/cloud/cloud-native/container-registry/",
        "Oracle Riyadh and Jeddah region release notes: docs.oracle.com/iaas/releasenotes",
        "DigitalOcean estimates, prices of 2026-11-17: docs/digitalocean-estimates/",
        "DigitalOcean volume limits: docs.digitalocean.com/products/volumes/details/limits",
        "Full working and migration notes: docs/cloud/oci-estimate-2026-11.md",
    ):
        s.append(Paragraph("- " + src, small))

    doc = SimpleDocTemplate(path, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm,
                            topMargin=15 * mm, bottomMargin=16 * mm,
                            title="OCI and DigitalOcean cost comparison", author="OdooTec")
    doc.build(s, onFirstPage=footer, onLaterPages=footer)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--pdf")
    args = p.parse_args()
    print_tables()
    if args.pdf:
        write_pdf(args.pdf)
        print("wrote", args.pdf)
