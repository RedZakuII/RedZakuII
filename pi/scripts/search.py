"""Search public sources only. Never follow arbitrary result links automatically."""
import sys, urllib.parse, urllib.request, xml.etree.ElementTree as ET

query = sys.stdin.read().strip()
if not query or len(query) > 300:
    sys.exit('Provide a public query of 1–300 characters')
url = 'https://www.bing.com/search?' + urllib.parse.urlencode({'format':'rss', 'q':query})
try:
    with urllib.request.urlopen(url, timeout=12) as response:
        items = ET.fromstring(response.read(500000)).findall('./channel/item')
except (OSError, ET.ParseError) as err:
    sys.exit(f'Search unavailable: {err}')
if not items:
    sys.exit('No search results returned')
for item in items[:8]:
    print(*(item.findtext(key, '')[:600] for key in ('title','link','description')), sep='\n', end='\n\n')
