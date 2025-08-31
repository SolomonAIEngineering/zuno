import {
  AccountSchema,
  ApiRequestSchema,
  AttachmentSchema,
  BillSchema,
  BulkExportSchema,
  CompanyInfoSchema,
  CustomerSchema,
  ExpenseSchema,
  InvoiceSchema,
  ItemSchema,
  JournalEntrySchema,
  PaginationSchema,
  PaymentSchema,
  TransactionSchema,
  VendorSchema,
} from "../schemas";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import fileHandler, {
  completeResumableUpload,
  initResumableUpload,
  uploadResumablePart,
} from "../lib/fileHandler";

import { FortnoxProvider } from "../providers/fortnox";
import { ProviderManager } from "../providers/manager";
import { QuickBooksProvider } from "../providers/quickbooks";
import { SageProvider } from "../providers/sage";
import { XeroProvider } from "../providers/xero";

const app = new OpenAPIHono<{ Bindings: CloudflareBindings }>();

// Initialize provider manager and file handler
let providerManager: ProviderManager;

// Middleware to initialize provider manager and file handler
app.use("*", async (c, next) => {
  if (!providerManager) {
    providerManager = new ProviderManager(c.env);
    providerManager.registerProvider("xero", XeroProvider);
    providerManager.registerProvider("fortnox", FortnoxProvider);
    providerManager.registerProvider("quickbooks", QuickBooksProvider);
    providerManager.registerProvider("sage", SageProvider);
  }

  await next();
});

// Error response schema
const ErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  code: z.string().optional(),
});

// Success response schemas
const SuccessResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
});

// ======================
// AUTHENTICATION ROUTES
// ======================

// Authentication - Get OAuth URL
const getAuthUrlRoute = createRoute({
  method: "post",
  path: "/auth/url",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
            scopes: z.array(z.string()),
            redirectUri: z.string().url().optional(),
            state: z.string().optional(),
            config: z.object({
              clientId: z.string(),
              clientSecret: z.string(),
            }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            authUrl: z.string().url(),
            state: z.string(),
            provider: z.string(),
          }),
        },
      },
      description: "Authentication URL generated",
    },
    400: {
      content: {
        "application/json": {
          schema: ErrorSchema,
        },
      },
      description: "Bad request",
    },
  },
  summary: "Get OAuth authorization URL",
  tags: ["Authentication"],
});

app.openapi(getAuthUrlRoute, async (c) => {
  const { provider, scopes, redirectUri, state, config } = c.req.valid("json");

  const providerInstance = await providerManager.initializeProvider(provider, {
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri:
      redirectUri || c.env.REDIRECT_URI || "http://localhost:3000/callback",
  });

  const stateParam = state || crypto.randomUUID();
  const authUrl = providerInstance.getAuthUrl(scopes, stateParam);

  return c.json(
    {
      authUrl,
      state: stateParam,
      provider,
    },
    200 as const
  );
});

// Authentication - Exchange code for tokens
const exchangeTokenRoute = createRoute({
  method: "post",
  path: "/auth/token",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
            code: z.string(),
            state: z.string().optional(),
            config: z.object({
              clientId: z.string(),
              clientSecret: z.string(),
            }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            accessToken: z.string(),
            refreshToken: z.string().optional(),
            expiresAt: z.string().optional(),
            tenantId: z.string().optional(),
            provider: z.string(),
          }),
        },
      },
      description: "Tokens exchanged successfully",
    },
    400: {
      content: {
        "application/json": {
          schema: ErrorSchema,
        },
      },
      description: "Bad request",
    },
  },
  summary: "Exchange authorization code for tokens",
  tags: ["Authentication"],
});

app.openapi(exchangeTokenRoute, async (c) => {
  const { provider, code, state, config } = c.req.valid("json");

  const providerInstance = await providerManager.initializeProvider(provider, {
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });

  const auth = await providerInstance.exchangeCodeForToken(code);

  return c.json(
    {
      accessToken: auth.accessToken,
      refreshToken: auth.refreshToken,
      expiresAt: auth.expiresAt?.toISOString(),
      tenantId: auth.tenantId,
      provider,
    },
    200 as const
  );
});

// ======================
// COMPANY INFO ROUTES
// ======================

const getCompanyInfoRoute = createRoute({
  method: "get",
  path: "/company-info",
  request: {
    query: ApiRequestSchema,
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: CompanyInfoSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Company information retrieved successfully",
    },
  },
  summary: "Get company information",
  tags: ["Company"],
});

app.openapi(getCompanyInfoRoute, async (c) => {
  const { provider } = c.req.valid("query");

  const companyInfo = await providerManager.getCompanyInfo(provider);

  return c.json({
    success: true,
    data: companyInfo,
    provider,
  });
});

// ======================
// ACCOUNT ROUTES
// ======================

const getAccountsRoute = createRoute({
  method: "get",
  path: "/accounts",
  request: {
    query: ApiRequestSchema.extend({
      page: z.coerce.number().min(1).default(1),
      limit: z.coerce.number().min(1).max(100).default(20),
      accountType: z
        .enum(["asset", "liability", "equity", "income", "expense"])
        .optional(),
      isActive: z.coerce.boolean().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: z.array(AccountSchema),
            pagination: PaginationSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Accounts retrieved successfully",
    },
  },
  summary: "Get chart of accounts",
  tags: ["Accounts"],
});

app.openapi(getAccountsRoute, async (c) => {
  const query = c.req.valid("query");
  const { provider, page, limit, accountType, isActive, ...options } = query;

  const result = await providerManager.getAccounts(provider, {
    ...options,
    page,
    limit,
    accountType,
    isActive,
  });

  return c.json({
    success: true,
    data: result.data,
    pagination: result.pagination,
    provider,
  });
});

const createAccountRoute = createRoute({
  method: "post",
  path: "/accounts",
  request: {
    query: z.object({
      provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
    }),
    body: {
      content: {
        "application/json": {
          schema: AccountSchema.omit({
            id: true,
            createdAt: true,
            updatedAt: true,
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: AccountSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Account created successfully",
    },
  },
  summary: "Create account",
  tags: ["Accounts"],
});

app.openapi(createAccountRoute, async (c) => {
  const { provider } = c.req.valid("query");
  const accountData = c.req.valid("json");

  const account = await providerManager.createAccount(provider, accountData);

  return c.json(
    {
      success: true,
      data: account,
      provider,
    },
    201
  );
});

// ======================
// CUSTOMER ROUTES
// ======================

const getCustomersRoute = createRoute({
  method: "get",
  path: "/customers",
  request: {
    query: ApiRequestSchema.extend({
      page: z.coerce.number().min(1).default(1),
      limit: z.coerce.number().min(1).max(100).default(20),
      isActive: z.coerce.boolean().optional(),
      search: z.string().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: z.array(CustomerSchema),
            pagination: PaginationSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Customers retrieved successfully",
    },
  },
  summary: "Get customers",
  tags: ["Customers"],
});

app.openapi(getCustomersRoute, async (c) => {
  const query = c.req.valid("query");
  const { provider, page, limit, isActive, search, ...options } = query;

  const result = await providerManager.getCustomers(provider, {
    ...options,
    page,
    limit,
    isActive,
    search,
  });

  return c.json({
    success: true,
    data: result.data,
    pagination: result.pagination,
    provider,
  });
});

const createCustomerRoute = createRoute({
  method: "post",
  path: "/customers",
  request: {
    query: z.object({
      provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
    }),
    body: {
      content: {
        "application/json": {
          schema: CustomerSchema.omit({
            id: true,
            createdAt: true,
            updatedAt: true,
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: CustomerSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Customer created successfully",
    },
  },
  summary: "Create customer",
  tags: ["Customers"],
});

app.openapi(createCustomerRoute, async (c) => {
  const { provider } = c.req.valid("query");
  const customerData = c.req.valid("json");

  const customer = await providerManager.createCustomer(provider, customerData);

  return c.json(
    {
      success: true,
      data: customer,
      provider,
    },
    201
  );
});

// ======================
// VENDOR ROUTES
// ======================

const getVendorsRoute = createRoute({
  method: "get",
  path: "/vendors",
  request: {
    query: ApiRequestSchema.extend({
      page: z.coerce.number().min(1).default(1),
      limit: z.coerce.number().min(1).max(100).default(20),
      isActive: z.coerce.boolean().optional(),
      search: z.string().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: z.array(VendorSchema),
            pagination: PaginationSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Vendors retrieved successfully",
    },
  },
  summary: "Get vendors",
  tags: ["Vendors"],
});

app.openapi(getVendorsRoute, async (c) => {
  const query = c.req.valid("query");
  const { provider, page, limit, isActive, search, ...options } = query;

  const result = await providerManager.getVendors(provider, {
    ...options,
    page,
    limit,
    isActive,
    search,
  });

  return c.json({
    success: true,
    data: result.data,
    pagination: result.pagination,
    provider,
  });
});

const createVendorRoute = createRoute({
  method: "post",
  path: "/vendors",
  request: {
    query: z.object({
      provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
    }),
    body: {
      content: {
        "application/json": {
          schema: VendorSchema.omit({
            id: true,
            createdAt: true,
            updatedAt: true,
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: VendorSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Vendor created successfully",
    },
  },
  summary: "Create vendor",
  tags: ["Vendors"],
});

app.openapi(createVendorRoute, async (c) => {
  const { provider } = c.req.valid("query");
  const vendorData = c.req.valid("json");

  const vendor = await providerManager.createVendor(provider, vendorData);

  return c.json(
    {
      success: true,
      data: vendor,
      provider,
    },
    201
  );
});

// ======================
// INVOICE ROUTES
// ======================

const getInvoicesRoute = createRoute({
  method: "get",
  path: "/invoices",
  request: {
    query: ApiRequestSchema.extend({
      page: z.coerce.number().min(1).default(1),
      limit: z.coerce.number().min(1).max(100).default(20),
      status: z
        .enum(["draft", "sent", "paid", "overdue", "cancelled", "void"])
        .optional(),
      customerId: z.string().optional(),
      dateFrom: z.string().datetime().optional(),
      dateTo: z.string().datetime().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: z.array(InvoiceSchema),
            pagination: PaginationSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Invoices retrieved successfully",
    },
  },
  summary: "Get invoices",
  tags: ["Invoices"],
});

app.openapi(getInvoicesRoute, async (c) => {
  const query = c.req.valid("query");
  const {
    provider,
    page,
    limit,
    status,
    customerId,
    dateFrom,
    dateTo,
    ...options
  } = query;

  const result = await providerManager.getInvoices(provider, {
    ...options,
    page,
    limit,
    status,
    customerId,
    dateFrom: dateFrom ? new Date(dateFrom) : undefined,
    dateTo: dateTo ? new Date(dateTo) : undefined,
  });

  return c.json({
    success: true,
    data: result.data,
    pagination: result.pagination,
    provider,
  });
});

const createInvoiceRoute = createRoute({
  method: "post",
  path: "/invoices",
  request: {
    query: z.object({
      provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
    }),
    body: {
      content: {
        "application/json": {
          schema: InvoiceSchema.omit({
            id: true,
            createdAt: true,
            updatedAt: true,
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: InvoiceSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Invoice created successfully",
    },
  },
  summary: "Create invoice",
  tags: ["Invoices"],
});

app.openapi(createInvoiceRoute, async (c) => {
  const { provider } = c.req.valid("query");
  const invoiceData = c.req.valid("json");

  const invoice = await providerManager.createInvoice(provider, invoiceData);

  return c.json(
    {
      success: true,
      data: invoice,
      provider,
    },
    201
  );
});

// ======================
// TRANSACTION ROUTES
// ======================

const getTransactionsRoute = createRoute({
  method: "get",
  path: "/transactions",
  request: {
    query: ApiRequestSchema.extend({
      page: z.coerce.number().min(1).default(1),
      limit: z.coerce.number().min(1).max(100).default(20),
      type: z
        .enum([
          "payment",
          "receipt",
          "transfer",
          "adjustment",
          "deposit",
          "withdrawal",
          "charge",
          "refund",
        ])
        .optional(),
      accountId: z.string().optional(),
      dateFrom: z.string().datetime().optional(),
      dateTo: z.string().datetime().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: z.array(TransactionSchema),
            pagination: PaginationSchema,
            provider: z.string(),
          }),
        },
      },
      description: "Transactions retrieved successfully",
    },
  },
  summary: "Get transactions",
  tags: ["Transactions"],
});

app.openapi(getTransactionsRoute, async (c) => {
  const query = c.req.valid("query");
  const {
    provider,
    page,
    limit,
    type,
    accountId,
    dateFrom,
    dateTo,
    ...options
  } = query;

  const result = await providerManager.getTransactions(provider, {
    ...options,
    page,
    limit,
    type,
    accountId,
    dateFrom: dateFrom ? new Date(dateFrom) : undefined,
    dateTo: dateTo ? new Date(dateTo) : undefined,
  });

  return c.json({
    success: true,
    data: result.data,
    pagination: result.pagination,
    provider,
  });
});

// ======================
// ATTACHMENT ROUTES
// ======================

const uploadAttachmentRoute = createRoute({
  method: "post",
  path: "/attachments/upload",
  request: {
    body: {
      content: {
        "multipart/form-data": {
          schema: z.object({
            // Protocol
            action: z.enum(["init", "upload_part", "complete"]),
            sessionId: z.string().optional(),
            partNumber: z.coerce.number().min(1).optional(),
            // Metadata
            file: z.instanceof(File).optional(),
            entityType: z
              .enum([
                "invoice",
                "customer",
                "transaction",
                "expense",
                "bill",
                "receipt",
                "journal_entry",
              ])
              .optional(),
            entityId: z.string().optional(),
            filename: z.string().optional(),
            mimeType: z.string().optional(),
            size: z.coerce.number().optional(),
            attachmentType: z
              .enum([
                "receipt",
                "invoice",
                "contract",
                "supporting_document",
                "other",
              ])
              .optional(),
            description: z.string().optional(),
            isPublic: z.coerce.boolean().default(false).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.union([
            z.object({
              success: z.literal(true),
              data: z.object({
                sessionId: z.string(),
                uploadId: z.string(),
                key: z.string(),
              }),
              message: z.string(),
            }),
            z.object({
              success: z.literal(true),
              data: z.object({ etag: z.string(), partNumber: z.number() }),
              message: z.string(),
            }),
            z.object({
              success: z.literal(true),
              data: AttachmentSchema,
              message: z.string(),
            }),
            z.object({
              success: z.literal(false),
              error: z.string(),
              message: z.string(),
              code: z.string(),
            }),
          ]),
        },
      },
      description: "File uploaded successfully",
    },
  },
  summary: "Upload attachment",
  tags: ["Attachments"],
});

app.openapi(uploadAttachmentRoute, async (c) => {
  const formData = await c.req.parseBody();
  const action = formData.action as "init" | "upload_part" | "complete";

  if (action === "init") {
    const entityType = formData.entityType as string;
    const entityId = formData.entityId as string;
    const filename =
      (formData.filename as string) ||
      (formData.file as File)?.name ||
      "upload.bin";
    const mimeType =
      (formData.mimeType as string) ||
      (formData.file as File)?.type ||
      "application/octet-stream";
    const size = formData.size
      ? Number(formData.size)
      : (formData.file as File)?.size;
    const isPublic = String(formData.isPublic) === "true";
    const attachmentType = formData.attachmentType as string | undefined;
    const description = formData.description as string | undefined;
    const init = await initResumableUpload(c.env, {
      filename,
      mimeType,
      size,
      entityType,
      entityId,
      isPublic,
      attachmentType,
      description,
    });
    return c.json(
      {
        success: true as const,
        data: init,
        message: "Upload session initialized",
      },
      201 as const
    );
  }

  if (action === "upload_part") {
    const sessionId = formData.sessionId as string;
    const partNumber = Number(formData.partNumber);
    const file = formData.file as File;
    const etag = await uploadResumablePart(
      c.env,
      sessionId,
      partNumber,
      await file.arrayBuffer()
    );
    return c.json(
      {
        success: true as const,
        data: { ...etag, partNumber },
        message: "Part uploaded",
      },
      201 as const
    );
  }

  if (action === "complete") {
    const sessionId = formData.sessionId as string;
    const attachment = await completeResumableUpload(c.env, sessionId);
    return c.json(
      { success: true as const, data: attachment, message: "Upload complete" },
      201 as const
    );
  }

  return c.json(
    {
      success: false as const,
      error: "invalid_action",
      message: "Unsupported upload action",
      code: "BAD_REQUEST",
    },
    201 as const
  );
});

const getAttachmentsRoute = createRoute({
  method: "get",
  path: "/attachments",
  request: {
    query: z.object({
      provider: z.enum(["xero", "fortnox", "quickbooks", "sage"]),
      entityType: z.enum([
        "invoice",
        "customer",
        "transaction",
        "expense",
        "bill",
        "receipt",
        "journal_entry",
      ]),
      entityId: z.string(),
      attachmentType: z
        .enum([
          "receipt",
          "invoice",
          "contract",
          "supporting_document",
          "other",
        ])
        .optional(),
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            data: z.array(AttachmentSchema),
            count: z.number(),
          }),
        },
      },
      description: "Attachments retrieved successfully",
    },
  },
  summary: "Get attachments for entity",
  tags: ["Attachments"],
});

app.openapi(getAttachmentsRoute, async (c) => {
  const { provider, entityType, entityId, attachmentType } =
    c.req.valid("query");

  const attachments = await providerManager.getAttachments(
    provider,
    entityType,
    entityId,
    attachmentType
  );

  return c.json({
    success: true,
    data: attachments,
    count: attachments.length,
  });
});

// ======================
// BULK EXPORT ROUTES
// ======================

const bulkExportRoute = createRoute({
  method: "post",
  path: "/export/bulk",
  request: {
    body: {
      content: {
        "application/json": {
          schema: BulkExportSchema,
        },
      },
    },
  },
  responses: {
    202: {
      content: {
        "application/json": {
          schema: z.object({
            jobId: z.string(),
            status: z.literal("queued"),
            provider: z.string(),
            entityTypes: z.array(z.string()),
            timestamp: z.string(),
            estimatedCompletion: z.string().optional(),
          }),
        },
      },
      description: "Bulk export job queued successfully",
    },
  },
  summary: "Bulk export bookkeeping data",
  tags: ["Export"],
});

app.openapi(bulkExportRoute, async (c) => {
  const exportRequest = c.req.valid("json");

  const jobId = await providerManager.enqueueBulkExport(exportRequest);

  return c.json(
    {
      jobId,
      status: "queued" as const,
      provider: exportRequest.provider,
      entityTypes: exportRequest.entityTypes,
      timestamp: new Date().toISOString(),
      estimatedCompletion: new Date(
        Date.now() + exportRequest.entityTypes.length * 60000
      ).toISOString(),
    },
    202
  );
});

// ======================
// HEALTH CHECK
// ======================

const healthRoute = createRoute({
  method: "get",
  path: "/health",
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            status: z.literal("healthy"),
            timestamp: z.string(),
            providers: z.array(z.string()),
            features: z.array(z.string()),
            version: z.string(),
          }),
        },
      },
      description: "Service health status",
    },
  },
  summary: "Health check",
  tags: ["Health"],
});

app.openapi(healthRoute, (c) => {
  return c.json({
    status: "healthy" as const,
    timestamp: new Date().toISOString(),
    providers: ["xero", "fortnox", "quickbooks", "sage"],
    features: ["attachments", "bulk_export", "real_time_sync", "webhooks"],
    version: "2.0.0",
  });
});

export default app;
