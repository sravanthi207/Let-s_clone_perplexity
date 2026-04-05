import sys
if sys.stdout.encoding.lower() != 'utf-8':
    sys.stdout.reconfigure(encoding='utf-8')
if sys.stderr.encoding.lower() != 'utf-8':
    sys.stderr.reconfigure(encoding='utf-8')

import os
import asyncio
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import google.generativeai as genai
from PyPDF2 import PdfReader
import io
from duckduckgo_search import DDGS
from crawl4ai import AsyncWebCrawler

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})

# Prevent browser from caching static files
@app.after_request
def add_header(r):
    r.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    r.headers["Pragma"] = "no-cache"
    r.headers["Expires"] = "0"
    return r

# ─── Serve Frontend ──────────────────────────────────────────────
@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@app.route('/<path:filename>')
def serve_static(filename):
    return send_from_directory('.', filename)

# Configure Gemini with the provided API key
API_KEY = "AIzaSyDzPATsrGSPZDAIAY71IX6OLVXwdeNiJEM"
genai.configure(api_key=API_KEY)

# Use Gemini 2.5 Flash
model = genai.GenerativeModel('gemini-2.5-flash')

# In-memory chat sessions and context
chat_sessions = {}

# ─── PDF Extraction ───────────────────────────────────────────────
def extract_text_from_pdf(file_stream):
    try:
        reader = PdfReader(file_stream)
        text = ""
        for page in reader.pages:
            page_text = page.extract_text()
            if page_text:
                text += page_text + "\n"
        return text
    except Exception as e:
        print(f"PDF Extraction Error: {str(e)}")
        return None

# ─── Upload PDF Endpoint ─────────────────────────────────────────
@app.route('/api/upload', methods=['POST'])
def upload_pdf():
    if 'file' not in request.files:
        return jsonify({"error": "No file part"}), 400
    
    file = request.files['file']
    session_id = request.form.get('sessionId', 'default')

    if file.filename == '':
        return jsonify({"error": "No selected file"}), 400

    if file and file.filename.endswith('.pdf'):
        pdf_text = extract_text_from_pdf(io.BytesIO(file.read()))
        if pdf_text:
            if session_id not in chat_sessions:
                chat_sessions[session_id] = {
                    "chat": model.start_chat(history=[]),
                    "pdf_text": ""
                }
            chat_sessions[session_id]["pdf_text"] = pdf_text
            return jsonify({"success": True, "message": "PDF processed successfully"})
        else:
            return jsonify({"error": "Could not extract text from PDF"}), 500
    
    return jsonify({"error": "Invalid file type. Please upload a PDF."}), 400

# ─── Web Crawling Helper ─────────────────────────────────────────
async def crawl_urls(urls):
    crawled_data = []
    try:
        async with AsyncWebCrawler() as crawler:
            for url in urls:
                try:
                    result = await crawler.arun(url)
                    if result.markdown:
                        crawled_data.append({"url": url, "content": result.markdown[:3000]})
                except Exception as e:
                    print(f"Failed to crawl {url}: {e}")
    except Exception as e:
        print(f"Crawler initialization error: {str(e)}")
    return crawled_data

# ─── Smart Router ───────────────────────────────────────────────
def check_search_intent(user_msg):
    prompt = f"""You are a query analysis AI. Analyze the following user message:
"{user_msg}"
Does this message require searching the internet for current events, facts, news, or knowledge?
If NO (e.g. greetings, simple chit-chat, or general questions that don't depend on recent information), reply exactly with: NO_SEARCH
If YES, reply with a short, highly-optimized search engine query (max 4-5 words) to find the best results. Reply ONLY with the search query."""
    try:
        response = model.generate_content(prompt)
        text = response.text.strip()
        if "NO_SEARCH" in text.upper():
            return None
        return text
    except Exception as e:
        print(f"Router error: {e}")
        return None

# ─── Chat Endpoint ───────────────────────────────────────────────
@app.route('/api/chat', methods=['POST'])
async def chat():
    data = request.json
    user_message = data.get('message')
    session_id = data.get('sessionId', 'default')

    if not user_message:
        return jsonify({"error": "No message provided"}), 400

    try:
        if session_id not in chat_sessions:
            chat_sessions[session_id] = {
                "chat": model.start_chat(history=[]),
                "pdf_text": ""
            }
        
        session_data = chat_sessions[session_id]
        chat_obj = session_data["chat"]
        pdf_context = session_data.get("pdf_text", "")

        # 1. Search web
        search_results = []
        sources = []
        
        search_query = check_search_intent(user_message)
        if search_query:
            print(f"Searching web for optimized query: {search_query}")
            try:
                # Try standard text search via robust HTML scraping
                import urllib.request, urllib.parse, re
                results = []
                try:
                    url = "https://html.duckduckgo.com/html/?q=" + urllib.parse.quote(search_query)
                    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
                    html = urllib.request.urlopen(req, timeout=5).read().decode('utf-8')
                    urls = re.findall(r'class="result__url"\s+href="([^"]+)"', html)
                    for u in urls:
                        u = urllib.parse.unquote(u)
                        if "duckduckgo.com/l/?uddg=" in u:
                            match = re.search(r'uddg=([^&]+)', u)
                            if match:
                                clean = urllib.parse.unquote(match.group(1))
                                results.append({'href': clean, 'title': clean.split('/')[2] if '//' in clean else 'Source'})
                        else:
                            results.append({'href': u, 'title': u.split('/')[2] if '//' in u else 'Source'})
                        if len(results) >= 3:
                            break
                except Exception as e:
                    print("Direct search failed:", e)
                
                # If rate-limited or zero results, fail gracefully rather than giving wrong links
                if not results:
                    print("DuckDuckGo returned empty results.")

                if results:
                    search_results = [r.get('href', r.get('url', '')) for r in results if r.get('href') or r.get('url')]
                    for idx, r in enumerate(results):
                        url = r.get('href', '')
                        domain = url.split('/')[2] if '://' in url else 'Source'
                        sources.append({
                            "id": idx + 1,
                            "title": r.get('title', 'Source'),
                            "url": url,
                            "domain": domain,
                            "type": "url"
                        })
            except Exception as e:
                print(f"Search error: {e}")
        else:
            print("No search required for this query.")

        # 2. Crawl URLs
        crawled_contexts = []
        if search_results:
            print(f"Crawling URLs: {search_results}")
            crawled_data = await crawl_urls(search_results)
            for item in crawled_data:
                crawled_contexts.append(f"Source URL: {item['url']}\nContent Snippet:\n{item['content']}")

        # Build prompt
        context_parts = []
        if pdf_context:
            context_parts.append(f"Context from uploaded PDF:\n{pdf_context}")
        
        if crawled_contexts:
            context_parts.append("Context from Web Search:\n" + "\n\n".join(crawled_contexts))

        final_prompt = user_message
        if context_parts:
            combined_context = "\n\n---\n\n".join(context_parts)
            final_prompt = f"{combined_context}\n\n---\n\nUser Question: {user_message}\n\nPlease answer the question accurately based on the provided context if relevant."

        response = chat_obj.send_message(final_prompt)
        
        return jsonify({
            "response": response.text,
            "sessionId": session_id,
            "sources": sources
        })
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

# ─── Startup Validator Endpoint ──────────────────────────────────
@app.route('/api/validate', methods=['POST'])
async def validate_startup():
    data = request.json
    idea = data.get('idea')
    city = data.get('city')
    segment = data.get('segment')
    budget = data.get('budget')

    if not idea:
        return jsonify({"error": "Idea is required"}), 400

    try:
        # Define search queries for different sections
        search_queries = [
            f"market size CAGR peak demand {idea} India 2024 2025",
            f"top 3 competitors {idea} India business model weaknesses",
            f"revenue model profit margin break-even timeline for {idea} startup",
            f"Indian government schemes Startup India MUDRA for {idea} business",
            f"risks and challenges of starting {idea} in {city} India"
        ]

        # 1. Multi-Search & Crawl
        all_crawled_content = []
        sources = []
        
        # We'll run searches sequentially for stability in this environment, 
        # but in a real app, this should be gathering tasks.
        search_results_urls = []
        for query in search_queries:
            try:
                # Reuse the same search logic as in /api/chat
                import urllib.request, urllib.parse, re
                url = "https://html.duckduckgo.com/html/?q=" + urllib.parse.quote(query)
                req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
                html = urllib.request.urlopen(req, timeout=5).read().decode('utf-8')
                urls = re.findall(r'class="result__url"\s+href="([^"]+)"', html)
                batch_urls = []
                for u in urls:
                    u = urllib.parse.unquote(u)
                    if "duckduckgo.com/l/?uddg=" in u:
                        match = re.search(r'uddg=([^&]+)', u)
                        if match:
                            clean = urllib.parse.unquote(match.group(1))
                            batch_urls.append(clean)
                    else:
                        batch_urls.append(u)
                    if len(batch_urls) >= 2: break
                search_results_urls.extend(batch_urls)
            except Exception as e:
                print(f"Search failed for {query}: {e}")

        if search_results_urls:
            crawled_data = await crawl_urls(list(set(search_results_urls))[:6])
            for item in crawled_data:
                all_crawled_content.append(f"SOURCE: {item['url']}\nCONTENT:\n{item['content']}")
                sources.append({"url": item['url'], "title": item['url'].split('/')[2]})

        # 2. Synthesis via Gemini
        context = "\n\n---\n\n".join(all_crawled_content)
        
        system_prompt = """You are an expert startup analyst specializing in the Indian market.
Conduct a full Startup Validation Report based on the provided business details and web research context.
Be brutally honest. Keep language simple and actionable for a first-time Indian entrepreneur.

INPUTS:
Business idea: {idea}
Target city: {city}
Target customer segment: {segment}
Estimated budget: ₹{budget}

FORMAT YOUR RESPONSE EXACTLY AS FOLLOWS (Return VALID JSON with these keys):
{{
  "market_analysis": {{
    "tam": "₹ XXX Crore",
    "cagr": "XX%",
    "peak_demand": "text",
    "local_demand": "text"
  }},
  "competitors": [
    {{"name": "name", "good": "what they do well", "weakness": "specific weakness to exploit"}}
  ],
  "money_potential": {{
    "revenue_model": "type",
    "break_even": "XX months",
    "profit_margin": "XX%",
    "costs": ["cost 1", "cost 2"]
  }},
  "government_support": [
    {{"name": "scheme name", "benefit": "benefit", "link": "official link"}}
  ],
  "risks": [
    {{"risk": "description", "mitigation": "concrete action today"}}
  ],
  "verdict": {{
    "score": 0,
    "decision": "GO FOR IT / NEEDS PIVOTING / DO NOT START",
    "explanation": "2-3 sentences",
    "next_step": "one specific next step",
    "pivots": "suggested changes"
  }}
}}

SCORING CRITERIA:
Market size & growth: 25%
Competition gap: 20%
Financial viability: 25%
Government & funding support: 15%
Risk level: 15%

END WITH: Validate with real customers before spending a rupee."""

        final_prompt = system_prompt.format(idea=idea, city=city, segment=segment, budget=budget)
        if context:
            final_prompt = f"WEB RESEARCH CONTEXT:\n{context[:15000]}\n\n---\n\n{final_prompt}"

        # Request JSON output
        response = model.generate_content(final_prompt)
        
        # Clean response text in case of markdown blocks
        clean_json = response.text.strip()
        if "```json" in clean_json:
            clean_json = clean_json.split("```json")[1].split("```")[0].strip()
        elif "```" in clean_json:
            clean_json = clean_json.split("```")[1].split("```")[0].strip()

        return jsonify({
            "report": clean_json,
            "sources": sources[:5]
        })

    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    # Binding to 0.0.0.0 and disabling debug for stability on Windows
    app.run(host='0.0.0.0', port=5000, debug=False)
