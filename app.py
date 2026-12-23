import json
import re
import time
from io import BytesIO
from zipfile import BadZipFile
from html.parser import HTMLParser
from urllib.error import URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

import numpy as np
from flask import Flask, jsonify, render_template, request
from docx import Document
from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from rapidocr_onnxruntime import RapidOCR
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.utils import secure_filename

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

MAX_PDF_PAGES = 20
MAX_ANALYSIS_CHARACTERS = 10000
MAX_IMAGE_PIXELS = 20_000_000
OCR_ENGINE = None
JOB_LISTINGS_CACHE = {"expires_at": 0.0, "data": []}
JOB_LISTINGS_URL = "https://www.arbeitnow.com/api/job-board-api"
REMOTE_JOB_LISTINGS_URL = "https://remotive.com/api/remote-jobs?limit=100"
JOB_CACHE_SECONDS = 600
JOB_MATCH_SKILLS = (
    "python", "javascript", "typescript", "java", "c++", "c#", "react", "node.js",
    "sql", "excel", "power bi", "tableau", "aws", "azure", "docker", "kubernetes",
    "salesforce", "marketing", "seo", "accounting", "bookkeeping", "customer service",
    "project management", "data analysis", "machine learning", "product management",
    "agile", "scrum", "figma", "nursing", "healthcare", "sales", "graphic design",
)


RED_FLAGS = {
    "Payment or fee requested": (
        r"\b(registration|application|processing|training|equipment|uniform|visa|background check)\s*(fee|fees|payment|deposit)\b",
        r"\b(pay|send|transfer)\b.{0,25}\b(money|fee|deposit|crypto|gift card)\b",
    ),
    "Money transfer or gift card": (
        r"\b(crypto.?currency|bitcoin|ethereum|gift cards?|cash apps?|western union|moneygram)\b",
        r"\b(purchase|buy)\b.{0,20}\b(gift cards?|equipment|software)\b",
    ),
    "Urgency or pressure": (
        r"\b(act now|immediately|urgent|limited (?:time|spots?)|today only|fast decision)\b",
        r"\b(within \d+ (?:hour|hours|day|days)|no experience needed|earn .{0,15}(daily|weekly|per day))\b",
    ),
    "Personal or financial information": (
        r"\b(bank account|credit card|social security|ssn|passport|photo id|date of birth)\b",
        r"\b(send|share|provide)\b.{0,20}\b(bank|passport|photo|identity|id)\b",
    ),
    "Suspicious contact method": (
        r"\b(telegram|whatsapp|signal|sms|wechat)\b",
        r"\b(interview|contact)\b.{0,25}\b(telegram|whatsapp|signal)\b",
    ),
    "Unrealistic compensation": (
        r"\b(?:\$|usd|eur|gbp)\s?\d[\d,.]*\s*(?:per|/)\s*(?:hour|day|week)",
        r"\b(?:earn|salary|pay)\s*(?:\$|up to)?\s*\d[\d,.]*(?:k|\s*(?:per|/)\s*(?:hour|day|week))",
    ),
}


POSITIVE_SIGNALS = (
    r"\b(email|official website|company website|apply through|careers page)\b",
    r"\b(responsibilities|requirements|qualifications|benefits|salary range)\b",
)


@app.after_request
def add_security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


def analyze_text(text):
    normalized = re.sub(r"\s+", " ", text.strip().lower())
    findings = []
    score = 0

    for label, patterns in RED_FLAGS.items():
        matched_phrases = [
            match.group(0)
            for pattern in patterns
            if (match := re.search(pattern, normalized))
        ]
        if matched_phrases:
            weight = 18 if label in {"Payment or fee requested", "Money transfer or gift card"} else 14
            score += weight * len(matched_phrases)
            findings.append({
                "title": label,
                "level": "high" if weight >= 18 else "medium",
                "detail": "This phrase is commonly associated with recruitment scams.",
                "keywords": matched_phrases,
            })

    positive_count = sum(bool(re.search(pattern, normalized)) for pattern in POSITIVE_SIGNALS)
    score = max(0, score - (positive_count * 4))
    if any(finding["title"] in {"Payment or fee requested", "Money transfer or gift card"} for finding in findings):
        score = max(score, 35)
    score = min(100, score)

    if len(normalized) < 80:
        score = min(score + 12, 100)
        findings.append({
            "title": "Very limited job details",
            "level": "medium",
            "detail": "Legitimate listings usually describe responsibilities and requirements.",
        })

    if score >= 70:
        risk = "High risk"
        verdict = "Likely fraudulent"
        tone = "danger"
    elif score >= 35:
        risk = "Moderate risk"
        verdict = "Needs verification"
        tone = "warning"
    else:
        risk = "Low risk"
        verdict = "No common scam warning signs detected"
        tone = "safe"

    return {
        "score": score,
        "risk": risk,
        "verdict": verdict,
        "tone": tone,
        "findings": findings,
        "wordCount": len(normalized.split()),
    }


def analyze_resume(text):
    normalized = re.sub(r"\s+", " ", text.strip().lower())
    word_count = len(normalized.split())
    checks = []
    score = 0

    criteria = (
        ("Work experience", r"\b(experience|employment history|work history|professional history)\b", 20,
         "Add a work experience section with roles, employers, and dates."),
        ("Education", r"\b(education|academic background|qualifications)\b", 15,
         "Add an education section with relevant institutions, qualifications, and dates."),
        ("Skills", r"\b(skills|technical skills|core competencies|competencies)\b", 15,
         "Add a focused skills section with role-relevant skills."),
        ("Professional summary", r"\b(professional summary|career summary|profile|objective)\b", 10,
         "Consider adding a short profile tailored to the roles you want."),
    )

    for title, pattern, weight, recommendation in criteria:
        if re.search(pattern, normalized):
            score += weight
            checks.append({
                "title": f"{title} section found",
                "level": "positive",
                "detail": f"Your resume includes a {title.lower()} section.",
            })
        else:
            checks.append({
                "title": f"Add a {title.lower()} section",
                "level": "medium",
                "detail": recommendation,
            })

    email_found = bool(re.search(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", text, re.IGNORECASE))
    phone_found = bool(re.search(r"(?:\+?\d[\d ().-]{7,}\d)", text))
    for title, found, weight, detail in (
        ("Email address", email_found, 8, "Add a professional email address so employers can contact you."),
        ("Phone number", phone_found, 7, "Consider including a phone number if you want to be contacted by phone."),
    ):
        if found:
            score += weight
            checks.append({"title": f"{title} found", "level": "positive", "detail": "Contact information is present."})
        else:
            checks.append({"title": f"{title} not found", "level": "medium", "detail": detail})

    has_metrics = bool(re.search(
        r"\b\d+(?:,\d{3})*(?:\.\d+)?\s?(?:%|percent|k|million|users|clients|projects|people|hours|years|dollars)\b",
        normalized,
    ))
    if has_metrics:
        score += 15
        checks.append({
            "title": "Measurable results included",
            "level": "positive",
            "detail": "At least one achievement includes a measurable result.",
        })
    else:
        checks.append({
            "title": "Add measurable achievements",
            "level": "medium",
            "detail": "Where possible, describe impact with numbers such as time saved, revenue, or team size.",
        })

    if 80 <= word_count <= 1200:
        score += 10
        checks.append({
            "title": "Resume length looks workable",
            "level": "positive",
            "detail": f"The extracted document contains {word_count} words.",
        })
    else:
        detail = (
            "The extracted text is brief; add relevant detail if this is your full resume."
            if word_count < 80 else
            "The extracted text is lengthy; consider focusing on the most relevant experience."
        )
        checks.append({"title": "Review resume length", "level": "medium", "detail": detail})

    if score >= 75:
        verdict, tone = "Strong resume structure", "safe"
    elif score >= 50:
        verdict, tone = "Some improvements suggested", "warning"
    else:
        verdict, tone = "Needs more resume detail", "danger"

    return {
        "analysisType": "resume",
        "score": score,
        "verdict": verdict,
        "tone": tone,
        "findings": checks,
        "wordCount": word_count,
    }


class JobDescriptionParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def get_job_listings():
    if JOB_LISTINGS_CACHE["expires_at"] > time.time():
        return JOB_LISTINGS_CACHE["data"], None

    feeds = (
        ("Arbeitnow", JOB_LISTINGS_URL, "data"),
        ("Remotive", REMOTE_JOB_LISTINGS_URL, "jobs"),
    )
    listings = []
    failed_feeds = []
    for source_name, feed_url, result_key in feeds:
        feed_request = Request(feed_url, headers={"User-Agent": "JobSafeAI/1.0"})
        try:
            with urlopen(feed_request, timeout=8) as response:
                payload = json.loads(response.read(10 * 1024 * 1024))
            feed_listings = payload.get(result_key, [])
            if not isinstance(feed_listings, list):
                raise ValueError("Invalid job feed response")
            listings.extend({"sourceName": source_name, "listing": item} for item in feed_listings if isinstance(item, dict))
        except (URLError, TimeoutError, OSError, json.JSONDecodeError, ValueError):
            failed_feeds.append(source_name)

    if not listings:
        if JOB_LISTINGS_CACHE["data"]:
            return JOB_LISTINGS_CACHE["data"], "Live feeds are unavailable; showing recently cached listings."
        return [], "Live job listings are temporarily unavailable."

    JOB_LISTINGS_CACHE["data"] = listings
    JOB_LISTINGS_CACHE["expires_at"] = time.time() + JOB_CACHE_SECONDS
    message = f"Some listings may be missing because {', '.join(failed_feeds)} is unavailable." if failed_feeds else None
    return listings, message


def match_resume_to_jobs(resume_text):
    resume_skills = [
        skill for skill in JOB_MATCH_SKILLS
        if re.search(r"(?<!\w)" + re.escape(skill) + r"(?!\w)", resume_text, re.IGNORECASE)
    ]
    if not resume_skills:
        return [], "We couldn't identify common role skills in this resume. Add a skills section for better matches."

    listings, error = get_job_listings()
    if error:
        return [], error

    matches = []
    for feed_item in listings:
        source_name = feed_item["sourceName"]
        listing = feed_item["listing"]
        if not isinstance(listing, dict):
            continue
        title = str(listing.get("title", ""))[:200]
        company = str(listing.get("company_name", "Company not listed"))[:120]
        location = str(listing.get("location") or listing.get("candidate_required_location") or "Not specified")[:120]
        tags = listing.get("tags", [])
        tags_text = " ".join(str(tag) for tag in tags) if isinstance(tags, list) else str(tags)
        job_type = str(listing.get("job_type") or listing.get("job_types") or "")[:80]
        salary = str(listing.get("salary") or listing.get("salary_range") or "")[:120]
        description = str(listing.get("description", ""))
        parser = JobDescriptionParser()
        parser.feed(description)
        clean_description = " ".join(" ".join(parser.parts).split())
        url = str(listing.get("url", ""))
        parsed_url = urlparse(url)
        if parsed_url.scheme != "https" or not parsed_url.netloc:
            continue

        role_terms = f"{title} {tags_text}"
        searchable_text = f"{role_terms} {clean_description}"
        matched_skills = [
            skill for skill in resume_skills
            if re.search(r"(?<!\w)" + re.escape(skill) + r"(?!\w)", searchable_text, re.IGNORECASE)
        ]
        if not matched_skills:
            continue

        relevance = sum(
            3 if re.search(r"(?<!\w)" + re.escape(skill) + r"(?!\w)", role_terms, re.IGNORECASE) else 1
            for skill in matched_skills
        )
        skill_match_score = round(len(matched_skills) / len(resume_skills) * 100)
        listing_analysis = analyze_text(f"{title} {tags_text} {salary} {clean_description}"[:MAX_ANALYSIS_CHARACTERS])
        matches.append({
            "relevance": relevance,
            "title": title or "Untitled role",
            "company": company,
            "location": location,
            "remote": bool(listing.get("remote")) or source_name == "Remotive",
            "jobType": job_type,
            "salary": salary if salary.lower() not in {"not specified", "competitive", "undisclosed"} else "",
            "salaryDisclosed": bool(salary and salary.lower() not in {"not specified", "competitive", "undisclosed"}),
            "skillMatchScore": skill_match_score,
            "resumeSkillCount": len(resume_skills),
            "url": url,
            "listingSource": source_name,
            "listingDomain": parsed_url.hostname or parsed_url.netloc,
            "secureListing": parsed_url.scheme == "https",
            "employerVerified": False,
            "matchedSkills": matched_skills[:5],
            "scamScore": listing_analysis["score"],
            "scamRisk": listing_analysis["risk"],
            "scamTone": listing_analysis["tone"],
            "scamFlags": [finding["title"] for finding in listing_analysis["findings"] if finding["level"] != "positive"][:3],
        })

    matches.sort(key=lambda job: job["relevance"], reverse=True)
    return matches[:20], error


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/analyze", methods=["POST"])
def analyze():
    data = request.get_json(silent=True) or {}
    text = str(data.get("text", "")).strip()

    if not text:
        return jsonify({"error": "Please enter some job text."}), 400
    if len(text) > MAX_ANALYSIS_CHARACTERS:
        return jsonify({"error": "Job text must be 10,000 characters or fewer."}), 400

    return jsonify(analyze_text(text))


@app.route("/api/analyze-offer", methods=["POST"])
def analyze_offer():
    uploaded_file = request.files.get("document") or request.files.get("offerLetter")
    if uploaded_file is None or not uploaded_file.filename:
        return jsonify({"error": "Choose a PDF, Word resume, or photo to upload."}), 400

    filename = secure_filename(uploaded_file.filename)
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    allowed_extensions = {"pdf", "docx", "txt", "png", "jpg", "jpeg", "webp"}
    if not filename or extension not in allowed_extensions:
        return jsonify({"error": "Upload a PDF, DOCX, TXT, JPG, PNG, or WEBP file."}), 400

    contents = uploaded_file.read(app.config["MAX_CONTENT_LENGTH"] + 1)
    if not contents:
        return jsonify({"error": "The selected file is empty."}), 400
    if len(contents) > app.config["MAX_CONTENT_LENGTH"]:
        return jsonify({"error": "Files must be 5 MB or smaller."}), 413

    page_count = None
    if extension == "pdf":
        if b"%PDF-" not in contents[:1024]:
            return jsonify({"error": "The uploaded file is not a valid PDF."}), 400
        try:
            reader = PdfReader(BytesIO(contents), strict=False)
            if reader.is_encrypted:
                return jsonify({"error": "This PDF is password-protected. Upload an unlocked copy."}), 400

            page_count = len(reader.pages)
            if page_count > MAX_PDF_PAGES:
                return jsonify({"error": "Documents must contain 20 pages or fewer."}), 400

            text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
        except (PdfReadError, ValueError, OSError, EOFError):
            return jsonify({"error": "We couldn't read this PDF. Try exporting it again and re-uploading."}), 400
    elif extension == "docx":
        if not contents.startswith(b"PK"):
            return jsonify({"error": "The uploaded file is not a valid DOCX document."}), 400
        try:
            document = Document(BytesIO(contents))
            paragraphs = [paragraph.text for paragraph in document.paragraphs]
            paragraphs.extend(
                cell.text
                for table in document.tables
                for row in table.rows
                for cell in row.cells
            )
            text = "\n".join(paragraphs).strip()
        except (BadZipFile, KeyError, ValueError, OSError):
            return jsonify({"error": "We couldn't read this Word document. Try saving it again as DOCX."}), 400
    elif extension == "txt":
        try:
            text = contents.decode("utf-8-sig").strip()
        except UnicodeDecodeError:
            return jsonify({"error": "We couldn't read this text file. Save it as UTF-8 and try again."}), 400
    else:
        try:
            with Image.open(BytesIO(contents)) as image:
                if image.format not in {"JPEG", "PNG", "WEBP"}:
                    return jsonify({"error": "Upload a JPG, PNG, or WEBP photo."}), 400
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    return jsonify({"error": "Photos must be 20 megapixels or smaller."}), 400
                image_array = np.asarray(image.convert("RGB"))
        except (UnidentifiedImageError, OSError, ValueError):
            return jsonify({"error": "We couldn't read this photo. Try uploading a JPG, PNG, or WEBP image."}), 400

        global OCR_ENGINE
        if OCR_ENGINE is None:
            OCR_ENGINE = RapidOCR()
        detections, _ = OCR_ENGINE(image_array)
        text = "\n".join(item[1] for item in detections or []).strip()

    if len(text) < 20:
        return jsonify({
            "error": "We couldn't find enough readable text. Use a clearer image or a text-based document."
        }), 400
    if len(text) > MAX_ANALYSIS_CHARACTERS:
        return jsonify({"error": "Extracted text exceeds the 10,000-character analysis limit."}), 400

    analysis_type = request.form.get("analysisType", "offer")
    if analysis_type == "resume":
        if extension not in {"pdf", "docx"}:
            return jsonify({"error": "Resume review supports PDF and DOCX files only."}), 400
        analysis = analyze_resume(text)
        analysis["jobMatches"], analysis["jobSearchMessage"] = match_resume_to_jobs(text)
    else:
        analysis = analyze_text(text)
    analysis["document"] = {
        "filename": filename,
        "fileType": extension.upper(),
        "pageCount": page_count,
    }
    return jsonify(analysis)


@app.errorhandler(RequestEntityTooLarge)
def handle_request_too_large(_error):
    return jsonify({"error": "Files must be 5 MB or smaller."}), 413


if __name__ == "__main__":
    app.run(debug=True)