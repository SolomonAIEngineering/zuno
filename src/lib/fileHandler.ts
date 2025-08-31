import { Attachment } from "../schemas";

// Provider interface for attachment operations (read-only)
export interface AttachmentProvider {
  getAttachments(
    entityType: string,
    entityId: string,
    attachmentType?: string
  ): Promise<Attachment[]>;
  getAttachment(id: string): Promise<Attachment>;
  downloadAttachment(id: string): Promise<ReadableStream | null>;
  getAttachmentMetadata(id: string): Promise<any>;
  generateSignedUrl?(attachmentId: string, expiresIn?: number): Promise<string>;
  streamAttachment?(attachmentId: string): Promise<ReadableStream>;
}

// Attachment proxy handler - forwards read operations to ERP providers
export class AttachmentProxyHandler {
  private providers: Map<string, AttachmentProvider> = new Map();

  constructor(private env: any) {}

  // Register a provider for attachment handling
  registerProvider(name: string, provider: AttachmentProvider) {
    this.providers.set(name, provider);
  }

  // Get attachments for entity from ERP
  async getAttachments(
    provider: string,
    entityType: string,
    entityId: string,
    attachmentType?: string
  ): Promise<Attachment[]> {
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} not found`);
    }

    return await providerInstance.getAttachments(
      entityType,
      entityId,
      attachmentType
    );
  }

  // Get single attachment from ERP
  async getAttachment(
    provider: string,
    attachmentId: string
  ): Promise<Attachment> {
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} not found`);
    }

    return await providerInstance.getAttachment(attachmentId);
  }

  // Download file from ERP via provider
  async downloadFile(
    provider: string,
    attachmentId: string
  ): Promise<ReadableStream | null> {
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} not found`);
    }

    return await providerInstance.downloadAttachment(attachmentId);
  }

  // Get file metadata from ERP
  async getFileMetadata(provider: string, attachmentId: string): Promise<any> {
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} not found`);
    }

    return await providerInstance.getAttachmentMetadata(attachmentId);
  }

  // Generate signed URL if supported by ERP
  async generateSignedUrl(
    provider: string,
    attachmentId: string,
    expiresIn: number = 3600
  ): Promise<string> {
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} not found`);
    }

    if (providerInstance.generateSignedUrl) {
      return await providerInstance.generateSignedUrl(attachmentId, expiresIn);
    }

    // Fallback to getting attachment metadata for URL
    const metadata = await this.getFileMetadata(provider, attachmentId);
    return metadata.url || metadata.downloadUrl;
  }

  // Proxy streaming for large files
  async streamFile(
    provider: string,
    attachmentId: string
  ): Promise<ReadableStream> {
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} not found`);
    }

    if (providerInstance.streamAttachment) {
      return await providerInstance.streamAttachment(attachmentId);
    }

    // Fallback to regular download
    const stream = await this.downloadFile(provider, attachmentId);
    if (!stream) {
      throw new Error("Failed to stream file");
    }
    return stream;
  }
}

// Helper function to create attachment proxy handler
export function createFileHandler(env: any): AttachmentProxyHandler {
  return new AttachmentProxyHandler(env);
}

// Export the proxy handler as default
export { AttachmentProxyHandler as default };

// Simple local upload stub to satisfy AttachmentSchema until storage is wired
export async function uploadFile(params: {
  file: File;
  filename: string;
  mimeType: string;
  size: number;
  entityType: string;
  entityId: string;
  attachmentType?: string;
  description?: string;
  isPublic: boolean;
}): Promise<Attachment> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  return {
    id,
    filename: params.filename,
    originalFilename: params.filename,
    mimeType: params.mimeType,
    size: params.size,
    url: `https://files.local/${id}`,
    downloadUrl: `https://files.local/${id}`,
    entityType: params.entityType as any,
    entityId: params.entityId,
    attachmentType: params.attachmentType as any,
    description: params.description,
    isPublic: params.isPublic,
    createdAt: now,
    updatedAt: now,
  };
}

// Resumable upload support using Cloudflare R2 multipart uploads and KV for session state
type UploadSession = {
  id: string;
  key: string;
  uploadId: string;
  entityType: string;
  entityId: string;
  filename: string;
  mimeType: string;
  size?: number;
  isPublic: boolean;
  parts: Record<number, string>; // partNumber -> etag
  createdAt: string;
  expiresAt: string;
};

export async function initResumableUpload(
  env: any,
  params: {
    filename: string;
    mimeType: string;
    size?: number;
    entityType: string;
    entityId: string;
    isPublic: boolean;
    attachmentType?: string;
    description?: string;
  }
): Promise<{ sessionId: string; uploadId: string; key: string }> {
  const bucket: any = env.FILES_BUCKET;
  if (!bucket) {
    throw new Error("FILES_BUCKET binding is missing");
  }
  const sessionId = crypto.randomUUID();
  const key = `attachments/${params.entityType}/${params.entityId}/${sessionId}-${params.filename}`;
  const multipart = await bucket.createMultipartUpload(key, {
    httpMetadata: { contentType: params.mimeType },
    customMetadata: {
      entityType: params.entityType,
      entityId: params.entityId,
      filename: params.filename,
      attachmentType: params.attachmentType || "",
      description: params.description || "",
    },
  });
  const now = new Date();
  const session: UploadSession = {
    id: sessionId,
    key,
    uploadId: multipart.uploadId,
    entityType: params.entityType,
    entityId: params.entityId,
    filename: params.filename,
    mimeType: params.mimeType,
    size: params.size,
    isPublic: params.isPublic,
    parts: {},
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  };
  if (!env.CACHE) {
    throw new Error("CACHE KV binding is missing");
  }
  await env.CACHE.put(`upload:${sessionId}`, JSON.stringify(session), {
    expirationTtl: 24 * 60 * 60,
  });
  return { sessionId, uploadId: multipart.uploadId, key };
}

export async function uploadResumablePart(
  env: any,
  sessionId: string,
  partNumber: number,
  data: ArrayBuffer | ReadableStream
): Promise<{ etag: string }> {
  const bucket: any = env.FILES_BUCKET;
  if (!bucket) {
    throw new Error("FILES_BUCKET binding is missing");
  }
  const sessionRaw = await env.CACHE.get(`upload:${sessionId}`);
  if (!sessionRaw) {
    throw new Error("Upload session not found");
  }
  const session: UploadSession = JSON.parse(sessionRaw);
  const result = await bucket.uploadPart(
    session.key,
    session.uploadId,
    partNumber,
    data
  );
  const etag: string = result.etag || result.ETag || result;
  session.parts[partNumber] = etag;
  await env.CACHE.put(`upload:${sessionId}`, JSON.stringify(session), {
    expirationTtl: 24 * 60 * 60,
  });
  return { etag };
}

export async function completeResumableUpload(
  env: any,
  sessionId: string
): Promise<Attachment> {
  const bucket: any = env.FILES_BUCKET;
  if (!bucket) {
    throw new Error("FILES_BUCKET binding is missing");
  }
  const sessionRaw = await env.CACHE.get(`upload:${sessionId}`);
  if (!sessionRaw) {
    throw new Error("Upload session not found");
  }
  const session: UploadSession = JSON.parse(sessionRaw);
  const parts = Object.keys(session.parts)
    .map((n) => parseInt(n, 10))
    .sort((a, b) => a - b)
    .map((n) => ({ partNumber: n, etag: session.parts[n] }));
  await bucket.completeMultipartUpload(session.key, session.uploadId, {
    parts,
  });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const publicUrl =
    session.isPublic && env.PUBLIC_FILE_BASE_URL
      ? `${env.PUBLIC_FILE_BASE_URL}/${session.key}`
      : "";
  const attachment: Attachment = {
    id,
    filename: session.filename,
    originalFilename: session.filename,
    mimeType: session.mimeType,
    size: session.size || 0,
    url: publicUrl || `r2://${session.key}`,
    downloadUrl: publicUrl || `r2://${session.key}`,
    entityType: session.entityType as any,
    entityId: session.entityId,
    isPublic: session.isPublic,
    createdAt: now,
    updatedAt: now,
  };
  await env.CACHE.delete(`upload:${sessionId}`);
  return attachment;
}
