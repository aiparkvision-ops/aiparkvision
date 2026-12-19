// Tiny Upstash Redis client (REST). No packages needed - uses the built-in fetch.
// Vercel adds these environment variables when you connect an Upstash Redis database:
//   KV_REST_API_URL + KV_REST_API_TOKEN   (or)   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function call(path, body) {
  if (!URL_ || !TOKEN) throw new Error('Redis is not connected (missing KV_REST_API_URL / KV_REST_API_TOKEN).');
  const r = await fetch(URL_.replace(/\/$/, '') + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('Redis error ' + r.status);
  return r.json();
}

// one command:  await cmd('GET', 'key')
async function cmd(...args) {
  const j = await call('', args.map(String));
  if (j.error) throw new Error(j.error);
  return j.result;
}

// many commands in one network trip:  await pipe([['GET','a'],['GET','b']])
async function pipe(list) {
  const j = await call('/pipeline', list.map((c) => c.map(String)));
  return j.map((x) => { if (x.error) throw new Error(x.error); return x.result; });
}

module.exports = { cmd, pipe };
