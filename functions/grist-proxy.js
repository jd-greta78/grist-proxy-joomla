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
    return event.queryStringParameters.table;
  }
  const cleanPath = (event.path || '').replace(/\/+$/, '');
  const parts = cleanPath.split('/').filter(Boolean);
  const idx = parts.indexOf('grist-proxy');
  if (idx !== -1 && parts[idx + 1]) {
    return parts[idx + 1];
  }
  return parts[parts.length - 1] || 'Table1';
}

async function fetchRecords(table) {
  const url = `${GRIST_SERVER}/api/docs/${GRIST_DOC_ID}/tables/${encodeURIComponent(table)}/records`;
  const res = await axios.get(url, { headers: { Authorization: `Bearer ${GRIST_API_KEY}` } });
  return Array.isArray(res.data?.records) ? res.data.records : [];
}

async function fetchDomainsRecords() {
  for (const candidate of ['Domaines', 'Domaine']) {
    try {
      const records = await fetchRecords(candidate);
      if (records.length > 0) return records;
    } catch (_) {
      // Essaie le nom suivant
    }
  }
  return [];
}

function isActive(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'True' || v === 'TRUE';
}

function parseRefList(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter((x) => x !== 'L').map(Number).filter((n) => !Number.isNaN(n));
  return String(v)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => !Number.isNaN(n));
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: corsHeaders, body: '' };
  }

  try {
    const table = extractTableName(event);

    if (event.httpMethod === 'GET') {
      if (table === 'catalogue-particuliers') {
        const [domainRecs, formationRecs, sessionRecs] = await Promise.all([
          fetchDomainsRecords(),
          fetchRecords('Table1'),
          fetchRecords('Sessions'),
        ]);

        const formationsById = new Map(
          formationRecs.map((r) => [Number(r.id), { id: Number(r.id), ...(r.fields || {}) }])
        );

        const openSessions = sessionRecs
          .map((r) => ({ id: Number(r.id), ...(r.fields || {}) }))
          .filter((s) => {
            if (!isActive(s.Active)) return false;
            const places = typeof s.Places_disponibles === 'number'
              ? Math.max(0, s.Places_disponibles)
              : Number(s.Nb_places || 0);
            if (places <= 0) return false;
            const f = formationsById.get(Number(s.Formation));
            return Boolean(f && isActive(f.Active));
          });

        const domains = domainRecs
          .map((r) => {
            const fields = r.fields || {};
            const id = Number(r.id);
            const label = fields.Domaine || fields.Nom || fields.Titre || '';
            const icon = (fields.Icon && String(fields.Icon).trim()) || '📁';
            const count = openSessions.filter((s) => {
              const f = formationsById.get(Number(s.Formation));
              if (!f) return false;
              return parseRefList(f.Domaine).includes(id);
            }).length;

            return { id, label, icon, count };
          })
          .filter((d) => d.label !== '');

        return {
          statusCode: 200,
          headers: corsHeaders,
          body: JSON.stringify({
            domains,
            totalSessions: openSessions.length,
            formations: Array.from(formationsById.values()),
            sessions: sessionRecs.map((r) => ({ id: Number(r.id), ...(r.fields || {}) })),
          }),
        };
      }

      const records = await fetchRecords(table);
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify({ records }),
      };
    }

    if (event.httpMethod === 'POST') {
      const parsed = event.body ? JSON.parse(event.body) : {};
      const payload = Array.isArray(parsed.records)
        ? parsed
        : { records: [{ fields: parsed.fields || parsed }] };

      const gristUrl = `${GRIST_SERVER}/api/docs/${GRIST_DOC_ID}/tables/${encodeURIComponent(table)}/records`;
      const response = await axios.post(gristUrl, payload, { headers: gristHeaders });

      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify(response.data),
      };
    }

    return {
      statusCode: 405,
      headers: corsHeaders,
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  } catch (error) {
    console.error('Erreur Grist proxy:', error.response?.data || error.message);
    return {
      statusCode: 500,
      headers: corsHeaders,
      body: JSON.stringify({
        error: 'Erreur lors de la requête Grist',
        details: error.response?.data || error.message,
      }),
    };
  }
};
