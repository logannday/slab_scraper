const express = require('express');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { fetchEvents, formatEvent } = require('./scraper');

const app = express();
const PORT = 3000;
const VENUES_FILE = path.join(__dirname, 'venues.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Load venues from file
function loadVenues() {
  if (fs.existsSync(VENUES_FILE)) {
    return JSON.parse(fs.readFileSync(VENUES_FILE, 'utf8'));
  }
  return [];
}

// Save venues to file
function saveVenues(venues) {
  fs.writeFileSync(VENUES_FILE, JSON.stringify(venues, null, 2));
}

// GET /api/venues - List saved venues
app.get('/api/venues', (req, res) => {
  res.json(loadVenues());
});

// POST /api/venues/discover - Discover venue from URL
app.post('/api/venues/discover', async (req, res) => {
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  try {
    const venue = await discoverVenue(url);
    if (!venue) {
      return res.status(404).json({ error: 'Could not find VenuePilot data for this URL' });
    }

    const venues = loadVenues();

    // Check if already exists
    if (venues.some(v => v.accountId === venue.accountId)) {
      return res.status(409).json({ error: 'Venue already added', venue });
    }

    venues.push(venue);
    saveVenues(venues);
    res.json(venue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/venues/:accountId - Remove a venue
app.delete('/api/venues/:accountId', (req, res) => {
  const accountId = parseInt(req.params.accountId);
  let venues = loadVenues();
  const initial = venues.length;
  venues = venues.filter(v => v.accountId !== accountId);

  if (venues.length === initial) {
    return res.status(404).json({ error: 'Venue not found' });
  }

  saveVenues(venues);
  res.json({ success: true });
});

// GET /api/events - Fetch events from all venues
app.get('/api/events', async (req, res) => {
  const venues = loadVenues();
  if (venues.length === 0) {
    return res.json([]);
  }

  const now = new Date();
  const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 2, 0);
  const endDate = `${endOfMonth.getFullYear()}-${String(endOfMonth.getMonth() + 1).padStart(2, '0')}-${String(endOfMonth.getDate()).padStart(2, '0')}`;

  try {
    const result = await fetchEvents({
      accountIds: venues.map(v => v.accountId),
      startDate,
      endDate
    });

    const events = result.collection.map(formatEvent);
    events.sort((a, b) => new Date(a.date) - new Date(b.date));
    res.json(events);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/events/csv - Export events as CSV
app.get('/api/events/csv', async (req, res) => {
  const venues = loadVenues();
  if (venues.length === 0) {
    return res.status(400).json({ error: 'No venues configured' });
  }

  const now = new Date();
  const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 2, 0);
  const endDate = `${endOfMonth.getFullYear()}-${String(endOfMonth.getMonth() + 1).padStart(2, '0')}-${String(endOfMonth.getDate()).padStart(2, '0')}`;

  try {
    const result = await fetchEvents({
      accountIds: venues.map(v => v.accountId),
      startDate,
      endDate
    });

    const events = result.collection.map(formatEvent);
    events.sort((a, b) => new Date(a.date) - new Date(b.date));

    // Build CSV
    const headers = ['Date', 'Venue', 'Event Name', 'Doors', 'Show Time', 'Age', 'Description'];
    const rows = events.map(e => [
      e.date,
      e.venue,
      e.name,
      e.doorTime,
      e.startTime,
      e.ageRestriction,
      stripHtml(e.description || '')
    ]);

    const csv = [
      headers.join(','),
      ...rows.map(row => row.map(escapeCsv).join(','))
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="events.csv"');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Discover VenuePilot account ID from a venue URL
async function discoverVenue(url) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  let accountId = null;
  let venueName = null;

  // Intercept GraphQL requests to find account ID
  page.on('request', request => {
    if (request.url().includes('venuepilot.co/graphql')) {
      const postData = request.postData();
      if (postData) {
        try {
          const data = JSON.parse(postData);
          if (data.variables?.accountIds?.[0]) {
            accountId = data.variables.accountIds[0];
          }
        } catch (e) {}
      }
    }
  });

  // Intercept responses to get venue name
  page.on('response', async response => {
    if (response.url().includes('venuepilot.co/graphql')) {
      try {
        const data = await response.json();
        const venue = data.data?.paginatedEvents?.collection?.[0]?.venue;
        if (venue?.name) {
          venueName = venue.name;
        }
      } catch (e) {}
    }
  });

  try {
    // Normalize URL and add calendar hash
    let calendarUrl = url.replace(/\/$/, '');
    if (!calendarUrl.includes('#')) {
      calendarUrl += '/#/calendar';
    }

    await page.goto(calendarUrl, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);
  } catch (e) {
    // Page might timeout but we may still have captured the data
  }

  await browser.close();

  if (accountId) {
    return {
      accountId,
      name: venueName || `Venue ${accountId}`,
      url: url.replace(/\/$/, '')
    };
  }

  return null;
}

// Helper: Strip HTML tags
function stripHtml(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

// Helper: Escape CSV field
function escapeCsv(field) {
  const str = String(field);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
