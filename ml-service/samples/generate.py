"""Generate SYNTHETIC credit-report PDFs for tests and demos.

Every person, number, lender account and PAN here is FAKE. Each page carries
a "SAMPLE – FAKE DATA" watermark. The layouts follow the line structure of
CIBIL, CRIF and Experian-style reports so the parsers can be tested without
any real personal data.

Usage:
    python -m samples.generate --out tests/fixtures --as-of 2026-12-01
"""

import argparse
import io
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONT_DIR = Path(__file__).parent / "fonts"
# DejaVu Sans (bundled, permissive licence) has the ₹ glyph; Helvetica does not.
pdfmetrics.registerFont(TTFont("Sans", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("Sans-Bold", str(FONT_DIR / "DejaVuSans-Bold.ttf")))

WATERMARK = "SAMPLE – FAKE DATA"


# ----------------------------------------------------------------------------
# Personas
# ----------------------------------------------------------------------------
@dataclass
class SampleAccount:
    lender: str
    kind: str  # display name, e.g. "Personal Loan"
    status: str  # "open" | "closed"
    opened: date
    sanctioned: float | None = None
    credit_limit: float | None = None
    balance: float = 0
    overdue: float = 0
    emi: float | None = None
    rate: float | None = None
    tenure: int | None = None
    closed: date | None = None
    dpd: dict[str, str] = field(default_factory=dict)  # "YYYY-MM" -> code
    written_off: float | None = None
    settled: float | None = None
    number: str = "000012345678"


@dataclass
class SampleEnquiry:
    on: date
    lender: str
    purpose: str
    amount: float


@dataclass
class Persona:
    key: str
    name: str
    dob: date
    pan: str
    mobile: str
    address: str
    score: str  # "782" or "NH"
    accounts: list[SampleAccount]
    enquiries: list[SampleEnquiry]


def months_back(as_of: date, n: int) -> list[str]:
    y, m = as_of.year, as_of.month
    out = []
    for _ in range(n):
        m -= 1
        if m == 0:
            y, m = y - 1, 12
        out.append(f"{y:04d}-{m:02d}")
    return out  # newest first


def personas(as_of: date) -> dict[str, Persona]:
    recent24 = months_back(as_of, 24)
    clean = dict.fromkeys(recent24, "0")
    late = dict(clean)
    late[recent24[3]] = "030"
    late[recent24[5]] = "060"
    late[recent24[14]] = "030"
    return {
        "prime": Persona(
            key="prime",
            name="ASHA RAO",
            dob=date(1994, 5, 10),
            pan="ABCDE1234F",
            mobile="9999900001",
            address="12 MG ROAD, BRODIPET, GUNTUR, ANDHRA PRADESH 522002",
            score="782",
            accounts=[
                SampleAccount(
                    "SAMPLE BANK ONE",
                    "Credit Card",
                    "open",
                    as_of - timedelta(days=6 * 365),
                    credit_limit=200000,
                    balance=36000,
                    dpd=clean,
                    number="4000123412349876",
                ),
                SampleAccount(
                    "SAMPLE FINANCE LTD",
                    "Personal Loan",
                    "open",
                    as_of - timedelta(days=2 * 365),
                    sanctioned=500000,
                    balance=290000,
                    emi=10747,
                    rate=10.5,
                    tenure=60,
                    dpd=clean,
                    number="PL000045671234",
                ),
                SampleAccount(
                    "SAMPLE HOUSING FINANCE",
                    "Two-Wheeler Loan",
                    "closed",
                    as_of - timedelta(days=4 * 365),
                    sanctioned=90000,
                    balance=0,
                    emi=4200,
                    rate=11.5,
                    tenure=24,
                    closed=as_of - timedelta(days=2 * 365),
                    number="TW000099887766",
                ),
            ],
            enquiries=[SampleEnquiry(as_of - timedelta(days=75), "SAMPLE BANK TWO", "Personal Loan", 300000)],
        ),
        "thin": Persona(
            key="thin",
            name="RAVI KUMAR",
            dob=date(2003, 8, 21),
            pan="FGHIJ5678K",
            mobile="9999900002",
            address="4-11 GANDHI NAGAR, VIJAYAWADA, ANDHRA PRADESH 520003",
            score="NH",
            accounts=[],
            enquiries=[SampleEnquiry(as_of - timedelta(days=40), "SAMPLE SMALL FINANCE BANK", "Credit Card", 0)],
        ),
        "delinquent": Persona(
            key="delinquent",
            name="MEERA IYER",
            dob=date(1988, 11, 2),
            pan="KLMNO9012P",
            mobile="9999900003",
            address="22 LAKE VIEW ROAD, CHENNAI, TAMIL NADU 600034",
            score="612",
            accounts=[
                SampleAccount(
                    "SAMPLE BANK ONE",
                    "Credit Card",
                    "open",
                    as_of - timedelta(days=5 * 365),
                    credit_limit=100000,
                    balance=85000,
                    overdue=6000,
                    dpd=late,
                    number="4000567856781111",
                ),
                SampleAccount(
                    "SAMPLE NBFC",
                    "Personal Loan",
                    "open",
                    as_of - timedelta(days=500),
                    sanctioned=300000,
                    balance=210000,
                    overdue=8500,
                    emi=9700,
                    rate=16,
                    tenure=36,
                    dpd=late,
                    number="PL000011112222",
                ),
                SampleAccount(
                    "SAMPLE CONSUMER FINANCE",
                    "Consumer Loan",
                    "closed",
                    as_of - timedelta(days=3 * 365),
                    sanctioned=40000,
                    balance=0,
                    emi=3600,
                    tenure=12,
                    closed=as_of - timedelta(days=700),
                    settled=12000,
                    number="CD000033334444",
                ),
            ],
            enquiries=[
                SampleEnquiry(as_of - timedelta(days=20), "SAMPLE NBFC TWO", "Personal Loan", 200000),
                SampleEnquiry(as_of - timedelta(days=50), "SAMPLE BANK THREE", "Credit Card", 0),
                SampleEnquiry(as_of - timedelta(days=150), "SAMPLE NBFC THREE", "Personal Loan", 150000),
            ],
        ),
    }


# ----------------------------------------------------------------------------
# Rendering
# ----------------------------------------------------------------------------
def inr(amount: float | None) -> str:
    if amount is None:
        return "-"
    n = int(round(amount))
    s = str(n)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups) + "," + tail
    return f"₹{s}"


def dmy(d: date | None, sep: str = "/") -> str:
    return d.strftime(f"%d{sep}%m{sep}%Y") if d else "-"


_WATERMARK_CACHE: list[ImageReader] = []


def _watermark_image() -> ImageReader:
    """A pale diagonal 'SAMPLE – FAKE DATA' rendered to a transparent PNG."""
    if not _WATERMARK_CACHE:
        w, h = 1240, 1754  # A4 at 150 dpi
        img = Image.new("RGBA", (w, h), (255, 255, 255, 0))
        font = ImageFont.truetype(str(FONT_DIR / "DejaVuSans-Bold.ttf"), 110)
        layer = Image.new("RGBA", (w, h), (255, 255, 255, 0))
        ImageDraw.Draw(layer).text((w / 2, h / 2), WATERMARK, font=font, fill=(200, 200, 200, 110), anchor="mm")
        img.alpha_composite(layer.rotate(35, center=(w / 2, h / 2)))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        buf.seek(0)
        _WATERMARK_CACHE.append(ImageReader(buf))
    return _WATERMARK_CACHE[0]


class Doc:
    """Tiny line-based PDF writer: text at x=50, values in a second column."""

    def __init__(self, path: Path, title: str):
        self.c = canvas.Canvas(str(path), pagesize=A4)
        self.c.setTitle(title)
        self.c.setAuthor("LoanScope sample generator")
        self.c.setCreator("LoanScope sample generator")
        self.c.setProducer("LoanScope sample generator")
        self.y = 0.0
        self.new_page()

    def new_page(self) -> None:
        if self.y:
            self.c.showPage()
        w, h = A4
        # The watermark is an image, not text, so it never mixes into the
        # report's text layer (real reports with text watermarks are handled
        # by skipping rotated text during extraction).
        self.c.drawImage(_watermark_image(), 0, 0, width=w, height=h, mask="auto")
        self.c.setFont("Sans", 8)
        self.c.drawString(50, h - 30, "SAMPLE REPORT - FICTITIOUS DATA FOR SOFTWARE TESTING ONLY")
        self.y = h - 60

    def _need(self, height: float) -> None:
        if self.y - height < 50:
            self.new_page()

    def text(self, value: str, size: int = 10, bold: bool = False) -> None:
        self._need(size + 6)
        self.c.setFont("Sans-Bold" if bold else "Sans", size)
        self.c.drawString(50, self.y, value)
        self.y -= size + 6

    def pair(self, label: str, value: str) -> None:
        self._need(16)
        self.c.setFont("Sans", 10)
        self.c.drawString(60, self.y, label)
        self.c.drawString(330, self.y, value)
        self.y -= 16

    def cols(self, values: list[str], xs: list[int]) -> None:
        self._need(16)
        self.c.setFont("Sans", 9)
        for v, x in zip(values, xs, strict=True):
            self.c.drawString(x, self.y, v)
        self.y -= 15

    def save(self) -> None:
        self.c.save()


def render_cibil(p: Persona, as_of: date, path: Path) -> None:
    d = Doc(path, "CIBIL Report (SAMPLE)")
    d.text("CIBIL Score & Report", 16, bold=True)
    d.text("Control Number : 99,00,12,34,567")
    d.text(f"Date : {dmy(as_of)}")
    d.text(f"Hello, {p.name}", 12)
    d.text(f"Your CIBIL Score is {p.score} as of Date : {dmy(as_of)}", 12, bold=True)
    d.text("PERSONAL DETAILS", 12, bold=True)
    d.text("Name")
    d.text(p.name)
    d.pair("Date Of Birth", dmy(p.dob))
    d.text("IDENTIFICATION DETAILS", 12, bold=True)
    d.pair("Identification Type", "Income Tax ID Number (PAN)")
    d.pair("ID Number", p.pan)
    d.text("ADDRESS DETAILS", 12, bold=True)
    d.text("Address")
    d.text(p.address)
    d.pair("Category", "Residence Address")
    d.text("CONTACT DETAILS", 12, bold=True)
    d.pair("Telephone Number", p.mobile)
    d.text("ALL ACCOUNTS", 12, bold=True)
    for heading, status in (("OPEN ACCOUNTS", "open"), ("CLOSED ACCOUNTS", "closed")):
        d.text(heading, 12, bold=True)
        accounts = [a for a in p.accounts if a.status == status]
        if not accounts:
            d.text("No Account Information Reported")
        for a in accounts:
            d.text("Member Name")
            d.text(a.lender)
            d.text("Account Type")
            d.text(a.kind)
            d.text("Account Number")
            d.text(a.number)
            d.text("Ownership")
            d.text("Individual")
            d.text("ACCOUNT DETAILS", bold=True)
            if a.credit_limit is not None:
                d.pair("Credit Limit", inr(a.credit_limit))
            if a.sanctioned is not None:
                d.pair("Sanctioned Amount", inr(a.sanctioned))
            d.pair("Current Balance", inr(a.balance))
            d.pair("Amount Overdue", inr(a.overdue))
            d.pair("Rate of Interest", f"{a.rate}%" if a.rate else "-")
            d.pair("Repayment Tenure", str(a.tenure) if a.tenure else "-")
            d.pair("EMI Amount", inr(a.emi) if a.emi else "-")
            d.pair("Date Opened / Disbursed", dmy(a.opened))
            d.pair("Date Closed", dmy(a.closed))
            d.pair("Date Reported And Certified", dmy(as_of - timedelta(days=15)))
            d.pair("Written-off Amount (Total)", inr(a.written_off) if a.written_off else "-")
            d.pair("Settlement Amount", inr(a.settled) if a.settled else "-")
            d.text("PAYMENT STATUS", bold=True)
            d.text("Payment History")
            for month, code in sorted(a.dpd.items(), reverse=True):
                y, m = month.split("-")
                d.pair(date(int(y), int(m), 1).strftime("%b %Y"), code)
    d.text("ENQUIRY DETAILS", 12, bold=True)
    if not p.enquiries:
        d.text("No Enquiry Information Reported")
    for e in p.enquiries:
        d.text("Member Name")
        d.text(e.lender)
        d.pair("Date of Enquiry", dmy(e.on))
        d.pair("Enquiry Purpose", e.purpose)
        d.pair("Enquiry Amount", inr(e.amount))
    d.text("End of report")
    d.text("SAMPLE: TransUnion CIBIL-style layout. Not issued by TransUnion CIBIL.", 8)
    d.save()


def render_crif(p: Persona, as_of: date, path: Path) -> None:
    d = Doc(path, "Credit Report (SAMPLE)")
    d.cols(["Reference ID: PO-2026-000001"], [380])
    d.cols([f"Date of Issued: {dmy(as_of, '-')}"], [380])
    d.cols(["Bureau: CRIF"], [380])
    d.text(f"Hi, {p.name.title()}", 14, bold=True)
    d.text("Your Credit Score")
    d.text(p.score, 20, bold=True)
    d.text("Personal Information", 12, bold=True)
    d.text(p.name.title())
    d.text(f"Date of Birth {dmy(p.dob, '-')}")
    d.cols(["Phone Number", "ID(s)"], [60, 330])
    d.cols([p.mobile, f"{p.pan[:2]}******{p.pan[-2:]} [PAN]"], [60, 330])
    d.text("Primary Account Summary", 12, bold=True)
    d.cols(["Number of Accounts", "Active Accounts"], [60, 250])
    d.cols([str(len(p.accounts)), str(sum(a.status == "open" for a in p.accounts))], [60, 250])
    d.text("Total Current Balance")
    d.text(inr(sum(a.balance for a in p.accounts if a.status == "open")))
    for i, a in enumerate(p.accounts, 1):
        d.text("Account Overview", 12, bold=True)
        d.cols([f"Account {i}", "Active" if a.status == "open" else "Closed"], [60, 140])
        d.cols(["Ownership :", "Individual", "Opened Date :", dmy(a.opened, "-")], [180, 260, 330, 420])
        d.cols(
            ["Account type :", "Amount :", inr(a.sanctioned or a.credit_limit), "Balance :", inr(a.balance)],
            [60, 180, 260, 330, 420],
        )
        d.text(a.kind)
        d.cols(["Repayment Tenure :", f"{a.tenure or 0} months", "Overdue :", inr(a.overdue)], [180, 270, 330, 420])
        d.cols(
            ["Credit Grantor :", "Credit Limit :", inr(a.credit_limit or 0), "ROI :", f"{a.rate or 0}%"],
            [60, 180, 260, 330, 420],
        )
        d.text(a.lender)
        d.cols(["EMI :", inr(a.emi) if a.emi else "NA"], [330, 420])
        d.text("Account # :")
        d.text("X" * (len(a.number) - 4) + a.number[-4:])
        if a.closed:
            d.text("Closed on :")
            d.text(dmy(a.closed, "-"))
        years = sorted({m[:4] for m in a.dpd}, reverse=True)
        months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        if years:
            d.cols(["Year", *months], [60] + [100 + 35 * k for k in range(12)])
        for y in years:
            tokens = [a.dpd.get(f"{y}-{k:02d}", "---") for k in range(1, 13)]
            d.cols([y, *tokens], [60] + [100 + 35 * k for k in range(12)])
    d.text("Inquiries (Past 24 months)", 12, bold=True)
    d.cols(["CREDIT GRANTOR", "ACCOUNT TYPE", "DATE OF INQUIRY", "AMOUNT"], [60, 250, 380, 480])
    for e in p.enquiries:
        d.cols([e.lender, e.purpose, dmy(e.on, "-"), str(int(e.amount))], [60, 250, 380, 480])
    d.text("Powered by CRIF (SAMPLE layout - not issued by CRIF High Mark)", 8)
    d.save()


def render_experian(p: Persona, as_of: date, path: Path) -> None:
    d = Doc(path, "Experian Credit Report (SAMPLE)")
    d.text("Experian Credit Report", 16, bold=True)
    d.text("Report Number: EXP-2026-000777")
    d.text(f"Report Date: {as_of.strftime('%d-%b-%Y')}")
    d.text(f"Experian Credit Score: {p.score}", 12, bold=True)
    d.text("PERSONAL INFORMATION", 12, bold=True)
    d.text(f"Name: {p.name}")
    d.text(f"Date of Birth: {p.dob.strftime('%d-%b-%Y')}")
    d.text(f"PAN: {p.pan}")
    d.text(f"Mobile: {p.mobile}")
    d.text(f"Address: {p.address}")
    d.text(f"Total Outstanding: {inr(sum(a.balance for a in p.accounts if a.status == 'open'))}")
    d.text("CREDIT ACCOUNTS", 12, bold=True)
    for i, a in enumerate(p.accounts, 1):
        d.text(f"ACCOUNT {i}", bold=True)
        d.text(f"Lender: {a.lender}")
        d.text(f"Account Type: {a.kind}")
        d.text(f"Account Number: {'X' * (len(a.number) - 4) + a.number[-4:]}")
        d.text(f"Status: {'Settled' if a.settled else ('Closed' if a.status == 'closed' else 'Active')}")
        if a.sanctioned is not None:
            d.text(f"Sanctioned Amount: {inr(a.sanctioned)}")
        if a.credit_limit is not None:
            d.text(f"Credit Limit: {inr(a.credit_limit)}")
        d.text(f"Current Balance: {inr(a.balance)}")
        d.text(f"Amount Overdue: {inr(a.overdue)}")
        if a.emi:
            d.text(f"EMI: {inr(a.emi)}")
        if a.rate:
            d.text(f"Interest Rate: {a.rate}%")
        d.text(f"Date Opened: {a.opened.strftime('%d-%b-%Y')}")
        if a.closed:
            d.text(f"Date Closed: {a.closed.strftime('%d-%b-%Y')}")
        if a.settled:
            d.text(f"Settlement Amount: {inr(a.settled)}")
        items = sorted(a.dpd.items(), reverse=True)
        for k in range(0, len(items), 6):
            d.text("Payment History " + ", ".join(f"{m}: {v}" for m, v in items[k : k + 6]), 8)
    d.text("ENQUIRIES", 12, bold=True)
    for i, e in enumerate(p.enquiries, 1):
        d.text(f"ENQUIRY {i}", bold=True)
        d.text(f"Lender: {e.lender}")
        d.text(f"Date: {e.on.strftime('%d-%b-%Y')}")
        d.text(f"Purpose: {e.purpose}")
        d.text(f"Amount: {inr(e.amount)}")
    d.text("SAMPLE: Experian-style layout. Not issued by Experian.", 8)
    d.save()


def tamper(src: Path, dst: Path) -> None:
    """Simulate a forged report: overwrite the score with a PDF editor and save incrementally."""
    data = src.read_bytes()
    dst.write_bytes(data)
    doc = pymupdf.open(dst)
    page = doc[0]
    for rect in page.search_for("782"):
        page.add_redact_annot(rect, fill=(1, 1, 1))
    page.apply_redactions()
    hits = page.search_for("Your CIBIL Score is")
    if hits:
        r = hits[0]
        # A different font from the rest of the report: a classic edit tell.
        page.insert_text((r.x1 + 3, r.y1 - 2), "842", fontname="Times-Roman", fontsize=12)
    doc.set_metadata({**doc.metadata, "producer": "iLovePDF", "modDate": "D:20991231000000Z"})
    doc.saveIncr()
    doc.close()


def encrypt(src: Path, dst: Path, password: str) -> None:
    doc = pymupdf.open(src)
    doc.save(dst, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw=password, owner_pw=password + "-owner")
    doc.close()


def generate(out: Path, as_of: date) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    ps = personas(as_of)
    files = []
    jobs = [
        ("cibil-prime.pdf", render_cibil, ps["prime"], as_of),
        ("crif-thin.pdf", render_crif, ps["thin"], as_of),
        ("crif-prime.pdf", render_crif, ps["prime"], as_of),
        ("experian-delinquent.pdf", render_experian, ps["delinquent"], as_of),
        ("cibil-delinquent.pdf", render_cibil, ps["delinquent"], as_of),
        ("cibil-expired.pdf", render_cibil, ps["prime"], as_of - timedelta(days=120)),
    ]
    for name, fn, persona, when in jobs:
        path = out / name
        fn(persona, when, path)
        files.append(path)
    tamper(out / "cibil-prime.pdf", out / "cibil-tampered.pdf")
    files.append(out / "cibil-tampered.pdf")
    # CIBIL-style password: date of birth as DDMMYYYY (a common convention).
    encrypt(out / "cibil-prime.pdf", out / "cibil-prime-protected.pdf", ps["prime"].dob.strftime("%d%m%Y"))
    files.append(out / "cibil-prime-protected.pdf")
    return files


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="samples/output")
    parser.add_argument("--as-of", default=date.today().isoformat())
    args = parser.parse_args()
    for f in generate(Path(args.out), date.fromisoformat(args.as_of)):
        print(f)
