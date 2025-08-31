import { OpenAPIHono } from "@hono/zod-openapi";
import apiRoutes from "./routes/api";
import docsRoutes from "./routes/docs";
import { openAPIConfig } from "./config/openapi";

const app = new OpenAPIHono<{ Bindings: CloudflareBindings }>();

app.route("/api/v1", apiRoutes);
app.route("/", docsRoutes);

app.doc("/api/v1/openapi.json", openAPIConfig);

export default app;
