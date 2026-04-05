document.addEventListener('DOMContentLoaded', () => {
    // ─── Element References ──────────────────────────────────────
    const mainInput = document.getElementById('main-input');
    const sendBtn = document.getElementById('send-btn');
    const uploadTrigger = document.getElementById('upload-trigger');
    const pdfUpload = document.getElementById('pdf-upload');
    const fileIndicator = document.getElementById('file-indicator');
    const fileNameSpan = document.getElementById('file-name');
    const removeFileBtn = document.getElementById('remove-file');
    const chips = document.querySelectorAll('.chip');
    const promptListItems = document.querySelectorAll('.prompt-item');
    
    // New Sidebar Elements
    const newThreadBtn = document.getElementById('new-thread-btn');
    const recentThreadsList = document.getElementById('recent-threads-list');
    const chatHistoryContainer = document.getElementById('chat-history');
    const suggestionsSection = document.querySelector('.suggestions-section');
    
    // Validator Elements
    const validatorModeBtn = document.getElementById('validator-mode-btn');
    const validationContainer = document.getElementById('validation-container');
    const mainInputWrapper = document.getElementById('main-input-wrapper');
    const runValidationBtn = document.getElementById('run-validation-btn');
    const backToChatBtn = document.getElementById('back-to-chat-btn');
    const vIdea = document.getElementById('v-idea');
    const vCity = document.getElementById('v-city');
    const vSegment = document.getElementById('v-segment');
    const vBudget = document.getElementById('v-budget');

    // ─── State Management ───────────────────────────────────────
    let currentSessionId = generateSessionId();
    let isFirstMessageOfSession = true;
    let savedThreads = JSON.parse(localStorage.getItem('perplexity_threads') || '[]');

    function generateSessionId() {
        return 'sess_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    function renderHistory() {
        if (!recentThreadsList) return;
        recentThreadsList.innerHTML = '';
        savedThreads.forEach(thread => {
            const li = document.createElement('li');
            li.innerHTML = `
                <button class="history-item-btn" data-id="${thread.id}" title="${thread.title}">
                    <span class="history-item-text">${thread.title}</span>
                </button>
            `;
            recentThreadsList.appendChild(li);
        });
        lucide.createIcons();
    }

    function saveNewThread(title) {
        savedThreads.unshift({
            id: currentSessionId,
            title: title,
            timestamp: Date.now()
        });
        if (savedThreads.length > 15) savedThreads.pop(); // Keep last 15 threads
        localStorage.setItem('perplexity_threads', JSON.stringify(savedThreads));
        renderHistory();
    }

    function resetUIForNewThread() {
        currentSessionId = generateSessionId();
        isFirstMessageOfSession = true;
        chatHistoryContainer.innerHTML = '';
        
        if (suggestionsSection) {
            suggestionsSection.style.display = 'block';
        }
        
        // Reset source markers
        if (fileIndicator) fileIndicator.style.display = 'none';
        if (pdfUpload) pdfUpload.value = '';
        
        mainInput.value = '';
        mainInput.style.height = 'auto';
        mainInput.focus();
    }

    if (newThreadBtn) {
        newThreadBtn.addEventListener('click', resetUIForNewThread);
    }

    // Initial render of history
    renderHistory();

    // ─── 1. Auto-resize textarea ────────────────────────────────
    mainInput.addEventListener('input', () => {
        mainInput.style.height = 'auto';
        mainInput.style.height = (mainInput.scrollHeight) + 'px';
    });

    // ─── 2. Chip selection logic ────────────────────────────────
    chips.forEach(chip => {
        chip.addEventListener('click', () => {
            chips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            const promptList = document.querySelector('.prompt-list');
            promptList.style.opacity = '0';
            setTimeout(() => {
                promptList.style.opacity = '1';
                promptList.style.transition = 'opacity 0.3s ease';
            }, 100);
        });
    });

    // ─── 3. Prompt item interaction ─────────────────────────────
    promptListItems.forEach(item => {
        item.addEventListener('click', () => {
            const promptText = item.textContent.trim();
            mainInput.value = promptText;
            mainInput.focus();
            mainInput.dispatchEvent(new Event('input'));
        });
    });

    // ─── 4. API Configuration ───────────────────────────────────
    const getApiUrl = (path) => {
        const isLocalFile = window.location.protocol === 'file:';
        const isDifferentPort = window.location.port !== '5000' && window.location.port !== '';
        if (isLocalFile || isDifferentPort) {
            return `http://127.0.0.1:5000${path}`;
        }
        return path;
    };

    // ─── 5. Send message to backend (Autonomous Web Search) ─────
    async function sendMessage() {
        const message = mainInput.value.trim();
        if (!message) return;

        // Save history on first message
        if (isFirstMessageOfSession) {
            saveNewThread(message);
            isFirstMessageOfSession = false;
        }

        // Hide suggestions once chat starts
        if (suggestionsSection) {
            suggestionsSection.style.display = 'none';
        }

        addMessageToUI('user', message);
        mainInput.value = '';
        mainInput.style.height = 'auto';

        const loadingId = addLoadingIndicator();

        try {
            const response = await fetch(getApiUrl('/api/chat'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: message, sessionId: currentSessionId })
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
            }

            const data = await response.json();
            removeLoadingIndicator(loadingId);

            if (data.response) {
                addMessageToUI('ai', data.response, data.sources);
            } else {
                addMessageToUI('ai', "Error: No response from AI.");
            }
        } catch (error) {
            removeLoadingIndicator(loadingId);
            addMessageToUI('ai', `Error: ${error.message || "Could not connect to backend."}`);
            console.error("Fetch detailed error:", error);
        }
    }

    function addMessageToUI(sender, text, sources = null) {
        const msgDiv = document.createElement('div');
        msgDiv.className = `message ${sender}-message`;
        
        // Sources layer (Top)
        if (sources && sources.length > 0) {
            const sourcesContainer = document.createElement('div');
            sourcesContainer.className = 'sources-container';
            
            const sourcesTitle = document.createElement('div');
            sourcesTitle.className = 'sources-title';
            sourcesTitle.innerHTML = '<i data-lucide="layers"></i><span>Sources</span>';
            sourcesContainer.appendChild(sourcesTitle);

            const sourcesList = document.createElement('div');
            sourcesList.className = 'sources-grid';
            sources.forEach(source => {
                if (source.type === 'url') {
                    const sourceLink = document.createElement('a');
                    sourceLink.href = source.url;
                    sourceLink.target = '_blank';
                    sourceLink.className = 'source-card';
                    
                    let hostname = source.domain || 'Source Link';
                    try { hostname = new URL(source.url).hostname.replace('www.', ''); } catch(e){}
                    
                    sourceLink.innerHTML = `
                        <div class="source-card-top">
                            <span class="source-card-title">${source.title || hostname}</span>
                        </div>
                        <div class="source-card-bottom">
                            <div class="source-card-icon">
                                <i data-lucide="compass"></i>
                            </div>
                            <span class="source-card-domain">${hostname}</span>
                            <span class="source-card-number">${source.id || '-'}</span>
                        </div>
                    `;
                    sourcesList.appendChild(sourceLink);
                }
            });
            sourcesContainer.appendChild(sourcesList);
            msgDiv.appendChild(sourcesContainer);
            setTimeout(() => { lucide.createIcons(); }, 0);
        }

        // Text layer (Bottom)
        const textDiv = document.createElement('div');
        textDiv.className = 'message-content';
        textDiv.textContent = text;
        msgDiv.appendChild(textDiv);

        chatHistoryContainer.appendChild(msgDiv);
        chatHistoryContainer.scrollTop = chatHistoryContainer.scrollHeight;
    }

    function addLoadingIndicator() {
        const id = 'loading-' + Date.now();
        const loadingDiv = document.createElement('div');
        loadingDiv.id = id;
        loadingDiv.className = 'loading-indicator';
        loadingDiv.innerHTML = '<i data-lucide="loader-2"></i><span>Searching the web & thinking...</span>';
        chatHistoryContainer.appendChild(loadingDiv);
        lucide.createIcons();
        chatHistoryContainer.scrollTop = chatHistoryContainer.scrollHeight;
        return id;
    }

    function removeLoadingIndicator(id) {
        const el = document.getElementById(id);
        if (el) el.remove();
    }

    // ─── 5. Enter key / Send button ─────────────────────────────
    mainInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    sendBtn.addEventListener('click', () => {
        sendMessage();
    });

    // ─── 8. Startup Validator Logic ─────────────────────────────
    if (validatorModeBtn) {
        validatorModeBtn.addEventListener('click', () => {
            // Hide standard chat input and suggestions
            if (mainInputWrapper) mainInputWrapper.style.display = 'none';
            if (suggestionsSection) suggestionsSection.style.display = 'none';
            // Show validation form
            if (validationContainer) validationContainer.style.display = 'block';
            chatHistoryContainer.innerHTML = '';
            
            // Highlight button
            document.querySelectorAll('.sidebar-nav-btn').forEach(b => b.classList.remove('sidebar-active'));
            validatorModeBtn.classList.add('sidebar-active');
        });
    }

    if (backToChatBtn) {
        backToChatBtn.addEventListener('click', () => {
            if (validationContainer) validationContainer.style.display = 'none';
            if (mainInputWrapper) mainInputWrapper.style.display = 'flex';
            if (suggestionsSection) suggestionsSection.style.display = 'block';
            validatorModeBtn.classList.remove('sidebar-active');
        });
    }

    if (runValidationBtn) {
        runValidationBtn.addEventListener('click', async () => {
            const idea = vIdea.value.trim();
            if (!idea) {
                alert("Please enter a business idea.");
                return;
            }

            // Show loading
            runValidationBtn.disabled = true;
            runValidationBtn.innerHTML = '<i data-lucide="loader-2" class="spin"></i><span>Analyzing...</span>';
            lucide.createIcons();
            
            chatHistoryContainer.innerHTML = '';
            const loadingId = addLoadingIndicator();

            try {
                const response = await fetch(getApiUrl('/api/validate'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        idea: idea,
                        city: vCity.value,
                        segment: vSegment.value,
                        budget: vBudget.value
                    })
                });

                if (!response.ok) throw new Error("Validation failed.");
                const data = await response.json();
                
                removeLoadingIndicator(loadingId);
                renderValidationReport(data);

            } catch (error) {
                removeLoadingIndicator(loadingId);
                alert("Error: " + error.message);
            } finally {
                runValidationBtn.disabled = false;
                runValidationBtn.innerHTML = '<i data-lucide="zap"></i><span>Generate Full Report</span>';
                lucide.createIcons();
            }
        });
    }

    function renderValidationReport(data) {
        let repoData;
        try {
            repoData = JSON.parse(data.report);
        } catch (e) {
            addMessageToUI('ai', "Error parsing the report data. Here is the raw response:\n" + data.report);
            return;
        }

        const reportDiv = document.createElement('div');
        reportDiv.className = 'report-container';
        
        // 1. Verdict Box (Top)
        const verdict = repoData.verdict || {};
        const scoreClass = (verdict.decision || "").includes("GO") ? "go" : (verdict.decision || "").includes("PIVOT") ? "pivot" : "no";
        
        reportDiv.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                <h2 style="font-size: 1.25rem;">VAL-REPORT #${Math.floor(Math.random()*9000)+1000}</h2>
                <button class="secondary-btn download-pdf-btn" onclick="window.print()" style="padding: 8px 16px; font-size: 0.8rem; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="download"></i> Download PDF
                </button>
            </div>
            <div class="verdict-box">
                <div class="score-circle">${verdict.score || '?'}/10</div>
                <div class="decision-badge ${scoreClass}">${verdict.decision}</div>
                <p style="opacity: 0.9;">${verdict.explanation}</p>
                <div style="background: rgba(255,255,255,0.1); padding: 12px; border-radius: 8px; width: 100%;">
                    <strong style="display: block; font-size: 0.75rem; text-transform: uppercase;">Next Step:</strong>
                    ${verdict.next_step}
                </div>
            </div>
        `;

        // 2. Market Analysis
        const ma = repoData.market_analysis || {};
        const maSection = document.createElement('div');
        maSection.className = 'report-section';
        maSection.innerHTML = `
            <h3><i data-lucide="bar-chart-3"></i> 📊 MARKET ANALYSIS</h3>
            <div class="report-grid">
                <div class="stat-card">
                    <div class="stat-label">Total Addressable Market</div>
                    <div class="stat-value">${ma.tam || 'N/A'}</div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Annual Growth (CAGR)</div>
                    <div class="stat-value">${ma.cagr || 'N/A'}</div>
                </div>
            </div>
            <div style="margin-top: 16px; font-size: 0.9rem;">
                <p><strong>Peak Demand:</strong> ${ma.peak_demand}</p>
                <p style="margin-top: 8px;"><strong>Local Demand:</strong> ${ma.local_demand}</p>
            </div>
        `;
        reportDiv.appendChild(maSection);

        // 3. Competitor Intelligence
        const compSection = document.createElement('div');
        compSection.className = 'report-section';
        compSection.innerHTML = `<h3><i data-lucide="swords"></i> ⚔️ COMPETITOR INTELLIGENCE</h3>`;
        const compGrid = document.createElement('div');
        compGrid.className = 'report-grid';
        (repoData.competitors || []).forEach(c => {
            const card = document.createElement('div');
            card.className = 'stat-card';
            card.innerHTML = `
                <div style="font-weight: 700; margin-bottom: 8px;">${c.name}</div>
                <div style="color: var(--emerald); font-size: 0.8rem; margin-bottom: 4px;">✔ ${c.good}</div>
                <div style="color: var(--rose); font-size: 0.8rem;">✖ ${c.weakness}</div>
            `;
            compGrid.appendChild(card);
        });
        compSection.appendChild(compGrid);
        reportDiv.appendChild(compSection);

        // 4. Money Potential
        const mon = repoData.money_potential || {};
        const monSection = document.createElement('div');
        monSection.className = 'report-section';
        monSection.innerHTML = `
            <h3><i data-lucide="indian-rupee"></i> 💰 MONEY POTENTIAL</h3>
            <div class="report-grid">
                <div class="stat-card">
                    <div class="stat-label">Revenue Model</div>
                    <div class="stat-value" style="font-size: 1rem;">${mon.revenue_model}</div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Break-even</div>
                    <div class="stat-value">${mon.break_even}</div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Profit Margin</div>
                    <div class="stat-value">${mon.profit_margin}</div>
                </div>
            </div>
            <div style="margin-top: 16px;">
                <strong style="font-size: 0.8rem; color: var(--text-secondary);">KEY COSTS:</strong>
                <ul style="font-size: 0.875rem; padding-left: 16px; margin-top: 4px;">
                    ${(mon.costs || []).map(c => `<li>${c}</li>`).join('')}
                </ul>
            </div>
        `;
        reportDiv.appendChild(monSection);

        // 5. Government Support
        const govSection = document.createElement('div');
        govSection.className = 'report-section';
        govSection.innerHTML = `<h3><i data-lucide="landmark"></i> 🏛️ GOVERNMENT SUPPORT</h3>`;
        (repoData.government_support || []).forEach(g => {
            const card = document.createElement('div');
            card.className = 'stat-card';
            card.style.marginBottom = '12px';
            card.innerHTML = `
                <div style="font-weight: 700;">${g.name}</div>
                <div style="font-size: 0.85rem; margin: 4px 0;">${g.benefit}</div>
                <a href="${g.link}" target="_blank" style="font-size: 0.75rem; color: var(--emerald); display: flex; align-items: center; gap: 4px;">
                    Official Link <i data-lucide="external-link" style="width: 10px; height: 10px;"></i>
                </a>
            `;
            govSection.appendChild(card);
        });
        reportDiv.appendChild(govSection);

        // 6. Risks
        const riskSection = document.createElement('div');
        riskSection.className = 'report-section';
        riskSection.innerHTML = `<h3><i data-lucide="alert-triangle"></i> ⚠️ TOP RISKS</h3>`;
        (repoData.risks || []).forEach(r => {
            const div = document.createElement('div');
            div.className = 'risk-item';
            div.innerHTML = `
                <div class="risk-title">${r.risk}</div>
                <div class="mitigation"><strong>MITIGATION:</strong> ${r.mitigation}</div>
            `;
            riskSection.appendChild(div);
        });
        reportDiv.appendChild(riskSection);

        // Footer
        const footer = document.createElement('div');
        footer.style.textAlign = 'center';
        footer.style.padding = '20px';
        footer.style.fontStyle = 'italic';
        footer.style.color = 'var(--text-secondary)';
        footer.textContent = "Validate with real customers before spending a rupee.";
        reportDiv.appendChild(footer);

        chatHistoryContainer.appendChild(reportDiv);
        lucide.createIcons();
        chatHistoryContainer.scrollTop = chatHistoryContainer.scrollHeight;
    }

    // ─── 6. PDF Upload ──────────────────────────────────────────
    uploadTrigger.addEventListener('click', () => {
        pdfUpload.click();
    });

    pdfUpload.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const formData = new FormData();
        formData.append('file', file);
        formData.append('sessionId', currentSessionId);

        try {
            uploadTrigger.innerHTML = '<i data-lucide="loader-2"></i>';
            lucide.createIcons();

            const response = await fetch(getApiUrl('/api/upload'), {
                method: 'POST',
                body: formData
            });

            const data = await response.json();
            
            if (data.success) {
                fileIndicator.style.display = 'inline-flex';
                fileNameSpan.textContent = file.name;
            } else {
                alert("Upload failed: " + data.error);
            }
        } catch (error) {
            console.error("Upload error:", error);
            alert("Error connecting to server for upload.");
        } finally {
            uploadTrigger.innerHTML = '<i data-lucide="plus"></i>';
            lucide.createIcons();
        }
    });

    removeFileBtn.addEventListener('click', () => {
        fileIndicator.style.display = 'none';
        pdfUpload.value = '';
    });

    // ─── 7. Focus main input on load ────────────────────────────
    mainInput.focus();
});
