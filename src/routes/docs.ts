import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";

const app = new OpenAPIHono<{ Bindings: CloudflareBindings }>();

app.get(
  "/docs",
  Scalar({
    url: "/api/v1/openapi.json",
    theme: "purple",
    pageTitle: "Zuno API Documentation",
  })
);

app.get(
  "/reference",
  Scalar({
    url: "/api/v1/openapi.json",
    theme: "saturn",
    pageTitle: "Zuno API Reference",
  })
);

app.get("/openapi", (c) => {
  return c.redirect("/api/v1/openapi.json");
});

app.get("/swagger", (c) => {
  return c.redirect("/docs");
});

export default app;
