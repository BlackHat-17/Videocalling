/**
 * MinIO client wrapper.
 * Full implementation in Task 9.
 */
import { Client } from "minio";
import { Readable } from "stream";
import { config } from "../shared/config";
import { logger } from "../shared/logger";

export const minioClient = new Client({
  endPoint: config.MINIO_ENDPOINT,
  port: config.MINIO_PORT,
  useSSL: config.MINIO_USE_SSL,
  accessKey: config.MINIO_ACCESS_KEY,
  secretKey: config.MINIO_SECRET_KEY,
});

export async function ensureBucket(bucketName: string): Promise<void> {
  const exists = await minioClient.bucketExists(bucketName);
  if (!exists) {
    await minioClient.makeBucket(bucketName, "us-east-1");
    logger.info({ service: "minio", message: `Bucket created: ${bucketName}` });
  }
}

export async function uploadFile(
  bucket: string,
  key: string,
  stream: Readable | Buffer,
  size: number,
  contentType: string
): Promise<void> {
  await ensureBucket(bucket);
  await minioClient.putObject(bucket, key, stream, size, { "Content-Type": contentType });
}

export async function getPresignedUrl(
  bucket: string,
  key: string,
  expirySeconds = 3600
): Promise<string> {
  return minioClient.presignedGetObject(bucket, key, expirySeconds);
}

export async function deleteFile(bucket: string, key: string): Promise<void> {
  await minioClient.removeObject(bucket, key);
}
