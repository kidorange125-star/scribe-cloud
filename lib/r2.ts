import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

/**
 * Object bytes are proxied through this backend rather than handed to the client
 * with a presigned URL. Quota is only trustworthy if the server sees every write,
 * and notes are kilobytes, so there is no bandwidth argument for the alternative.
 */
const accountId = process.env.R2_ACCOUNT_ID ?? "";
export const BUCKET = process.env.R2_BUCKET ?? "scribe-notes";

export const r2Configured = () =>
  Boolean(process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && accountId);

let client: S3Client | null = null;

function s3(): S3Client {
  if (!client) {
    client = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID!,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
      },
    });
  }
  return client;
}

export const noteKey = (accountId: string, noteId: string) => `${accountId}/${noteId}.txt`;

export async function putNote(key: string, text: string): Promise<void> {
  await s3().send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: Buffer.from(text, "utf8"),
      ContentType: "text/plain; charset=utf-8",
    })
  );
}

export async function getNote(key: string): Promise<string> {
  const res = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  return (await res.Body?.transformToString("utf-8")) ?? "";
}

export async function deleteNote(key: string): Promise<void> {
  await s3().send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}
