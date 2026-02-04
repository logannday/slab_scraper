const https = require('https');

const VENUEPILOT_GRAPHQL = 'https://www.venuepilot.co/graphql';

// GraphQL query for fetching events (using available public fields)
const EVENTS_QUERY = `
query ($accountIds: [Int!]!, $startDate: String!, $endDate: String, $search: String, $searchScope: String, $limit: Int, $page: Int) {
  paginatedEvents(arguments: {accountIds: $accountIds, startDate: $startDate, endDate: $endDate, search: $search, searchScope: $searchScope, limit: $limit, page: $page}) {
    collection {
      id
      name
      date
      doorTime
      startTime
      endTime
      minimumAge
      promoter
      support
      description
      venue {
        id
        name
        city
        state
      }
    }
    metadata {
      totalCount
      totalPages
      currentPage
      limitValue
    }
  }
}`;

/**
 * Fetch events from VenuePilot GraphQL API
 * @param {Object} options
 * @param {number[]} options.accountIds - VenuePilot account IDs for the venue(s)
 * @param {string} options.startDate - Start date in YYYY-MM-DD format
 * @param {string} options.endDate - End date in YYYY-MM-DD format
 * @param {string} [options.search] - Optional search term
 * @param {number} [options.page] - Page number for pagination
 * @param {number} [options.limit] - Results per page
 */
async function fetchEvents(options) {
  const { accountIds, startDate, endDate, search = '', page = 1, limit = 50 } = options;

  const body = JSON.stringify({
    operationName: null,
    variables: {
      accountIds,
      startDate,
      endDate,
      search,
      searchScope: '',
      page,
      limit
    },
    query: EVENTS_QUERY
  });

  return new Promise((resolve, reject) => {
    const url = new URL(VENUEPILOT_GRAPHQL);

    const req = https.request({
      hostname: url.hostname,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; VenuePilotScraper/1.0)'
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.errors) {
            reject(new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`));
          } else {
            resolve(json.data.paginatedEvents);
          }
        } catch (e) {
          reject(new Error(`Failed to parse response: ${e.message}`));
        }
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/**
 * Format event for display
 */
function formatEvent(event) {
  const venue = event.venue || {};

  return {
    id: event.id,
    name: event.name,
    date: event.date,
    doorTime: event.doorTime,
    startTime: event.startTime,
    endTime: event.endTime,
    venue: venue.name,
    location: `${venue.city}, ${venue.state}`.trim(),
    ageRestriction: event.minimumAge ? `${event.minimumAge}+` : 'All Ages',
    promoter: event.promoter,
    support: event.support,
    description: event.description
  };
}

// Known VenuePilot venue account IDs
const KNOWN_VENUES = {
  'the-shakedown': 187,
  'wild-buffalo': 191,
};

async function main() {
  // Get current month range
  const now = new Date();
  const startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 2, 0);
  const endDate = `${endOfMonth.getFullYear()}-${String(endOfMonth.getMonth() + 1).padStart(2, '0')}-${String(endOfMonth.getDate()).padStart(2, '0')}`;

  console.log(`\n🎸 VenuePilot Event Scraper`);
  console.log(`📅 Fetching events from ${startDate} to ${endDate}\n`);

  try {
    const result = await fetchEvents({
      accountIds: Object.values(KNOWN_VENUES),
      startDate,
      endDate
    });

    console.log(`Found ${result.metadata.totalCount} events\n`);
    console.log('='.repeat(80));

    for (const event of result.collection) {
      const formatted = formatEvent(event);
      console.log(`\n${formatted.name}`);
      console.log(`   Date: ${formatted.date}`);
      console.log(`   Doors: ${formatted.doorTime} | Show: ${formatted.startTime}`);
      console.log(`   Venue: ${formatted.venue} (${formatted.location})`);
      console.log(`   Age: ${formatted.ageRestriction}`);
      if (formatted.promoter) {
        console.log(`   Promoter: ${formatted.promoter}`);
      }
      if (formatted.support) {
        console.log(`   Support: ${formatted.support}`);
      }
      console.log('-'.repeat(80));
    }

    // Save raw data to JSON
    const fs = require('fs');
    fs.writeFileSync('events.json', JSON.stringify(result, null, 2));
    console.log('\n💾 Raw data saved to events.json');

  } catch (error) {
    console.error('❌ Error:', error.message);
  }
}

// Export for use as a module
module.exports = { fetchEvents, formatEvent, KNOWN_VENUES, EVENTS_QUERY };

// Run if called directly
if (require.main === module) {
  main();
}
