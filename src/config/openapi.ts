export const openAPIConfig = {
  openapi: "3.1.0",
  info: {
    title: "Zuno API",
    version: "2.0.0",
    description: `
# Zuno API Documentation

Welcome to the Zuno API! This unified API provides seamless integration with multiple ERP systems including:
- **Xero** - Cloud-based accounting software
- **Fortnox** - Swedish business platform  
- **QuickBooks** - Small business accounting
- **Sage** - Enterprise resource planning

## Features

- 🔐 **OAuth 2.0 Authentication** - Secure authentication with all providers
- 📊 **Unified Data Models** - Consistent data structures across providers
- 📎 **File Attachments** - Upload and manage documents
- 🔄 **Bulk Operations** - Export large datasets efficiently
- ⚡ **Real-time Sync** - Keep data synchronized across systems
- 🪝 **Webhooks** - Receive notifications on data changes

## Getting Started

1. **Authenticate** - Use the \`/auth/url\` endpoint to get OAuth URL for your provider
2. **Exchange Token** - Exchange authorization code for access token via \`/auth/token\`
3. **Make Requests** - Use the access token in Authorization header for API calls

## Rate Limits

- **Standard**: 1000 requests per hour
- **Bulk Export**: 10 exports per hour
- **File Upload**: 100 MB max file size

## Support

For support, please email support@zuno.dev or visit our [documentation](https://docs.zuno.dev).
    `.trim(),
    termsOfService: "https://zuno.dev/terms",
    contact: {
      name: "Zuno Support",
      email: "support@zuno.dev",
      url: "https://zuno.dev/support",
    },
    license: {
      name: "MIT",
      url: "https://opensource.org/licenses/MIT",
    },
  },
  servers: [
    {
      url: "https://api.zuno.dev",
      description: "Production Server",
    },
    {
      url: "https://staging-api.zuno.dev",
      description: "Staging Server",
    },
    {
      url: "http://localhost:8787",
      description: "Development Server",
    },
  ],
  tags: [
    {
      name: "Authentication",
      description: "OAuth 2.0 authentication flow for all supported providers",
    },
    {
      name: "Company",
      description: "Retrieve company information and settings",
    },
    {
      name: "Accounts",
      description: "Manage chart of accounts and account types",
    },
    {
      name: "Customers",
      description: "Customer management including contacts and addresses",
    },
    {
      name: "Vendors",
      description: "Vendor/supplier management",
    },
    {
      name: "Invoices",
      description: "Sales invoices and credit notes",
    },
    {
      name: "Bills",
      description: "Purchase bills and vendor invoices",
    },
    {
      name: "Payments",
      description: "Payment transactions and reconciliation",
    },
    {
      name: "Transactions",
      description: "Financial transactions and journal entries",
    },
    {
      name: "Items",
      description: "Products and services catalog",
    },
    {
      name: "Expenses",
      description: "Expense tracking and categorization",
    },
    {
      name: "Journal Entries",
      description: "Manual journal entries and adjustments",
    },
    {
      name: "Attachments",
      description: "Document attachments and file management",
    },
    {
      name: "Export",
      description: "Bulk data export and reporting",
    },
    {
      name: "Webhooks",
      description: "Webhook subscriptions and event notifications",
    },
    {
      name: "Health",
      description: "API health and status monitoring",
    },
  ],
  externalDocs: {
    description: "Zuno API External Documentation",
    url: "https://docs.zuno.dev",
  },
};

export const securitySchemes = {
  bearerAuth: {
    type: "http" as const,
    scheme: "bearer",
    bearerFormat: "JWT",
    description:
      "JWT token obtained from OAuth flow. Include in Authorization header as: Bearer <token>",
  },
  apiKey: {
    type: "apiKey" as const,
    in: "header" as const,
    name: "X-API-Key",
    description:
      "API key for service-to-service authentication. Contact support to obtain an API key.",
  },
  oauth2: {
    type: "oauth2" as const,
    flows: {
      authorizationCode: {
        authorizationUrl: "https://api.zuno.dev/auth/authorize",
        tokenUrl: "https://api.zuno.dev/auth/token",
        scopes: {
          "read:accounts": "Read account information",
          "write:accounts": "Create and update accounts",
          "read:invoices": "Read invoices",
          "write:invoices": "Create and update invoices",
          "read:customers": "Read customer data",
          "write:customers": "Create and update customers",
          "read:transactions": "Read transactions",
          "write:transactions": "Create transactions",
          admin: "Full administrative access",
        },
      },
    },
  },
};
