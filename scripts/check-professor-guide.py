"""Browser layout and calculator verification. Uses installed Chrome and Playwright."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True, timeout=20000)
    page = browser.new_page(viewport={'width': 1440, 'height': 1100})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto((root / 'public/project-explained.html').as_uri())
    assert page.locator('.flow svg').count() == 9
    assert page.locator('article table').count() == 21
    assert page.locator('article h2').count() == 14
    assert '25 tiles' in page.locator('#calc-results').inner_text()
    page.select_option('#detail', '13')
    assert '81 tiles' in page.locator('#calc-results').inner_text()
    page.select_option('#cell', '50')
    result = page.locator('#calc-results').inner_text()
    assert '30 km' in result and '0.0025 km' in result
    page.select_option('#cell', '75')
    assert '39.975 km' in page.locator('#calc-results').inner_text()
    page.select_option('#domain', '60')
    page.select_option('#cell', '200')
    assert 'loading is blocked' in page.locator('#calc-results').inner_text()
    # Verify every TOC link resolves, and SVG labels fit their node rectangles.
    assert page.evaluate('''() => [...document.querySelectorAll('nav a')].every(a=>document.getElementById(decodeURIComponent(a.hash.slice(1))))''')
    assert page.evaluate('''() => [...document.querySelectorAll('.flow svg')].every(svg=>{
      const boxes=[...svg.querySelectorAll('rect')].map(r=>r.getBBox());
      return [...svg.querySelectorAll('text')].every(t=>{const b=t.getBBox();return boxes.some(r=>b.x>=r.x-1&&b.x+b.width<=r.x+r.width+1&&b.y>=r.y-1&&b.y+b.height<=r.y+r.height+1);});
    })''')
    for width in [390, 768, 1440]:
        page.set_viewport_size({'width': width, 'height': 1000})
        assert page.locator('body').evaluate('(el)=>el.scrollWidth') <= width
    page.emulate_media(media='print')
    assert page.locator('.flow-image').first.is_visible()
    assert not page.locator('nav').is_visible()
    assert not errors, errors
    browser.close()
print('Passed: 9 diagrams, 14 sections, 21 tables, all anchors, node-label bounds, calculator counts/caps, three viewport widths, print styles, no JS errors.')
