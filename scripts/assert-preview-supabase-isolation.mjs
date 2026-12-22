// Preview-only isolation guard: never allow an unconfigured Vercel preview
// to use the application's historical production Supabase defaults.
// Production configuration and local disposable CI are not changed.
import assert from 'node:assert/strict';
const acceptanceBranch = 'integration/emr-prototype-production-reconcile-20261109';
const acceptanceHost = 'xvxccovlvbtfunxxlksu.supabase.co';
const correctionBranch = 'codex/emr-acceptance-ci-isolation-20261210';
const productionHost = 'ufyopuunkprfpcprfngk.supabase.co';
// Do not allow a clinic preview to use databases owned by another application.
// The existing legacy clinic preview may still build for read-only inspection;
// hosted clinical acceptance independently excludes that branch as well.
const unrelatedHosts = new Set([
  'xqzhxzhslnysvoqlrrmf.supabase.co',
  'tfhzuuwpesvqbcdybuvf.supabase.co',
  'zuvquwulmijsnicqwzyd.supabase.co',
  'arxwvvjrmluotskzmlgi.supabase.co',
  'qtsyxxwgncraezdnhdce.supabase.co', // OmniCore Staging; never a clinic target.
]);
function assertPreviewIsolation(env) {
  if (env.VERCEL_ENV !== 'preview') return;
  // The review-only correction branch has no hosted database authorization.
  if (env.VERCEL_GIT_COMMIT_REF === correctionBranch) throw new Error('Review-only branch: hosted preview is intentionally disabled.');
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const raw = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw?.trim() || !key?.trim()) throw new Error('Preview requires explicit Supabase URL and publishable key.');
  let url;
  try { url = new URL(raw); } catch { throw new Error('Preview Supabase URL is invalid.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      url.pathname !== '/' || url.search || url.hash ||
      !/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname) || (url.hostname === productionHost || unrelatedHosts.has(url.hostname))) {
    throw new Error('Preview must target a distinct hosted Supabase project.');
  }
  if (env.VERCEL_GIT_COMMIT_REF === acceptanceBranch && url.hostname !== acceptanceHost) {
    throw new Error('EMR acceptance must use its explicitly authorized Supabase project.');
  }
  // NEXT_PUBLIC variables are embedded in browser bundles. Never accept a
  // service-role/secret key here. Legacy anon JWTs must also match the URL ref.
  if (key !== key.trim()) throw new Error('Preview public key has surrounding whitespace.');
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return;
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) {
    let claims;
    try { claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')); }
    catch { throw new Error('Preview requires a Supabase publishable or legacy anon key.'); }
    if (claims?.role === 'anon' && claims?.ref === url.hostname.split('.')[0]) return;
  }
  throw new Error('Preview requires a Supabase publishable or matching legacy anon key.');
}
// Pure checks; never contact a database or expose a key in build output.
const valid = { VERCEL_ENV: 'preview', NEXT_PUBLIC_SUPABASE_URL: 'https://isolatedfixture00000.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fictional_test_key' };
assert.doesNotThrow(() => assertPreviewIsolation(valid));
assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: '' }));
assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' }));
assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://' + productionHost }));
for (const host of unrelatedHosts) {
  assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://' + host }));
}
assert.doesNotThrow(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://aibusnrivvutadigoisb.supabase.co' }));
assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://example.com' }));
assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: 'http://isolatedfixture00000.supabase.co' }));
assert.throws(() => assertPreviewIsolation({ ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://isolatedfixture00000.supabase.co/other' }));
// Synthetic JWT payloads exercise configuration checks only; they are not credentials.
const fakeJwt = (role, ref) => 'e30.' + Buffer.from(JSON.stringify({role,ref})).toString('base64url') + '.fictional';
const fixtureRef = 'isolatedfixture00000';
assert.doesNotThrow(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fakeJwt('anon', fixtureRef)}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fakeJwt('service_role', fixtureRef)}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fakeJwt('anon', 'ufyopuunkprfpcprfngk')}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fictional'}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'arbitrary-key'}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'e30.invalid.fictional'}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ' ' + valid.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}));
assert.throws(() => assertPreviewIsolation({...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://shortref.supabase.co'}));
assert.doesNotThrow(() => assertPreviewIsolation({ VERCEL_ENV: 'production' }));
assert.doesNotThrow(() => assertPreviewIsolation({}));
const exactAcceptance = { ...valid, VERCEL_GIT_COMMIT_REF: acceptanceBranch, NEXT_PUBLIC_SUPABASE_URL: 'https://' + acceptanceHost };
assert.doesNotThrow(() => assertPreviewIsolation(exactAcceptance));
assert.throws(() => assertPreviewIsolation({ ...exactAcceptance, NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL }));
assert.throws(() => assertPreviewIsolation({ ...exactAcceptance, NEXT_PUBLIC_SUPABASE_URL: 'https://aibusnrivvutadigoisb.supabase.co' }));
assert.throws(() => assertPreviewIsolation({ ...exactAcceptance, VERCEL_GIT_COMMIT_REF: correctionBranch }));
assertPreviewIsolation(process.env);
console.log('Preview isolation guard: twenty-seven configuration checks passed.');
