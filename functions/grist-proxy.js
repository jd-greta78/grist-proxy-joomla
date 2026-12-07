const axios = require('axios');

const GRIST_API_KEY = process.env.GRIST_API_KEY;
const GRIST_SERVER = 'https://grist.numerique.gouv.fr/o/greta78';
const GRIST_DOC_ID = '4qw5vaYoXKN3xDD6mbxq66';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json',
};

const gristHeaders = {
  Authorization: `Bearer ${GRIST_API_KEY}`,
  'Content-Type': 'application/json',
};

function extractTableName(event) {
  if (event.queryStringParameters && event.queryStringParameters.table) {
    return String(event.queryStringParameters.table).trim();
  }

  const parts = (event.path || '')
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== 'grist-proxy' && p !== '.netlify' && p !== 'functions');

  return parts.length > 0 ? parts[parts.length - 1] : 'Table1';
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: corsHeaders, body: '' };
  }

  const table = extractTableName(event);
  const gristUrl = `${GRIST_SERVER}/api/docs/${GRIST_DOC_ID}/tables/${encodeURIComponent(table)}/records`;

  try {
    let response;
    if (event.httpMethod === 'GET') {
      response = await axios.get(gristUrl, {
        headers: { Authorization: `Bearer ${GRIST_API_KEY}` },
      });
    } else if (event.httpMethod === 'POST') {
      const parsed = event.body ? JSON.parse(event.body) : {};
      const payload = Array.isArray(parsed.records)
        ? parsed
        : { records: [{ fields: parsed.fields || parsed }] };

      response = await axios.post(gristUrl, payload, { headers: gristHeaders });
    } else {
      return {
        statusCode: 405,
        headers: corsHeaders,
        body: JSON.stringify({ error: 'Method not allowed' }),
      };
    }

    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify(response.data),
    };
  } catch (error) {
    console.error('Erreur Grist:', error.response?.data || error.message);
    return {
      statusCode: error.response?.status || 500,
      headers: corsHeaders,
      body: JSON.stringify({
        error: 'Erreur lors de la requête Grist',
        tableRequested: table,
        details: error.response?.data || error.message,
      }),
    };
  }
};
