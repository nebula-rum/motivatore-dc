import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createRemoteJWKSet, jwtVerify } from "jose";
import pg from "pg";
import { createGarmin } from "./lib/garmin.ts";
import { createHandler } from "./lib/handler.ts";
import { createMail } from "./lib/mail.ts";
import { createVault } from "./lib/vault.ts";

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
};

const BUCKET = "activities";
const pool = new pg.Pool({ connectionString: env("DATABASE_URL"), max: 3 });
const s3 = new S3Client({ forcePathStyle: true }); // address and keys come from the AWS_* variables Neon sets
const jwks = createRemoteJWKSet(new URL(env("NEON_AUTH_JWKS_URL")));
const issuer = new URL(env("NEON_AUTH_BASE_URL")).origin;

const handle = createHandler({
  db: pool,
  store: {
    async put(key, body) {
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body }));
    },
    async get(key) {
      try {
        const object = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
        return (await object.Body?.transformToByteArray()) ?? null;
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    },
  },
  garmin: (key) => createGarmin(key),
  vault: createVault(env("CONNECTIONS_SECRET")),
  mail: createMail(),
  siteUrl: env("SITE_URL"),
  async verifyUser(request) {
    const token = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer });
      return payload.sub ?? null;
    } catch {
      return null;
    }
  },
  allowedOrigins: env("ALLOWED_ORIGINS").split(",").map((origin) => origin.trim()),
});

export default { fetch: handle };
