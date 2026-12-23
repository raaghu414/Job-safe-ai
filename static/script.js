const jobText = document.querySelector("#jobText");
const analyzeBtn = document.querySelector("#analyzeBtn");
const clearBtn = document.querySelector("#clearBtn");
const charCount = document.querySelector("#charCount");
const result = document.querySelector("#result");
const textModeBtn = document.querySelector("#textModeBtn");
const pdfModeBtn = document.querySelector("#pdfModeBtn");
const textMode = document.querySelector("#textMode");
const pdfMode = document.querySelector("#pdfMode");
const offerFile = document.querySelector("#offerFile");
const analyzePdfBtn = document.querySelector("#analyzePdfBtn");
const clearPdfBtn = document.querySelector("#clearPdfBtn");
const dropzone = document.querySelector("#dropzone");
const uploadTitle = document.querySelector("#uploadTitle");
const uploadHint = document.querySelector("#uploadHint");
const uploadLabel = document.querySelector("#uploadLabel");
const uploadNoteText = document.querySelector("#uploadNoteText");
const fileName = document.querySelector("#fileName");
const offerAnalysisBtn = document.querySelector("#offerAnalysisBtn");
const resumeAnalysisBtn = document.querySelector("#resumeAnalysisBtn");
let analysisType = "offer";
let displayedJobs = [];
const TRACKED_JOBS_STORAGE_KEY = "jobsafeai.trackedJobs";

function setMode(mode) {
    const usePdf = mode === "pdf";
    textMode.hidden = usePdf;
    pdfMode.hidden = !usePdf;
    textModeBtn.classList.toggle("active", !usePdf);
    pdfModeBtn.classList.toggle("active", usePdf);
    textModeBtn.setAttribute("aria-selected", String(!usePdf));
    pdfModeBtn.setAttribute("aria-selected", String(usePdf));
}

function showError(message) {
    result.innerHTML = `
        <div class="error-state risk-result">
            <span>!</span>
            <h3>Couldn’t complete the scan</h3>
            <p>${escapeHtml(message)}</p>
        </div>
    `;
}

function escapeHtml(value) {
    const element = document.createElement("div");
    element.textContent = value;
    return element.innerHTML;
}

function renderResult(data) {
    if (data.analysisType === "resume") {
        renderResumeResult(data);
        return;
    }

    const documentInfo = data.document
        ? `<p class="document-meta">Scanned ${escapeHtml(data.document.filename)} · ${escapeHtml(data.document.fileType)}${data.document.pageCount ? ` · ${data.document.pageCount} ${data.document.pageCount === 1 ? "page" : "pages"}` : ""}</p>`
        : "";
    const riskLevel = data.risk === "Moderate risk"
        ? "Medium"
        : data.risk.replace(/\s+risk$/i, "");
    const findings = data.findings.length
        ? data.findings.map((finding) => `
            <li class="finding ${finding.level}">
                <span class="finding-icon">${finding.level === "high" ? "!" : "i"}</span>
                <div>
                    <b>${escapeHtml(finding.title)}</b>
                    <small>${escapeHtml(finding.detail)}</small>
                    ${(finding.keywords || []).length ? `<small class="finding-keywords">Matched wording: ${finding.keywords.map(escapeHtml).join(", ")}</small>` : ""}
                </div>
            </li>
        `).join("")
        : `<li class="finding positive"><span class="finding-icon">✓</span><div><b>No warning signs returned</b><small>The analyzer did not report matching warning phrases.</small></div></li>`;

    result.innerHTML = `
        <div class="risk-result">
            <div class="result-header">
                <div>
                    <span class="result-label">Estimated scam risk</span>
                    <h3>${escapeHtml(data.verdict)}</h3>
                </div>
                <div class="mini-score ${data.tone}">
                    <span><b>${data.score}</b><small>% risk</small></span>
                </div>
            </div>
            <div class="risk-status ${data.tone}">
                <span class="status-dot"></span>
                Risk level: ${escapeHtml(riskLevel)}
            </div>
            <div class="risk-meter" role="img" aria-label="Estimated scam risk: ${data.score}%"><span class="${data.tone}" style="width:${data.score}%"></span></div>
            ${documentInfo}
            <div class="finding-heading">
                <b>Review summary</b>
                <span>${data.wordCount} words scanned</span>
            </div>
            <ul class="finding-list">${findings}</ul>
            <section class="final-recommendation" aria-labelledby="finalRecommendationHeading">
                <h4 id="finalRecommendationHeading">Final recommendation</h4>
                <p>${escapeHtml(data.verdict)}</p>
            </section>
            <p class="disclaimer">This is a rule-based estimate, not a verified probability. It cannot confirm employer identity or guarantee a listing is safe.</p>
        </div>
    `;
}

function renderResumeResult(data) {
    const documentInfo = data.document
        ? `<p class="document-meta">Reviewed ${escapeHtml(data.document.filename)} · ${escapeHtml(data.document.fileType)}${data.document.pageCount ? ` · ${data.document.pageCount} ${data.document.pageCount === 1 ? "page" : "pages"}` : ""}</p>`
        : "";
    const findings = data.findings.map((finding) => `
        <li class="finding ${finding.level}">
            <span class="finding-icon">${finding.level === "positive" ? "✓" : "i"}</span>
            <div><b>${escapeHtml(finding.title)}</b><small>${escapeHtml(finding.detail)}</small></div>
        </li>
    `).join("");
    const trackedJobs = getTrackedJobs();
    const currentJobs = data.jobMatches || [];
    const currentUrls = new Set(currentJobs.map((job) => job.url));
    const savedJobs = Object.values(trackedJobs)
        .map((entry) => entry.job)
        .filter((job) => job && job.url && !currentUrls.has(job.url));
    displayedJobs = [...currentJobs, ...savedJobs].slice(0, 40);
    const jobs = displayedJobs.length
        ? displayedJobs.map((job, index) => renderJobCard(job, index, trackedJobs[job.url])).join("")
        : `<p class="job-empty">${escapeHtml(data.jobSearchMessage || "No close matches were found in the current listings. Check back later.")}</p>`;

    result.innerHTML = `
        <div class="resume-result">
            <div class="result-header">
                <div>
                    <span class="result-label">Resume readiness</span>
                    <h3>${escapeHtml(data.verdict)}</h3>
                </div>
                <div class="mini-score ${data.tone}">
                    <span><b>${data.score}</b><small>/ 100</small></span>
                </div>
            </div>
            <div class="risk-status ${data.tone}">
                <span class="status-dot"></span>
                Readiness score: ${data.score}/100
            </div>
            <div class="risk-meter"><span class="${data.tone}" style="width:${data.score}%"></span></div>
            ${documentInfo}
            <div class="finding-heading">
                <b>Resume checklist</b>
                <span>${data.wordCount} words scanned</span>
            </div>
            <ul class="finding-list">${findings}</ul>
            <p class="disclaimer">Automated structure review only. It cannot verify accuracy, ATS compatibility, or hiring outcomes.</p>
            <section class="job-matches" aria-label="Matching job openings">
                <div class="job-results-heading">
                    <h4>Open roles matching your resume</h4>
                    <span>Live listings · Arbeitnow + Remotive</span>
                </div>
                ${displayedJobs.length ? `
                    <div class="job-filters" aria-label="Filter job matches">
                        <label class="job-filter location-filter">Location
                            <input id="jobLocationFilter" type="search" placeholder="City or country" autocomplete="off">
                        </label>
                        <label class="job-filter">Work style
                            <select id="jobRemoteFilter">
                                <option value="any">Any</option>
                                <option value="remote">Remote only</option>
                                <option value="not-remote">Not marked remote</option>
                            </select>
                        </label>
                        <label class="job-filter">Salary
                            <select id="jobSalaryFilter">
                                <option value="any">Any disclosure</option>
                                <option value="disclosed">Salary disclosed</option>
                            </select>
                        </label>
                        <label class="job-saved-filter"><input id="jobSavedFilter" type="checkbox"> Saved or tracked</label>
                    </div>
                    <p class="job-count" id="jobCount"></p>
                    <div class="job-list" id="jobList">${jobs}</div>
                    ${data.jobSearchMessage ? `<p class="job-feed-message">${escapeHtml(data.jobSearchMessage)}</p>` : ""}
                ` : `<p class="job-empty">${escapeHtml(data.jobSearchMessage || "No close matches were found in the current listings. Check back later.")}</p>`}
                <p class="job-empty" id="jobNoResults" hidden>No openings match these filters. Try changing or clearing a filter.</p>
                <p class="job-disclaimer">Scam-risk values are keyword-rule estimates, not probabilities. HTTPS confirms an encrypted connection to the listing site, not employer identity. Verify employers independently.</p>
            </section>
        </div>
    `;

    if (displayedJobs.length) initializeJobControls();
}

function renderJobCard(job, index, trackedEntry) {
    const tracked = Boolean(trackedEntry);
    const salaryText = job.salaryDisclosed && job.salary
        ? escapeHtml(job.salary)
        : "Salary not disclosed";
    const skillMatch = Number.isFinite(job.skillMatchScore) ? job.skillMatchScore : 0;
    const skillCount = Number.isFinite(job.resumeSkillCount) ? job.resumeSkillCount : 0;
    const matchedSkills = (job.matchedSkills || []).map(escapeHtml).join(", ");
    const scamFlags = (job.scamFlags || []).map(escapeHtml).join(", ");
    const domain = escapeHtml(job.listingDomain || "unknown domain");
    const source = escapeHtml(job.listingSource || "Job listing source");
    const status = trackedEntry?.status || "";

    return `
        <article class="job-listing" data-index="${index}" data-location="${escapeHtml(job.location || "")}" data-remote="${Boolean(job.remote)}" data-salary-disclosed="${Boolean(job.salaryDisclosed)}" data-tracked="${tracked}">
            <div class="job-listing-heading">
                <div>
                    <h5>${escapeHtml(job.title)}</h5>
                    <p>${escapeHtml(job.company)} · ${escapeHtml(job.location || "Location not specified")}${job.remote ? " · Remote" : ""}</p>
                </div>
                <span class="job-risk ${escapeHtml(job.scamTone)}">${job.scamScore}% risk estimate</span>
            </div>
            <div class="job-fit-row">
                <span class="job-fit-score">${(job.matchedSkills || []).length} / ${skillCount} recognized skills · ${skillMatch}% fit</span>
                <span>${matchedSkills || "No recognized skills matched"}</span>
            </div>
            <p class="job-salary">${salaryText}${job.jobType ? ` · ${escapeHtml(job.jobType)}` : ""}</p>
            ${scamFlags ? `<p class="job-flags">Review: ${scamFlags}</p>` : ""}
            <div class="job-trust">
                <span class="${job.secureListing ? "trust-secure" : "trust-check"}">${job.secureListing ? "HTTPS listing" : "Check listing link"} · ${domain}</span>
                <span class="trust-check">${source} · employer not independently verified</span>
            </div>
            <div class="job-actions">
                <a class="job-link" href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">View opening <span aria-hidden="true">↗</span></a>
                <button class="job-save" type="button" data-job-index="${index}" aria-pressed="${tracked}">${tracked ? "★ Saved" : "☆ Save"}</button>
                <label class="job-status-label" for="jobStatus${index}">Status</label>
                <select class="job-status" id="jobStatus${index}" data-job-index="${index}" aria-label="Application status for ${escapeHtml(job.title)}">
                    <option value="" ${status ? "" : "selected"}>Not tracked</option>
                    <option value="Saved" ${status === "Saved" ? "selected" : ""}>Saved</option>
                    <option value="Applied" ${status === "Applied" ? "selected" : ""}>Applied</option>
                    <option value="Interview" ${status === "Interview" ? "selected" : ""}>Interview</option>
                    <option value="Offer" ${status === "Offer" ? "selected" : ""}>Offer</option>
                    <option value="Rejected" ${status === "Rejected" ? "selected" : ""}>Rejected</option>
                </select>
            </div>
        </article>
    `;
}

function getTrackedJobs() {
    try {
        const jobs = JSON.parse(localStorage.getItem(TRACKED_JOBS_STORAGE_KEY) || "{}");
        return jobs && typeof jobs === "object" && !Array.isArray(jobs) ? jobs : {};
    } catch (_error) {
        return {};
    }
}

function saveTrackedJobs(jobs) {
    try {
        localStorage.setItem(TRACKED_JOBS_STORAGE_KEY, JSON.stringify(jobs));
        return true;
    } catch (_error) {
        return false;
    }
}

function initializeJobControls() {
    const jobList = document.querySelector("#jobList");
    const locationFilter = document.querySelector("#jobLocationFilter");
    const remoteFilter = document.querySelector("#jobRemoteFilter");
    const salaryFilter = document.querySelector("#jobSalaryFilter");
    const savedFilter = document.querySelector("#jobSavedFilter");
    const count = document.querySelector("#jobCount");
    const noResults = document.querySelector("#jobNoResults");

    function applyFilters() {
        const location = locationFilter.value.trim().toLowerCase();
        let visibleCount = 0;
        for (const card of jobList.querySelectorAll(".job-listing")) {
            const matchesLocation = card.dataset.location.toLowerCase().includes(location);
            const matchesRemote = remoteFilter.value === "any"
                || (remoteFilter.value === "remote" && card.dataset.remote === "true")
                || (remoteFilter.value === "not-remote" && card.dataset.remote === "false");
            const matchesSalary = salaryFilter.value === "any" || card.dataset.salaryDisclosed === "true";
            const matchesSaved = !savedFilter.checked || card.dataset.tracked === "true";
            const visible = matchesLocation && matchesRemote && matchesSalary && matchesSaved;
            card.hidden = !visible;
            if (visible) visibleCount += 1;
        }
        count.textContent = `${visibleCount} ${visibleCount === 1 ? "opening" : "openings"} shown`;
        noResults.hidden = visibleCount > 0;
    }

    for (const control of [locationFilter, remoteFilter, salaryFilter, savedFilter]) {
        control.addEventListener(control === locationFilter ? "input" : "change", applyFilters);
    }

    jobList.addEventListener("click", (event) => {
        const button = event.target.closest(".job-save");
        if (!button) return;
        const job = displayedJobs[Number(button.dataset.jobIndex)];
        if (!job) return;
        const trackedJobs = getTrackedJobs();
        if (trackedJobs[job.url]) {
            delete trackedJobs[job.url];
        } else {
            trackedJobs[job.url] = { status: "Saved", job };
        }
        if (!saveTrackedJobs(trackedJobs)) return;
        refreshJobCard(button.closest(".job-listing"), job, Number(button.dataset.jobIndex), trackedJobs[job.url]);
        applyFilters();
    });

    jobList.addEventListener("change", (event) => {
        const select = event.target.closest(".job-status");
        if (!select) return;
        const job = displayedJobs[Number(select.dataset.jobIndex)];
        if (!job) return;
        const trackedJobs = getTrackedJobs();
        if (select.value) trackedJobs[job.url] = { status: select.value, job };
        else delete trackedJobs[job.url];
        if (!saveTrackedJobs(trackedJobs)) return;
        refreshJobCard(select.closest(".job-listing"), job, Number(select.dataset.jobIndex), trackedJobs[job.url]);
        applyFilters();
    });

    applyFilters();
}

function refreshJobCard(card, job, index, trackedEntry) {
    const replacement = document.createElement("div");
    replacement.innerHTML = renderJobCard(job, index, trackedEntry);
    const newCard = replacement.firstElementChild;
    card.replaceWith(newCard);
}

function clearSelectedFile() {
    offerFile.value = "";
    uploadTitle.innerHTML = analysisType === "resume"
        ? 'Drop your resume here or <span>browse files</span>'
        : 'Drop a file here or <span>browse files</span>';
    uploadHint.textContent = analysisType === "resume"
        ? "PDF or DOCX · Up to 5 MB"
        : "PDF, DOCX, TXT, JPG, PNG, WEBP · Up to 5 MB";
    fileName.hidden = true;
    dropzone.classList.remove("has-file");
}

function setAnalysisType(type) {
    analysisType = type;
    const isResume = type === "resume";
    offerAnalysisBtn.classList.toggle("active", !isResume);
    resumeAnalysisBtn.classList.toggle("active", isResume);
    offerAnalysisBtn.setAttribute("aria-pressed", String(!isResume));
    resumeAnalysisBtn.setAttribute("aria-pressed", String(isResume));
    offerFile.accept = isResume
        ? ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : ".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,image/jpeg,image/png,image/webp";
    uploadLabel.textContent = isResume ? "Resume PDF or Word document" : "Offer letter, job description, recruitment message, or document";
    uploadTitle.innerHTML = isResume
        ? 'Drop your resume here or <span>browse files</span>'
        : 'Drop a file here or <span>browse files</span>';
    uploadHint.textContent = isResume ? "PDF or DOCX · Up to 5 MB" : "PDF, DOCX, TXT, JPG, PNG, WEBP · Up to 5 MB";
    uploadNoteText.textContent = isResume
        ? "Checks resume structure and gives suggestions; it does not verify claims or predict hiring outcomes."
        : "Checks offer wording for common scam indicators; it cannot verify employer identity.";
    analyzePdfBtn.querySelector(".button-label").textContent = isResume ? "Review resume" : "Scan offer";
    clearSelectedFile();
}

async function analyzeJob() {
    const text = jobText.value.trim();
    if (!text) {
        result.innerHTML = `
            <div class="error-state">
                <span>!</span>
                <h3>Add job text</h3>
                <p>Paste some job details so we can review them.</p>
            </div>
        `;
        jobText.focus();
        return;
    }

    analyzeBtn.disabled = true;
    analyzeBtn.classList.add("loading");
    analyzeBtn.querySelector(".button-label").textContent = "Analyzing";

    try {
        const response = await fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Analysis failed");
        renderResult(data);
    } catch (error) {
        showError(error.message);
    } finally {
        analyzeBtn.disabled = false;
        analyzeBtn.classList.remove("loading");
        analyzeBtn.querySelector(".button-label").textContent = "Analyse Job";
    }
}

function updateSelectedFile(file) {
    if (!file) return;
    const supported = analysisType === "resume"
        ? /\.(pdf|docx)$/i.test(file.name)
        : /\.(pdf|docx|txt|jpe?g|png|webp)$/i.test(file.name);
    if (!supported) {
        offerFile.value = "";
        showError(analysisType === "resume"
            ? "Resume review supports PDF and DOCX files only."
            : "Upload a PDF, DOCX, TXT, JPG, PNG, or WEBP file.");
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        offerFile.value = "";
        showError("Files must be 5 MB or smaller.");
        return;
    }
    uploadTitle.textContent = file.name;
    uploadHint.textContent = `${file.name.split(".").pop().toUpperCase()} · ${(file.size / (1024 * 1024)).toFixed(2)} MB`;
    fileName.hidden = false;
    fileName.textContent = "File selected";
    dropzone.classList.add("has-file");
}

async function analyzeOfferLetter() {
    const file = offerFile.files[0];
    if (!file) {
        showError(analysisType === "resume" ? "Choose a resume PDF or DOCX to upload." : "Choose an offer document to upload.");
        offerFile.focus();
        return;
    }

    analyzePdfBtn.disabled = true;
    analyzePdfBtn.classList.add("loading");
    analyzePdfBtn.querySelector(".button-label").textContent = "Scanning";
    const formData = new FormData();
    formData.append("document", file);
    formData.append("analysisType", analysisType);

    try {
        const response = await fetch("/api/analyze-offer", { method: "POST", body: formData });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "PDF analysis failed");
        renderResult(data);
    } catch (error) {
        showError(error.message);
    } finally {
        analyzePdfBtn.disabled = false;
        analyzePdfBtn.classList.remove("loading");
        analyzePdfBtn.querySelector(".button-label").textContent = analysisType === "resume" ? "Review resume" : "Scan offer";
    }
}

jobText.addEventListener("input", () => {
    charCount.textContent = `${jobText.value.length.toLocaleString()} / 10,000`;
});

jobText.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") analyzeJob();
});

clearBtn.addEventListener("click", () => {
    jobText.value = "";
    charCount.textContent = "0 / 10,000";
    jobText.focus();
    result.innerHTML = `
        <div class="empty-result">
            <div class="empty-icon">
                <svg viewBox="0 0 24 24"><path d="M10.5 18a7.5 7.5 0 1 1 5.3-12.8A7.5 7.5 0 0 1 10.5 18Zm0-2a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11Zm4.8-.7 1.4-1.4 4.4 4.4-1.4 1.4-4.4-4.4Z"/></svg>
            </div>
            <h3>Ready to check an offer</h3>
            <p>Your estimated scam risk, warning signs, and next steps will appear here.</p>
        </div>
    `;
});

analyzeBtn.addEventListener("click", analyzeJob);
textModeBtn.addEventListener("click", () => setMode("text"));
pdfModeBtn.addEventListener("click", () => setMode("pdf"));
offerAnalysisBtn.addEventListener("click", () => setAnalysisType("offer"));
resumeAnalysisBtn.addEventListener("click", () => setAnalysisType("resume"));
analyzePdfBtn.addEventListener("click", analyzeOfferLetter);
offerFile.addEventListener("change", () => updateSelectedFile(offerFile.files[0]));

clearPdfBtn.addEventListener("click", () => {
    clearSelectedFile();
});

dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropzone.classList.add("dragging");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragging"));
dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("dragging");
    const [file] = event.dataTransfer.files;
    if (!file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    offerFile.files = transfer.files;
    updateSelectedFile(file);
});