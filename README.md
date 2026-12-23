# JobSafe AI

JobSafe AI is a Flask web app that helps users screen job postings and offer letters for common recruitment-scam warning signs, and review PDF or DOCX resumes for common structure and completeness signals.

## Features

- Analyze pasted job-description text.
- Scan offer letters, recruitment messages, and job documents in PDF, DOCX, UTF-8 TXT, JPG, PNG, or WEBP format for suspicious wording.
- View the existing rule-based risk score, risk level, matched phrases, warning details, and backend verdict in the scan results.
- Review PDF and DOCX resumes for common sections, contact details, measurable achievements, and extracted length.
- Find current job openings that match resume skills, with a skills-fit percentage and a rule-based scam-risk percentage for each listing.
- Filter matches by location, remote status, salary disclosure, or saved status; save listings and track application stages in this browser.
- Extract text from documents and images.
- View an estimated scam-risk percentage for pasted job text and offer documents, or a resume-readiness score with practical suggestions.
- Submit files up to 5 MB; document analysis supports up to 20 PDF pages.

## Understanding Scam Scores

The app displays its rule-based scam score on a 0–100 scale:

| Score | Label |
|---|---|
| 0–34 | Low risk |
| 35–69 | Medium risk (API value: `Moderate risk`) |
| 70–100 | High risk |

The interface presents this score as a percentage for readability. It is not a calibrated probability that a job is fraudulent. Resume-readiness scores measure document structure and are separate from scam-risk scores.

## Job Matches

Resume matches use the public Arbeitnow and Remotive job feeds. Up to 20 skill-matched listings are returned and feed results are cached for 10 minutes. Location and remote filters use the fields provided by each feed. The salary filter shows only listings with a disclosed salary; amounts and currencies are displayed as supplied rather than converted or compared.

The skills-fit percentage is based on recognized resume skills found in a listing's title, tags, or description. It is not a hiring probability. Saved listings and application statuses are stored in the current browser's local storage.

## Requirements

- Windows
- Python 3.10 or newer
- A virtual environment

## Setup

Open PowerShell in the project directory, then run:

```powershell
python -m venv venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
& .\venv\Scripts\Activate.ps1

python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

## Run the App

After activating the virtual environment:

```powershell
python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000) in a browser.

## API Routes

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/` | Render the web interface |
| `POST` | `/api/analyze` | Analyze pasted job text |
| `POST` | `/api/analyze-offer` | Extract and scan an uploaded PDF, DOCX, UTF-8 TXT, or image; accepts `analysisType=resume` for PDF/DOCX resume review |

### Pasted Text Request

```json
{
  "text": "Job description text here"
}
```

Pasted text must contain at least one character and no more than 10,000 characters.

### Upload Request

Send the file with a multipart form field named `document` or `offerLetter`. Offer scans accept PDF, DOCX, UTF-8 TXT, JPG, PNG, or WEBP, up to 5 MB. To review a resume, include `analysisType=resume` and upload a PDF or DOCX:

```text
document=<selected-file>
analysisType=resume
```

## Project Structure

```text
app.py              Flask application and text-analysis logic
templates/index.html
static/style.css
static/script.js
requirements.txt
```

## Privacy and Safety

Text and uploaded files are processed for the requested analysis. The app does not intentionally save uploaded files or pasted job text.

Scam-risk percentages are estimates from keyword-based rules, not verified probabilities or definitive fraud determinations. Matched phrases and warning details are drawn from the existing analyzer rules. Resume review uses transparent text and structure checks; it is not a trained machine-learning model and cannot assess visual design, verify claims, predict hiring outcomes, or guarantee ATS compatibility. The app displays the listing site's HTTPS status and domain, but does not independently verify employer identity or ownership of a company domain. Verify opportunities independently and avoid sharing passwords, banking details, identity documents, or payment information without confirmation.

Resume text is matched locally and is not sent to either job feed. Listing availability, geographic coverage, and salary disclosures depend on those external sources.
