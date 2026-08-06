import { CORS, json } from "@/lib/auth";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/**
 * Public. Tells the web client what this particular deployment expects.
 *
 * The hosted deployment sets WEB_ACCESS_REQUIRES_PLUS=true, so Access anywhere is a
 * Plus feature there. Anyone running their own copy leaves it unset and gets the
 * same web app with no tier check — which is the point: the paid part is the hosting,
 * not the software.
 */
export async function GET() {
  return json({
    requiresPlus: process.env.WEB_ACCESS_REQUIRES_PLUS === "true",
    selfHosted: process.env.WEB_ACCESS_REQUIRES_PLUS !== "true",
  });
}
