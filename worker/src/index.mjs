const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const MAX_PARTICIPANTS = 100;
const MAX_BODY_BYTES = 16_384;
const RESULT_LIFETIME_MS = 180 * 24 * 60 * 60 * 1000;

function makeError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function jsonResponse(data, status, origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin'
  };

  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }

  return new Response(JSON.stringify(data), { status, headers });
}

export function validateParticipants(participants) {
  if (!Array.isArray(participants) || participants.length < 3 || participants.length > MAX_PARTICIPANTS) {
    throw makeError(`Informe de 3 a ${MAX_PARTICIPANTS} participantes.`);
  }

  const normalized = participants.map(participant => {
    if (typeof participant !== 'string') {
      throw makeError('Todos os participantes precisam ter um nome válido.');
    }

    const name = participant.trim();
    if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
      throw makeError('Os nomes devem ter até 80 caracteres e não podem estar vazios.');
    }
    return name;
  });

  const uniqueNames = new Set(normalized.map(name => name.normalize('NFC').toLocaleLowerCase('pt-BR')));
  if (uniqueNames.size !== normalized.length) {
    throw makeError('A lista não pode conter nomes repetidos.');
  }

  return normalized;
}

function randomIndex(max) {
  const range = 0x1_0000_0000;
  const limit = Math.floor(range / max) * max;
  const value = new Uint32Array(1);

  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);

  return value[0] % max;
}

export function createDerangement(names) {
  for (let attempt = 0; attempt < 4096; attempt++) {
    const shuffled = [...names];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const otherIndex = randomIndex(index + 1);
      [shuffled[index], shuffled[otherIndex]] = [shuffled[otherIndex], shuffled[index]];
    }

    if (shuffled.every((friend, index) => friend !== names[index])) {
      return shuffled;
    }
  }

  throw makeError('Não foi possível gerar um sorteio válido. Tente novamente.', 500);
}

export function createToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function createDraw(request, env, origin) {
  if (!(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
    return jsonResponse({ error: 'Envie a lista em formato JSON.' }, 415, origin);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'A lista enviada é muito grande.' }, 413, origin);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch (error) {
    return jsonResponse({ error: 'A lista enviada não é um JSON válido.' }, 400, origin);
  }

  try {
    const participants = validateParticipants(body?.participants);
    const friends = createDerangement(participants);
    const createdAt = Date.now();
    const links = participants.map(name => ({ name, token: createToken() }));

    await env.DB.prepare('DELETE FROM results WHERE created_at < ?')
      .bind(createdAt - RESULT_LIFETIME_MS)
      .run();

    await env.DB.batch(links.map((link, index) => env.DB.prepare(
      'INSERT INTO results (token, participant, friend, created_at) VALUES (?, ?, ?, ?)'
    ).bind(link.token, link.name, friends[index], createdAt)));

    return jsonResponse({ links }, 201, origin);
  } catch (error) {
    const status = error.status || 500;
    const message = status === 400 ? error.message : 'Não foi possível salvar o sorteio.';
    return jsonResponse({ error: message }, status, origin);
  }
}

async function getResult(token, env, origin) {
  if (!TOKEN_PATTERN.test(token)) {
    return jsonResponse({ error: 'Link inválido.' }, 400, origin);
  }

  let result;
  try {
    result = await env.DB.prepare(
      'SELECT participant, friend FROM results WHERE token = ? AND created_at >= ?'
    ).bind(token, Date.now() - RESULT_LIFETIME_MS).first();
  } catch (error) {
    return jsonResponse({ error: 'Não foi possível consultar o resultado.' }, 500, origin);
  }

  if (!result) {
    return jsonResponse({ error: 'Resultado não encontrado.' }, 404, origin);
  }

  return jsonResponse({ participant: result.participant, friend: result.friend }, 200, origin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin && origin !== env.SITE_ORIGIN) {
      return jsonResponse({ error: 'Origem não permitida.' }, 403, null);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin || env.SITE_ORIGIN,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
          'Vary': 'Origin'
        }
      });
    }

    if (!env.DB) {
      return jsonResponse({ error: 'Banco de dados não configurado.' }, 503, origin);
    }

    const url = new URL(request.url);
    if (url.pathname === '/api/draw' && request.method === 'POST') {
      return createDraw(request, env, origin);
    }

    const resultMatch = url.pathname.match(/^\/api\/result\/([^/]+)$/);
    if (resultMatch && request.method === 'GET') {
      return getResult(resultMatch[1], env, origin);
    }

    return jsonResponse({ error: 'Endpoint não encontrado.' }, 404, origin);
  }
};