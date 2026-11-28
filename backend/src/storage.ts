// Resume uploads (presigned S3 URLs) and PDF text extraction.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { extractText, getDocumentProxy } from 'unpdf';
import { HttpError } from './util.js';

const s3 = new S3Client({});
const MAX_RESUME_BYTES = 5 * 1024 * 1024;
const MAX_RESUME_CHARS = 15000;

/** Returns a URL the browser can PUT the PDF to directly. Valid for 5 minutes. */
export async function createUploadUrl(key: string): Promise<string> {
  return getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: process.env.RESUMES_BUCKET, Key: key, ContentType: 'application/pdf' }),
    { expiresIn: 300 },
  );
}

/** Downloads the uploaded PDF and pulls out its text. */
export async function extractResumeText(key: string): Promise<string> {
  let bytes: Uint8Array;
  try {
    const out = await s3.send(new GetObjectCommand({ Bucket: process.env.RESUMES_BUCKET, Key: key }));
    if ((out.ContentLength ?? 0) > MAX_RESUME_BYTES) {
      throw new HttpError(400, 'RESUME_TOO_LARGE', 'Resume must be 5 MB or smaller.');
    }
    bytes = await out.Body!.transformToByteArray();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if ((err as { name?: string }).name === 'NoSuchKey') {
      throw new HttpError(400, 'RESUME_NOT_FOUND', 'Upload not found. Please upload your resume again.');
    }
    throw err;
  }

  try {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    const clean = String(text).replace(/\s+/g, ' ').trim();
    if (clean.length < 50) {
      throw new HttpError(400, 'RESUME_UNREADABLE', 'Could not read text from this PDF. Is it a scanned image?');
    }
    return clean.slice(0, MAX_RESUME_CHARS);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'RESUME_UNREADABLE', 'Could not read this PDF. Please upload a text-based PDF.');
  }
}
