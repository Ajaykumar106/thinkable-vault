/**
 * Thinkable Vault — Zero-Dependency AWS S3 Storage Client (Signature V4)
 * Persists agreement PDFs and milestone documents when AWS env vars are present.
 */
const crypto = require('node:crypto');

function getS3Config() {
  const accessKeyId = (process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.AWS_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.AWS_REGION || 'ap-south-1').trim();
  const bucket = (process.env.AWS_S3_BUCKET || '').trim();
  return {
    configured: Boolean(accessKeyId && secretAccessKey && bucket),
    accessKeyId,
    secretAccessKey,
    region,
    bucket
  };
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

async function uploadBufferToS3(key, buffer, contentType = 'application/pdf') {
  const cfg = getS3Config();
  if (!cfg.configured) {
    return { ok: false, skipped: true, reason: 'AWS S3 env vars not configured' };
  }

  const cleanKey = String(key || '').replace(/^\/+/, '');
  const host = `${cfg.bucket}.s3.${cfg.region}.amazonaws.com`;
  const endpoint = `https://${host}/${cleanKey.split('/').map(encodeURIComponent).join('/')}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(buffer);

  const canonicalUri = '/' + cleanKey.split('/').map(encodeURIComponent).join('/');
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const kDate = hmac('AWS4' + cfg.secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      'Authorization': authorization
    },
    body: buffer
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`AWS S3 upload failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  return {
    ok: true,
    bucket: cfg.bucket,
    region: cfg.region,
    key: cleanKey,
    url: endpoint
  };
}

module.exports = {
  getS3Config,
  uploadBufferToS3
};
