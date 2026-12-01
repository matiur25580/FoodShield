# Security baseline

- Keep secrets in environment variables; never commit production credentials.
- Configure `CLIENT_ORIGIN` to the exact trusted browser origin.
- Helmet provides baseline HTTP security headers.
- CORS is restricted to the configured client origin.
- JSON request bodies are limited to 1 MB.
- Database startup fails closed when MongoDB cannot be reached.
- The current foundation does not yet expose business records or authentication. Tenant isolation, identity, authorization, audit trails and domain validation are required before operational data is introduced.
- Do not store food-safety evidence as arbitrary public URLs. Future evidence workflows must use a controlled object-storage boundary, authorization checks, content validation and auditable metadata.