const { chromium } = require('playwright');

async function discoverVenuePilotAPI() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const apiCalls = [];

  // Intercept all network requests
  page.on('request', request => {
    const url = request.url();
    // Filter for API-like requests (exclude static assets)
    if (
      (url.includes('api') ||
       url.includes('graphql') ||
       url.includes('.json') ||
       url.includes('venuepilot') ||
       url.includes('handstamp')) &&
      !url.includes('.js') &&
      !url.includes('.css') &&
      !url.includes('.png') &&
      !url.includes('.jpg') &&
      !url.includes('.woff')
    ) {
      console.log('\n📤 REQUEST:', request.method(), url);
      if (request.postData()) {
        console.log('   Body:', request.postData().substring(0, 500));
      }
    }
  });

  // Intercept all responses
  page.on('response', async response => {
    const url = response.url();
    const contentType = response.headers()['content-type'] || '';

    // Capture JSON responses that look like API calls
    if (
      contentType.includes('application/json') ||
      url.includes('api') ||
      url.includes('graphql')
    ) {
      try {
        const body = await response.text();
        const data = {
          url: url,
          status: response.status(),
          contentType: contentType,
          bodyPreview: body.substring(0, 1000)
        };
        apiCalls.push(data);

        console.log('\n📥 RESPONSE:', response.status(), url);
        console.log('   Content-Type:', contentType);
        console.log('   Body preview:', body.substring(0, 500));
      } catch (e) {
        // Some responses can't be read
      }
    }
  });

  console.log('🚀 Loading Shakedown calendar page...\n');

  // Navigate to the calendar page
  await page.goto('https://wildbuffalo.net/#/calendar', {
    waitUntil: 'networkidle',
    timeout: 60000
  });

  // Wait a bit for any lazy-loaded content
  console.log('\n⏳ Waiting for dynamic content...\n');
  await page.waitForTimeout(5000);

  // Try scrolling to trigger lazy loading
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(2000);

  // Take a screenshot to see what loaded
  await page.screenshot({ path: 'calendar-screenshot.png', fullPage: true });
  console.log('\n📸 Screenshot saved to calendar-screenshot.png');

  // Get the page HTML to see what's rendered
  const html = await page.content();

  // Look for embedded data in the page
  const scripts = await page.$$eval('script', scripts =>
    scripts.map(s => s.innerHTML).filter(s =>
      s.includes('event') ||
      s.includes('calendar') ||
      s.includes('__NUXT__') ||
      s.includes('window.__')
    )
  );

  if (scripts.length > 0) {
    console.log('\n📜 Found embedded script data:');
    scripts.forEach((script, i) => {
      console.log(`\n--- Script ${i + 1} (first 1000 chars) ---`);
      console.log(script.substring(0, 1000));
    });
  }

  // Look for any iframes that might contain the calendar
  const iframes = await page.$$eval('iframe', iframes =>
    iframes.map(f => ({ src: f.src, id: f.id, class: f.className }))
  );

  if (iframes.length > 0) {
    console.log('\n🖼️ Found iframes:', JSON.stringify(iframes, null, 2));
  }

  // Summary
  console.log('\n\n========== SUMMARY ==========');
  console.log(`Total API calls captured: ${apiCalls.length}`);

  if (apiCalls.length > 0) {
    console.log('\nUnique API endpoints:');
    const uniqueUrls = [...new Set(apiCalls.map(c => c.url))];
    uniqueUrls.forEach(url => console.log('  -', url));
  }

  // Save full results
  const fs = require('fs');
  fs.writeFileSync('api-discovery-results.json', JSON.stringify({
    apiCalls,
    iframes,
    timestamp: new Date().toISOString()
  }, null, 2));
  console.log('\n💾 Full results saved to api-discovery-results.json');

  await browser.close();
}

discoverVenuePilotAPI().catch(console.error);
