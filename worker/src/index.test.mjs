import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { createDerangement, createToken, validateParticipants } from './index.mjs';

function createFakeDatabase() {
  const rows = new Map();

  return {
    prepare(sql) {
      const statement = {
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async run() {
          if (sql.startsWith('DELETE')) {
            for (const [token, row] of rows) {
              if (row.created_at < this.values[0]) rows.delete(token);
            }
          } else if (sql.startsWith('INSERT')) {
            const [token, participant, friend, created_at] = this.values;
            rows.set(token, { participant, friend, created_at });
          }
          return { success: true };
        },
        async first() {
          const row = rows.get(this.values[0]);
          if (!row || row.created_at < this.values[1]) return null;
          return { participant: row.participant, friend: row.friend };
        }
      };
      return statement;
    },
    async batch(statements) {
      return Promise.all(statements.map(statement => statement.run()));
    }
  };
}

test('creates a unique assignment with no one drawing themselves', () => {
  const participants = ['Ana', 'Bia', 'Caio', 'Davi', 'Eva', 'Fê', 'Gui', 'Ivo', 'Lia', 'Rui'];

  for (let attempt = 0; attempt < 100; attempt++) {
    const friends = createDerangement(participants);
    assert.equal(friends.length, participants.length);
    assert.deepEqual(new Set(friends), new Set(participants));
    assert.ok(friends.every((friend, index) => friend !== participants[index]));
  }
});

test('trims valid participant names', () => {
  assert.deepEqual(validateParticipants([' Ana ', 'Bia', 'Caio']), ['Ana', 'Bia', 'Caio']);
});

test('rejects too few and duplicate participants', () => {
  assert.throws(() => validateParticipants(['Ana', 'Bia']));
  assert.throws(() => validateParticipants(['Ana', 'ana', 'Bia']));
});

test('creates URL-safe opaque tokens', () => {
  const token = createToken();
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
});

test('draw API returns opaque links and resolves each result from storage', async () => {
  const siteOrigin = 'https://mvreis1.github.io';
  const env = { DB: createFakeDatabase(), SITE_ORIGIN: siteOrigin };
  const participants = ['Ana', 'Bia', 'Caio', 'Davi'];
  const drawRequest = new Request('https://api.example/api/draw', {
    method: 'POST',
    headers: { Origin: siteOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ participants })
  });

  const drawResponse = await worker.fetch(drawRequest, env);
  assert.equal(drawResponse.status, 201);
  const draw = await drawResponse.json();
  assert.equal(draw.links.length, participants.length);

  const friends = [];
  for (const link of draw.links) {
    assert.deepEqual(Object.keys(link).sort(), ['name', 'token']);
    const resultUrl = `https://site.example/resultado.html?token=${link.token}`;
    const parsedUrl = new URL(resultUrl);
    assert.deepEqual([...parsedUrl.searchParams.keys()], ['token']);

    const resultResponse = await worker.fetch(new Request(`https://api.example/api/result/${link.token}`, {
      headers: { Origin: siteOrigin }
    }), env);
    assert.equal(resultResponse.status, 200);
    const result = await resultResponse.json();
    assert.equal(result.participant, link.name);
    assert.notEqual(result.friend, link.name);
    friends.push(result.friend);
  }

  assert.deepEqual(new Set(friends), new Set(participants));
});