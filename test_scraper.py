import urllib.request
import urllib.parse
import re

def custom_search(query):
    search_results = []
    try:
        url = "https://html.duckduckgo.com/html/?q=" + urllib.parse.quote(query)
        req = urllib.request.Request(
            url, 
            data=None, 
            headers={
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Safari/537.36'
            }
        )
        html = urllib.request.urlopen(req, timeout=5).read().decode('utf-8')
        urls = re.findall(r'class="result__url"\s+href="([^"]+)"', html)
        print("Found HTML URLs:", urls)
        for u in urls:
            u = urllib.parse.unquote(u)
            if "duckduckgo.com/l/?uddg=" in u:
                match = re.search(r'uddg=([^&]+)', u)
                if match:
                    clean_url = urllib.parse.unquote(match.group(1))
                    search_results.append(clean_url)
            else:
                search_results.append(u)
    except Exception as e:
        print("Error:", e)
    return search_results

print(custom_search("ipl match"))
